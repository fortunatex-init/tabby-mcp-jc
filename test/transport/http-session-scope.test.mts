import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { loadService } from '../helpers/load-service.mjs';
import { isolatedPauseState } from '../helpers/pause-state.mjs';
import type { createStreamableHttpServer as serverFactory } from '../../src/core/streamable-http.js';

/** 同一进程、相同凭据的两个监听器也必须各自持有会话。 */
test('会话只在签发端可用；正在处理的批量请求在注销后停止分派', { timeout: 8000 }, async t => {
    const token = 'isolated-test-token';
    const calls: string[] = [];
    const started = Promise.withResolvers<void>();
    const { createStreamableHttpServer } = loadService('src/core/streamable-http.ts', {
        fs: { watchFile() {}, unwatchFile() {} },
        './http-endpoint': { MCP_HTTP_PATH: '/mcp', readBearerToken: () => token },
        './pause-flag': isolatedPauseState(t),
        './pipe-client': {
            dispatchToolCall(_name, _args, caller, signal: AbortSignal) {
                calls.push(caller);
                started.resolve();
                return new Promise(resolve =>
                    signal.addEventListener('abort', () => resolve({}), { once: true }),
                );
            },
        },
    }) as { createStreamableHttpServer: typeof serverFactory };
    async function listen() {
        const server = createStreamableHttpServer();
        server.listen(0, '127.0.0.1');
        await once(server, 'listening');
        t.after(() => {
            server.closeAllConnections();
            server.close();
        });
        const address = server.address();
        assert.ok(address && typeof address === 'object');
        return 'http://127.0.0.1:' + address.port + '/mcp';
    }
    const [first, second] = await Promise.all([listen(), listen()]);
    const request = (url: string, body?: unknown, sid?: string) =>
        fetch(url, {
            method: body === undefined ? 'DELETE' : 'POST',
            headers: { Authorization: 'Bearer ' + token, ...(sid && { 'Mcp-Session-Id': sid }) },
            body: JSON.stringify(body),
        });
    const init = await request(first, {
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { clientInfo: { name: 'session-scope' } },
    });
    const sid = init.headers.get('Mcp-Session-Id');
    assert.ok(sid);
    await init.text();
    const lookup = { jsonrpc: '2.0', id: 2, method: 'tools/list' };
    assert.equal((await request(second, lookup, sid)).status, 404);
    assert.equal((await request(second, undefined, sid)).status, 404);
    // 同一 HTTP 入口服务不同年代的客户端，后一次握手不能改变前一会话的工具结构。
    const legacy = await request(first, {
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { clientInfo: { name: 'legacy' }, protocolVersion: '2024-11-05' },
    });
    const legacyId = legacy.headers.get('Mcp-Session-Id');
    assert.ok(legacyId);
    await legacy.text();
    for (const [id, modern] of [
        [legacyId, false],
        [sid, true],
    ] as const) {
        const response = await request(first, lookup, id);
        assert.equal(response.status, 200);
        const { result } = await response.json();
        assert.equal(result.tools.length, 16);
        for (const tool of result.tools) {
            assert.equal('outputSchema' in tool, modern);
            assert.equal('annotations' in tool, modern);
        }
    }

    const call = { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'list_tabs' } };
    const batch = request(first, [call, { ...call, id: 4 }], sid);
    await started.promise;
    assert.equal((await request(first, undefined, sid)).status, 200);
    assert.equal((await batch).status, 404);
    assert.deepEqual(calls, ['session-scope']);
});
