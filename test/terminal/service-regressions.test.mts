import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Subject } from 'rxjs';
import { loadService } from '../helpers/load-service.mjs';

test('一次实时回车只完成一个并发等待，下一次等待需要新的回车', async () => {
    const { TabRegistryService } = loadService('src/services/tab-registry.service.ts');
    const { ToolsService } = loadService('src/services/tools.service.ts');
    const registry = new TabRegistryService({});
    const tools = new ToolsService(registry, {}, {}, {}, {}, { cancelWaits$: new Subject() });
    const tab = { destroyed$: new Subject() };
    tools.waitForIdle = async () => {};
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
    const tools = new ToolsService({ getReadAnchor: () => undefined }, cfg, {}, {}, {}, {});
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
