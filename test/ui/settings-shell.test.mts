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
        { success: label => notices.push(label), notice: label => notices.push(label) },
        { run: callback => callback() },
    );
    return { page, server, http, notices, TabbyMcpSettingsTabProvider };
}

test('MCP 设置入口使用当前语言并随 Tabby 语言切换更新', context => {
    const previousLocale = uiLocale();
    context.after(() => setUiLocale(previousLocale));
    const { page, TabbyMcpSettingsTabProvider } = fixture();
    context.after(() => page.ngOnDestroy());
    const localeChanged$ = new Subject<string>();
    setUiLocale('en-US');
    const provider = new TabbyMcpSettingsTabProvider({ localeChanged$ }, { t });
    context.after(() => provider.ngOnDestroy());
    assert.equal(provider.title, 'MCP Server');
    setUiLocale('zh-CN');
    localeChanged$.next('zh-CN');
    assert.equal(provider.title, 'MCP服务');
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

test('方向键和首尾导航遵守技能草稿保护，监听设置请求只消费一次', async () => {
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

    await page.setTab('clients');
    let opened = 0;
    page.openNetworkSettings();
    assert.equal(page.tab, 'config');
    //noinspection JSUnusedGlobalSymbols
    const config = { showNetworkSettings: () => opened++ };
    page.configView = config;
    page.configView = config;
    await Promise.resolve();
    assert.equal(opened, 1);
    page.ngOnDestroy();
});
