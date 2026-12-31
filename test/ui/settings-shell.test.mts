import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Subject } from 'rxjs';
import { loadService } from '../helpers/load-service.mjs';
import { setUiLocale, t, uiLocale } from '../../src/i18n/t.ts';

/** 页面使用真实导航与状态方法，宿主服务仅记录调用。 */
function fixture() {
    const { TabbyMcpSettingsTabComponent, TabbyMcpSettingsTabProvider } = loadService(
        'src/components/settings/settingsTab.component.ts',
        {
            '@angular/core': {
                Component: () => target => target,
                Injectable: () => target => target,
                ViewChild: () => () => {},
                ViewEncapsulation: { None: 2 },
            },
            'tabby-settings': { SettingsTabProvider: class {} },
        },
    );
    const paused$ = new Subject<boolean>();
    const server = { status: 'running', changed$: new Subject() };
    const http = { status: 'running', changed$: new Subject() };
    const notices: string[] = [];
    const opened: string[] = [];
    const client = { status: () => ({ installed: false }) };
    const page = new TabbyMcpSettingsTabComponent(
        {},
        server,
        http,
        {
            paused: false,
            paused$,
            pauseAll: () => paused$.next(true),
            resume: () => paused$.next(false),
        },
        { tail: () => [], changed$: new Subject() },
        client,
        client,
        client,
        {
            success: label => notices.push(label),
            notice: label => notices.push(label),
            error: label => notices.push(label),
        },
        { run: callback => callback() },
        { openExternal: url => opened.push(url) },
    );
    return { page, server, http, notices, opened, TabbyMcpSettingsTabProvider };
}

test('Star 只在主动点击后打开固定仓库，不切页或触发技能草稿确认', async context => {
    const { page, opened, notices } = fixture();
    context.after(() => page.ngOnDestroy());
    await page.setTab('skills');
    let confirmations = 0;
    page.skillsTab = { confirmLeave: async () => ++confirmations > 0 };
    assert.deepEqual(opened, []);
    await page.openRepository();
    assert.deepEqual(opened, ['https://github.com/fortunatex-init/tabby-mcp-jc']);
    assert.equal(page.tab, 'skills');
    assert.equal(confirmations, 0);
    assert.deepEqual(notices, []);
});

test('系统浏览器打开失败时提示错误，不自动重试', async context => {
    const { page, notices } = fixture();
    context.after(() => page.ngOnDestroy());
    let attempts = 0;
    page.platform.openExternal = async () => {
        attempts++;
        throw new Error('No browser available');
    };
    await page.openRepository();
    assert.equal(attempts, 1);
    assert.deepEqual(notices, ['settings.openRepoFailed']);
});

test('中英文设置入口和工具栏共用品牌名，设置页 ID 保持兼容', context => {
    const previousLocale = uiLocale();
    context.after(() => setUiLocale(previousLocale));
    const { page, TabbyMcpSettingsTabProvider } = fixture();
    context.after(() => page.ngOnDestroy());
    const provider = new TabbyMcpSettingsTabProvider();
    assert.equal(provider.id, 'tabby-mcp');
    assert.equal(provider.title, 'Tabby MCP by JC');
    for (const locale of ['en-US', 'zh-CN']) {
        setUiLocale(locale);
        assert.equal(t('settings.pluginTitle'), provider.title);
        assert.ok(t('toolbar.paused').startsWith(provider.title));
        assert.ok(t('settings.starHint').includes(provider.title));
    }
});

test('状态面板在同一入口暂停和恢复，保留已故障入口的真实状态', () => {
    const { page, http, notices } = fixture();
    assert.deepEqual([page.pipeState, page.httpState], ['running', 'running']);
    page.togglePause();
    assert.deepEqual([page.pipeState, page.httpState], ['paused', 'paused']);
    assert.equal(page.pipeStatusLabel, '已暂停');
    http.status = 'error';
    assert.equal(page.httpLaneLabel, '出错');
    page.togglePause();
    assert.deepEqual([page.pipeState, page.httpState], ['running', 'error']);
    assert.deepEqual(notices, ['toolbar.pausedToast', 'toolbar.resumed']);
    page.ngOnDestroy();
});

test('极光从管道绑定到 HTTP 启动持续流动，暂停或全部停止后静止', context => {
    const { page, server, http } = fixture();
    context.after(() => page.ngOnDestroy());
    server.status = 'starting';
    http.status = 'stopped';
    assert.equal(page.heroMotion, 'starting');
    assert.equal(page.pipeStatusLabel, t('settings.httpStarting'));
    server.status = 'running';
    http.status = 'starting';
    assert.equal(page.heroMotion, 'starting');
    http.status = 'running';
    assert.equal(page.heroMotion, 'running');
    page.togglePause();
    assert.equal(page.heroMotion, 'idle');
    page.togglePause();
    assert.equal(page.heroMotion, 'running');
    http.status = 'error';
    assert.equal(page.heroMotion, 'running');
    server.status = 'stopped';
    assert.equal(page.heroMotion, 'idle');
});

test('从暂停状态重启时，入口关闭到重新监听的空档也保持启动动效', async context => {
    const { page, server, http } = fixture();
    context.after(() => page.ngOnDestroy());
    page.togglePause();
    let finish: () => void;
    page.server.restart = () =>
        new Promise<void>(resolve => {
            finish = resolve;
        });
    const restarting = page.restart();
    server.status = http.status = 'stopped';
    assert.equal(page.heroMotion, 'starting');
    page.togglePause();
    assert.equal(page.heroMotion, 'starting');
    server.status = http.status = 'running';
    finish();
    await restarting;
    assert.equal(page.heroMotion, 'running');
});

test('端口快捷编辑受技能草稿保护，确认切换后才定位输入框', async context => {
    const { page } = fixture();
    context.after(() => page.ngOnDestroy());
    await page.setTab('skills');
    let count = 0;
    page.clientsPage = { focusPort: () => count++ };
    page.skillsTab = { confirmLeave: async () => false };
    await page.editPort();
    assert.equal(page.tab, 'skills');
    assert.equal(count, 0);
    page.skillsTab.confirmLeave = async () => true;
    await page.editPort();
    assert.equal(page.tab, 'clients');
    assert.equal(count, 1);
});

test('方向键和首尾导航遵守技能草稿保护', async () => {
    const { page } = fixture();
    const focused: string[] = [];
    let prevented = 0;
    const key = (value: string) =>
        page.onTabKeydown({
            key: value,
            preventDefault: () => prevented++,
            currentTarget: { querySelector: id => ({ focus: () => focused.push(id) }) },
        });
    await key('ArrowRight');
    assert.equal(page.tab, 'clients');
    await key('ArrowRight');
    assert.equal(page.tab, 'skills');
    page.skillsTab = { confirmLeave: async () => false };
    await key('End');
    assert.equal(page.tab, 'skills');
    assert.equal(focused.at(-1), '#mcp-tab-skills');
    page.skillsTab.confirmLeave = async () => true;
    await key('End');
    assert.equal(page.tab, 'audit');
    await key('ArrowRight');
    assert.equal(page.tab, 'config');
    await key('Tab');
    assert.equal(prevented, 5);

    page.ngOnDestroy();
});
