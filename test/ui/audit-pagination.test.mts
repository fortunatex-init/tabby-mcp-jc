import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Subject } from 'rxjs';
import { loadService } from '../helpers/load-service.mjs';
import { MESSAGES } from '../../src/i18n/messages.ts';

const { TabbyMcpAuditTabComponent } = loadService('src/components/settings/auditTab.component.ts', {
    '../modal-style': loadService('src/components/modal-style.ts'),
});
const { AuditService } = loadService('src/services/audit.service.ts');

function data(page: number, total: number, totalUnfiltered = total) {
    return {
        page,
        total,
        totalUnfiltered,
        entries: total ? [{ text: 'row-' + page }] : [],
        callers: ['client A'],
    };
}

/** 分别完成每次异步读取，可以模拟慢查询、翻页、清空与销毁交错。 */
function fixture() {
    const requests: Array<{
        page: number;
        size: number;
        filter: { query: string; caller: string; result: string };
        resolve: (value: ReturnType<typeof data>) => void;
        reject: (error: Error) => void;
    }> = [];
    let clears = 0;
    let confirmation = '';
    let approved = true;
    const persisted: boolean[] = [];
    const config = {
        store: { tabbyMcp: {} as { auditLog?: boolean; auditRetentionDays?: number } },
        async save() {
            persisted.push(config.store.tabbyMcp.auditLog);
        },
    };
    const service = new AuditService(config);
    // 页面测试只记录设置变更，过期文件的删除由临时目录测试覆盖。
    service.maybePrune = () => false;
    const audit = {
        get retentionDays() {
            return service.retentionDays;
        },
        saveSettings: (enabled: boolean, days: number) => service.saveSettings(enabled, days),
        changed$: new Subject<void>(),
        //noinspection JSUnusedGlobalSymbols
        readPage: (page, size, filter) =>
            new Promise((resolve, reject) => {
                requests.push({ page, size, filter, resolve, reject });
            }),
        //noinspection JSUnusedGlobalSymbols
        clear: () => clears++,
    };
    const toast = { error() {}, success() {}, notice() {} };
    const confirm = {
        ask: async (_title: string, body: string) => {
            confirmation = body;
            return approved;
        },
    };
    const ui = new TabbyMcpAuditTabComponent(
        audit,
        toast,
        confirm,
        { run: fn => fn() },
        {
            open(_template, options) {
                assert.equal(options.ariaLabelledBy, 'mcp-audit-settings-title');
                const { promise, resolve, reject } = Promise.withResolvers();
                return { result: promise, close: resolve, dismiss: reject };
            },
        },
        config,
    );
    return {
        ui,
        config,
        persisted,
        requests,
        clears: () => clears,
        confirmation: () => confirmation,
        decline: () => {
            approved = false;
        },
    };
}

test('日志分页默认 10 条；换每页条数、按全量日志筛选都从首页开始', async () => {
    const { ui, requests } = fixture();
    assert.equal(MESSAGES['settings.audit'].zh, '日志');
    assert.equal(MESSAGES['settings.audit'].en, 'Logs');
    assert.deepEqual(ui.pageSizes, [10, 20, 50, 100]);
    assert.deepEqual([requests[0].page, requests[0].size], [1, 10]);
    requests[0].resolve(data(1, 125));
    await Promise.resolve();
    assert.equal(ui.pageCount, 13);
    const next = ui.loadPage(5);
    requests[1].resolve(data(5, 125));
    await next;
    assert.equal(ui.entries[0].text, 'row-5');
    const resize = ui.changePageSize(50);
    assert.deepEqual([requests[2].page, requests[2].size], [1, 50]);
    requests[2].resolve(data(1, 125));
    await resize;
    assert.equal(ui.pageCount, 3);
    ui.filterQ = 'needle';
    ui.filterCaller = 'client A';
    ui.filterResult = 'denied';
    const filtered = ui.setFilters();
    assert.deepEqual(requests[3].filter, { query: 'needle', caller: 'client A', result: 'denied' });
    assert.equal(requests[3].page, 1);
    requests[3].resolve(data(1, 0, 125));
    await filtered;
    assert.equal(ui.total, 0);
    assert.equal(ui.totalUnfiltered, 125);
    assert.deepEqual(ui.callers, ['client A']);
    ui.ngOnDestroy();
});

test('缺省记录审计日志，日志设置保存原有全局字段并保留历史', async () => {
    const { ui, config, requests, clears, persisted } = fixture();
    requests[0].resolve(data(1, 2));
    await Promise.resolve();
    assert.equal(ui.auditEnabled, true);
    ui.openSettings({});
    assert.equal(ui.draftDays, 30);
    ui.draftEnabled = false;
    await ui.saveSettings();
    assert.equal(ui.auditEnabled, false);
    assert.deepEqual(config.store.tabbyMcp, { auditLog: false });
    assert.equal(ui.total, 2);
    assert.equal(clears(), 0);
    ui.openSettings({});
    ui.draftEnabled = true;
    await ui.saveSettings();
    assert.deepEqual(persisted, [false, true]);
    assert.equal(ui.auditEnabled, true);
    ui.ngOnDestroy();
});

test('审计开关保存失败后恢复旧值及界面状态', async () => {
    const { ui, config, requests } = fixture();
    requests[0].resolve(data(1, 0));
    await Promise.resolve();
    config.save = async () => {
        throw new Error('Cannot save');
    };
    ui.openSettings({});
    ui.draftEnabled = false;
    ui.draftDays = 2;
    await ui.saveSettings();
    assert.deepEqual(config.store.tabbyMcp, {});
    assert.equal(ui.draftDays, 2);
    assert.equal(ui.settingsError, 'Cannot save');
    assert.ok(ui.settingsDialog);
    assert.equal(ui.auditEnabled, true);
    assert.equal(ui.savingAuditSetting, false);
    ui.ngOnDestroy();
});

test('日志设置取消不生效，正整数天数和开关在保存时一次提交，重开显示已保存值', async () => {
    const { ui, config, persisted } = fixture();
    ui.openSettings({});
    ui.draftDays = 7;
    ui.draftEnabled = false;
    ui.settingsDialog.dismiss();
    await Promise.resolve();
    ui.openSettings({});
    assert.equal(ui.draftEnabled, true);
    assert.equal(ui.draftDays, 30);
    for (const invalid of [null, 0, -1, 1.2, NaN, Infinity]) {
        ui.draftDays = invalid;
        await ui.saveSettings();
        assert.equal(ui.validDays, false);
    }
    assert.equal(persisted.length, 0);
    ui.draftDays = 7;
    ui.draftEnabled = false;
    await ui.saveSettings();
    assert.deepEqual(config.store.tabbyMcp, { auditLog: false, auditRetentionDays: 7 });
    assert.equal(persisted.length, 1);
    ui.openSettings({});
    assert.equal(ui.draftDays, 7);
    assert.equal(ui.draftEnabled, false);
    ui.ngOnDestroy();
});

test('连续输入关键词时只提交最终搜索，销毁后取消待触发的读取', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { ui, requests } = fixture();
    ui.filterQ = 'on';
    ui.queueTextFilter();
    t.mock.timers.tick(120);
    ui.filterQ = 'one';
    ui.queueTextFilter();
    t.mock.timers.tick(120);
    assert.equal(requests.length, 1);
    t.mock.timers.tick(80);
    assert.equal(requests.length, 2);
    assert.equal(requests[1].filter.query, 'one');
    requests[1].resolve(data(1, 1));
    await Promise.resolve();
    ui.queueTextFilter();
    ui.ngOnDestroy();
    t.mock.timers.tick(300);
    assert.equal(requests.length, 2);
});

test('迟到的成功或失败不会覆盖新页，服务端可将消失的末页夹到现有页', async () => {
    const { ui, requests } = fixture();
    const fast = ui.loadPage(9);
    requests[1].resolve(data(3, 29));
    await fast;
    requests[0].resolve(data(1, 45));
    await Promise.resolve();
    assert.equal(ui.page, 3);
    assert.equal(ui.total, 29);
    const slow = ui.setFilters();
    const current = ui.changePageSize(20);
    requests[2].reject(new Error('obsolete'));
    assert.equal(await slow, false);
    assert.equal(ui.loading, true);
    assert.equal(ui.readError, '');
    ui.ngOnDestroy();
    requests[3].resolve(data(1, 8));
    assert.equal(await current, false);
    assert.equal(ui.total, 29);
});

test('清空说明使用未过滤总数；取消保留日志，确认后核验全部日志并回到首页', async () => {
    for (const approve of [false, true]) {
        const f = fixture();
        const { ui, requests } = f;
        requests[0].resolve(data(2, 11, 87));
        await Promise.resolve();
        if (!approve) f.decline();
        const operation = ui.clear();
        await Promise.resolve();
        await Promise.resolve();
        assert.match(f.confirmation(), /87/);
        assert.equal(f.clears(), approve ? 1 : 0);
        if (approve) {
            assert.equal(requests[1].page, 1);
            requests[1].resolve(data(1, 0));
        }
        await operation;
        assert.equal(ui.totalUnfiltered, approve ? 0 : 87);
        assert.equal(ui.clearing, false);
        ui.ngOnDestroy();
    }
});

test('执行时间按本机时区显示年月日和两位时分秒，旧空值或坏值显示占位', () => {
    const { ui } = fixture();
    const midnight = new Date(2026, 0, 2, 0, 4, 5, 999).toISOString();
    const afternoon = new Date(2026, 11, 30, 16, 59, 1).toISOString();
    assert.equal(ui.executionTime(midnight), '2026-01-02 00:04:05');
    assert.equal(ui.executionTime(afternoon), '2026-12-30 16:59:01');
    for (const invalid of ['', 'invalid timestamp']) assert.equal(ui.executionTime(invalid), '-');
    ui.ngOnDestroy();
});
