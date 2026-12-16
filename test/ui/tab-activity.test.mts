import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Subject } from 'rxjs';
import { loadService } from '../helpers/load-service.mjs';

const { ActivityTabFlashService } = loadService('src/services/activity-tab-flash.service.ts');

/** 最小标签 DOM，原生标题始终是独立的文本节点。 */
function header() {
    const name = {
        nextElementSibling: undefined as any,
        after(badge: any) {
            this.nextElementSibling = badge;
            badge.remove = () => {
                this.nextElementSibling = undefined;
            };
        },
    };
    return {
        querySelector: () => name,
        get badge() {
            return name.nextElementSibling;
        },
    };
}

test('分屏共享顶层标记，支持并发、排序和暂停，长任务期间持续显示且不替换原图标', t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const headers = [header(), header()];
    const paint = () => t.mock.timers.tick(1);
    let style: any;
    let backgroundColor = 'rgb(25, 25, 25)';
    Object.assign(globalThis, {
        getComputedStyle: () => ({ backgroundColor }),
        document: {
            head: {
                appendChild(sheet: any) {
                    style = sheet;
                },
            },
            querySelectorAll: () => headers,
            createElement: () => ({
                style: {},
                attributes: new Map(),
                setAttribute(key: string, value: string) {
                    this.attributes.set(key, value);
                },
                toggleAttribute(key: string, present: boolean) {
                    this.attributes.set(key, present);
                },
                remove() {
                    style = undefined;
                },
            }),
        },
    });
    t.after(() => {
        Reflect.deleteProperty(globalThis, 'document');
        Reflect.deleteProperty(globalThis, 'getComputedStyle');
    });
    const parent = { icon: 'linux', title: 'server' };
    const tabs = new Map([
        ['a', { topmostParent: parent }],
        ['b', { topmostParent: parent }],
    ]);
    const app = { tabs: [parent, {}], tabsChanged$: new Subject<void>() };
    const control = { cancelWaits$: new Subject<void>() };
    const service = new ActivityTabFlashService(app, tabs, control);
    t.after(() => service.ngOnDestroy());
    assert.match(style.textContent, /margin-left: 6px/);
    assert.match(style.textContent, /width: 16px/);
    const endA = service.begin('a', 'read_terminal', 'Codex');
    paint();
    assert.equal(headers[0].badge.attributes.get('data-operation'), 'screen');
    assert.equal(headers[0].badge.attributes.get('data-light'), false);
    const endB = service.begin('b', 'write_terminal', 'Claude');
    assert.equal(service.current('a').client, 'Codex');
    assert.equal(service.current('b').operation, 'write');
    paint();
    assert.equal(headers[0].badge.attributes.get('data-operation'), 'screen keyboard');
    assert.match(headers[0].badge.title, /Codex.*\nClaude.*写入/);
    endA();
    assert.equal(service.current('a'), null);
    t.mock.timers.tick(5000);
    backgroundColor = 'rgb(245, 245, 245)';
    app.tabs.reverse();
    app.tabsChanged$.next();
    paint();
    assert.equal(headers[0].badge, undefined);
    assert.match(headers[1].badge.title, /Claude 正在/);
    assert.equal(headers[1].badge.attributes.get('data-operation'), 'keyboard');
    assert.equal(headers[1].badge.attributes.get('data-light'), true);
    endB();
    paint();
    assert.match(headers[1].badge.title, /刚刚/);
    t.mock.timers.tick(3000);
    paint();
    assert.equal(headers[1].badge, undefined);
    const finish = service.begin('a', 'search_terminal', 'Other AI');
    paint();
    assert.equal(headers[1].badge.attributes.get('data-operation'), 'screen');
    assert.match(headers[1].badge.title, /Other AI/);
    finish();
    service.begin('a', 'upload_file', 'Other AI')();
    paint();
    assert.equal(headers[1].badge.attributes.get('data-operation'), 'keyboard');
    assert.equal(headers[1].badge.style.opacity, '0.6');
    for (const kind of [
        'read_selection',
        'await_output',
        'await_enter',
        'download_file',
        'reconnect_tab',
        'open_tab',
    ]) {
        service.begin('a', kind, 'Other AI')();
        paint();
        assert.equal(headers[1].badge.attributes.get('data-operation'), 'screen');
    }
    const complete = service.begin('b', 'read_terminal', 'Codex');
    const completeOther = service.begin('b', 'search_terminal', 'Claude');
    assert.equal(service.current('b').client, 'Claude');
    assert.equal(service.current('b').concurrent[0].client, 'Codex');
    assert.ok(service.current('b').duration_ms >= 0);
    paint();
    assert.equal(headers[1].badge.attributes.get('data-operation'), 'screen');
    assert.match(headers[1].badge.title, /Codex, Claude/);
    control.cancelWaits$.next();
    complete();
    completeOther();
    paint();
    assert.equal(headers[1].badge, undefined);
    assert.deepEqual(parent, { icon: 'linux', title: 'server' });
    service.ngOnDestroy();
    assert.equal(style, undefined);
});

test('标签标记覆盖等待中的调用，并在取消后立即结束活跃状态', async () => {
    const { ToolsService } = loadService('src/services/tools.service.ts');
    const events: string[] = [];
    const activity = {
        begin(id: string, kind: string, caller: string) {
            events.push(id + ' ' + kind + ' ' + caller);
            return () => events.push('end');
        },
    };
    const tab = {
        destroyed$: new Subject<void>(),
        frontendIsReady: true,
        frontend: { xterm: {}, contentUpdated$: new Subject() },
    };
    const tools = new ToolsService(
        { get: () => tab, takePendingEnter: () => false, enter$: new Subject() },
        { store: { tabbyMcp: { waitForEnter: true } } },
        { write() {} },
        {},
        {},
        { record() {}, cancelWaits$: new Subject() },
        {},
        {},
        {},
        activity,
    );
    const abort = new AbortController();
    const waiting = tools.call(
        'await_enter',
        { tab_id: 'tab-2' },
        { caller: 'Claude', signal: abort.signal },
    );
    assert.deepEqual(events, ['tab-2 await_enter Claude']);
    abort.abort();
    await assert.rejects(waiting, { code: 'client_cancelled' });
    assert.deepEqual(events, ['tab-2 await_enter Claude', 'end']);
});
