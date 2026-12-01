import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import { test, type TestContext } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { loadService } from '../helpers/load-service.mjs';
import { getLocalMcpUrl } from '../../src/core/http-endpoint.ts';

/** 每个配置单独保存 Token 和端口文件，HTTP 请求与监听均经过真实回环套接字。 */
function profile(t: TestContext, preferred: number) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tabby-http-owner-'));
    const paths = { getStateDir: () => dir, getTokenPath: () => path.join(dir, 'token') };
    const token = randomBytes(32).toString('hex');
    fs.writeFileSync(paths.getTokenPath(), token);
    const endpoint = loadService('src/core/http-endpoint.ts', { './paths': paths });
    endpoint.writeHttpPort(preferred);
    endpoint.preferredHttpPort = () => preferred;
    const { HttpProcessService } = loadService('src/services/http-process.service.ts', {
        '../core/paths': paths,
        './paths': paths,
        '../core/http-endpoint': endpoint,
        './http-endpoint': endpoint,
        './pause-flag': { isPaused: () => fs.existsSync(path.join(dir, 'pause.flag')) },
    });
    const windows: InstanceType<typeof HttpProcessService>[] = [];
    t.after(async () => {
        await Promise.all(windows.map(window => window.stop()));
        fs.rmSync(dir, { recursive: true, force: true });
    });
    return {
        dir,
        token,
        endpoint,
        openWindow() {
            const window = new HttpProcessService({ store: {} }, { notice() {} });
            windows.push(window);
            return window;
        },
    };
}

/** 让系统选择未占用的端口，测试不依赖本机默认端口是否在用。 */
async function openListener(server: http.Server): Promise<number> {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    return (server.address() as { port: number }).port;
}

async function freePort(): Promise<number> {
    const server = http.createServer();
    const port = await openListener(server);
    await new Promise<void>(resolve => server.close(() => resolve()));
    return port;
}

/** 使用真正的 MCP ping 检查鉴权、暂停和响应内容。 */
async function ping(port: number, token: string) {
    const response = await fetch(getLocalMcpUrl(port), {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
    });
    if (response.ok) assert.deepEqual((await response.json()).result, {});
    else await response.text();
    return response.status;
}

test('外部 HTTP 服务占用首选端口时另选可用端口，探测不携带 Bearer', async t => {
    const seen: http.IncomingHttpHeaders[] = [];
    const foreign = http.createServer((req, res) => {
        seen.push(req.headers);
        res.writeHead(401, { 'WWW-Authenticate': 'Bearer' }).end();
    });
    const preferred = await openListener(foreign);
    t.after(() => new Promise<void>(resolve => foreign.close(() => resolve())));
    const p = profile(t, preferred);
    const window = p.openWindow();
    assert.equal(await window.isServing(), false);
    await window.ensureRunning();
    assert.equal(window.isOwner, true);
    assert.notEqual(window.livePort, preferred);
    assert.equal(p.endpoint.readHttpPort(), window.livePort);
    assert.equal(await ping(window.livePort, p.token), 200);
    assert.ok(seen.length > 0);
    assert.ok(seen.every(headers => !JSON.stringify(headers).includes(p.token)));
});

test('不同配置使用各自的 HTTP 服务，停止其中一个不会关闭另一个', async t => {
    const port = await freePort();
    const a = profile(t, port);
    const owner = a.openWindow();
    await owner.ensureRunning();
    const b = profile(t, port);
    const other = b.openWindow();
    assert.equal(await other.isServing(), false);
    await other.ensureRunning();
    assert.equal(other.isOwner, true);
    assert.notEqual(other.livePort, owner.livePort);
    assert.equal(await ping(other.livePort, a.token), 401);
    assert.equal(await ping(other.livePort, b.token), 200);
    await other.restartServing();
    await other.stop();
    assert.equal(await ping(owner.livePort, a.token), 200);
});

test('默认端口正在服务而自定义端口未监听时，在指定端口启动', async t => {
    const first = profile(t, await freePort());
    const existing = first.openWindow();
    await existing.ensureRunning();
    const customPort = await freePort();
    const second = profile(t, customPort);
    second.endpoint.DEFAULT_HTTP_PORT = existing.livePort;
    const custom = second.openWindow();
    assert.equal(await custom.isServing(), false);
    await custom.ensureRunning();
    assert.equal(custom.livePort, customPort);
    assert.equal(await ping(customPort, second.token), 200);
    assert.equal(await ping(existing.livePort, first.token), 200);
});

test('复制配置保留原 Token 时，两个目录仍各自绑定端口', async t => {
    const port = await freePort();
    const first = profile(t, port);
    const second = profile(t, port);
    fs.writeFileSync(path.join(second.dir, 'token'), first.token);
    const a = first.openWindow();
    const b = second.openWindow();
    await a.ensureRunning();
    assert.equal(await b.isServing(), false);
    await b.ensureRunning();
    assert.ok(a.isOwner && b.isOwner);
    assert.notEqual(a.livePort, b.livePort);
    assert.equal(await ping(b.livePort, first.token), 200);
});

test('端口记录过期时，共享窗口重新验证监听并修正客户端地址', async t => {
    const p = profile(t, await freePort());
    const owner = p.openWindow();
    await owner.ensureRunning();
    p.endpoint.writeHttpPort(await freePort());
    const follower = p.openWindow();
    await follower.ensureRunning();
    assert.equal(follower.isOwner, false);
    assert.equal(follower.mcpUrl, owner.mcpUrl);
    assert.equal(p.endpoint.readHttpPort(), owner.livePort);
    assert.equal(await follower.isServing(), true);
});

test('同配置窗口并发启动只绑定一次，暂停仍可识别，重启后可以自动接管', async t => {
    const p = profile(t, await freePort());
    const windows = [p.openWindow(), p.openWindow()];
    await Promise.all(windows.map(window => window.ensureRunning()));
    assert.deepEqual(windows.map(window => window.isOwner).sort(), [false, true]);
    const owner = windows.find(window => window.isOwner)!;
    const follower = windows.find(window => !window.isOwner)!;
    assert.equal(follower.mcpUrl, owner.mcpUrl);
    fs.writeFileSync(path.join(p.dir, 'pause.flag'), '1');
    await follower.restartServing();
    assert.equal(await follower.isServing(), true);
    assert.equal(follower.isOwner, false);
    assert.equal(await ping(owner.livePort, p.token), 503);
    const port = owner.livePort;
    await owner.stop();
    const until = Date.now() + 7000;
    while (!follower.isOwner && Date.now() < until) await delay(50);
    assert.equal(follower.livePort, port);
    assert.equal(await ping(port, p.token), 503);
});
