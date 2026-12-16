import { test } from 'node:test';
import assert from 'node:assert/strict';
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
const mocks = {
    'tabby-terminal': { BaseTerminalTabComponent: Terminal },
    '../core/tool-error': loadService('src/core/tool-error.ts'),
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
    const tools = new ToolsService(
        registry,
        {},
        { write: (e: any) => audits.push(e) },
        {},
        {},
        control,
    );
    const open = (args: object = {}, signal?: AbortSignal) =>
        tools.call('open_tab', { profile_id: ssh.id, ...args }, { caller: 'Claude', signal });
    return { open, tools, registry, app, host, calls, audits, control, ssh };
}

test('只列出可打开的配置元数据，重名按 ID 区分，复用和强制新开分别返回实际状态', async () => {
    const f = fixture();
    const listed = await f.tools.call('list_profiles', {});
    assert.deepEqual(listed.profiles, [
        { id: 'a', name: 'test', group: '测试环境', type: 'ssh', opened: false },
        { id: 'b', name: 'test', group: '', type: 'local', opened: true },
    ]);
    const result = await f.open({ options: { command: 'ignored' } });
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
