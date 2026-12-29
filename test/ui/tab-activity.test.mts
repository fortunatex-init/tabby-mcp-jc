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
            badge.isConnected = true;
            badge.remove = () => {
                badge.isConnected = false;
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
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
    t.mock.method(performance, 'now', () => Date.now());
    const headers = [header(), header()];
    const paint = () => t.mock.timers.tick(1);
    let style: any;
    let backgroundColor = 'rgb(25, 25, 25)';
    Object.assign(globalThis, {
        getComputedStyle: () => ({ backgroundColor, opacity: '0.78' }),
        document: {
            head: {
                appendChild(sheet: any) {
                    style = sheet;
                },
            },
            querySelectorAll: () => headers,
            createElement: () => ({
                style: {
                    setProperty(key: string, value: string) {
                        this[key] = value;
                    },
                },
                fade: { animationName: 'tabby-mcp-fade', currentTime: 0 },
                getAnimations() {
                    return [this.fade];
                },
                attributes: new Map(),
                hasAttribute(key: string) {
                    return this.attributes.has(key);
                },
                setAttribute(key: string, value: string) {
                    this.attributes.set(key, value);
                },
                toggleAttribute(key: string, present: boolean) {
                    if (present) this.attributes.set(key, true);
                    else this.attributes.delete(key);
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
    assert.match(style.textContent, /prefers-reduced-motion: no-preference/);
    assert.match(style.textContent, /animation: tabby-mcp-breathe 2s ease-in-out infinite/);
    assert.match(style.textContent, /animation: tabby-mcp-fade 3000ms ease-in-out forwards/);
    const endA = service.begin('a', 'read_terminal', 'Codex');
    paint();
    const marker = headers[0].badge;
    assert.equal(marker.className, 'tabby-mcp-client-activity');
    assert.equal(marker.style.opacity, '1');
    assert.equal(service.current('a').operation, 'read');
    assert.equal(marker.hasAttribute('data-light'), false);
    assert.equal(marker.hasAttribute('data-active'), true);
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
    assert.equal(headers[1].badge.hasAttribute('data-active'), true);
    assert.equal(headers[1].badge.attributes.get('data-light'), true);
    endB();
    paint();
    assert.match(headers[1].badge.title, /刚刚/);
    assert.equal(headers[1].badge.hasAttribute('data-active'), false);
    assert.equal(headers[1].badge.style['--tabby-mcp-fade-from'], '0.78');
    t.mock.timers.tick(2998);
    assert.ok(headers[1].badge);
    t.mock.timers.tick(1);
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
    // 淡出末尾的普通重绘保留动画进度，同一帧内完成的新请求才会重新计时。
    const fading = headers[1].badge;
    t.mock.timers.tick(2698);
    app.tabsChanged$.next();
    paint();
    assert.equal(fading.fade.currentTime, 2700);
    service.begin('a', 'read_terminal', 'Codex')();
    paint();
    assert.equal(headers[1].badge, fading);
    assert.equal(fading.fade.currentTime, 1);
    t.mock.timers.tick(400);
    assert.equal(headers[1].badge, fading);
    for (const kind of [
        'await_output',
        'await_enter',
        'list_files',
        'download_file',
        'connect_tab',
    ]) {
        const finishRead = service.begin('a', kind, 'Other AI');
        assert.equal(service.current('a').operation, 'read', kind);
        finishRead();
        paint();
        assert.match(headers[1].badge.title, /刚刚操作/, kind);
    }
    for (const kind of ['send_keys', 'close_tab']) {
        const finish = service.begin('a', kind, 'Codex');
        assert.equal(service.current('a').operation, 'write', kind);
        finish();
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
    assert.equal(shared.hasAttribute('data-active'), true);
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
    assert.equal(shared.hasAttribute('data-active'), true);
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
        { store: { tabbyMcp: { allowWriteTerminal: true, waitForEnter: true } } },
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
