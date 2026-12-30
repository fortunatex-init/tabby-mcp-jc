import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { randomBytes, randomInt } from 'node:crypto';
import { test, type TestContext } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { Subject } from 'rxjs';
import { loadService } from '../helpers/load-service.mjs';
import { isolatedPauseState } from '../helpers/pause-state.mjs';
import { getLocalMcpUrl } from '../../src/core/http-endpoint.ts';

test(
    'Windows 探测与原生桥接使用同一目录，短路径和扩展路径不改变归属',
    {
        skip: process.platform !== 'win32',
    },
    t => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tabby-http-alias-'));
        t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
        const other = path.join(dir, 'other');
        fs.mkdirSync(other);
        let stateDir = dir;
        const { httpProbeProof } = loadService('src/core/http-probe.ts', {
            './paths': { getStateDir: () => stateDir },
        });
        const token = randomBytes(32).toString('hex');
        const challenge = randomBytes(16).toString('hex');
        const proof = httpProbeProof(token, challenge);
        // Tabby 的 Electron 包装了 fs.realpathSync，Windows 上可能没有 native 属性。
        const electron = loadService('src/core/http-probe.ts', {
            './paths': { getStateDir: () => stateDir },
            fs: { realpathSync: () => 'unexpanded-short-path' },
            'original-fs': fs,
        });
        assert.equal(electron.httpProbeProof(token, challenge), proof);
        stateDir = fs.realpathSync.native(dir);
        assert.equal(httpProbeProof(token, challenge), proof);
        stateDir = path.toNamespacedPath(dir);
        assert.equal(httpProbeProof(token, challenge), proof);
        stateDir = other;
        assert.notEqual(httpProbeProof(token, challenge), proof);
        assert.notEqual(electron.httpProbeProof(token, challenge), proof);
    },
);

/** 每个配置单独保存 Token 和端口文件，HTTP 请求与监听均经过真实回环套接字。 */
function profile(t: TestContext, preferred: number, mocks = {}) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tabby-http-owner-'));
    const paths = { getStateDir: () => dir, getTokenPath: () => path.join(dir, 'token') };
    const token = randomBytes(32).toString('hex');
    fs.writeFileSync(paths.getTokenPath(), token);
    const endpoint = loadService('src/core/http-endpoint.ts', { './paths': paths });
    const pause = isolatedPauseState(t, dir);
    endpoint.writeHttpPort(preferred);
    endpoint.DEFAULT_HTTP_PORT = preferred;
    endpoint.environmentHttpPort = () => null;
    endpoint.preferredHttpPort = (saved?: number) => saved || preferred;
    const { HttpProcessService } = loadService('src/services/http-process.service.ts', {
        '../core/paths': paths,
        './paths': paths,
        '../core/http-endpoint': endpoint,
        './http-endpoint': endpoint,
        './pause-flag': pause,
        ...mocks,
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
        pause,
        openWindow(
            config = {
                store: { tabbyMcp: { httpBindHost: '127.0.0.1' } },
                changed$: new Subject<void>(),
            },
        ) {
            const window = new HttpProcessService(config, { notice() {} });
            windows.push(window);
            return window;
        },
    };
}

/** 让系统选择未占用的端口，测试不依赖本机默认端口是否在用。 */
async function openListener(server: http.Server, port = 0): Promise<number> {
    server.listen(port, '127.0.0.1');
    await once(server, 'listening');
    return (server.address() as { port: number }).port;
}

async function freePort(): Promise<number> {
    const server = http.createServer();
    const port = await openListener(server);
    await new Promise<void>(resolve => server.close(() => resolve()));
    return port;
}

/** 回退用例先验证一对相邻端口，避开操作系统为出站测试请求分配临时端口的范围。 */
async function freePortPair(): Promise<number> {
    for (let attempt = 0; attempt < 32; attempt++) {
        const port = randomInt(20000, 30000);
        const sockets = [http.createServer(), http.createServer()];
        try {
            await openListener(sockets[0], port);
            await openListener(sockets[1], port + 1);
            return port;
        } catch (error: any) {
            if (error.code !== 'EADDRINUSE' && error.code !== 'EACCES') throw error;
        } finally {
            await Promise.all(
                sockets
                    .filter(socket => socket.listening)
                    .map(socket => new Promise<void>(resolve => socket.close(() => resolve()))),
            );
        }
    }
    throw new Error('找不到两个相邻的测试端口');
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

/** 测试配置的 HTTP 客户端，初始化成功后由调用者持有该会话编号。 */
function rpcClient(port: number, token: string) {
    const url = getLocalMcpUrl(port);
    const headers = (sid?: string) => ({
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
        ...(sid ? { 'Mcp-Session-Id': sid } : {}),
    });
    const post = (body, sid?: string) =>
        fetch(url, { method: 'POST', headers: headers(sid), body: JSON.stringify(body) });
    const initialize = (name: unknown) => ({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { clientInfo: { name } },
    });
    async function open(name: string): Promise<string> {
        const response = await post(initialize(name));
        assert.equal(response.status, 200);
        assert.equal((await response.json()).result.serverInfo.name, 'tabby-mcp-jc');
        const sid = response.headers.get('Mcp-Session-Id');
        assert.ok(sid);
        return sid;
    }
    return {
        initialize,
        open,
        post,
        end: (sid?: string) => fetch(url, { method: 'DELETE', headers: headers(sid) }),
    };
}

test('同窗口与其他窗口的快速暂停均撤销静默 HTTP 会话，暂停期间禁止新握手', async t => {
    const p = profile(t, await freePort());
    const peer = isolatedPauseState(t, p.dir);
    const owner = p.openWindow();
    await owner.ensureRunning();
    const client = rpcClient(owner.livePort, p.token);
    const message = { jsonrpc: '2.0', id: 2, method: 'tools/list' };
    for (const source of [p.pause, peer]) {
        const old = await client.open('Codex');
        source.setPaused(true);
        source.setPaused(false);
        assert.equal((await client.post(message, old)).status, 404);
    }
    const next = await client.open('Codex');
    assert.equal((await client.post(message, next)).status, 200);
    peer.setPaused(true);
    assert.equal((await client.post(client.initialize('Codex'))).status, 503);
    peer.setPaused(false);
    assert.equal((await client.post(message, next)).status, 404);
});

test('跨进程快速暂停会取消在途 HTTP 调用，无需客户端再发请求', { timeout: 8000 }, async t => {
    const started = Promise.withResolvers<AbortSignal>();
    const p = profile(t, await freePort(), {
        './pipe-client': {
            dispatchToolCall(_name, _args, _caller, signal: AbortSignal) {
                started.resolve(signal);
                return new Promise(resolve =>
                    signal.addEventListener('abort', () => resolve({}), { once: true }),
                );
            },
        },
    });
    const owner = p.openWindow();
    await owner.ensureRunning();
    const client = rpcClient(owner.livePort, p.token);
    const old = await client.open('Codex');
    const response = client.post(
        { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'list_tabs' } },
        old,
    );
    const disconnected = assert.rejects(response);
    const signal = await started.promise;
    const peer = isolatedPauseState(t, p.dir);
    peer.setPaused(true);
    peer.setPaused(false);
    await disconnected;
    assert.equal(signal.aborted, true);
});

test('外部 HTTP 服务占用首选端口时另选可用端口，探测不携带 Bearer', async t => {
    const seen: http.IncomingHttpHeaders[] = [];
    const foreign = http.createServer((req, res) => {
        seen.push(req.headers);
        res.writeHead(401, { 'WWW-Authenticate': 'Bearer' }).end();
    });
    const preferred = await openListener(foreign, await freePortPair());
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

test('共享窗口更改配置后，监听窗口双向重绑并以实际地址更新两端状态', async t => {
    const p = profile(t, await freePort());
    const localConfig = () => ({
        store: { tabbyMcp: { httpBindHost: '127.0.0.1' } },
        changed$: new Subject<void>(),
    });
    const ownerConfig = localConfig();
    const followerConfig = localConfig();
    const owner = p.openWindow(ownerConfig);
    await owner.ensureRunning();
    const follower = p.openWindow(followerConfig);
    await follower.ensureRunning();
    assert.equal(follower.isOwner, false);
    for (const host of ['0.0.0.0', '127.0.0.1']) {
        followerConfig.store.tabbyMcp.httpBindHost = host;
        followerConfig.changed$.next();
        const applied = follower.waitForConfiguredBinding();
        // 模拟 Tabby 在另一窗口保存后重新加载配置，再通知监听窗口。
        ownerConfig.store.tabbyMcp.httpBindHost = host;
        ownerConfig.changed$.next();
        await applied;
        assert.equal(owner.liveBindHost, host);
        assert.equal(follower.liveBindHost, host);
        assert.equal(await ping(p.endpoint.readHttpPort(), p.token), 200);
    }
});

test('共享窗口切换端口，入口验证后收回旧监听，重启沿用新端口并可恢复默认', async t => {
    const initial = await freePortPair();
    const target = initial + 1;
    const p = profile(t, initial);
    const ownerConfig = {
        store: { tabbyMcp: { httpPort: 0, httpBindHost: '127.0.0.1' } },
        changed$: new Subject<void>(),
    };
    const followerConfig = {
        store: { tabbyMcp: { ...ownerConfig.store.tabbyMcp } },
        changed$: new Subject<void>(),
        async save() {
            this.changed$.next();
            await delay(20);
            ownerConfig.store.tabbyMcp.httpPort = this.store.tabbyMcp.httpPort;
            ownerConfig.changed$.next();
        },
    };
    const owner = p.openWindow(ownerConfig);
    await owner.ensureRunning();
    const follower = p.openWindow(followerConfig);
    await follower.ensureRunning();
    const updates: string[] = [];
    follower.changed$.subscribe(() => updates.push(follower.mcpUrl));
    await follower.changePort(target);
    assert.ok(updates.includes(getLocalMcpUrl(target)));
    assert.equal(owner.livePort, target);
    assert.equal(follower.isOwner, false);
    assert.equal(p.endpoint.readHttpPort(), target);
    assert.equal(await ping(target, p.token), 200);
    const old = http.createServer();
    await openListener(old, initial);
    await new Promise<void>(resolve => old.close(() => resolve()));
    await owner.restartServing();
    assert.equal(owner.livePort, target);
    await follower.changePort(initial);
    assert.equal(owner.livePort, initial);
    assert.equal(ownerConfig.store.tabbyMcp.httpPort, 0);
    assert.equal(await ping(initial, p.token), 200);
});

test('占用、保存异常和无效端口均保留原入口与会话，释放端口后可立即重试', async t => {
    const initial = await freePortPair();
    const p = profile(t, initial);
    const saved: number[] = [];
    let fail = false;
    const config = {
        store: { tabbyMcp: { httpPort: 0, httpBindHost: '127.0.0.1' } },
        changed$: new Subject<void>(),
        async save() {
            this.changed$.next();
            if (fail) throw new Error('disk full');
            saved.push(this.store.tabbyMcp.httpPort);
        },
    };
    const owner = p.openWindow(config);
    await owner.ensureRunning();
    const rpc = rpcClient(initial, p.token);
    const sid = await rpc.open('test');
    const occupied = http.createServer();
    const target = await openListener(occupied, initial + 1);
    t.after(() => {
        if (occupied.listening) occupied.close();
    });
    for (const n of [-1, 0, 0.5, 65536, NaN]) await assert.rejects(owner.changePort(n));
    assert.deepEqual(saved, []);
    await assert.rejects(owner.changePort(target), new RegExp(String(target)));
    assert.equal(config.store.tabbyMcp.httpPort, 0);
    assert.equal(saved.at(-1), 0);
    await new Promise<void>(resolve => occupied.close(() => resolve()));
    fail = true;
    await assert.rejects(owner.changePort(target), /disk full/);
    assert.equal(owner.livePort, initial);
    assert.equal(p.endpoint.readHttpPort(), initial);
    assert.equal(
        (await rpc.post({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, sid)).status,
        200,
    );
    fail = false;
    const applying = owner.changePort(target);
    await assert.rejects(owner.changePort(target));
    await applying;
    assert.equal(owner.livePort, target);
    assert.equal(await ping(target, p.token), 200);
    assert.equal(p.endpoint.readBearerToken(), p.token);
});

test('自定义端口启动时被占用不擅自顺延，端口恢复可用后正常接管', async t => {
    const port = await freePortPair();
    const foreign = http.createServer((_req, res) => res.writeHead(401).end());
    await openListener(foreign, port);
    t.after(() => {
        if (foreign.listening) foreign.close();
    });
    const p = profile(t, port + 1);
    const config = {
        store: { tabbyMcp: { httpPort: port, httpBindHost: '127.0.0.1' } },
        changed$: new Subject<void>(),
    };
    const owner = p.openWindow(config);
    await owner.ensureRunning();
    assert.equal(owner.status, 'error');
    assert.equal(owner.livePort, null);
    await new Promise<void>(resolve => foreign.close(() => resolve()));
    await owner.ensureRunning();
    assert.equal(owner.livePort, port);
});

test('HTTP 只在独立握手后签发会话，有效会话批处理隔离来源；过期会话不分发', async t => {
    const calls: string[] = [];
    const p = profile(t, await freePort(), {
        './pipe-client': {
            dispatchToolCall: async (_name, _args, caller) => {
                calls.push(caller);
                return { caller };
            },
        },
    });
    const window = p.openWindow();
    await window.ensureRunning();
    const rpc = rpcClient(p.endpoint.readHttpPort(), p.token);
    const call = { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'sample' } };
    const ping = { jsonrpc: '2.0', id: 3, method: 'ping' };
    const unknown = { ...call, method: 'sample/unknown' };
    const probe = await rpc.post(ping);
    assert.deepEqual((await probe.json()).result, {});
    assert.equal(probe.headers.has('Mcp-Session-Id'), false);
    for (const body of [
        call,
        { ...call, method: 'tools/list' },
        unknown,
        [rpc.initialize('sample'), call],
    ]) {
        const response = await rpc.post(body);
        assert.equal(response.status, 400);
        assert.equal(response.headers.has('Mcp-Session-Id'), false);
        await response.text();
    }
    for (const name of [undefined, '', '   ', 7]) {
        const invalid = await rpc.post(rpc.initialize(name));
        assert.equal(invalid.headers.has('Mcp-Session-Id'), false);
        assert.equal((await invalid.json()).error.code, -32602);
    }
    const notification = await rpc.post({ ...rpc.initialize('sample'), id: undefined });
    assert.equal(notification.headers.has('Mcp-Session-Id'), false);
    assert.equal((await notification.json()).error.code, -32600);
    assert.deepEqual(calls, []);
    const first = await rpc.open('Claude');
    const second = await rpc.open('Codex');
    assert.notEqual(first, second);
    const repeated = await rpc.post(rpc.initialize('other'), first);
    assert.equal((await repeated.json()).error.code, -32600);
    assert.equal((await (await rpc.post(unknown, first)).json()).error.code, -32601);
    const batch = await rpc.post([call, ping, { ...call, id: 4 }], first);
    assert.deepEqual(
        (await batch.json()).map(r => [r.id, r.result]),
        [
            [2, { caller: 'Claude' }],
            [3, {}],
            [4, { caller: 'Claude' }],
        ],
    );
    const deleted = await rpc.end(first);
    assert.equal(deleted.status, 200);
    await deleted.text();
    for (const [sid, status] of [
        [undefined, 400],
        [first, 404],
    ] as const) {
        const response = await rpc.end(sid);
        assert.equal(response.status, status);
        await response.text();
    }
    for (const sid of [first, 'unissued-test-session']) {
        for (const body of [call, ping, rpc.initialize('other')]) {
            const response = await rpc.post(body, sid);
            assert.equal(response.status, 404);
            await response.text();
        }
    }
    assert.equal((await (await rpc.post(call, second)).json()).result.caller, 'Codex');
    assert.deepEqual(calls, ['Claude', 'Claude', 'Codex']);
});

test('不同配置使用各自的 HTTP 服务，停止其中一个不会关闭另一个', async t => {
    const port = await freePortPair();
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

test('共享窗口轮换 Token 后取消旧请求，继续使用已公布的备用端口', { timeout: 8000 }, async t => {
    const preferred = await freePortPair();
    const foreign = http.createServer((_req, res) => res.writeHead(404).end());
    await openListener(foreign, preferred);
    t.after(() => {
        if (foreign.listening) foreign.close();
    });
    const started = Promise.withResolvers<AbortSignal>();
    const p = profile(t, preferred, {
        './pipe-client': {
            dispatchToolCall(_name, _args, _caller, signal: AbortSignal) {
                started.resolve(signal);
                return new Promise(resolve => signal.addEventListener('abort', () => resolve({})));
            },
        },
    });
    const owner = p.openWindow();
    await owner.ensureRunning();
    const port = owner.livePort;
    assert.notEqual(port, preferred);
    await new Promise<void>(resolve => foreign.close(() => resolve()));
    const follower = p.openWindow();
    await follower.ensureRunning();
    assert.equal(follower.isOwner, false);
    const rpc = rpcClient(port, p.token);
    const sid = await rpc.open('rotation-test');
    const pending = rpc
        .post(
            {
                jsonrpc: '2.0',
                id: 2,
                method: 'tools/call',
                params: { name: 'list_tabs' },
            },
            sid,
        )
        .then(
            response => response.text(),
            () => 'disconnected',
        );
    const signal = await started.promise;
    const paths = { getStateDir: () => p.dir, getTokenPath: () => path.join(p.dir, 'token') };
    const { TokenRotationService } = loadService('src/services/token-rotation.service.ts', {
        '../core/paths': paths,
        './paths': paths,
        '../core/http-endpoint': p.endpoint,
    });
    const client = { configPath: path.join(p.dir, 'absent'), status: () => ({}) };
    const rotation = new TokenRotationService(
        { applyRotatedToken() {} },
        client,
        client,
        client,
        { record() {} },
        { write() {} },
    );
    const result = await rotation.rotate();
    assert.equal(result.ok, true);
    assert.equal(await pending, 'disconnected');
    assert.equal(signal.aborted, true);
    assert.equal(owner.livePort, port);
    assert.equal(await ping(port, p.token), 401);
    const newToken = p.endpoint.readBearerToken();
    assert.equal(await ping(port, newToken), 200);
    const expired = await rpcClient(port, newToken).post(
        { jsonrpc: '2.0', id: 3, method: 'ping' },
        sid,
    );
    assert.equal(expired.status, 404);
    await expired.text();
    await owner.restartServing();
    assert.equal(p.endpoint.readHttpPort(), port);
    assert.equal(await ping(port, p.endpoint.readBearerToken()), 200);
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
    const port = await freePortPair();
    const first = profile(t, port);
    const second = profile(t, port);
    fs.writeFileSync(path.join(second.dir, 'token'), first.token);
    const a = first.openWindow();
    const b = second.openWindow();
    await a.ensureRunning();
    assert.equal(await b.isServing(), false);
    await b.ensureRunning();
    assert.equal(a.isOwner, true, `首个配置未持有端口 ${port}: ${a.status} ${a.statusMessage}`);
    assert.equal(b.isOwner, true, `第二个配置未单独监听: ${b.status} ${b.statusMessage}`);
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
