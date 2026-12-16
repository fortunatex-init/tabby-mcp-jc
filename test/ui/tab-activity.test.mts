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

test('分屏和并发读写共用一个星光终端，悬停区分操作，长任务持续显示且不替换原图标', t => {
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
    assert.match(style.textContent, /height: 16px/);
    // 标签本身仅使用一个遮罩，避免并发读写时额外生成第二个图标。
    assert.equal(style.textContent.match(/data:image\/svg\+xml,/g)?.length, 1);
    assert.doesNotMatch(style.textContent, /::before|::after/);
    assert.match(style.textContent, /\[data-light\]/);
    const endA = service.begin('a', 'read_terminal', 'Codex');
    paint();
    const marker = headers[0].badge;
    assert.equal(marker.className, 'tabby-mcp-client-activity');
    assert.equal(marker.style.opacity, '1');
    assert.equal(service.current('a').operation, 'read');
    assert.equal(headers[0].badge.attributes.get('data-light'), false);
    const endB = service.begin('b', 'write_terminal', 'Claude');
    assert.equal(service.current('a').client, 'Codex');
    assert.equal(service.current('b').operation, 'write');
    paint();
    assert.equal(headers[0].badge, marker);
    assert.equal(marker.attributes.get('aria-label'), marker.title);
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
    assert.equal(headers[1].badge.style.opacity, '1');
    assert.equal(headers[1].badge.attributes.get('data-light'), true);
    endB();
    paint();
    assert.match(headers[1].badge.title, /刚刚/);
    t.mock.timers.tick(3000);
    paint();
    assert.equal(headers[1].badge, undefined);
    const finish = service.begin('a', 'search_terminal', 'Other AI');
    paint();
    assert.equal(service.current('a').operation, 'read');
    assert.match(headers[1].badge.title, /Other AI/);
    finish();
    const finishUpload = service.begin('a', 'upload_file', 'Other AI');
    assert.equal(service.current('a').operation, 'write');
    finishUpload();
    paint();
    assert.match(headers[1].badge.title, /刚刚.*写入/);
    assert.equal(headers[1].badge.style.opacity, '0.6');
    for (const kind of [
        'read_selection',
        'await_output',
        'await_enter',
        'download_file',
        'reconnect_tab',
        'open_tab',
    ]) {
        const finishRead = service.begin('a', kind, 'Other AI');
        assert.equal(service.current('a').operation, 'read', kind);
        finishRead();
        paint();
        assert.match(headers[1].badge.title, /刚刚操作/, kind);
    }
    const complete = service.begin('b', 'read_terminal', 'Codex');
    const completeOther = service.begin('b', 'search_terminal', 'Claude');
    assert.equal(service.current('b').client, 'Claude');
    assert.equal(service.current('b').concurrent[0].client, 'Codex');
    assert.ok(service.current('b').duration_ms >= 0);
    paint();
    assert.equal(headers[1].badge.style.opacity, '1');
    assert.match(headers[1].badge.title, /Codex, Claude/);
    const shared = headers[1].badge;
    const finishWrite = service.begin('b', 'write_terminal', 'Other AI');
    paint();
    assert.equal(headers[1].badge, shared);
    assert.match(shared.title, /Codex, Claude.*\nOther AI.*写入/);
    assert.equal(service.current('b').operation, 'write');
    assert.deepEqual(
        service.current('b').concurrent.map(item => item.operation),
        ['read', 'read'],
    );
    finishWrite();
    paint();
    assert.equal(headers[1].badge, shared);
    assert.doesNotMatch(shared.title, /Other AI/);
    assert.equal(shared.style.opacity, '1');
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
