import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadService } from '../helpers/load-service.mjs';
import { isolatedPauseState } from '../helpers/pause-state.mjs';
import { onLines } from '../../src/core/stream-lines.ts';

/** 模拟管道连接，不连接真实终端；销毁时保留真实的取消和清理路径。 */
class MockSocket extends EventEmitter {
    destroyed = false;
    replies: any[] = [];
    write(text: string) {
        this.replies.push(JSON.parse(text));
    }
    //noinspection JSUnusedGlobalSymbols
    destroy() {
        this.destroyed = true;
        this.emit('close');
    }
    //noinspection JSUnusedGlobalSymbols
    send(value: unknown) {
        this.emit('data', Buffer.from(JSON.stringify(value) + '\n'));
    }
}

test('暂停撤销原管道及在途业务；跨窗快速恢复后，旧连接不得继续派发', { timeout: 8000 }, async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tabby-pipe-pause-'));
    const token = 'a'.repeat(64);
    const paths = {
        getStateDir: () => dir,
        getTokenPath: () => path.join(dir, 'token'),
        getSocketPath: () => path.join(dir, 'pipe'),
    };
    fs.writeFileSync(paths.getTokenPath(), token);
    const pause = isolatedPauseState(t, dir);
    const remote = isolatedPauseState(t, dir);
    const { McpServerService } = loadService('src/services/mcp-server.service.ts', {
        '../core/paths': paths,
        '../core/pause-flag': pause,
        net: {
            createServer() {
                const server: any = new EventEmitter();
                server.listen = () => server.emit('listening');
                server.close = done => done();
                return server;
            },
        },
    });
    const signals: AbortSignal[] = [];
    const tools = {
        async call(_name, _args, { signal }) {
            signals.push(signal);
            return new Promise(resolve =>
                signal.addEventListener('abort', () => resolve({}), { once: true }),
            );
        },
    };
    const server = new McpServerService(
        tools,
        { ensureRunning: async () => {}, stop: async () => {} },
        { initOnStartup() {} },
    );
    t.after(async () => {
        await server.stop();
        fs.rmSync(dir, { recursive: true, force: true });
    });
    await server.start();
    const connect = () => {
        const socket = new MockSocket();
        server.onConnection(socket);
        if (!socket.destroyed) {
            socket.send({ auth: token });
            socket.send({
                jsonrpc: '2.0',
                id: 1,
                method: 'initialize',
                params: { clientInfo: { name: 'Codex' } },
            });
        }
        return socket;
    };
    const call = { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'list_tabs' } };
    const local = connect();
    local.send(call);
    pause.setPaused(true);
    assert.equal(local.destroyed, true);
    assert.equal(signals[0].aborted, true);
    assert.equal(connect().destroyed, true);
    pause.setPaused(false);
    const stale = connect();
    remote.setPaused(true);
    remote.setPaused(false);
    stale.send(call);
    assert.equal(stale.destroyed, true);
    assert.equal(signals.length, 1);
    const fresh = connect();
    fresh.send(call);
    assert.equal(signals.length, 2);
    const disconnected = new Promise<void>(resolve => fresh.once('close', resolve));
    remote.setPaused(true);
    remote.setPaused(false);
    await disconnected;
    assert.equal(signals[1].aborted, true);
});

test('共享 Token 重置会撤销两个窗口的旧连接，并允许新 Token 重连', async () => {
    let token = 'old-token';
    const watchers: Array<() => void> = [];
    const fakeFs = {
        mkdirSync() {},
        existsSync: () => false,
        readFileSync: () => token,
        watchFile: (_p: string, _opts: unknown, callback: () => void) => watchers.push(callback),
        unwatchFile() {},
    };
    const { McpServerService } = loadService('src/services/mcp-server.service.ts', {
        fs: fakeFs,
        net: {
            createServer: () => {
                const server: any = new EventEmitter();
                server.listen = () => server.emit('listening');
                return server;
            },
        },
        '../core/paths': {
            getSocketPath: () => 'test-pipe',
            getTokenPath: () => 'test-token',
            getStateDir: () => 'test-state',
        },
    });
    // 使用达到启动长度要求的凭据，验证实际 start() 注册的跨窗口监听。
    token = 'a'.repeat(64);
    const oldToken = token;
    let inFlight: AbortSignal;
    const tools = {
        call: async (_name, _args, { signal }) => {
            inFlight = signal;
            return new Promise(resolve =>
                signal.addEventListener('abort', () => resolve({}), { once: true }),
            );
        },
    };
    const create = () =>
        new McpServerService(tools, { ensureRunning: async () => {} }, { initOnStartup() {} });
    const a = create();
    const b = create();
    await a.start();
    await b.start();
    const first = new MockSocket();
    const second = new MockSocket();
    a.onConnection(first);
    b.onConnection(second);
    first.send({ auth: oldToken });
    second.send({ auth: oldToken });
    first.send({
        jsonrpc: '2.0',
        id: 6,
        method: 'initialize',
        params: { clientInfo: { name: 'Codex' } },
    });
    first.send({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'list_tabs' } });
    assert.equal(inFlight.aborted, false);
    token = 'b'.repeat(64);
    a.applyRotatedToken(token);
    assert.equal(first.destroyed, true);
    assert.equal(inFlight.aborted, true);
    watchers.forEach(callback => callback());
    assert.equal(second.destroyed, true);
    for (const server of [a, b]) {
        const old = new MockSocket();
        server.onConnection(old);
        old.send({ auth: oldToken });
        assert.equal(old.destroyed, true);
        const fresh = new MockSocket();
        server.onConnection(fresh);
        fresh.send({ auth: token });
        fresh.send({ jsonrpc: '2.0', id: 1, method: 'ping' });
        await Promise.resolve();
        assert.deepEqual(fresh.replies[0].result, {});
        fresh.destroy();
    }
    // 即使另一个窗口的监听尚未触发，处理新消息前仍必须检查共享文件。
    const pending = new MockSocket();
    b.onConnection(pending);
    pending.send({ auth: token });
    token = 'c'.repeat(64);
    pending.send({ jsonrpc: '2.0', id: 2, method: 'ping' });
    assert.equal(pending.destroyed, true);
    assert.equal(pending.replies.length, 0);
});

test('UTF-8 任意字节边界分块仍保留中文、emoji 和多条 JSON 消息', () => {
    const text =
        JSON.stringify({ text: '中文路径/菜谱🥘' }) +
        '\n' +
        JSON.stringify({ text: '第二条' }) +
        '\n';
    const bytes = Buffer.from(text);
    for (let boundary = 1; boundary < bytes.length; boundary++) {
        const stream = new EventEmitter();
        const lines: string[] = [];
        onLines(
            stream as any,
            line => lines.push(line),
            () => assert.fail('unexpected overflow'),
        );
        stream.emit('data', bytes.subarray(0, boundary));
        stream.emit('data', bytes.subarray(boundary));
        assert.deepEqual(lines, text.trimEnd().split('\n'));
    }
});

test('绑定期间关闭窗口及重启被中止时，均不遗留管道或重新开放 HTTP', async () => {
    let listens = 0;
    let closes = 0;
    let restarts = 0;
    let resumes = 0;
    let release: () => void;
    const fakeFs = {
        mkdirSync() {},
        existsSync: () => false,
        readFileSync: () => 'a'.repeat(64),
        watchFile() {},
        unwatchFile() {},
        unlinkSync() {},
    };
    const { McpServerService } = loadService('src/services/mcp-server.service.ts', {
        fs: fakeFs,
        net: {
            createServer() {
                const server = Object.assign(new EventEmitter(), {
                    //noinspection JSUnusedGlobalSymbols
                    listen() {
                        listens++;
                        release = () => server.emit('listening');
                    },
                    close(done) {
                        closes++;
                        done();
                    },
                });
                return server;
            },
        },
        '../core/paths': {
            getSocketPath: () => 'test-pipe',
            getTokenPath: () => 'test-token',
            getStateDir: () => 'test-state',
        },
    });
    const http = {
        ensureRunning: async () => {},
        stop: async () => {},
        restartServing: async () => {
            restarts++;
        },
    };
    const control = {
        initOnStartup() {},
        paused: true,
        resume() {
            resumes++;
        },
    };
    const server = new McpServerService({}, http, control);
    const first = server.start();
    const second = server.start();
    await Promise.resolve();
    assert.equal(listens, 1);
    assert.equal(server.status, 'starting');
    const stop = server.stop();
    release();
    await Promise.all([first, second, stop]);
    assert.equal(server.status, 'stopped');
    assert.equal(closes, 1);
    const restart = server.restart();
    await Promise.all([restart, server.stop()]);
    assert.equal(listens, 1);
    assert.equal(restarts, 0);
    assert.equal(resumes, 0);
});

/** 用同一个窗口服务接入多个已认证的管道，不连接真实终端。 */
function localServer(call: (...args: any[]) => Promise<unknown>) {
    const token = 'a'.repeat(64);
    class ToolError extends Error {
        code = 'local_tool_error';
    }
    const { McpServerService } = loadService('src/services/mcp-server.service.ts', {
        fs: { readFileSync: () => token },
        '../core/paths': { getSocketPath: () => 'test-pipe', getTokenPath: () => 'test-token' },
        './tools.service': { ToolError },
    });
    const server = new McpServerService({ call }, {}, { initOnStartup() {} });
    function open(extra = {}) {
        const socket = new MockSocket();
        server.onConnection(socket);
        socket.send({ auth: token, ...extra });
        function request(id: number | string | undefined, method: string, params = {}) {
            socket.send({ jsonrpc: '2.0', id, method, params });
        }
        return { socket, request };
    }
    const flush = () => new Promise<void>(resolve => setImmediate(resolve));
    return { open, flush, ToolError };
}

test('管道握手前拒绝工具请求，转发元数据不能替代握手，之后的工具参数不能覆盖来源', async () => {
    const calls: string[] = [];
    const f = localServer(async (_name, _args, ctx) => {
        calls.push(ctx.caller);
        return { caller: ctx.caller };
    });
    const { socket, request } = f.open({ multiplex: true });
    request(1, 'tools/call', { name: 'list_tabs', caller: 'unbound' });
    request(2, 'tools/list');
    request(3, 'initialize', { clientInfo: { name: '   ' } });
    request(4, 'ping');
    request(undefined, 'ping');
    await f.flush();
    assert.deepEqual(
        socket.replies.map(r => r.error?.code ?? 'ok'),
        [-32002, -32002, -32602, 'ok'],
    );
    assert.deepEqual(calls, []);
    request(5, 'initialize', { clientInfo: { name: 'Codex' } });
    request(6, 'initialize', { clientInfo: { name: 'Claude' } });
    request(7, 'tools/call', { name: 'list_tabs', caller: 'Claude' });
    await f.flush();
    assert.equal(socket.replies.find(r => r.id === 6).error.code, -32600);
    assert.deepEqual(socket.replies.find(r => r.id === 7).result.structuredContent, {
        caller: 'Codex',
    });
    assert.deepEqual(calls, ['Codex']);
    socket.destroy();
});

test('两条握手连接可复用相同编号，各自的取消和断开只撤销本来源调用', async () => {
    const calls = new Map<string, AbortSignal>();
    const f = localServer(async (_name, _args, { caller, signal }) => {
        calls.set(caller, signal);
        return new Promise(resolve =>
            signal.addEventListener('abort', () => resolve({}), { once: true }),
        );
    });
    const a = f.open(),
        b = f.open();
    for (const [peer, caller] of [
        [a, 'Codex'],
        [b, 'Claude'],
    ] as const) {
        peer.request(1, 'initialize', { clientInfo: { name: caller } });
        peer.request(2, 'tools/call', { name: 'list_tabs' });
    }
    a.request(undefined, 'notifications/cancelled', { requestId: 2, caller: 'Claude' });
    assert.equal(calls.get('Codex').aborted, true);
    assert.equal(calls.get('Claude').aborted, false);
    b.socket.destroy();
    assert.equal(calls.get('Claude').aborted, true);
    await f.flush();
    assert.deepEqual(
        a.socket.replies.map(r => r.id),
        [1],
    );
    a.socket.destroy();
});

test('本窗口执行工具仍返回 ToolError 代码和 MCP 工具错误结构', async () => {
    const f = localServer(async () => {
        throw new f.ToolError('recorded error');
    });
    const { socket, request } = f.open();
    request(1, 'initialize', { clientInfo: { name: 'fixture' } });
    request(2, 'tools/call', { name: 'list_tabs' });
    await f.flush();
    const result = socket.replies.find(r => r.id === 2).result;
    assert.equal(result.isError, true);
    assert.deepEqual(JSON.parse(result.content[0].text), {
        error: 'local_tool_error',
        message: 'recorded error',
    });
    socket.destroy();
});
