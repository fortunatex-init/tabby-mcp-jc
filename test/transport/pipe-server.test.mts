import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { loadService } from '../helpers/load-service.mjs';
import { onLines } from '../../src/core/stream-lines.ts';

/** 模拟管道连接，不连接真实终端；销毁时保留真实的取消和清理路径。 */
class Socket extends EventEmitter {
    destroyed = false;
    replies: any[] = [];
    write(text: string) {
        this.replies.push(JSON.parse(text));
    }
    destroy() {
        this.destroyed = true;
        this.emit('close');
    }
    send(value: unknown) {
        this.emit('data', Buffer.from(JSON.stringify(value) + '\n'));
    }
}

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
    const tools = { definitions: [], call: async () => ({ ok: true }) };
    const create = () =>
        new McpServerService(tools, {}, { ensureRunning: async () => {} }, { initOnStartup() {} });
    const a = create();
    const b = create();
    await a.start();
    await b.start();
    const first = new Socket();
    const second = new Socket();
    a.onConnection(first);
    b.onConnection(second);
    first.send({ auth: oldToken });
    second.send({ auth: oldToken });
    const inFlight = new AbortController();
    a.trackCall(first, 7, inFlight);
    token = 'b'.repeat(64);
    a.applyRotatedToken(token);
    assert.equal(first.destroyed, true);
    assert.equal(inFlight.signal.aborted, true);
    watchers.forEach(callback => callback());
    assert.equal(second.destroyed, true);
    for (const server of [a, b]) {
        const old = new Socket();
        server.onConnection(old);
        old.send({ auth: oldToken });
        assert.equal(old.destroyed, true);
        const fresh = new Socket();
        server.onConnection(fresh);
        fresh.send({ auth: token });
        fresh.send({ jsonrpc: '2.0', id: 1, method: 'ping' });
        assert.deepEqual(fresh.replies[0].result, {});
        fresh.destroy();
    }
    // 即使另一个窗口的监听尚未触发，处理新消息前仍必须检查共享文件。
    const pending = new Socket();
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
