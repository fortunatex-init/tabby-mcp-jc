import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assertToolResult } from '../helpers/tool-result.mts';
import { BehaviorSubject, Subject } from 'rxjs';
import { loadService } from '../helpers/load-service.mjs';

const { TabRegistryService } = loadService('src/services/tab-registry.service.ts');
const { ToolsService } = loadService('src/services/tools.service.ts');

/** 保留实际终端工具和滚动标记逻辑，通过模拟解析事件驱动异步等待。 */
function fixture(lines: string[] = ['$ '], maxReadLines = 200) {
    const registry = new TabRegistryService({});
    const settings = { allowReadTerminal: true, maxReadLines };
    const changed$ = new Subject<void>();
    const cancelWaits$ = new Subject<void>();
    const parsed = new Subject<void>();
    const wrapped = new Set<number>();
    const audits: any[] = [];
    const marks = new Set<any>();
    const active = {
        type: 'normal',
        baseY: 0,
        viewportY: 0,
        cursorX: 0,
        cursorY: 0,
        get length() {
            return lines.length;
        },
        getLine(i: number) {
            return i >= 0 && i < lines.length
                ? {
                      translateToString: (_trim: boolean, start?: number, end?: number) =>
                          lines[i].slice(start, end),
                      isWrapped: wrapped.has(i),
                  }
                : undefined;
        },
    };
    const xterm = {
        buffer: { active },
        rows: lines.length,
        registerMarker() {
            const marker = {
                line: active.baseY + active.cursorY,
                dispose: () => marks.delete(marker),
            };
            marks.add(marker);
            return marker;
        },
        onWriteParsed(fn: () => void) {
            const sub = parsed.subscribe(fn);
            return { dispose: () => sub.unsubscribe() };
        },
    };
    const tab = {
        title: 'Terminal',
        frontendIsReady: true,
        destroyed$: new Subject<void>(),
        session: { open: true, closed$: new Subject<void>() },
        sessionChanged$: new Subject<any>(),
        frontend: {
            xterm,
            alternateScreenActive$: new BehaviorSubject(false),
            getSelection: () => '',
        },
    };
    const tab_id = registry.register(tab);
    const control = { paused: false, record() {}, cancelWaits$ };
    const tools = new ToolsService(
        registry,
        { store: { tabbyMcp: settings }, changed$ },
        { write: (entry: any) => audits.push(entry) },
        { run: (work: () => void) => work() },
        {},
        control,
    );
    const call = async (name: string, args: object = {}, signal?: AbortSignal) =>
        assertToolResult(
            name,
            await tools.call(name, { tab_id, ...args }, { caller: 'Codex', signal }),
        );
    const wait = (args: object = {}, signal?: AbortSignal) =>
        call('await_output', { timeout: 1, ...args }, signal);
    const assertReleased = () => {
        for (const stream of [
            parsed,
            changed$,
            cancelWaits$,
            tab.destroyed$,
            tab.sessionChanged$,
            tab.session.closed$,
            tab.frontend.alternateScreenActive$,
        ]) {
            assert.equal(stream.observed, false);
        }
    };
    return {
        call,
        wait,
        assertReleased,
        registry,
        tools,
        settings,
        tab,
        lines,
        wrapped,
        active,
        marks,
        parsed,
        changed$,
        cancelWaits$,
        audits,
    };
}

test('读取来源可区分选区、屏幕、全部历史、命令范围和增量，位置失效不泄露历史', async () => {
    const f = fixture(['old', '$ cmd', 'part', 'result', 'tail']);
    f.active.cursorY = 1;
    f.active.viewportY = 2;
    f.tab.frontend.xterm.rows = 2;
    f.wrapped.add(2);
    f.tab.frontend.getSelection = () => '  foo\nbar';
    const read = (source: string, extra = {}) => f.call('read_terminal', { source, ...extra });
    await assert.rejects(read('last_command'), { code: 'command_unavailable' });
    await assert.rejects(read('incremental'), { code: 'invalid_args' });
    await assert.rejects(read('unknown'), { code: 'invalid_args' });
    f.registry.markReadAnchor(f.tab);
    assert.equal((await read('selection', { lines: 1 })).text, '  foo');
    assert.equal((await read('screen')).text, 'part\nresult');
    assert.equal((await read('auto')).text, '$ cmd\npart\nresult\ntail');
    const previous = await read('scrollback');
    assert.equal(previous.text, f.lines.join('\n'));
    assert.equal((await read('last_command')).text, 'result\ntail');
    f.lines.push('next');
    assert.equal((await read('incremental', { cursor: previous.cursor })).text, 'next');
    f.registry.resetSession(f.tab);
    await assert.rejects(read('last_command'), { code: 'command_unavailable' });
});

test('普通屏幕与旧版可视读取的游标可以接续增量，空白尾行不计为输出', async () => {
    for (const opts of [{ source: 'screen' }, { include_scrollback: false }]) {
        const f = fixture(['earlier', 'result', '$ ', '', '']);
        f.active.cursorY = 2;
        const snapshot = await f.call('read_terminal', { ...opts, lines: 2 });
        assert.equal(snapshot.text, 'result\n$ ');
        const delta = () =>
            f.call('read_terminal', { source: 'incremental', cursor: snapshot.cursor });
        const idle = await delta();
        assert.equal(idle.cursor_invalid, undefined);
        assert.equal(idle.lines_returned, 0);
        f.lines[3] = 'new';
        assert.equal((await delta()).text, 'new');
        f.registry.resetSession(f.tab);
        assert.equal((await delta()).cursor_invalid, true);
    }
});

test('可视游标跟随滚动裁剪，不能把备用屏幕游标用于普通历史', async () => {
    const f = fixture(['old', 'line', 'end']);
    f.active.cursorY = 2;
    const { cursor } = await f.call('read_terminal', { source: 'screen' });
    f.lines.shift();
    f.lines.push('next');
    for (const marker of f.marks) marker.line--;
    const delta = await f.call('read_terminal', { source: 'incremental', cursor });
    assert.equal(delta.cursor_invalid, undefined);
    assert.equal(delta.text, 'next');
    f.active.type = 'alternate';
    const alt = await f.call('read_terminal', { source: 'screen' });
    f.active.type = 'normal';
    const invalid = await f.call('read_terminal', { source: 'incremental', cursor: alt.cursor });
    assert.equal(invalid.cursor_invalid, true);
});

test('多模式搜索支持排除和大小写，合并共享上下文，计数按逻辑行去重且不返回正文', async () => {
    const f = fixture([
        'ERROR old',
        '$ ERROR',
        'Error 1',
        'between',
        'exceptION 2',
        'DEBUG error 3',
        'end',
    ]);
    f.active.cursorY = 1;
    f.registry.markReadAnchor(f.tab);
    const query = {
        patterns: ['error', 'exception', '1'],
        ignore_case: true,
        exclude: ['debug'],
        scope: 'last_command',
    };
    const search = (args: object) => f.call('search_terminal', args);
    const found = await search({ ...query, before: 1, after: 1, direction: 'forward' });
    assert.deepEqual(found.matches, [
        { line: 3, text: 'Error 1', before: [], after: ['between'] },
        { line: 5, text: 'exceptION 2', before: [], after: [] },
    ]);
    assert.equal(found.lines_returned, 3);
    f.settings.maxReadLines = 1;
    assert.deepEqual(await search({ ...query, limit: 1, count_only: true }), {
        count: 2,
        lines_returned: 0,
        alt_screen: false,
    });
    f.active.viewportY = 3;
    f.tab.frontend.xterm.rows = 2;
    assert.equal(
        (await search({ patterns: ['^ex.*2$'], regex: true, ignore_case: true, scope: 'screen' }))
            .matches[0].line,
        5,
    );
    assert.equal((await search({ keyword: '.*', ignore_case: true })).matches.length, 0);
    for (const args of [
        {},
        { patterns: [] },
        { keyword: 'x', patterns: ['x'] },
        { keyword: '[', regex: true },
        { keyword: 'x', exclude: [1] },
        { keyword: 'x', scope: 'not-valid' },
    ])
        await assert.rejects(search(args), { code: 'invalid_args' });
});

test('同一会话的 OSC 133 和 633 边界可重读，退出码为零或非零均原样返回，命令范围不包含后续提示符', async () => {
    for (const protocol of [133, 633]) {
        const f = fixture(['old', '$ cmd', 'out', 'done$ next', 'unrelated']);
        const marker = (value: string) => f.registry.recordShellMarker(f.tab, protocol, value);
        f.active.cursorY = 1;
        f.registry.markReadAnchor(f.tab);
        const pending = f.wait({ condition: 'exit' });
        marker('D;0');
        f.active.cursorY = 2;
        marker('C;aid=5');
        f.registry.recordShellMarker(f.tab, protocol === 133 ? 633 : 133, 'D;2;aid=5');
        marker('D;4;aid=6');
        f.active.cursorY = 3;
        f.active.cursorX = 4;
        const code = protocol === 133 ? 7 : 0;
        marker('D;' + code + ';aid=5');
        marker('D;9');
        const exited = await pending;
        assert.equal(exited.completed, true);
        assert.equal(exited.exit_code, code);
        assert.ok(exited.duration_ms >= 0);
        assert.deepEqual(await f.wait({ condition: 'exit' }), exited);
        const last = await f.call('read_terminal', { source: 'last_command' });
        assert.deepEqual(last.term_cursor, { x: 4, y: 3 });
        assert.equal(last.text, 'out\ndone');
        assert.equal(last.exit_code, code);
        const result = await f.call('search_terminal', {
            scope: 'last_command',
            patterns: ['next', 'unrelated', 'out'],
        });
        assert.deepEqual(
            result.matches.map((m: any) => m.text),
            ['out'],
        );
        f.registry.resetSession(f.tab);
        assert.equal(f.marks.size, 0);
        f.assertReleased();
    }
});

test('缺少标记、缺码、过期命令或切换会话均不会伪造成功', async () => {
    const f = fixture();
    const marker = (value: string) => f.registry.recordShellMarker(f.tab, 133, value);
    marker('D;0');
    const missing = await f.wait({ condition: 'exit', timeout: 0.01 });
    assert.equal(missing.timed_out, true);
    assert.equal(missing.exit_code, null);
    assert.equal(missing.completed, null);
    for (const status of ['D', 'D;invalid', 'D;999']) {
        marker('C');
        marker(status);
        const r = await f.wait({ condition: 'exit' });
        assert.equal(r.completed, true);
        assert.equal(r.exit_code, null);
    }
    f.registry.markReadAnchor(f.tab);
    const old = f.wait({ condition: 'exit' });
    f.registry.markReadAnchor(f.tab);
    marker('C');
    marker('D;0');
    assert.equal((await old).status, 'superseded');
    f.registry.markReadAnchor(f.tab);
    const pending = f.wait({ condition: 'exit' });
    f.tab.sessionChanged$.next(null);
    assert.equal((await pending).exit_code, null);
    f.assertReleased();
});

test('三个工具均受读取权限控制，未授权时不会接触终端或泄露请求内容', async () => {
    const f = fixture();
    f.settings.allowReadTerminal = false;
    f.tab.frontend.getSelection = () => assert.fail('不得读取选区');
    for (const tool of ['read_terminal', 'search_terminal', 'await_output']) {
        await assert.rejects(f.call(tool, { keyword: 'private' }), { code: 'read_disabled' });
        assert.equal(f.audits.at(-1).result, 'denied');
    }
    assert.ok(!JSON.stringify(f.audits).includes('private'));
    f.assertReleased();
});

test('空选区、缩进和跨平台换行保持明确，超长选区只返回前 N 行', async () => {
    const f = fixture(['unrelated'], 2);
    assert.deepEqual(await f.call('read_terminal', { source: 'selection' }), {
        text: '',
        has_selection: false,
        lines_returned: 0,
        truncated: false,
    });
    f.tab.frontend.getSelection = () => '  选中  \r\n保留\r\n不返回';
    assert.deepEqual(await f.call('read_terminal', { source: 'selection' }), {
        text: '  选中  \n保留',
        has_selection: true,
        lines_returned: 2,
        truncated: true,
    });
    assert.equal(f.audits.at(-1).caller, 'Codex');
    assert.ok(!JSON.stringify(f.audits).includes('选中'));
});

test('完整缓冲区双向搜索按字面匹配，命中和上下文合计不能突破行数上限', async () => {
    const f = fixture(['head', 'A.B 1', 'one', 'A-B 2', 'two', 'A.B 3', 'tail'], 3);
    const search = (args: object) => f.call('search_terminal', { keyword: 'A.B', ...args });
    const latest = await search({ before: 1, after: 1, limit: 1 });
    assert.deepEqual(latest.matches, [
        { line: 6, text: 'A.B 3', before: ['two'], after: ['tail'] },
    ]);
    assert.equal(latest.truncated, true);
    const both = await search({ direction: 'forward', before: 10, after: 10 });
    assert.equal(both.lines_returned, 3);
    assert.deepEqual(
        both.matches.map((m: any) => m.line),
        [2, 6],
    );
    assert.equal(both.truncated, true);
    f.active.type = 'alternate';
    f.wrapped.add(2);
    const wrapped = await search({ keyword: '1one' });
    assert.equal(wrapped.alt_screen, true);
    assert.equal(wrapped.matches[0].text, 'A.B 1one');
    assert.equal(wrapped.lines_returned, 2);
    f.settings.maxReadLines = 1;
    const clipped = await search({ keyword: 'one' });
    assert.deepEqual(clipped.matches, [{ line: 3, text: 'one', before: [], after: [] }]);
    assert.equal(clipped.truncated, true);
    assert.deepEqual((await search({ keyword: 'missing' })).matches, []);
    assert.ok(!JSON.stringify(f.audits).includes('A.B'));
});

test('等待在命令很快返回时检查锚点之后的日志，跳过回显和旧结果', async () => {
    const f = fixture(['BUILD FAILURE', '$ grep FAILURE', 'Started TestApplication', 'done'], 1);
    f.active.cursorY = 1;
    f.registry.markReadAnchor(f.tab);
    const result = await f.wait({
        patterns: ['FAILURE', 'Started .*Application'],
        include_output: true,
    });
    assert.equal(result.status, 'matched');
    assert.equal(result.matched_pattern, 'Started .*Application');
    assert.equal(result.output.text, 'done');
    assert.equal(result.timed_out, false);
    f.assertReleased();
});

test('等待开始后才到达的命令回显也不能触发匹配', async () => {
    const f = fixture();
    f.registry.markReadAnchor(f.tab);
    const result = f.wait({ patterns: ['FAILURE', 'SUCCESS'] });
    f.lines[0] = '$ grep FAILURE';
    f.parsed.next();
    f.lines.push('SUCCESS');
    f.parsed.next();
    assert.equal((await result).matched_pattern, 'SUCCESS');
    f.assertReleased();
});

test('无锚点时忽略既有行，后续解析可识别跨块写入和原行更新', async () => {
    const f = fixture(['old success', 'start']);
    const result = f.wait({ patterns: ['success', '[done]'], regex: false });
    f.parsed.next();
    f.lines[1] = 'doing [do';
    f.parsed.next();
    f.lines[1] += 'ne]';
    f.parsed.next();
    assert.deepEqual(await result, {
        status: 'matched',
        matched_pattern: '[done]',
        timed_out: false,
    });
    f.assertReleased();
});

test('快速滚动后即使输出超过单次读取上限也不漏掉较早的匹配行', async () => {
    const f = fixture(['start'], 1);
    const result = f.wait({ patterns: ['error'], include_output: true });
    f.lines.push('error', 'more', 'done');
    f.active.baseY = 3;
    f.parsed.next();
    assert.equal((await result).status, 'matched');
    assert.equal((await result).output.text, 'done');
    f.assertReleased();
});

test('等待新输出区分未变内容与重复的新行，等待静默与退出全屏独立工作', async () => {
    const f = fixture(['repeat', 'repeat']);
    f.active.cursorY = 1;
    const pending = f.wait();
    f.parsed.next();
    for (const marker of f.marks) marker.line--;
    f.parsed.next();
    assert.equal((await pending).status, 'new_output');
    const idle = f.wait({ condition: 'idle', idle_ms: 10 });
    f.parsed.next();
    assert.equal((await idle).status, 'idle');
    const full = f.wait({ condition: 'alt_screen_exit' });
    f.tab.frontend.alternateScreenActive$.next(true);
    f.tab.frontend.alternateScreenActive$.next(false);
    assert.equal((await full).status, 'alt_screen_exit');
    f.assertReleased();
});

test('超时、断线和更换会话均正常结束，不读取新会话', async () => {
    const f = fixture();
    assert.deepEqual(await f.wait({ timeout: 0.01 }), { status: 'timed_out', timed_out: true });
    const closed = f.wait({ condition: 'disconnected', include_output: true });
    f.tab.session.closed$.next();
    assert.deepEqual(await closed, { status: 'disconnected', timed_out: false });
    const changed = f.wait({ include_output: true });
    f.tab.sessionChanged$.next(null);
    assert.deepEqual(await changed, { status: 'disconnected', timed_out: false });
    f.assertReleased();
});

test('取消、暂停、关闭与撤权立即释放订阅，等待期间不记录终端内容', async () => {
    for (const code of ['client_cancelled', 'paused', 'tab_closed', 'read_disabled']) {
        const f = fixture();
        const abort = new AbortController();
        const result = f.wait({ patterns: ['private'], include_output: true }, abort.signal);
        assert.equal(f.parsed.observed, true);
        if (code === 'client_cancelled') abort.abort();
        if (code === 'paused') f.cancelWaits$.next();
        if (code === 'tab_closed') f.tab.destroyed$.next();
        if (code === 'read_disabled') {
            f.settings.allowReadTerminal = false;
            f.changed$.next();
        }
        await assert.rejects(result, { code });
        f.assertReleased();
        assert.ok(!JSON.stringify(f.audits).includes('private'));
    }
});

test('非法参数不启动监听，过度回溯的正则不会无限阻塞终端', async () => {
    const f = fixture();
    for (const args of [
        { patterns: [] },
        { patterns: ['['] },
        { patterns: [42] },
        { timeout: 0 },
        { condition: 'other' },
        { idle_ms: 0 },
        { regex: 'no' },
        { include_output: 1 },
    ]) {
        await assert.rejects(f.wait(args), { code: 'invalid_args' });
    }
    for (const args of [
        { keyword: '' },
        { before: -1 },
        { after: 1.5 },
        { limit: 0 },
        { direction: 'down' },
    ]) {
        await assert.rejects(f.call('search_terminal', { keyword: 'test', ...args }), {
            code: 'invalid_args',
        });
    }
    const result = f.wait({ patterns: ['^(a+)+$'] });
    f.lines.push('a'.repeat(60) + '!');
    f.parsed.next();
    await assert.rejects(result, { code: 'pattern_error' });
    f.assertReleased();
});
