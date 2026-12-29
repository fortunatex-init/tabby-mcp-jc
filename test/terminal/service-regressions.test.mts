import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Subject } from 'rxjs';
import { loadService } from '../helpers/load-service.mjs';

test('重连等待 Tabby 会话打开，重复调用和在线调用均不触发第二次重连', async () => {
    const { TabRegistryService } = loadService('src/services/tab-registry.service.ts');
    const { ToolsService } = loadService('src/services/tools.service.ts');
    const registry = new TabRegistryService({});
    const attempt = Promise.withResolvers<void>();
    const tab = {
        frontendIsReady: true,
        frontend: {},
        session: null as { open: boolean } | null,
        async reconnect() {
            await attempt.promise;
            this.session = { open: true };
        },
    };
    const tab_id = registry.register(tab);
    let runs = 0;
    const tools = new ToolsService(
        registry,
        { store: { tabbyMcp: { allowConnectTab: true } } },
        { write() {} },
        {
            run(action: () => Promise<void>) {
                runs++;
                return action();
            },
        },
        {},
        { record() {} },
    );

    const reconnecting = tools.call('connect_tab', { tab_id });
    await assert.rejects(tools.call('connect_tab', { tab_id }), {
        code: 'reconnect_in_progress',
    });
    attempt.resolve();
    assert.deepEqual(await reconnecting, {
        tab_id,
        reused: true,
        connected: true,
        ready: true,
        timed_out: false,
        status: 'reconnected',
    });
    assert.equal(registry.get(tab_id), tab);
    assert.deepEqual(await tools.call('connect_tab', { tab_id }), {
        tab_id,
        reused: true,
        connected: true,
        ready: true,
        timed_out: false,
        status: 'already_connected',
    });
    assert.equal(runs, 1);
});

test('原生重连完成但会话仍关闭时返回失败，并允许重新尝试', async () => {
    const { TabRegistryService } = loadService('src/services/tab-registry.service.ts');
    const { ToolsService } = loadService('src/services/tools.service.ts');
    const registry = new TabRegistryService({});
    const tab = {
        frontendIsReady: true,
        frontend: {},
        session: { open: false },
        async reconnect() {},
    };
    const tab_id = registry.register(tab);
    const tools = new ToolsService(
        registry,
        { store: { tabbyMcp: { allowConnectTab: true } } },
        { write() {} },
        { run: (action: () => Promise<void>) => action() },
        {},
        { record() {} },
    );

    await assert.rejects(tools.call('connect_tab', { tab_id }), { code: 'reconnect_failed' });
    tab.reconnect = async () => {
        tab.session = { open: true };
    };
    assert.deepEqual(await tools.call('connect_tab', { tab_id }), {
        tab_id,
        reused: true,
        connected: true,
        ready: true,
        timed_out: false,
        status: 'reconnected',
    });

    const localTabId = registry.register({ session: { open: true } });
    await assert.rejects(tools.call('connect_tab', { tab_id: localTabId }), {
        code: 'reconnect_unsupported',
    });
});

test('一次实时回车只完成一个并发等待，下一次等待需要新的回车', async () => {
    const { TabRegistryService } = loadService('src/services/tab-registry.service.ts');
    const { ToolsService } = loadService('src/services/tools.service.ts');
    const registry = new TabRegistryService({});
    const tools = new ToolsService(registry, {}, {}, {}, {}, { cancelWaits$: new Subject() });
    const tab = { destroyed$: new Subject() };
    const first = tools.waitForEnter(tab, 'test', Date.now() + 1000);
    const concurrent = tools.waitForEnter(tab, 'test', Date.now() + 1000);
    registry.markEnter(tab);
    assert.equal((await first).enterDetected, true);
    assert.equal(registry.takePendingEnter(tab), false);
    const tick = await tools.waitForEnter(tab, 'test', Date.now());
    assert.equal(tick.timedOut, true);
    registry.markEnter(tab);
    assert.equal((await concurrent).enterDetected, true);
});

/** 用真实工具入口与独立的终端输入流检查断线后重试的订阅生命周期。 */
test('断开的等待不消费回车，回车后断开的等待也不返回输出', async () => {
    const { TabRegistryService } = loadService('src/services/tab-registry.service.ts');
    const { ToolsService } = loadService('src/services/tools.service.ts');
    const registry = new TabRegistryService({});
    const tab = {
        destroyed$: new Subject(),
        frontendIsReady: true,
        frontend: { xterm: {}, contentUpdated$: new Subject() },
    };
    const tab_id = registry.register(tab);
    const tools = new ToolsService(
        registry,
        { store: { tabbyMcp: { allowWriteTerminal: true, waitForEnter: true } } },
        { write() {} },
        {},
        {},
        {
            syncFromFlag() {},
            record() {},
            paused: false,
            cancelWaits$: new Subject(),
        },
    );
    const abandoned = new AbortController();
    const oldWait = tools.call('await_enter', { tab_id }, { signal: abandoned.signal });
    abandoned.abort();
    await assert.rejects(oldWait, { code: 'client_cancelled' });

    const current = new AbortController();
    const idleWait = tools.call('await_enter', { tab_id }, { signal: current.signal });
    registry.markEnter(tab);
    assert.equal(registry.takePendingEnter(tab), false);
    current.abort();
    await assert.rejects(idleWait, { code: 'client_cancelled' });
    assert.equal(tab.frontend.contentUpdated$.observed, false);
    const next = tools.call('await_enter', { tab_id });
    registry.markEnter(tab);
    assert.equal((await next).submitted, true);
});

test('已确认的写入在共享暂停标志生效后不再送入终端', async () => {
    const config = loadService('src/services/config.ts');
    const { ToolsService } = loadService('src/services/tools.service.ts', { './config': config });
    const control = { paused: false, syncFromFlag() {}, record() {}, cancelWaits$: new Subject() };
    let inputs = 0;
    const tab = {
        session: { open: true },
        //noinspection JSUnusedGlobalSymbols
        sendInput() {
            inputs++;
        },
    };
    const tools = new ToolsService(
        { get: () => tab, judgeLine: () => null },
        { store: { tabbyMcp: { whitelist: [], allowWriteTerminal: true } } },
        { write() {} },
        {},
        {},
        control,
    );
    tools.confirm = async () => {
        control.paused = true;
        return { confirmed: true };
    };
    await assert.rejects(
        tools.call('write_terminal', { tab_id: 'test', text: 'echo testing', explanation: '检查' }),
        { code: 'paused' },
    );
    assert.equal(inputs, 0);
});

test('缓冲区已满且新旧提示符相同时，写入锚点及增量游标都随真实行移动', () => {
    const { TabRegistryService } = loadService('src/services/tab-registry.service.ts');
    const { ToolsService } = loadService('src/services/tools.service.ts');
    const registry = new TabRegistryService({});
    const lines = ['a', 'b', 'c', 'd', 'prompt'];
    const markers = new Set<{ line: number; dispose(): void }>();
    const active = {
        type: 'normal',
        length: 5,
        baseY: 3,
        cursorY: 1,
        cursorX: 0,
        getLine: (i: number) => ({ translateToString: () => lines[i] }),
    };
    const xterm = {
        rows: 2,
        buffer: { active },
        registerMarker() {
            const marker = {
                line: 4,
                //noinspection JSUnusedGlobalSymbols
                dispose() {
                    this.line = -1;
                    markers.delete(this);
                },
            };
            markers.add(marker);
            return marker;
        },
    };
    const tab = { frontendIsReady: true, frontend: { xterm } };
    const tools = new ToolsService(registry, {}, {}, {}, {}, {});
    registry.markReadAnchor(tab);
    const before = tools.snapshot(tab, 5, true);
    const append = (output: string[]) => {
        for (const line of output) {
            lines.shift();
            lines.push(line);
            for (const m of markers) if (--m.line < 0) m.dispose();
        }
    };
    append(['one', 'two', 'prompt']);
    assert.equal(tools.snapshot(tab, 5, true).text, 'prompt\none\ntwo\nprompt');
    const delta = tools.snapshot(tab, 5, true, before.cursor);
    assert.equal(delta.cursor_invalid, undefined);
    assert.equal(delta.text, 'one\ntwo\nprompt');
    append(['one', 'two', 'three', 'four', 'prompt']);
    const trimmed = tools.snapshot(tab, 5, true, delta.cursor);
    assert.equal(trimmed.cursor_invalid, true);
    assert.equal(trimmed.lines_returned, 5);
    registry.resetSession(tab);
    assert.equal(markers.size, 0);
});

test('AI 写入之前的回车失效，同毫秒内之后的回车仍可消费', t => {
    t.mock.method(Date, 'now', () => 1234);
    const { TabRegistryService } = loadService('src/services/tab-registry.service.ts');
    const registry = new TabRegistryService({});
    const tab = {};
    registry.markEnter(tab);
    registry.markTyped(tab);
    assert.equal(registry.takePendingEnter(tab), false);
    registry.markEnter(tab);
    assert.equal(registry.takePendingEnter(tab), true);
    assert.equal(registry.takePendingEnter(tab), false);
});

test('可视区及全屏读取遵守行数限制，缺省数量采用用户设置', () => {
    const { ToolsService } = loadService('src/services/tools.service.ts');
    const cfg = { store: { tabbyMcp: { maxReadLines: 500 } } };
    const tools = new ToolsService({ readCursorFrame: () => undefined }, cfg, {}, {}, {}, {});
    assert.equal(tools.readLimit(undefined), 500);
    assert.equal(tools.readLimit(900), 500);
    cfg.store.tabbyMcp.maxReadLines = 5;
    const active = {
        type: 'normal',
        length: 80,
        viewportY: 20,
        getLine: (i: number) => ({ translateToString: () => `L${i}` }),
    };
    const tab = { frontendIsReady: true, frontend: { xterm: { rows: 40, buffer: { active } } } };
    const want = tools.readLimit(undefined);
    for (const type of ['normal', 'alternate']) {
        active.type = type;
        const result = tools.snapshot(tab, want, type === 'alternate');
        assert.equal(result.lines_returned, 5);
        assert.equal(result.text, 'L55\nL56\nL57\nL58\nL59');
    }
});
