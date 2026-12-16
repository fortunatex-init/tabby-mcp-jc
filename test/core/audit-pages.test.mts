import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { loadService } from '../helpers/load-service.mjs';
import { auditDayStamp } from '../../src/core/paths.ts';

/** 临时目录模拟多个 Tabby 窗口追加、清理日志，并统计分页实际读取的字节。 */
function fixture(t: TestContext) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tabby-audit-pages-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    let readBytes = 0;
    const { AuditService } = loadService('src/services/audit.service.ts', {
        '../core/paths': {
            getAuditDir: () => dir,
            auditDayStamp,
            getAuditPath: (day: string) => path.join(dir, 'audit-' + day + '.log'),
        },
        fs: {
            ...fs,
            promises: {
                ...fs.promises,
                async open(file, mode) {
                    const handle = await fs.promises.open(file, mode);
                    return {
                        stat: () => handle.stat(),
                        close: () => handle.close(),
                        async read(...args) {
                            const result = await handle.read(...args);
                            readBytes += result.bytesRead;
                            return result;
                        },
                    };
                },
            },
        },
    });
    const config = {
        store: { tabbyMcp: { auditLog: true, auditRetentionDays: 30 } },
        save: async () => {},
    };
    return {
        config,
        audit: new AuditService(config),
        file: day => path.join(dir, 'audit-' + day + '.log'),
        bytes: () => readBytes,
    };
}

test('保存保留天数按本地自然日立即生效，同日可再次调整，清理不影响其他文件', async t => {
    const f = fixture(t);
    const file = (daysAgo: number) => {
        const day = new Date();
        day.setDate(day.getDate() - daysAgo);
        return f.file(auditDayStamp(day.getTime()));
    };
    for (let i = 0; i < 5; i++) fs.writeFileSync(file(i), '{}\n');
    const other = f.file('other');
    fs.writeFileSync(other, 'keep');
    let changes = 0;
    f.audit.changed$.subscribe(() => changes++);
    await f.audit.saveSettings(true, 3);
    assert.equal(f.audit.retentionDays, 3);
    assert.equal(fs.existsSync(file(2)), true);
    assert.equal(fs.existsSync(file(3)), false);
    await f.audit.saveSettings(true, 1);
    assert.equal(fs.existsSync(file(0)), true);
    assert.equal(fs.existsSync(file(1)), false);
    assert.equal(fs.existsSync(other), true);
    assert.equal(changes, 2);
    f.config.store.tabbyMcp.auditRetentionDays = -1;
    assert.equal(f.audit.retentionDays, 30);
});

test('设置未落盘时并发写入不提前清理，保存失败不丢历史日志', async t => {
    const f = fixture(t);
    const past = new Date();
    past.setDate(past.getDate() - 3);
    const file = f.file(auditDayStamp(past.getTime()));
    fs.writeFileSync(file, '{}\n');
    f.config.save = async () => {
        f.audit.write({ tool: 'list_tabs', result: 'ok' });
        throw new Error('not saved');
    };
    await assert.rejects(f.audit.saveSettings(true, 1), /not saved/);
    assert.equal(f.audit.retentionDays, 30);
    assert.equal(fs.existsSync(file), true);
    f.config.store.tabbyMcp.auditRetentionDays = 1;
    f.audit.write({ tool: 'list_tabs', result: 'ok' });
    assert.equal(fs.existsSync(file), false);
});

test('全历史按执行时间排序，同时间依日期和行号稳定排序，分页与筛选计数一致', async t => {
    const f = fixture(t);
    const row = (text, ts?, caller = 'Alpha', result = 'ok') =>
        JSON.stringify({ text, ts, caller, result, tool: 'test' });
    const time = '2026-01-20T10:00:00Z';
    fs.writeFileSync(
        f.file('2026-01-01'),
        [
            row('乱序新记录', '2026-01-21T08:00:00+08:00', 'Older'),
            row('重复时间 A', time),
            row('旧格式'),
        ].join('\n') + '\n',
    );
    fs.writeFileSync(
        f.file('2026-01-02'),
        [
            row('重复时间 B', time),
            'invalid',
            'null',
            row('重复时间 C', time, 'Beta', 'denied'),
            row('第一天', '2026-01-03T08:20:00Z'),
        ].join('\r\n'),
    );
    const first = await f.audit.readPage(0, 2);
    assert.deepEqual(
        first.entries.map(x => x.text),
        ['乱序新记录', '重复时间 C'],
    );
    assert.deepEqual([first.page, first.total, first.totalUnfiltered], [1, 6, 6]);
    assert.deepEqual(first.callers, ['Alpha', 'Beta', 'Older']);
    const second = await f.audit.readPage(2, 2);
    assert.deepEqual(
        second.entries.map(x => x.text),
        ['重复时间 B', '重复时间 A'],
    );
    const last = await f.audit.readPage(999, 2);
    assert.deepEqual(
        last.entries.map(x => x.text),
        ['第一天', '旧格式'],
    );
    assert.equal(last.page, 3);
    assert.equal(last.entries[1].ts, '');
    const filtered = await f.audit.readPage(2, 1, {
        query: ' 重复时间 ',
        caller: 'Alpha',
        result: 'ok',
    });
    assert.deepEqual(
        filtered.entries.map(x => x.text),
        ['重复时间 A'],
    );
    assert.deepEqual([filtered.total, filtered.totalUnfiltered], [2, 6]);
    const empty = await f.audit.readPage(50, 10, { query: '不存在' });
    assert.deepEqual(
        [empty.page, empty.total, empty.totalUnfiltered, empty.entries],
        [1, 0, 6, []],
    );
});

test('跨块 UTF-8、外部追加补全、原位覆盖与清理会更新索引，重复翻页只读当前页', async t => {
    const f = fixture(t);
    const file = f.file('2026-12-01');
    const rows =
        Array.from({ length: 3000 }, (_, i) =>
            JSON.stringify({
                ts: new Date(i * 1000).toISOString(),
                text: '历史 ' + i,
                explanation: i % 2 ? 'Audit' : 'Other',
            }),
        ).join('\n') + '\n';
    const huge = '中文🌟'.repeat(10000);
    fs.writeFileSync(
        file,
        rows + JSON.stringify({ ts: '2026-12-01', text: huge }) + '\n' + '{"text":"补',
    );
    const first = await f.audit.readPage();
    assert.equal(first.entries.length, 10);
    assert.equal(first.entries[0].text, huge);
    const bytes = f.bytes();
    const next = await f.audit.readPage(2, 10);
    assert.equal(next.entries.length, 10);
    assert.ok(f.bytes() - bytes < 4000);
    await f.audit.readPage(1, 10, { query: ' AUDIT ' });
    const searched = f.bytes();
    assert.equal((await f.audit.readPage(2, 10, { query: 'audit' })).total, 1500);
    assert.ok(f.bytes() - searched < 4000);
    fs.appendFileSync(file, '全","ts":"2026-12-02"}');
    const beforeAppend = f.bytes();
    const appended = await f.audit.readPage(1, 1);
    assert.equal(appended.entries[0].text, '补全');
    assert.equal(appended.total, 3002);
    assert.ok(f.bytes() - beforeAppend < 1000);
    fs.appendFileSync(file, '\n{"text":"下一条","ts":"2026-12-03"}\n');
    assert.equal((await f.audit.readPage(1, 1)).total, 3003);
    fs.writeFileSync(file, '{"text":"替换","ts":"2026-01-01"}\n');
    assert.deepEqual(
        (await f.audit.readPage()).entries.map(x => x.text),
        ['替换'],
    );
    f.audit.clear();
    assert.equal((await f.audit.readPage(8)).total, 0);
});
