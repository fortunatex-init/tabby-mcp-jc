import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadService } from '../helpers/load-service.mjs';
import { isolatedPauseState } from '../helpers/pause-state.mjs';

/** 两个已初始化的客户端可以各自使用相同的请求 ID，取消不得传给另一个会话。 */
test('独立 HTTP 通知取消本会话的在途请求，删除会话会取消剩余调用', { timeout: 8000 }, async t => {
    const started = new Map<string, (signal: AbortSignal) => void>();
    const { createStreamableHttpServer } = loadService('src/core/streamable-http.ts', {
        fs: { watchFile() {}, unwatchFile() {} },
        './http-endpoint': { MCP_HTTP_PATH: '/mcp', readBearerToken: () => 'test-token' },
        './pause-flag': isolatedPauseState(t),
        './pipe-client': {
            dispatchToolCall(_name, _args, caller, signal) {
                started.get(caller)(signal);
                return new Promise(resolve =>
                    signal.addEventListener('abort', () => resolve({}), { once: true }),
                );
            },
        },
    });
    const server = createStreamableHttpServer();
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => {
        server.closeAllConnections();
        server.close();
    });
    const url = 'http://127.0.0.1:' + server.address().port + '/mcp';
    const headers = (sid?: string) => ({
        Authorization: 'Bearer test-token',
        ...(sid ? { 'Mcp-Session-Id': sid } : {}),
    });
    const post = (body, sid?: string) =>
        fetch(url, {
            method: 'POST',
            headers: headers(sid),
            body: JSON.stringify({ jsonrpc: '2.0', ...body }),
        });
    async function start(caller: string) {
        const init = await post({
            method: 'initialize',
            id: 1,
            params: { clientInfo: { name: caller } },
        });
        const sid = init.headers.get('mcp-session-id');
        assert.ok(sid);
        await init.text();
        const signal = new Promise<AbortSignal>(resolve => started.set(caller, resolve));
        const response = post(
            { method: 'tools/call', id: 'same', params: { name: 'await_enter' } },
            sid,
        );
        return { sid, signal: await signal, response };
    }
    const a = await start('client-a');
    const b = await start('client-b');
    const cancel = { method: 'notifications/cancelled', params: { requestId: 'same' } };
    assert.equal((await post(cancel)).status, 400);
    assert.equal((await post(cancel, 'unissued-test-session')).status, 404);
    assert.equal(a.signal.aborted, false);
    assert.equal(b.signal.aborted, false);
    assert.equal((await post(cancel, b.sid)).status, 202);
    assert.equal((await b.response).status, 202);
    assert.equal(b.signal.aborted, true);
    assert.equal(a.signal.aborted, false);
    assert.equal((await fetch(url, { method: 'DELETE', headers: headers(a.sid) })).status, 200);
    assert.equal((await a.response).status, 202);
    assert.equal(a.signal.aborted, true);
});
