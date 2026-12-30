import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assertToolResult } from '../helpers/tool-result.mts';
import { loadService } from '../helpers/load-service.mjs';

/** 注册表和分派器共享同一宿主类型及 ToolError 实例，模拟编译后插件的模块身份。 */
class Terminal {
    session = { open: true };
    frontendIsReady = true;
    constructor(publicProfile: { id: string }) {
        this.profile = publicProfile;
    }
    profile: { id: string };
}
const errorModule = loadService('src/core/tool-error.ts');
const mocks = {
    'tabby-terminal': { BaseTerminalTabComponent: Terminal },
    '../core/tool-error': errorModule,
    './tool-error': errorModule,
};
const { TabRegistryService } = loadService('src/services/tab-registry.service.ts', mocks);
const { ToolsService } = loadService('src/services/tools.service.ts', mocks);

/** 使用同名配置检查 ID 路由，凭据只存在于宿主传给原生打开方法的对象中。 */
function fixture() {
    const ssh = {
        id: 'a',
        name: 'test',
        type: 'ssh',
        group: 'group',
        options: { password: 'secret' },
    };
    const local = { id: 'b', name: 'test', type: 'local' };
    const app = { tabs: [new Terminal(local)] };
    const calls: unknown[] = [];
    const audits: any[] = [];
    const host = {
        getProfiles: async () => [
            ssh,
            local,
            { ...ssh, isTemplate: true, id: 'template' },
            { ...ssh, id: 'other', type: 'settings' },
        ],
        resolveProfileGroupName: (id: string) => (id === 'group' ? '测试环境' : ''),
        async openNewTabForProfile(profile: any) {
            calls.push(profile);
            const tab = new Terminal(profile);
            tab.frontendIsReady = false;
            tab.session.open = false;
            app.tabs.push(tab);
            return tab;
        },
    };
    const registry = new TabRegistryService(app, host, { run: (f: () => void) => f() });
    const control = { paused: false, record() {} };
    const settings = { allowListProfiles: true, allowConnectTab: true, allowCloseTab: true };
    const tools = new ToolsService(
        registry,
        { store: { tabbyMcp: settings } },
        { write: (e: any) => audits.push(e) },
        { run: (work: () => void) => work() },
        {},
        control,
    );
    const open = (args: object = {}, signal?: AbortSignal) =>
        tools.call('connect_tab', { profile_id: ssh.id, ...args }, { caller: 'Claude', signal });
    return { open, tools, settings, registry, app, host, calls, audits, control, ssh };
}

test('标签摘要包含分组、连接和输入状态，不暴露连接选项或输入文本', async () => {
    const f = fixture();
    const opened = await f.open();
    f.registry.recordInput(f.app.tabs[1], Buffer.from('private'), 'user');
    const list = await f.tools.call('list_tabs', {});
    assertToolResult('list_tabs', list);
    const tab = list.tabs.find((item: any) => item.id === opened.tab_id);
    assert.equal(tab.profile_id, 'a');
    assert.equal(tab.group, '测试环境');
    assert.equal(tab.connected, false);
    assert.equal(tab.pending_input, true);
    assert.equal(tab.ai_activity, null);
    assert.doesNotMatch(JSON.stringify(list), /secret|private/);
});

test('新标签等待就绪、复用时区分正在连接和需要重连的会话，不重复启动连接', async () => {
    const f = fixture();
    const opts = { wait_until_connected: true, reconnect_if_disconnected: true, timeout: 1 };
    const first = f.open(opts);
    await new Promise(resolve => setImmediate(resolve));
    const tab = f.app.tabs[1];
    tab.frontendIsReady = true;
    tab.session.open = true;
    const opened = await first;
    assert.equal(opened.status, 'connected');
    let runs = 0;
    const gate = Promise.withResolvers<void>();
    Object.assign(tab, {
        frontend: {},
        reconnectOffered: false,
        async reconnect() {
            runs++;
            await gate.promise;
            tab.session.open = true;
        },
    });
    tab.session.open = false;
    assert.equal((await f.open({ ...opts, timeout: 0.01 })).status, 'timed_out');
    assert.equal(runs, 0);
    Object.assign(tab, { reconnectOffered: true });
    const waiting = f.open(opts);
    const other = f.open(opts);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(runs, 1);
    gate.resolve();
    for (const result of await Promise.all([waiting, other])) {
        assert.equal(result.tab_id, opened.tab_id);
        assert.equal(result.connected, true);
    }
    assert.equal(f.calls.length, 1);
});

test('连接参数先校验，超时保留标签，认证提示不返回内容，取消不重试', async () => {
    const f = fixture();
    for (const args of [
        { timeout: 0 },
        { wait_until_connected: 1 },
        { reconnect_if_disconnected: 'yes' },
    ])
        await assert.rejects(f.open(args), { code: 'invalid_args' });
    assert.equal(f.calls.length, 0);
    const result = await f.open({ wait_until_connected: true, timeout: 0.01 });
    assert.equal(result.timed_out, true);
    const tab = f.registry.get(result.tab_id);
    tab.activeKIPrompt = 'secret';
    const auth = await f.open({ wait_until_connected: true });
    assert.equal(auth.status, 'auth_required');
    assert.ok(!JSON.stringify(auth).includes('secret'));
    tab.activeKIPrompt = null;
    const abort = new AbortController();
    const next = f.open({ wait_until_connected: true }, abort.signal);
    await new Promise(resolve => setImmediate(resolve));
    abort.abort();
    await assert.rejects(next, { code: 'client_cancelled' });
    assert.equal(f.calls.length, 1);
});

test('只列出可打开的配置元数据，重名按 ID 区分，复用和强制新开分别返回实际状态', async () => {
    const f = fixture();
    const listed = await f.tools.call('list_profiles', {});
    assertToolResult('list_profiles', listed);
    assert.deepEqual(listed.profiles, [
        { id: 'a', name: 'test', group: '测试环境', type: 'ssh', opened: false, connected: false },
        { id: 'b', name: 'test', group: '', type: 'local', opened: true, connected: true },
    ]);
    const result = await f.open({ options: { command: 'ignored' } });
    assertToolResult('connect_tab', result);
    assert.equal(f.calls[0], f.ssh);
    assert.deepEqual(result, { tab_id: 'tab-2', reused: false, ready: false, connected: false });
    assert.equal(f.registry.get(result.tab_id), f.app.tabs[1]);
    assert.deepEqual(await f.open(), { ...result, reused: true });
    const another = await f.open({ reuse_existing: false });
    assert.notEqual(another.tab_id, result.tab_id);
    f.app.tabs.at(-1)!.session.open = true;
    assert.equal((await f.open()).tab_id, another.tab_id);
    assert.equal(f.calls.length, 2);
    assert.equal(f.audits.at(-1).caller, 'Claude');
    assert.ok(!JSON.stringify(f.audits).includes('secret'));
});

test('不存在的配置、模板、错误参数和已取消请求不会打开新标签', async () => {
    const f = fixture();
    for (const profile_id of ['other', 'absent', 'template']) {
        await assert.rejects(f.open({ profile_id }), { code: 'unknown_profile' });
    }
    await assert.rejects(f.open({ reuse_existing: 1 }), { code: 'invalid_args' });
    await assert.rejects(f.open({ profile_id: '  ' }), { code: 'invalid_args' });
    const abort = new AbortController();
    const waiting = f.open({}, abort.signal);
    abort.abort();
    await assert.rejects(waiting, { code: 'client_cancelled' });
    const paused = f.open();
    f.control.paused = true;
    await assert.rejects(paused, { code: 'paused' });
    assert.equal(f.calls.length, 0);
});

test('原生异常不泄露宿主参数，失败后可继续打开，并发请求合并为一次原生调用', async () => {
    const f = fixture();
    const create = f.host.openNewTabForProfile;
    f.host.openNewTabForProfile = async () => {
        throw new Error('secret');
    };
    await assert.rejects(f.open(), { code: 'profile_error', message: /^(?!.*secret)/ });
    const gate = Promise.withResolvers<void>();
    f.host.openNewTabForProfile = async profile => {
        await gate.promise;
        return create(profile);
    };
    const first = f.open();
    const second = f.open();
    gate.resolve();
    const results = await Promise.all([first, second]);
    assert.deepEqual(
        results.map(r => r.reused),
        [false, true],
    );
    assert.equal(results[0].tab_id, results[1].tab_id);
    assert.equal(f.calls.length, 1);
});

test('复用已有用户标签不改变来源，关闭新建分屏只销毁指定终端', async () => {
    const f = fixture();
    const existing = await f.open({ profile_id: 'b' });
    const opened = await f.open();
    const reused = await f.open();
    assert.equal(existing.reused, true);
    assert.equal(reused.reused, true);
    assert.equal(opened.tab_id, reused.tab_id);
    const list = await f.tools.call('list_tabs', {});
    assert.deepEqual(
        list.tabs.map(t => t.created_by_mcp),
        [false, true],
    );
    const close = (tab_id: string) =>
        f.tools.call('close_tab', { tab_id, explanation: '清理临时连接' });
    await assert.rejects(close(existing.tab_id), { code: 'not_mcp_tab' });
    const target = f.app.tabs[1];
    const events: string[] = [];
    Object.assign(target, {
        parent: { destroy: () => events.push('parent') },
        canClose: async () => {
            events.push('host');
            return true;
        },
        destroy: () => {
            events.push('child');
            f.registry.unregister(target);
        },
    });
    f.tools.confirm = async (_title, _type, _text, _reason, details) => {
        events.push(details.action);
        return { confirmed: true };
    };
    assert.deepEqual(assertToolResult('close_tab', await close(opened.tab_id)), {
        ok: true,
        closed: true,
    });
    assert.deepEqual(events, ['close_tab', 'host', 'child']);
    assert.equal(f.registry.get(existing.tab_id), f.app.tabs[0]);
    assert.equal(f.audits.at(-1).tool, 'close_tab');
    await assert.rejects(close(opened.tab_id), { code: 'unknown_tab' });
});

test('关闭时保护固定、忙碌、输入中的终端，原生确认返回后再次检查', async () => {
    const f = fixture();
    const { tab_id } = await f.open();
    const tab = f.app.tabs[1];
    const close = () => f.tools.call('close_tab', { tab_id, explanation: '临时会话结束' });
    let destroyed = false;
    Object.assign(tab, {
        frontendIsReady: true,
        session: { open: true },
        pinned: true,
        destroy: () => {
            destroyed = true;
        },
    });
    await assert.rejects(close(), { code: 'tab_pinned' });
    Object.assign(tab, { pinned: false });
    f.registry.recordShellMarker(tab, 133, 'C');
    await assert.rejects(close(), { code: 'tab_busy' });
    f.registry.recordShellMarker(tab, 133, 'D;0');
    f.tools.confirm = async () => ({ confirmed: false });
    await assert.rejects(close(), { code: 'user_declined' });
    f.tools.confirm = async () => ({ confirmed: true });
    Object.assign(tab, { canClose: async () => false });
    await assert.rejects(close(), { code: 'user_declined' });
    Object.assign(tab, {
        canClose: async () => {
            f.registry.recordInput(tab, Buffer.from('abc'), 'user');
            return true;
        },
    });
    await assert.rejects(close(), { code: 'pending_input' });
    await assert.rejects(close(), { code: 'pending_input' });
    assert.equal(destroyed, false);
});

test('全屏程序和并发传输期间保留临时终端，确认期间切换分屏则中止关闭', async () => {
    const f = fixture();
    const { tab_id } = await f.open();
    const tab = f.app.tabs[1];
    const active = { type: 'alternate', getLine: () => undefined };
    Object.assign(tab, {
        frontendIsReady: true,
        session: { open: true },
        frontend: { xterm: { buffer: { active } } },
    });
    const close = () => f.tools.call('close_tab', { tab_id, explanation: '清理临时终端' });
    await assert.rejects(close(), { code: 'tab_busy' });
    active.type = 'normal';
    f.tools.tabActivity = {
        begin: () => () => {},
        current: () => ({ concurrent: [{ operation: 'write' }] }),
    };
    await assert.rejects(close(), { code: 'tab_busy' });
    f.tools.tabActivity = undefined;
    f.tools.confirm = async () => {
        Object.assign(tab, { parent: {} });
        return { confirmed: true };
    };
    await assert.rejects(close(), { code: 'session_changed' });
    assert.equal(f.registry.get(tab_id), tab);
});

test('配置查看与连接独立授权，目标二选一，审批期间撤销关闭会保留终端', async () => {
    const f = fixture();
    f.settings.allowListProfiles = false;
    await assert.rejects(f.tools.call('list_profiles', {}), { code: 'profiles_disabled' });
    for (const args of [
        {},
        { tab_id: 'tab-1', profile_id: 'a' },
        { tab_id: '' },
        { tab_id: null, profile_id: 'a' },
    ]) {
        await assert.rejects(f.tools.call('connect_tab', args), { code: 'invalid_args' });
    }
    assert.equal(f.calls.length, 0);
    const { tab_id } = await f.open();
    f.settings.allowConnectTab = false;
    await assert.rejects(f.tools.call('connect_tab', { tab_id }), { code: 'connect_disabled' });
    await assert.rejects(f.open(), { code: 'connect_disabled' });
    f.tools.confirm = async () => {
        f.settings.allowCloseTab = false;
        return { confirmed: true };
    };
    await assert.rejects(f.tools.call('close_tab', { tab_id, explanation: '清理' }), {
        code: 'close_disabled',
    });
    assert.equal(f.registry.get(tab_id), f.app.tabs[1]);
});

test('连接前撤权不建立新会话，按标签重连超时和认证都保留原 ID', async () => {
    const f = fixture();
    const first = f.open();
    f.settings.allowConnectTab = false;
    await assert.rejects(first, { code: 'connect_disabled' });
    assert.equal(f.calls.length, 0);
    f.settings.allowConnectTab = true;
    const { tab_id } = await f.open();
    const tab = f.registry.get(tab_id);
    const gate = Promise.withResolvers<void>();
    let starts = 0;
    Object.assign(tab, {
        frontendIsReady: true,
        frontend: {},
        reconnectOffered: true,
        activeKIPrompt: 'private',
        reconnect: async () => {
            starts++;
            await gate.promise;
            tab.session.open = true;
        },
    });
    const connect = () =>
        f.tools.call('connect_tab', { tab_id, wait_until_connected: true, timeout: 0.01 });
    const auth = await connect();
    assert.equal(auth.status, 'auth_required');
    assert.equal(auth.tab_id, tab_id);
    assert.equal(starts, 0);
    tab.activeKIPrompt = null;
    const timeout = await connect();
    assert.equal(timeout.status, 'timed_out');
    assert.equal(timeout.tab_id, tab_id);
    assert.equal(starts, 1);
    gate.resolve();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal((await connect()).status, 'already_connected');
    assert.equal(starts, 1);
});
