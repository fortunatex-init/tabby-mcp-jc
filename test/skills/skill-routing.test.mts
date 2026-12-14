import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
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
                            ? { tabs: [{ id: 'tab-7', title: 'test', type: 'local' }] }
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
    return { dir, tokenPath, entries, traffic, saves, api, sockets };
}

/** 启动实际 shim 源码，用专用管道和临时状态目录隔离凭据、暂停标记及其监听。 */
function startShim(t: any, f: any) {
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
    t.after(async () => {
        if (child.exitCode === null) {
            child.kill();
            await new Promise(resolve => child.once('close', resolve));
        }
    });
    return { child, messages, send, response, initialize };
}

function errorOf(result: any) {
    return JSON.parse(result.content[0].text).error;
}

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
    assert.equal('auto_enter_allowed' in listed.structuredContent, false);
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
        'reconnect_tab',
        { tab_id: listed.structuredContent.tabs[0].id },
        'fixture-client',
    );
    assert.equal(reconnect.structuredContent.window, second);
    assert.equal(reconnect.structuredContent.tool, 'reconnect_tab');
    assert.deepEqual(reconnect.structuredContent.args, { tab_id: 'tab-7' });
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

test('stdio 握手前只响应探测；无效握手不授权，重复握手不能更改来源', async t => {
    const f = await fixture(t, [process.pid]);
    const shim = startShim(t, f);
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

test('持久 stdio 在暂停时取消在途调用，恢复必须重新握手并可复用请求编号', async t => {
    const f = await fixture(t, [process.pid], { [process.pid]: 'confirm-save' });
    const shim = startShim(t, f);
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
});

test('转发原始客户端名称和版本，版本含产品名时与直接握手的来源完全一致', async t => {
    const f = await fixture(t, [process.pid]);
    const shim = startShim(t, f);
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
});

test('stdio 实际子进程支持三个无标签技能工具，终端工具仍要求标签', async t => {
    const f = await fixture(t, [process.pid]);
    const shim = startShim(t, f);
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

test('stdio cancelled 通知关闭待确认保存，之后仍能响应其它请求', async t => {
    const f = await fixture(t, [process.pid], { [process.pid]: 'confirm-save' });
    const shim = startShim(t, f);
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

test('stdio stdin 结束会取消待确认保存且不落盘', async t => {
    const f = await fixture(t, [process.pid], { [process.pid]: 'confirm-save' });
    const shim = startShim(t, f);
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

test('stdio 取消终端确认时转发实际管道请求编号，继续服务后续请求', async t => {
    const f = await fixture(t, [process.pid], { [process.pid]: 'confirm-terminal' });
    const shim = startShim(t, f);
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
