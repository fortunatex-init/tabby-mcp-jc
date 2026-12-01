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

/** 真实管道服务模拟窗口协议，认证、ping、取消和确认写入均保留实际消息边界。 */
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
            process.platform === 'win32'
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
                    if (message.method === 'ping') {
                        reply(message.id, {});
                        continue;
                    }
                    if (message.method === 'notifications/cancelled') {
                        const save = saves.find(
                            item => item.pid === entry.pid && item.id === message.params.requestId,
                        );
                        if (save) save.cancelled = true;
                        continue;
                    }
                    if (message.method !== 'tools/call') continue;
                    if (
                        message.params.name === 'save_skill' &&
                        behavior[entry.pid] === 'disconnect-save'
                    ) {
                        socket.destroy();
                        continue;
                    }
                    if (
                        message.params.name === 'save_skill' &&
                        behavior[entry.pid] === 'confirm-save'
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
                                  caller: message.params.caller,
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
    return { dir, tokenPath, entries, traffic, saves, api };
}

/** 启动实际 shim 源码，只有窗口发现路径替换成专用测试管道。 */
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
        'const paths={getTokenPath:()=>tokenPath,getSocketPath:pid=>entries.find(e=>e.pid===pid).path,listSocketPaths:()=>entries};' +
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
    const response = (id: number) =>
        until(() => messages.find(message => message.id === id), 'stdio response ' + id);
    t.after(async () => {
        if (child.exitCode === null) {
            child.kill();
            await new Promise(resolve => child.once('close', resolve));
        }
    });
    return { child, messages, send, response };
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

test('共享路由认证探测失败后选择其它窗口，原终端标签路由保持不变', async t => {
    const first = process.pid,
        second = process.pid + 10000;
    const f = await fixture(t, [first, second], { [first]: 'reject-auth' });
    const shared = await f.api.routeSharedTool('list_skills', {});
    assert.equal(shared.structuredContent.window, second);
    const terminal = await f.api.dispatchToolCall(
        'read_terminal',
        { tab_id: second + ':tab-7', lines: 3 },
        'legacy caller',
    );
    assert.equal(terminal.structuredContent.tool, 'read_terminal');
    assert.deepEqual(terminal.structuredContent.args, { tab_id: 'tab-7', lines: 3 });
    assert.equal(terminal.structuredContent.caller, 'legacy caller');
    assert.equal(errorOf(await f.api.dispatchToolCall('read_terminal', {})), 'invalid_args');
});

test('保存技能一旦发送后断开，不在另一窗口重试或重复确认', async t => {
    const first = process.pid,
        second = process.pid + 10000;
    const f = await fixture(t, [first, second], { [first]: 'disconnect-save' });
    const result = await f.api.routeSharedTool('save_skill', { skill_name: 'once' });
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

test('stdio 实际子进程支持三个无标签技能工具，终端工具仍要求标签', async t => {
    const f = await fixture(t, [process.pid]);
    const shim = startShim(t, f);
    shim.send({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { clientInfo: { name: 'stdio skill caller' } },
    });
    assert.equal((await shim.response(1)).result.serverInfo.name, 'tabby-mcp-jc');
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
