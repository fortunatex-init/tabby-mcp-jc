import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { randomUUID } from 'node:crypto';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { once } from 'node:events';
import http from 'node:http';
import { StringDecoder } from 'node:string_decoder';
import { projectPath } from '../helpers/paths.mjs';
import { loadService } from '../helpers/load-service.mjs';
import { callerLabel } from '../../src/core/caller.ts';

const TOKEN = 'skill-routing-test-token-0123456789abcdef';

async function until(predicate: () => unknown, label = 'condition'): Promise<any> {
    const end = Date.now() + 3000;
    while (Date.now() < end) {
        const value = predicate();
        if (value) return value;
        await new Promise(resolve => setTimeout(resolve, 5));
    }
    throw new Error('Timed out waiting for ' + label);
}

/** 真实管道服务模拟窗口协议，认证、握手、取消和确认写入均保留实际消息边界。 */
async function fixture(t: any, pids: number[], behavior: Record<number, string> = {}) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tabby-skill-routing-'));
    const tokenPath = path.join(dir, 'token');
    fs.writeFileSync(tokenPath, TOKEN);
    const sockets = new Set<net.Socket>();
    const servers: net.Server[] = [];
    const cleanup: Array<() => Promise<void>> = [];
    const traffic: any[] = [];
    const saves: any[] = [];
    const entries = pids.map(pid => ({
        pid,
        path:
            os.platform() === 'win32'
                ? '\\\\.\\pipe\\tabby-skill-routing-' + process.pid + '-' + randomUUID()
                : path.join(dir, String(pid) + '.sock'),
    }));
    t.after(async () => {
        for (const stop of cleanup) await stop();
        for (const socket of sockets) socket.destroy();
        await Promise.all(
            servers.map(server => new Promise<void>(resolve => server.close(() => resolve()))),
        );
        fs.rmSync(dir, { recursive: true, force: true });
    });
    for (const entry of entries) {
        const server = net.createServer(socket => {
            sockets.add(socket);
            let authed = false;
            let caller: string | undefined;
            let buffer = '';
            socket.setEncoding('utf8');
            socket.on('error', () => {});
            socket.on('close', () => {
                sockets.delete(socket);
                for (const save of saves)
                    if (save.socket === socket) {
                        save.cancelled = true;
                        save.closed = true;
                    }
            });
            const reply = (id: number, result: unknown) =>
                socket.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n');
            socket.on('data', chunk => {
                buffer += chunk;
                let index: number;
                while ((index = buffer.indexOf('\n')) >= 0) {
                    const line = buffer.slice(0, index);
                    buffer = buffer.slice(index + 1);
                    if (!line) continue;
                    const message = JSON.parse(line);
                    if (!authed) {
                        if (message.auth !== TOKEN || behavior[entry.pid] === 'reject-auth') {
                            socket.destroy();
                            return;
                        }
                        authed = true;
                        continue;
                    }
                    traffic.push({ pid: entry.pid, ...message });
                    if (message.method === 'initialize') {
                        assert.equal(caller, undefined);
                        caller = callerLabel(message.params.clientInfo);
                        assert.ok(caller?.trim());
                        reply(message.id, {
                            protocolVersion: message.params.protocolVersion,
                            capabilities: { tools: {} },
                        });
                        continue;
                    }
                    if (message.method === 'ping') {
                        reply(message.id, {});
                        continue;
                    }
                    if (message.method === 'notifications/cancelled') {
                        const save = saves.find(
                            item => item.socket === socket && item.id === message.params.requestId,
                        );
                        if (save) save.cancelled = true;
                        continue;
                    }
                    if (message.method !== 'tools/call') continue;
                    assert.ok(caller);
                    assert.equal(message.params.caller, undefined);
                    if (message.params.name === 'list_profiles') {
                        reply(message.id, {
                            structuredContent: {
                                profiles: [
                                    {
                                        id: 'ssh:1',
                                        name: 'test',
                                        opened: behavior[entry.pid] === 'opened',
                                    },
                                ],
                            },
                        });
                        continue;
                    }
                    if (message.params.name === 'connect_tab') {
                        if (message.params.arguments.profile_id === 'absent') {
                            reply(message.id, {
                                isError: true,
                                content: [
                                    {
                                        type: 'text',
                                        text: JSON.stringify({ error: 'unknown_profile' }),
                                    },
                                ],
                            });
                            continue;
                        }
                        reply(message.id, { structuredContent: { tab_id: 'tab-7', reused: true } });
                        continue;
                    }
                    if (
                        message.params.name === 'save_skill' &&
                        behavior[entry.pid] === 'disconnect-save'
                    ) {
                        socket.destroy();
                        continue;
                    }
                    if (
                        (message.params.name === 'save_skill' &&
                            behavior[entry.pid] === 'confirm-save') ||
                        (message.params.name === 'write_terminal' &&
                            behavior[entry.pid] === 'confirm-terminal')
                    ) {
                        saves.push({
                            pid: entry.pid,
                            id: message.id,
                            socket,
                            cancelled: false,
                            approve() {
                                if (!this.cancelled) {
                                    fs.writeFileSync(path.join(dir, 'saved-skill.md'), 'saved');
                                    reply(message.id, { ok: true });
                                }
                            },
                        });
                        continue;
                    }
                    const result =
                        message.params.name === 'list_tabs'
                            ? {
                                  tabs: [
                                      {
                                          id: 'tab-7',
                                          title: 'test',
                                          type: 'local',
                                          ...(behavior[entry.pid] === 'opened'
                                              ? { profile_id: 'ssh:1' }
                                              : {}),
                                      },
                                  ],
                                  permissions: { allow_auto_enter: true },
                              }
                            : {
                                  window: entry.pid,
                                  tool: message.params.name,
                                  args: message.params.arguments,
                                  caller,
                              };
                    reply(message.id, {
                        content: [{ type: 'text', text: JSON.stringify(result) }],
                        structuredContent: result,
                    });
                }
            });
        });
        servers.push(server);
        await new Promise<void>((resolve, reject) => {
            server.once('error', reject);
            server.listen(entry.path, resolve);
        });
    }
    const paths = {
        getTokenPath: () => tokenPath,
        getSocketPath: (pid: number) => entries.find(e => e.pid === pid)!.path,
        listSocketPaths: () => entries.map(e => ({ ...e })),
    };
    const api = loadService('src/core/pipe-client.ts', { './paths': paths });
    return { dir, tokenPath, entries, traffic, saves, api, sockets, paths, cleanup };
}

/** 旧版 Node 配置在用户确认迁移之前仍可使用。 */
function startLegacyShim(f: any) {
    const loader = new URL('../helpers/load-service.mjs', import.meta.url).href;
    const code =
        'import {loadService} from ' +
        JSON.stringify(loader) +
        ';' +
        'const entries=' +
        JSON.stringify(f.entries) +
        ';const tokenPath=' +
        JSON.stringify(f.tokenPath) +
        ';' +
        'const paths={getStateDir:()=>' +
        JSON.stringify(f.dir) +
        ',getTokenPath:()=>tokenPath,getSocketPath:pid=>entries.find(e=>e.pid===pid).path,listSocketPaths:()=>entries};' +
        'loadService("src/shim.ts",{"./core/paths":paths,"./paths":paths});';
    const child = spawn(process.execPath, ['--input-type=module', '-e', code], {
        cwd: projectPath(),
        windowsHide: true,
    });
    return monitorShim(child, f);
}

/** 启动实际 Tabby HTTP 入口和 Rust 子进程，仅将窗口、端口和凭据隔离到测试目录。 */
async function startNativeShim(f: any) {
    const { createStreamableHttpServer } = loadService('src/core/streamable-http.ts', {
        './paths': { ...f.paths, getStateDir: () => f.dir },
    });
    const server = createStreamableHttpServer();
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const portFile = path.join(f.dir, 'http-port');
    fs.writeFileSync(portFile, String(server.address().port));
    f.cleanup.push(async () => {
        server.closeAllConnections();
        await new Promise<void>(resolve => server.close(resolve));
    });
    const binary = process.platform === 'win32' ? 'tabby-mcp-shim.exe' : 'tabby-mcp-shim';
    const executable = path.join(f.dir, 'bin', binary);
    fs.mkdirSync(path.dirname(executable));
    fs.copyFileSync(
        projectPath('dist', 'native', process.platform + '-' + process.arch, binary),
        executable,
    );
    fs.chmodSync(executable, 0o700);
    const child = spawn(executable, [], { windowsHide: true, env: { ...process.env, PATH: '' } });
    await once(child, 'spawn');
    return { ...monitorShim(child, f), server, portFile };
}

/** 从真实进程输出中逐行解码，任何非 JSON 日志都应导致测试失败。 */
function monitorShim(child: ChildProcessWithoutNullStreams, f: any) {
    const messages: any[] = [];
    const decoder = new StringDecoder('utf8');
    let buffer = '';
    child.stdout.on('data', chunk => {
        buffer += decoder.write(chunk);
        let index: number;
        while ((index = buffer.indexOf('\n')) >= 0) {
            const line = buffer.slice(0, index);
            buffer = buffer.slice(index + 1);
            if (line) messages.push(JSON.parse(line));
        }
    });
    child.stderr.resume();
    child.stdin.on('error', () => {});
    const send = (message: any) => child.stdin.write(JSON.stringify(message) + '\n');
    const response = (id: number | string | null) =>
        until(() => messages.find(message => message.id === id), 'stdio response ' + id);
    /** 每个 stdio 子进程独立握手，来源只由该次成功的初始化设置。 */
    const initialize = async (name = 'stdio test', id = 0) => {
        send({ jsonrpc: '2.0', id, method: 'initialize', params: { clientInfo: { name } } });
        assert.equal((await response(id)).result.serverInfo.name, 'tabby-mcp-jc');
    };
    f.cleanup.unshift(async () => {
        if (child.exitCode === null && child.signalCode === null) {
            child.kill();
            await new Promise(resolve => child.once('close', resolve));
        }
    });
    return { child, messages, send, response, initialize };
}

/** 新旧入口共享协议、取消和窗口路由断言。 */
function testShims(
    name: string,
    run: (
        t: TestContext,
        startShim: typeof startNativeShim | typeof startLegacyShim,
    ) => Promise<void>,
) {
    test(name, t => run(t, startLegacyShim));
    test('Rust ' + name, t => run(t, startNativeShim));
}

function errorOf(result: any) {
    return JSON.parse(result.content[0].text).error;
}

test('Rust 仅在同一连接认证成功后发送凭据，端口被占用时不会泄露 Token 或请求', async t => {
    const f = await fixture(t, [process.pid]);
    const shim = await startNativeShim(f);
    const observed: Array<{ method: string | undefined; auth: string | undefined }> = [];
    const other = http.createServer((req, res) => {
        observed.push({ method: req.method, auth: req.headers.authorization });
        res.writeHead(401, { 'x-tabby-mcp-proof': 'unrelated' }).end();
    });
    other.listen(0, '127.0.0.1');
    await once(other, 'listening');
    t.after(() => {
        other.closeAllConnections();
        other.close();
    });
    const address = other.address();
    assert.ok(address && typeof address === 'object');
    const original = fs.readFileSync(shim.portFile);
    fs.writeFileSync(shim.portFile, String(address.port));
    shim.send({
        jsonrpc: '2.0',
        method: 'initialize',
        params: { clientInfo: { name: 'private-name' } },
        id: 1,
    });
    assert.equal((await shim.response(1)).error.code, -32000);
    assert.deepEqual(observed, [{ method: 'HEAD', auth: undefined }]);
    fs.writeFileSync(shim.portFile, original);
    const probes = new Set<net.Socket>();
    shim.server.prependListener('request', (req: http.IncomingMessage) => {
        if (req.method === 'HEAD') probes.add(req.socket);
        else assert.ok(probes.delete(req.socket));
    });
    await shim.initialize('after-port-change', 2);
    shim.send({ jsonrpc: '2.0', id: 3, method: 'tools/list' });
    assert.ok((await shim.response(3)).result.tools.length);
});

test('Rust 在握手失效和 Token 轮换后要求重新初始化，不重放已发送的工具请求', async t => {
    const f = await fixture(t, [process.pid]);
    const shim = await startNativeShim(f);
    await shim.initialize();
    shim.server.clearSessions();
    shim.send({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'write_terminal', arguments: { tab_id: process.pid + ':tab-7' } },
    });
    assert.equal((await shim.response(1)).error.code, -32002);
    assert.deepEqual(f.traffic, []);
    await shim.initialize('renewed', 2);
    fs.writeFileSync(f.tokenPath, 'changed-test-token');
    shim.send({ jsonrpc: '2.0', id: 3, method: 'tools/list' });
    assert.equal((await shim.response(3)).error.code, -32002);
    await shim.initialize('after-rotation', 4);
    shim.send({ jsonrpc: '2.0', id: 5, method: 'tools/list' });
    assert.ok((await shim.response(5)).result.tools.length);
});

/** 保留真实管道、确认回调和 HTTP 服务，便于区分客户端取消与服务端撤销。 */
async function nativeConfirmation(t: TestContext) {
    const f = await fixture(t, [process.pid], { [process.pid]: 'confirm-save' });
    const shim = await startNativeShim(f);
    await shim.initialize();
    const pending = async (id: number | string) => {
        const index = f.saves.length;
        shim.send({
            jsonrpc: '2.0',
            id,
            method: 'tools/call',
            params: { name: 'save_skill', arguments: {} },
        });
        return until(() => f.saves[index], 'confirmation ' + id);
    };
    const cancel = (requestId: number | string) =>
        shim.send({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId } });
    return { f, shim, pending, cancel };
}

for (const reason of ['服务清理会话', '轮换 Token', '切换端口', '收到 404']) {
    test(`Rust ${reason}时逐一回复未取消的并发调用，允许重新握手且不重试`, async t => {
        const { f, shim, pending, cancel } = await nativeConfirmation(t);
        const cancelled = await pending(1);
        cancel(1);
        await until(() => cancelled.cancelled);
        const first = await pending('first');
        const second = await pending(2);
        const expected: (number | string)[] = ['first', 2];
        if (reason === '轮换 Token') {
            fs.writeFileSync(f.tokenPath, 'new-token');
        } else if (reason === '切换端口') {
            const port = fs.readFileSync(shim.portFile);
            fs.writeFileSync(shim.portFile, String(Number(port) === 18765 ? 18766 : 18765));
            shim.send({ jsonrpc: '2.0', id: 3, method: 'tools/list' });
            assert.equal((await shim.response(3)).error.code, -32002);
            fs.writeFileSync(shim.portFile, port);
        } else if (reason === '收到 404') {
            // 让普通请求先拿到 404，其余 HTTP 连接此时仍在等待管道确认。
            const expire = (req: http.IncomingMessage) => {
                if (req.method === 'POST' && req.headers['mcp-session-id']) {
                    req.headers['mcp-session-id'] = 'expired';
                    shim.server.off('request', expire);
                }
            };
            shim.server.prependListener('request', expire);
            expected.push(3);
            shim.send({ jsonrpc: '2.0', id: 3, method: 'tools/list' });
        } else {
            shim.server.clearSessions();
        }
        for (const id of expected) assert.equal((await shim.response(id)).error.code, -32002);
        await until(() => first.cancelled && second.cancelled, 'revoked confirmations');
        await shim.initialize('renewed', 4);
        for (const id of expected) assert.equal(shim.messages.filter(m => m.id === id).length, 1);
        assert.ok(!shim.messages.some(m => m.id === 1 || m.id === null));
        assert.equal(f.saves.length, 3);
    });
}

test('Rust 普通请求未返回时仍可取消确认并关闭 stdin', async t => {
    const { shim, pending, cancel } = await nativeConfirmation(t);
    const first = await pending(1);
    const second = await pending(2);
    let held = false;
    shim.server.prependListener(
        'request',
        (req: http.IncomingMessage, res: http.ServerResponse) => {
            if (req.method !== 'POST') return;
            // 保持 ping 未完成，取消和 EOF 都必须在 HTTP 超时前生效。
            res.end = (() => {
                held = true;
                return res;
            }) as typeof res.end;
        },
    );
    shim.send({ jsonrpc: '2.0', id: 3, method: 'ping' });
    await until(() => held);
    cancel(1);
    await until(() => first.cancelled, 'cancel during ping');
    assert.equal(second.cancelled, false);
    shim.child.stdin.end();
    await until(() => second.cancelled && shim.child.exitCode === 0, 'EOF during ping');
    assert.deepEqual(
        shim.messages.map(m => m.id),
        [0],
    );
});

test('Rust 客户端暂停读取大响应时仍能取消确认和退出', async t => {
    const { shim, pending, cancel } = await nativeConfirmation(t);
    const first = await pending(1);
    const second = await pending(2);
    const out = shim.child.stdout;
    out.pause();
    try {
        // 模拟窗口返回足以填满 stdout 管道的技能内容。
        shim.send({
            jsonrpc: '2.0',
            id: 3,
            method: 'tools/call',
            params: { name: 'read_skill', arguments: { text: 'x'.repeat(768 * 1024) } },
        });
        await until(() => out.readableLength >= out.readableHighWaterMark, 'stdout backpressure');
        cancel(1);
        await until(() => first.cancelled, 'cancel during stdout backpressure');
        assert.equal(second.cancelled, false);
        shim.child.stdin.end();
        await until(() => second.cancelled && shim.child.exitCode === 0, 'EOF with blocked stdout');
    } finally {
        out.resume();
    }
});

test('Rust 握手返回之前发生 Token 轮换，不能向客户端公布失效的握手结果', async t => {
    const f = await fixture(t, [process.pid]);
    const shim = await startNativeShim(f);
    // 服务已生成响应、尚未发给客户端时模拟轮换，避免依靠固定延时制造竞态。
    shim.server.prependListener(
        'request',
        (req: http.IncomingMessage, res: http.ServerResponse) => {
            if (req.method !== 'POST') return;
            const writeHead = res.writeHead.bind(res);
            res.writeHead = ((...args: any[]) => {
                fs.writeFileSync(f.tokenPath, 'new-token-during-initialize');
                return Reflect.apply(writeHead, res, args);
            }) as typeof res.writeHead;
        },
    );
    shim.send({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { clientInfo: { name: 'initial' } },
    });
    assert.equal((await shim.response(1)).error.code, -32002);
    await shim.initialize('renewed', 2);
});

test('Rust 等待确认时保留同会话并发探测，拒绝重复请求编号，退出时注销会话', async t => {
    const f = await fixture(t, [process.pid], { [process.pid]: 'confirm-save' });
    const shim = await startNativeShim(f);
    const methods: string[] = [];
    shim.server.on('request', (req: http.IncomingMessage) => methods.push(req.method!));
    await shim.initialize();
    const message = {
        jsonrpc: '2.0',
        id: 'pending',
        method: 'tools/call',
        params: { name: 'save_skill', arguments: {} },
    };
    shim.send(message);
    const save = await until(() => f.saves[0]);
    shim.send(message);
    assert.equal((await shim.response('pending')).error.code, -32600);
    shim.send({ jsonrpc: '2.0', id: 4, method: 'ping' });
    assert.deepEqual((await shim.response(4)).result, {});
    assert.equal(f.saves.length, 1);
    const exited = once(shim.child, 'close');
    shim.child.stdin.end();
    await exited;
    await until(() => save.cancelled);
    assert.ok(methods.includes('DELETE'));
});

test('共享技能工具无需 tab_id，优先在当前 HTTP 窗口执行', async t => {
    const f = await fixture(t, [process.pid + 10000, process.pid]);
    for (const name of ['list_skills', 'read_skill', 'save_skill']) {
        const result = await f.api.dispatchToolCall(
            name,
            { skill_name: '中文技能' },
            'HTTP caller',
        );
        assert.equal(result.isError, undefined);
        assert.equal(result.structuredContent.window, process.pid);
        assert.equal(result.structuredContent.tool, name);
        assert.deepEqual(result.structuredContent.args, { skill_name: '中文技能' });
        assert.equal(result.structuredContent.caller, 'HTTP caller');
    }
    assert.equal(f.traffic.filter(item => item.pid !== process.pid).length, 0);
});

test('同一窗口的两个并发调用方独立握手，返回后释放物理连接', async t => {
    const f = await fixture(t, [process.pid]);
    const names = ['caller one', 'caller two'];
    const responses = await Promise.all(
        names.map(caller => f.api.dispatchToolCall('read_skill', { skill_name: 'sample' }, caller)),
    );
    assert.deepEqual(
        responses.map(result => result.structuredContent.caller),
        names,
    );
    assert.deepEqual(
        f.traffic
            .filter(item => item.method === 'initialize')
            .map(item => item.params.clientInfo.name)
            .sort(),
        names,
    );
    await until(() => f.sockets.size === 0, 'released pipe connections');
});

test('共享路由认证探测失败后选择其它窗口，原终端标签路由保持不变', async t => {
    const first = process.pid,
        second = process.pid + 10000;
    const f = await fixture(t, [first, second], { [first]: 'reject-auth' });
    const shared = await f.api.routeSharedTool('list_skills', {}, 'fixture-client');
    assert.equal(shared.structuredContent.window, second);
    const listed = await f.api.dispatchToolCall('list_tabs', {}, 'fixture-client');
    assert.deepEqual(listed.structuredContent.tabs, [
        { id: second + ':tab-7', title: 'test', type: 'local', window: second },
    ]);
    assert.deepEqual(listed.structuredContent.permissions, { allow_auto_enter: true });
    for (const name of ['send_keys', 'list_files', 'close_tab']) {
        const routed = await f.api.dispatchToolCall(
            name,
            { tab_id: second + ':tab-7' },
            'fixture-client',
        );
        assert.equal(routed.structuredContent.window, second);
        assert.equal(routed.structuredContent.tool, name);
        assert.equal(routed.structuredContent.args.tab_id, 'tab-7');
    }
    const terminal = await f.api.dispatchToolCall(
        'read_terminal',
        { tab_id: second + ':tab-7', lines: 3 },
        'legacy caller',
    );
    assert.equal(terminal.structuredContent.tool, 'read_terminal');
    assert.deepEqual(terminal.structuredContent.args, { tab_id: 'tab-7', lines: 3 });
    assert.equal(terminal.structuredContent.caller, 'legacy caller');
    assert.equal(errorOf(await f.api.dispatchToolCall('read_terminal', {})), 'invalid_args');
    const reconnect = await f.api.dispatchToolCall(
        'connect_tab',
        { tab_id: listed.structuredContent.tabs[0].id },
        'fixture-client',
    );
    assert.equal(reconnect.structuredContent.window, second);
    assert.equal(reconnect.structuredContent.tab_id, second + ':tab-7');
    assert.deepEqual(
        f.traffic.filter(r => r.params?.name === 'connect_tab').at(-1)?.params.arguments,
        { tab_id: 'tab-7' },
    );
});

test('跨窗口配置去重并只在已打开的窗口调用 connect_tab，返回 ID 可继续路由三个读取工具', async t => {
    const second = process.pid + 10000;
    const f = await fixture(t, [process.pid, second], { [second]: 'opened' });
    const call = (name: string, args: object) => f.api.dispatchToolCall(name, args, 'client');
    const listed = await call('list_profiles', {});
    assert.deepEqual(listed.structuredContent.profiles, [
        { id: 'ssh:1', name: 'test', window: second, opened: true },
    ]);
    const opened = await call('connect_tab', { profile_id: 'ssh:1' });
    const tab_id = second + ':tab-7';
    assert.equal(opened.structuredContent.tab_id, tab_id);
    assert.deepEqual(JSON.parse(opened.content[0].text), opened.structuredContent);
    assert.deepEqual(
        f.traffic.filter(r => r.params?.name === 'connect_tab').map(r => r.pid),
        [second],
    );
    for (const name of ['search_terminal', 'await_output', 'read_terminal']) {
        const result = await call(name, { tab_id });
        assert.equal(result.structuredContent.window, second);
        assert.equal(result.structuredContent.args.tab_id, 'tab-7');
    }
    assert.equal(errorOf(await call('connect_tab', {})), 'invalid_args');
    assert.equal(errorOf(await call('connect_tab', { profile_id: 'absent' })), 'unknown_profile');
});

test('保存技能一旦发送后断开，不在另一窗口重试或重复确认', async t => {
    const first = process.pid,
        second = process.pid + 10000;
    const f = await fixture(t, [first, second], { [first]: 'disconnect-save' });
    const result = await f.api.routeSharedTool(
        'save_skill',
        { skill_name: 'once' },
        'fixture-client',
    );
    assert.equal(result.isError, true);
    assert.equal(errorOf(result), 'tabby_disconnected');
    assert.equal(
        f.traffic.filter(item => item.method === 'tools/call' && item.params.name === 'save_skill')
            .length,
        1,
    );
    assert.equal(f.traffic.filter(item => item.pid === second).length, 0);
});

test('保存等待确认时没有业务短超时，HTTP 取消转发实际请求 ID 并阻止确认写入', async t => {
    const f = await fixture(t, [process.pid], { [process.pid]: 'confirm-save' });
    const ac = new AbortController();
    let settled = false;
    const pending = f.api
        .routeSharedTool('save_skill', {}, 'HTTP cancel', ac.signal)
        .then(result => {
            settled = true;
            return result;
        });
    const save = await until(() => f.saves[0], 'pending confirmation');
    await new Promise(resolve => setTimeout(resolve, 5200));
    assert.equal(settled, false);
    ac.abort();
    const result = await pending;
    assert.equal(errorOf(result), 'client_cancelled');
    await until(() => save.cancelled, 'forwarded cancel');
    save.approve();
    assert.equal(fs.existsSync(path.join(f.dir, 'saved-skill.md')), false);
    assert.ok(
        f.traffic.some(
            item => item.method === 'notifications/cancelled' && item.params.requestId === save.id,
        ),
    );
});

test('共享路由在调用开始前已取消时不连接窗口', async t => {
    const f = await fixture(t, [process.pid]);
    const ac = new AbortController();
    ac.abort();
    assert.equal(
        errorOf(await f.api.routeSharedTool('save_skill', {}, undefined, ac.signal)),
        'client_cancelled',
    );
    assert.equal(f.traffic.length, 0);
});

testShims('stdio 握手前只响应探测；无效握手不授权，重复握手不能更改来源', async (t, startShim) => {
    const f = await fixture(t, [process.pid]);
    const shim = await startShim(f);
    const send = (method: string, id?: number, params?: unknown) =>
        shim.send({ jsonrpc: '2.0', method, id, params });
    const call = { name: 'list_skills' };
    send('notifications/initialized');
    send('notifications/cancelled', undefined, { requestId: 9 });
    send('tools/call', undefined, call);
    send('ping');
    send('ping', 1);
    assert.deepEqual((await shim.response(1)).result, {});
    assert.deepEqual(
        shim.messages.map(m => m.id),
        [1],
    );
    send('initialize', undefined, { clientInfo: { name: 'sample' } });
    assert.equal((await shim.response(null)).error.code, -32600);
    let id = 2;
    for (const name of [undefined, '', '  ', 3]) {
        send('initialize', id, { clientInfo: { name } });
        assert.equal((await shim.response(id++)).error.code, -32602);
    }
    for (const method of ['tools/list', 'tools/call', 'sample/unknown']) {
        send(method, id, call);
        assert.equal((await shim.response(id++)).error.code, -32002);
    }
    assert.deepEqual(f.traffic, []);
    await shim.initialize('fixture-client');
    send('initialize', id, { clientInfo: { name: 'other-client' } });
    assert.equal((await shim.response(id++)).error.code, -32600);
    send('sample/unknown', id);
    assert.equal((await shim.response(id++)).error.code, -32601);
    send('tools/list', id);
    assert.ok((await shim.response(id++)).result.tools.some(tool => tool.name === 'list_skills'));
    send('tools/call', id, call);
    assert.equal((await shim.response(id)).result.structuredContent.caller, 'fixture-client');
    assert.equal(f.traffic.filter(item => item.method === 'tools/call').length, 1);
});

testShims(
    '持久 stdio 在暂停时取消在途调用，恢复必须重新握手并可复用请求编号',
    async (t, startShim) => {
        const f = await fixture(t, [process.pid], { [process.pid]: 'confirm-save' });
        const shim = await startShim(f);
        const pause = loadService('src/core/pause-flag.ts', {
            './paths': { getStateDir: () => f.dir, listSocketPaths: () => f.entries },
        });
        const send = (method: string, id?: number, params?: unknown) =>
            shim.send({ jsonrpc: '2.0', method, id, params });
        await shim.initialize('before-pause');
        send('tools/call', 70, { name: 'save_skill', arguments: {} });
        const previous = await until(() => f.saves[0], 'first pending request');
        pause.setPaused(true);
        // 即便 stdio 客户端一直没有发下一条消息，在途调用也须由跨进程监听主动取消。
        await until(() => previous.cancelled, 'revocation without subsequent requests');
        previous.approve();
        assert.equal(fs.existsSync(path.join(f.dir, 'saved-skill.md')), false);
        send('notifications/initialized');
        send('initialize', 71, { clientInfo: { name: 'during-pause' } });
        assert.equal((await shim.response(71)).error.code, -32000);
        send('ping', 72);
        assert.equal((await shim.response(72)).error.code, -32000);
        pause.setPaused(false);
        send('tools/list', 73);
        assert.equal((await shim.response(73)).error.code, -32002);
        await shim.initialize('after-pause', 74);
        send('tools/call', 75, { name: 'list_skills', arguments: {} });
        assert.equal((await shim.response(75)).result.structuredContent.caller, 'after-pause');
        send('tools/call', 70, { name: 'save_skill', arguments: {} });
        const current = await until(() => f.saves[1], 'new request using the same ID');
        send('notifications/cancelled', undefined, { requestId: 70 });
        await until(() => current.cancelled, 'cancellation in the new session');
        assert.ok(!shim.messages.some(message => message.id === 70 || message.id === null));

        // 两次操作均在下次轮询前完成时，也不能仅根据最终的运行状态继续使用旧来源。
        pause.setPaused(true);
        pause.setPaused(false);
        send('tools/list', 76);
        assert.equal((await shim.response(76)).error.code, -32002);
        await shim.initialize('latest-client', 77);
    },
);

testShims(
    '转发原始客户端名称和版本，版本含产品名时与直接握手的来源完全一致',
    async (t, startShim) => {
        const f = await fixture(t, [process.pid]);
        const shim = await startShim(f);
        const clientInfo = { name: 'Lab console', version: '1.3-codex' };
        shim.send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { clientInfo } });
        assert.ok((await shim.response(1)).result);
        shim.send({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'list_skills' } });
        const caller = (await shim.response(2)).result.structuredContent.caller;
        assert.equal(caller, 'Lab console 1.3-codex');
        assert.equal(caller, callerLabel(clientInfo));
        assert.deepEqual(
            f.traffic.find(item => item.method === 'initialize').params.clientInfo,
            clientInfo,
        );
    },
);

testShims('stdio 实际子进程支持三个无标签技能工具，终端工具仍要求标签', async (t, startShim) => {
    const f = await fixture(t, [process.pid]);
    const shim = await startShim(f);
    await shim.initialize('stdio skill caller');
    let id = 2;
    for (const name of ['list_skills', 'read_skill', 'save_skill']) {
        shim.send({
            jsonrpc: '2.0',
            id,
            method: 'tools/call',
            params: { name, arguments: { skill_name: '中文技能' } },
        });
        const result = (await shim.response(id++)).result;
        assert.equal(result.isError, undefined);
        assert.equal(result.structuredContent.tool, name);
        assert.deepEqual(result.structuredContent.args, { skill_name: '中文技能' });
        assert.equal(result.structuredContent.caller, 'stdio skill caller');
    }
    shim.send({
        jsonrpc: '2.0',
        id,
        method: 'tools/call',
        params: { name: 'read_terminal', arguments: {} },
    });
    assert.equal(errorOf((await shim.response(id)).result), 'invalid_args');
});

testShims('stdio cancelled 通知关闭待确认保存，之后仍能响应其它请求', async (t, startShim) => {
    const f = await fixture(t, [process.pid], { [process.pid]: 'confirm-save' });
    const shim = await startShim(f);
    await shim.initialize();
    shim.send({
        jsonrpc: '2.0',
        id: 41,
        method: 'tools/call',
        params: { name: 'save_skill', arguments: {} },
    });
    const save = await until(() => f.saves[0], 'stdio confirmation');
    shim.send({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 41 } });
    await until(() => save.cancelled, 'stdio cancel forwarding');
    save.approve();
    assert.equal(fs.existsSync(path.join(f.dir, 'saved-skill.md')), false);
    assert.ok(
        f.traffic.some(
            item => item.method === 'notifications/cancelled' && item.params.requestId === save.id,
        ),
    );
    shim.send({ jsonrpc: '2.0', id: 42, method: 'ping' });
    assert.deepEqual((await shim.response(42)).result, {});
    assert.equal(
        shim.messages.some(message => message.id === 41),
        false,
    );
});

testShims('stdio stdin 结束会取消待确认保存且不落盘', async (t, startShim) => {
    const f = await fixture(t, [process.pid], { [process.pid]: 'confirm-save' });
    const shim = await startShim(f);
    await shim.initialize();
    shim.send({
        jsonrpc: '2.0',
        id: 51,
        method: 'tools/call',
        params: { name: 'save_skill', arguments: {} },
    });
    const save = await until(() => f.saves[0], 'stdio EOF confirmation');
    const closed = new Promise(resolve => shim.child.once('close', resolve));
    shim.child.stdin.end();
    await closed;
    await until(() => save.cancelled, 'EOF cancellation');
    assert.ok(
        f.traffic.some(
            item => item.method === 'notifications/cancelled' && item.params.requestId === save.id,
        ),
    );
    save.approve();
    assert.equal(fs.existsSync(path.join(f.dir, 'saved-skill.md')), false);
});

testShims('stdio 取消终端确认时转发实际管道请求编号，继续服务后续请求', async (t, startShim) => {
    const f = await fixture(t, [process.pid], { [process.pid]: 'confirm-terminal' });
    const shim = await startShim(f);
    await shim.initialize();
    shim.send({
        jsonrpc: '2.0',
        id: 'request-7',
        method: 'tools/call',
        params: { name: 'write_terminal', arguments: { tab_id: process.pid + ':tab-7' } },
    });
    const call = await until(() => f.saves[0], 'terminal confirmation');
    shim.send({
        jsonrpc: '2.0',
        method: 'notifications/cancelled',
        params: { requestId: 'request-7' },
    });
    await until(() => call.cancelled, 'terminal cancel forwarding');
    assert.ok(
        f.traffic.some(
            item => item.method === 'notifications/cancelled' && item.params.requestId === call.id,
        ),
    );
    shim.send({ jsonrpc: '2.0', id: 8, method: 'ping' });
    assert.deepEqual((await shim.response(8)).result, {});
    assert.ok(!shim.messages.some(message => message.id === 'request-7'));
});

test('旧配置只公开内置指南和权限快照，禁用时不访问用户技能存储或宿主终端', async () => {
    const { ToolsService } = loadService('src/services/tools.service.ts');
    const config = {
        allowReadTerminal: true,
        allowAutoEnter: true,
        waitForEnter: true,
        allowDownloadFile: true,
        allowUploadFile: true,
    };
    const registry = { list: () => [] };
    const tools = new ToolsService(
        registry,
        { store: { tabbyMcp: config } },
        { write() {} },
        {},
        {},
        { record() {} },
        {},
        {},
    );
    const { permissions } = await tools.call('list_tabs', {});
    assert.equal(permissions.allow_read_terminal, true);
    assert.equal(permissions.allow_auto_enter, false);
    assert.equal(permissions.allow_wait_enter, false);
    assert.equal(config.allowAutoEnter, true);
    assert.equal(config.waitForEnter, true);
    assert.equal(permissions.allow_download_file, true);
    assert.equal(permissions.allow_upload_file, true);
    assert.equal(Object.values(permissions).filter(v => v === false).length, 10);
    const guide = await tools.call('read_skill', { path: 'SKILL.md' });
    assert.equal(guide.builtin, true);
    assert.match(guide.content, /connect_tab/);
    assert.equal(guide.revision, undefined);
    const execution = await tools.call('read_skill', { path: 'SKILL.md', section: 'execution' });
    assert.equal(execution.builtin, true);
    assert.equal(execution.partial, true);
    assert.equal(execution.revision, undefined);
    assert.match(execution.content, /等哪一种结果/);
    assert.doesNotMatch(execution.content, /少读无关内容/);
    await assert.rejects(tools.call('read_skill', { path: 'SKILL.md', section: 'unknown' }), {
        code: 'section_not_found',
    });
    await assert.rejects(tools.call('read_skill', { path: 'SKILL.md', sections: 'execution' }), {
        code: 'invalid_args',
    });
    for (const [name, code] of Object.entries({
        list_skills: 'skill_read_disabled',
        read_skill: 'skill_read_disabled',
        save_skill: 'skill_save_disabled',
        list_profiles: 'profiles_disabled',
        connect_tab: 'connect_disabled',
        close_tab: 'close_disabled',
        list_files: 'list_files_disabled',
        write_terminal: 'write_disabled',
        send_keys: 'send_keys_disabled',
    })) {
        await assert.rejects(
            tools.call(name, { tab_id: 'tab-3', path: 'user.md', key: 'Ctrl+C' }),
            { code },
        );
    }
    for (const old of ['open_tab', 'read_selection', 'reconnect_tab']) {
        await assert.rejects(tools.call(old, {}), { code: 'unknown_tool' });
    }
    Object.assign(config, { allowReadSkills: true });
    tools.skills.read = async () => ({ content: '用户指南', revision: 'v1' });
    assert.equal((await tools.call('read_skill', { path: 'SKILL.md' })).content, '用户指南');
    tools.skills.discover = async () => {
        config.allowReadSkills = false;
        return ['private'];
    };
    await assert.rejects(tools.call('list_skills', {}), { code: 'skill_read_disabled' });
    config.allowReadSkills = true;
    tools.skills.read = async () => {
        config.allowReadSkills = false;
        return { content: '用户修改', revision: 'v2' };
    };
    await assert.rejects(tools.call('read_skill', { path: 'SKILL.md', limit: 1 }), {
        code: 'skill_read_disabled',
    });
});
