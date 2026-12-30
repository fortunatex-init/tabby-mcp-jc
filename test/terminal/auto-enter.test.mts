import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { assertToolResult } from '../helpers/tool-result.mts';
import { Subject } from 'rxjs';
import { loadService } from '../helpers/load-service.mjs';

/** 保留真实工具、白名单和输入行状态，用内存终端记录一次调用交给宿主的字节。 */
const configModule = loadService('src/services/config.ts');
const { ToolsService } = loadService('src/services/tools.service.ts', {
    './config': configModule,
    '../components/modal-style': { mcpModalOptions: () => ({}) },
});
const { TabRegistryService } = loadService('src/services/tab-registry.service.ts');

function fixture() {
    const settings = {
        ...new configModule.TabbyMcpConfigProvider().defaults.tabbyMcp,
        allowWriteTerminal: true,
        allowSendKeys: true,
    };
    const sent: string[] = [];
    const audits: any[] = [];
    const registry = new TabRegistryService({});
    const tab = {
        session: { open: true },
        title: 'Test',
        //noinspection JSUnusedGlobalSymbols
        frontend: { supportsBracketedPaste: () => true },
        sendInput(data: string) {
            sent.push(data);
        },
    };
    const tab_id = registry.register(tab);
    registry.list = () => [{ id: tab_id, tab, active: true }];
    const control = { paused: false, syncFromFlag() {}, record() {}, cancelWaits$: new Subject() };
    const tools = new ToolsService(
        registry,
        { store: { tabbyMcp: settings } },
        {
            write(entry: unknown) {
                audits.push(entry);
            },
        },
        { run: (op: () => void) => op() },
        {},
        control,
    );
    const write = async (args: Record<string, unknown> = {}, signal?: AbortSignal) =>
        assertToolResult(
            'write_terminal',
            await tools.call(
                'write_terminal',
                { tab_id, text: 'echo hello', explanation: '显示问候', ...args },
                { signal },
            ),
        );
    return { tools, settings, registry, tab, tab_id, sent, audits, control, write };
}

/** 用同步回显模拟比宿主 sendInput 返回更快的本地命令。 */
function outputFixture() {
    const f = fixture();
    const rows = ['$ '];
    const parsed = new Subject<void>();
    const active = {
        type: 'normal',
        cursorX: 0,
        cursorY: 0,
        baseY: 0,
        get length() {
            return rows.length;
        },
        getLine(i: number) {
            return rows[i] === undefined ? undefined : { translateToString: () => rows[i] };
        },
    };
    const xterm = {
        buffer: { active },
        rows: 8,
        registerMarker: () => ({ line: active.cursorY, dispose() {} }),
        onWriteParsed(fn: () => void) {
            const sub = parsed.subscribe(fn);
            return { dispose: () => sub.unsubscribe() };
        },
    };
    Object.assign(f.tab.frontend, { xterm });
    Object.assign(f.tab, { frontendIsReady: true, destroyed$: new Subject<void>() });
    f.settings.allowReadTerminal = true;
    f.settings.allowAutoEnter = true;
    return { ...f, rows, parsed, active };
}

test('提交后等待命中或退出时不会漏掉同步输出，快照受行数限制，提交内容不增加脚本', async () => {
    for (const wait of [
        { patterns: ['result'] },
        { condition: 'exit' },
        { condition: 'new_output' },
    ]) {
        const f = outputFixture();
        f.tab.sendInput = (payload: string) => {
            f.sent.push(payload);
            f.rows[0] = '$ echo hello';
            f.active.cursorY = 1;
            f.registry.recordShellMarker(f.tab, 633, 'C');
            f.rows.push('first', 'result', '');
            f.active.cursorY = 3;
            f.registry.recordShellMarker(f.tab, 633, 'D;23');
            f.parsed.next();
        };
        const r = await f.write({
            submit: true,
            wait: { ...wait, include_output: true, lines: 1, timeout: 0.2 },
        });
        assert.deepEqual(f.sent, ['\x1b[200~echo hello\x1b[201~\r']);
        assert.equal(r.submitted, true);
        assert.ok(r.elapsed_ms >= 0);
        assert.equal(r.output.text, 'result');
        assert.equal(
            r.status,
            wait.patterns ? 'matched' : wait.condition === 'exit' ? 'exited' : 'new_output',
        );
        if (wait.condition === 'exit') assert.equal(r.exit_code, 23);
        if (wait.patterns) assert.equal(r.matched_pattern, 'result');
        assert.equal(f.parsed.observed, false);
    }
});

test('非法等待不会发送，手动提交与未授权读取仍保留原本的权限边界', async () => {
    const f = outputFixture();
    for (const wait of [
        null,
        1,
        [],
        { patterns: ['['] },
        { condition: 'bad' },
        { timeout: 0 },
        { lines: -1 },
        { include_output: 1 },
    ]) {
        await assert.rejects(f.write({ submit: true, wait }), { code: 'invalid_args' });
    }
    assert.deepEqual(f.sent, []);
    f.settings.allowReadTerminal = false;
    const wait = { condition: 'exit', include_output: true };
    const r = await f.write({ submit: true, wait });
    assert.equal(r.read_disabled, true);
    assert.equal(r.output, undefined);
    assert.equal(r.submitted, true);
    f.settings.allowAutoEnter = false;
    assert.equal((await f.write({ submit: true, wait })).status, 'awaiting_enter');
    assert.equal(f.sent.length, 2);
    assert.ok(!f.sent[1].endsWith('\r'));
    assert.equal(f.parsed.observed, false);
});

test('超时、暂停和撤销读取不重发，取消后返回已提交的事实并释放等待', async () => {
    for (const status of ['timed_out', 'paused', 'read_disabled', 'client_cancelled']) {
        const f = outputFixture();
        const abort = new AbortController();
        const pending = f.write(
            { submit: true, wait: { patterns: ['x'], timeout: 0.05, include_output: true } },
            abort.signal,
        );
        if (status === 'paused') f.control.cancelWaits$.next();
        if (status === 'client_cancelled') abort.abort();
        if (status === 'read_disabled') {
            f.settings.allowReadTerminal = false;
            f.parsed.next();
        }
        const r = await pending;
        assert.equal(r.status, status);
        assert.equal(r.submitted, true);
        assert.equal(f.sent.length, 1);
        if (status !== 'timed_out') assert.equal(r.output, undefined);
        assert.equal(f.parsed.observed, false);
    }
});

test('自动回车关闭或旧配置缺少权限时，提交请求只填入命令并返回权限', async () => {
    for (const value of [false, undefined]) {
        const f = fixture();
        assert.equal(f.settings.allowAutoEnter, false);
        assert.equal(f.settings.confirmNonWhitelisted, true);
        f.settings.allowAutoEnter = value;
        const result = await f.write({ submit: true, text: 'echo hello\r\n' });
        assert.equal(result.auto_enter_allowed, false);
        assert.equal(result.submitted, false);
        assert.deepEqual(f.sent, ['\x1b[200~echo hello\x1b[201~']);
        assert.equal(f.audits.at(-1).result, 'ok');
        assert.equal(f.audits.at(-1).submitted, false);
    }
});

test('非布尔提交请求不会写入，标签列表的全局权限随设置刷新', async () => {
    const f = fixture();
    const listed = await f.tools.call('list_tabs', {});
    assert.equal('auto_enter_allowed' in listed, false);
    assert.equal('auto_enter_allowed' in listed.tabs[0], false);
    f.settings.allowAutoEnter = true;
    for (const submit of ['true', 1, null]) {
        await assert.rejects(f.write({ submit }), { code: 'invalid_args' });
    }
    assert.deepEqual(f.sent, []);
    assert.deepEqual(listed.permissions, {
        allow_write_terminal: true,
        allow_send_keys: true,
        allow_list_profiles: false,
        allow_connect_tab: false,
        allow_close_tab: false,
        allow_list_files: false,
        allow_read_skills: false,
        allow_save_skill: false,
        allow_read_terminal: false,
        allow_auto_enter: false,
        allow_wait_enter: true,
        allow_upload_file: false,
        allow_download_file: false,
        max_read_lines: 200,
    });
    Object.assign(f.settings, {
        allowReadTerminal: true,
        waitForEnter: true,
        allowUploadFile: true,
        allowDownloadFile: true,
        maxReadLines: 49.5,
    });
    assert.deepEqual((await f.tools.call('list_tabs', {})).permissions, {
        allow_write_terminal: true,
        allow_send_keys: true,
        allow_list_profiles: false,
        allow_connect_tab: false,
        allow_close_tab: false,
        allow_list_files: false,
        allow_read_skills: false,
        allow_save_skill: false,
        allow_read_terminal: true,
        allow_auto_enter: true,
        allow_wait_enter: false,
        allow_upload_file: true,
        allow_download_file: true,
        max_read_lines: 49,
    });
});

test('写入关闭时不再等待回车，已开始的等待也会取消，不清空保存的偏好', async () => {
    const f = outputFixture();
    const changed$ = new Subject<void>();
    f.tools.config.changed$ = changed$;
    f.settings.allowAutoEnter = false;
    f.settings.waitForEnter = true;
    const wait = () => f.tools.call('await_enter', { tab_id: f.tab_id });
    const pending = wait();
    f.settings.allowWriteTerminal = false;
    changed$.next();
    await assert.rejects(pending, { code: 'wait_disabled' });
    assert.equal(assertToolResult('await_enter', await wait()).wait_disabled, true);
    assert.equal(f.settings.waitForEnter, true);
    assert.equal((await f.tools.call('list_tabs', {})).permissions.allow_wait_enter, false);
    f.settings.allowWriteTerminal = true;
    assert.equal((await f.tools.call('list_tabs', {})).permissions.allow_wait_enter, true);
});

test('旧配置双关时默认等待，切到自动回车会撤销等待且禁止新的等待', async () => {
    const f = outputFixture();
    const changed$ = new Subject<void>();
    f.tools.config.changed$ = changed$;
    f.settings.allowAutoEnter = false;
    f.settings.waitForEnter = false;
    const wait = () => f.tools.call('await_enter', { tab_id: f.tab_id });
    assert.equal((await f.tools.call('list_tabs', {})).permissions.allow_wait_enter, true);
    const pending = wait();
    f.settings.allowAutoEnter = true;
    changed$.next();
    await assert.rejects(pending, { code: 'wait_disabled' });
    assert.equal((await wait()).wait_disabled, true);
    assert.equal((await f.tools.call('list_tabs', {})).permissions.allow_wait_enter, false);
});

test('调用未请求或显式关闭提交时只填入，并保留未提交输入保护', async () => {
    for (const args of [{}, { submit: false }]) {
        const f = fixture();
        f.settings.allowAutoEnter = true;
        f.settings.waitForEnter = true;
        const result = await f.write(args);
        assert.equal(result.auto_enter_allowed, true);
        assert.equal(result.submitted, false);
        assert.equal(result.next_step, undefined);
        assert.deepEqual(f.sent, ['\x1b[200~echo hello\x1b[201~']);
        assert.equal(f.audits.at(-1).submitted, false);
        await assert.rejects(f.write({ submit: true }), { code: 'pending_input' });
        assert.equal(f.sent.length, 1);
    }
});

test('免弹窗的写入只检查一次提交权限及输入行，等待确认后会再次核对', async () => {
    for (const needsConfirmation of [false, true]) {
        const f = fixture();
        let permissionChecks = 0;
        let inputChecks = 0;
        Object.defineProperty(f.settings, 'allowAutoEnter', {
            get() {
                permissionChecks++;
                return true;
            },
        });
        f.registry.judgeLine = () => {
            inputChecks++;
            return null;
        };
        f.tools.confirm = async () => ({ confirmed: true });
        await f.write({
            submit: true,
            text: needsConfirmation ? 'example-tool --status' : 'echo hello',
        });
        assert.equal(permissionChecks, needsConfirmation ? 2 : 1);
        assert.equal(inputChecks, needsConfirmation ? 2 : 1);
    }
});

test('前端不提供或拒绝行标记时仍可写入，增量读取会明确回退到快照', async () => {
    for (const registerMarker of [
        undefined,
        () => {
            throw new Error('marker unavailable');
        },
    ]) {
        const f = fixture();
        f.settings.allowReadTerminal = true;
        const lines = ['one', 'two', 'prompt'];
        const active = {
            type: 'normal',
            length: 3,
            cursorY: 2,
            cursorX: 0,
            baseY: 0,
            getLine: (i: number) => ({ translateToString: () => lines[i] }),
        };
        Object.assign(f.tab.frontend, { xterm: { registerMarker, buffer: { active } } });
        Object.assign(f.tab, { frontendIsReady: true });
        assert.equal((await f.write()).submitted, false);
        assert.equal(f.sent.length, 1);
        const previous = await f.tools.call('read_terminal', { tab_id: f.tab_id });
        lines.splice(0, 3, 'two', 'three', 'prompt');
        const current = await f.tools.call('read_terminal', {
            tab_id: f.tab_id,
            cursor: previous.cursor,
        });
        assert.equal(current.cursor_invalid_reason, 'cursor_tracking_unavailable');
        assert.equal(current.text, 'two\nthree\nprompt');
    }
});

test('显式提交只发送一次可信回车且保留读取锚点，不产生用户回车事件', async () => {
    for (const bracketed of [true, false]) {
        const f = fixture();
        f.settings.allowAutoEnter = true;
        f.settings.allowReadTerminal = true;
        f.settings.waitForEnter = true;
        f.tab.frontend.supportsBracketedPaste = () => bracketed;
        let anchorAt = -1;
        f.registry.markReadAnchor = () => {
            anchorAt = f.sent.length;
        };
        const result = await f.write({ submit: true, text: 'echo hello\r\n' });
        assert.equal(anchorAt, 0);
        assert.deepEqual(f.sent, [bracketed ? '\x1b[200~echo hello\x1b[201~\r' : 'echo hello\r']);
        assert.equal(result.auto_enter_allowed, true);
        assert.equal(result.submitted, true);
        assert.equal(result.sanitized, true);
        assert.match(result.next_step, /read_terminal/);
        assert.doesNotMatch(result.next_step, /await_enter/);
        assert.equal(f.registry.judgeLine(f.tab), null);
        assert.equal(f.registry.takePendingEnter(f.tab), false);
        assert.equal(f.audits.at(-1).submitted, true);
        assert.equal(f.audits.at(-1).text, 'echo hello');
    }
});

test('默认白名单确认区分填写和提交，拒绝不会写入，批准只发一次', async () => {
    for (const submit of [true, false]) {
        const f = fixture();
        f.settings.allowAutoEnter = true;
        const prompts: boolean[] = [];
        let accepted = false;
        f.tools.confirm = async (...params: unknown[]) => {
            prompts.push(params[5] as boolean);
            return { confirmed: accepted };
        };
        const request = { text: 'example-tool --status', submit };
        await assert.rejects(f.write(request), { code: 'user_declined' });
        assert.deepEqual(f.sent, []);
        assert.equal(f.audits.at(-1).result, 'denied');
        accepted = true;
        const result = await f.write(request);
        assert.deepEqual(prompts, [submit, submit]);
        assert.equal(result.needed_confirmation, true);
        assert.equal(result.submitted, submit);
        assert.deepEqual(f.sent, [
            '\x1b[200~example-tool --status\x1b[201~' + (submit ? '\r' : ''),
        ]);
        assert.equal(f.audits.at(-1).confirmed, true);
        assert.equal(f.audits.at(-1).submitted, submit);
    }
});

/** 模拟审批所在的窗口，分别记录任务栏闪烁和主动请求焦点的调用。 */
function approvalWindow(t: TestContext, focused = false) {
    const events = new EventTarget();
    const flashes: boolean[] = [];
    const focus = t.mock.fn();
    const win = {
        flashFrame: (flag: boolean) => flashes.push(flag),
        isFocused: () => focused,
        focus,
    };
    const host = { getWindow: () => win, bringToFront: focus };
    const doc = {
        activeElement: null as { isConnected: boolean; focus: () => void } | null,
        hasFocus: () => focused,
    };
    for (const [key, value] of Object.entries({
        window: events,
        document: doc,
    })) {
        const previous = Object.getOwnPropertyDescriptor(globalThis, key);
        Object.defineProperty(globalThis, key, { configurable: true, value });
        t.after(() => {
            if (previous) Object.defineProperty(globalThis, key, previous);
            else Reflect.deleteProperty(globalThis, key);
        });
    }
    return {
        host,
        flashes,
        focus,
        doc,
        setFocused(value: boolean) {
            focused = value;
            events.dispatchEvent(new Event(value ? 'focus' : 'blur'));
        },
    };
}

test('实际打开的非白名单确认弹窗会收到本次命令的提交模式', async t => {
    const ui = approvalWindow(t, true);
    for (const submit of [true, false]) {
        const f = fixture();
        f.tools.hostWindow = ui.host;
        f.settings.allowAutoEnter = true;
        const instance: { submit?: boolean; command?: string } = {};
        f.tools.ngbModal = {
            open: () => ({ componentInstance: instance, result: Promise.resolve(true) }),
        };
        await f.write({ text: 'example-tool --status', submit });
        assert.equal(instance.submit, submit);
        assert.equal(instance.command, 'example-tool --status');
        assert.equal(f.sent.length, 1);
    }
    assert.deepEqual(ui.flashes, []);
});

test('后台命令审批只闪烁任务栏，回到前台即停止，切走不重复提醒', async t => {
    const ui = approvalWindow(t);
    const f = fixture();
    f.tools.hostWindow = ui.host;
    const decision = Promise.withResolvers<boolean>();
    const instance: { running?: boolean } = {};
    f.tools.ngbModal = {
        open: () => ({ componentInstance: instance, result: decision.promise }),
    };
    const pending = f.write({ text: 'example-tool --status' });
    assert.deepEqual(ui.flashes, [true]);
    assert.equal(instance.running, false);
    assert.deepEqual(f.sent, []);
    ui.setFocused(true);
    assert.equal(instance.running, true);
    assert.deepEqual(ui.flashes, [true, false]);
    ui.setFocused(false);
    decision.resolve(false);
    await assert.rejects(pending, { code: 'user_declined' });
    assert.deepEqual(ui.flashes, [true, false]);
    assert.equal(ui.focus.mock.callCount(), 0);
});

test('并发审批共用提醒，断开和暂停清理最后一个请求后停止闪烁且不抢焦点', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const ui = approvalWindow(t);
    ui.doc.activeElement = { isConnected: true, focus: ui.focus };
    const f = fixture();
    f.tools.hostWindow = ui.host;
    f.tools.ngbModal = {
        open() {
            const decision = Promise.withResolvers<boolean>();
            return { componentInstance: {}, result: decision.promise, dismiss: decision.reject };
        },
    };
    const ac = new AbortController();
    const args = { text: 'example-tool --status' };
    const first = f.write(args, ac.signal);
    const second = f.write(args);
    ac.abort();
    await assert.rejects(first, { code: 'client_cancelled' });
    assert.deepEqual(ui.flashes, [true]);
    f.control.cancelWaits$.next();
    await assert.rejects(second, { code: 'paused' });
    await assert.rejects(f.write(args, ac.signal), { code: 'client_cancelled' });
    t.mock.timers.tick(250);
    assert.deepEqual(ui.flashes, [true, false]);
    assert.equal(ui.focus.mock.callCount(), 0);
    assert.deepEqual(f.sent, []);
});

test('宿主闪烁接口异常不影响原有审批和命令写入', async t => {
    approvalWindow(t);
    const f = fixture();
    f.tools.hostWindow = {
        getWindow() {
            throw new Error('window unavailable');
        },
    };
    f.tools.ngbModal = {
        open: () => ({ componentInstance: {}, result: Promise.resolve(true) }),
    };
    await f.write({ text: 'example-tool --status' });
    assert.equal(f.sent.length, 1);
});

test('确认期间自动回车权限变化时只填入命令，并返回实际写入时的权限', async () => {
    for (const [before, after] of [
        [true, false],
        [false, false],
        [false, true],
    ]) {
        const f = fixture();
        f.settings.allowAutoEnter = before;
        f.tools.confirm = async (...params: unknown[]) => {
            assert.equal(params[5], before);
            f.settings.allowAutoEnter = after;
            return { confirmed: true };
        };
        const result = await f.write({ text: 'example-tool --status', submit: true });
        assert.equal(result.auto_enter_allowed, after);
        assert.equal(result.submitted, false);
        assert.equal(result.needed_confirmation, true);
        assert.deepEqual(f.sent, ['\x1b[200~example-tool --status\x1b[201~']);
        assert.equal(f.audits.at(-1).confirmed, true);
        assert.equal(f.audits.at(-1).submitted, false);
    }
});

test('确认期间暂停、断开、关闭或切换会话、用户输入均终止写入', async () => {
    for (const code of [
        'paused',
        'client_cancelled',
        'session_closed',
        'session_changed',
        'tab_closed',
        'pending_input',
    ]) {
        const f = fixture();
        f.settings.allowAutoEnter = true;
        const ac = new AbortController();
        f.tools.confirm = async () => {
            switch (code) {
                case 'paused':
                    f.control.paused = true;
                    break;
                case 'client_cancelled':
                    ac.abort();
                    break;
                case 'session_closed':
                    f.tab.session.open = false;
                    break;
                case 'session_changed':
                    f.tab.session = { open: true };
                    break;
                case 'tab_closed':
                    //noinspection ES6MissingAwait
                    f.registry.unregister(f.tab);
                    break;
                case 'pending_input':
                    f.registry.recordInput(f.tab, Buffer.from('draft'), 'user');
                    break;
            }
            return { confirmed: true };
        };
        await assert.rejects(f.write({ text: 'example-tool --status', submit: true }, ac.signal), {
            code,
        });
        assert.deepEqual(f.sent, []);
    }
});

test('特殊按键须确认且只发送枚举字节，不发送回车或粘贴边界', async () => {
    for (const [key, data] of Object.entries({
        'Ctrl+C': '\x03',
        'Ctrl+D': '\x04',
        'Ctrl+U': '\x15',
        Esc: '\x1b',
        q: 'q',
    })) {
        const f = outputFixture();
        f.settings.allowAutoEnter = false;
        f.active.type = 'alternate';
        f.tools.confirm = async (_title, _type, value, explanation, check, submit) => {
            assert.equal(value, key);
            assert.equal(check.action, 'send_keys');
            assert.equal(explanation, '退出程序');
            assert.equal(submit, false);
            return { confirmed: true };
        };
        const args = { tab_id: f.tab_id, key, explanation: '退出程序' };
        const sent = await f.tools.call('send_keys', args, { caller: 'test' });
        assert.deepEqual(assertToolResult('send_keys', sent), {
            ok: true,
            sent: true,
            key,
        });
        assert.deepEqual(f.sent, [data]);
        assert.equal(f.registry.judgeLine(f.tab), null);
        assert.equal(f.audits.at(-1).caller, 'test');
        assert.equal(f.audits.at(-1).text, key);
        assert.equal(f.audits.at(-1).confirmed, true);
    }
});

test('拒绝回车、任意文本、继承属性和空说明，审批拒绝或目标改变后不发按键', async () => {
    const f = outputFixture();
    const send = (key: unknown, explanation = '中断任务') =>
        f.tools.call('send_keys', { tab_id: f.tab_id, key, explanation });
    for (const key of ['Enter', '\r', 'Ctrl+J', 'constructor', '__proto__', 'q\n', ['q'], null]) {
        await assert.rejects(send(key), { code: 'invalid_args' });
    }
    await assert.rejects(send('Ctrl+C', ' '), { code: 'invalid_args' });
    for (const [code, outcome] of Object.entries({
        user_declined: { feedback: '不要中断' },
        confirm_timeout: { timedOut: true },
        paused: { paused: true },
        client_cancelled: { clientGone: true },
    })) {
        f.tools.confirm = async () => ({ confirmed: false, ...outcome });
        await assert.rejects(send('Ctrl+C'), { code });
        assert.equal(f.audits.at(-1).error, code);
    }
    f.tools.confirm = async () => {
        f.registry.recordInput(f.tab, Buffer.from('typed'), 'user');
        return { confirmed: true };
    };
    await assert.rejects(send('Ctrl+C'), { code: 'target_changed' });
    await assert.rejects(send('Ctrl+D'), { code: 'pending_input' });
    f.tools.confirm = async () => {
        f.tab.session = { open: true };
        return { confirmed: true };
    };
    await assert.rejects(send('Ctrl+C'), { code: 'session_changed' });
    assert.deepEqual(f.sent, []);
});

test('Ctrl+C 保留原命令的退出码和等待者，审批期间原命令结束则不发送', async () => {
    const f = outputFixture();
    const send = () =>
        f.tools.call('send_keys', { tab_id: f.tab_id, key: 'Ctrl+C', explanation: '停止跟踪日志' });
    const marker = (value: string) => f.registry.recordShellMarker(f.tab, 133, value);
    marker('C');
    const original = f.registry.command(f.tab);
    const waiting = f.tools.call('await_output', {
        tab_id: f.tab_id,
        condition: 'exit',
        timeout: 2,
    });
    f.tools.confirm = async () => ({ confirmed: true });
    await send();
    marker('D;130');
    assert.equal(f.registry.command(f.tab), original);
    assert.equal(original.result.exit_code, 130);
    assert.equal((await waiting).exit_code, 130);
    marker('C');
    f.tools.confirm = async () => {
        marker('D;0');
        return { confirmed: true };
    };
    await assert.rejects(send(), { code: 'target_changed' });
    assert.deepEqual(f.sent, ['\x03']);
});

test('按键弹窗显示真实动作，审批期间取消不会向终端发按键', async t => {
    const f = outputFixture();
    f.tools.hostWindow = approvalWindow(t, true).host;
    const instance: any = {};
    const decision = Promise.withResolvers<boolean>();
    f.tools.ngbModal = {
        open: () => ({
            componentInstance: instance,
            result: decision.promise,
            dismiss: () => decision.resolve(false),
        }),
    };
    const controller = new AbortController();
    const pending = f.tools.call(
        'send_keys',
        { tab_id: f.tab_id, key: 'Ctrl+C', explanation: '中断日志' },
        { signal: controller.signal },
    );
    assert.equal(instance.action, 'send_keys');
    assert.equal(instance.command, 'Ctrl+C');
    assert.equal(instance.submit, false);
    assert.ok(instance.tabTitle.includes(f.tab_id));
    controller.abort();
    await assert.rejects(pending, { code: 'client_cancelled' });
    assert.deepEqual(f.sent, []);
});

test('关闭写入优先于白名单和自动提交，确认期间撤权也不能写入或发送按键', async () => {
    const f = outputFixture();
    f.settings.allowWriteTerminal = false;
    await assert.rejects(f.write({ submit: true }), { code: 'write_disabled' });
    f.settings.allowWriteTerminal = true;
    f.tools.confirm = async () => {
        f.settings.allowWriteTerminal = false;
        f.settings.allowSendKeys = false;
        return { confirmed: true };
    };
    await assert.rejects(f.write({ text: 'example-tool --status', submit: true }), {
        code: 'write_disabled',
    });
    f.settings.allowSendKeys = true;
    await assert.rejects(
        f.tools.call('send_keys', { tab_id: f.tab_id, key: 'Ctrl+C', explanation: '中止' }),
        { code: 'send_keys_disabled' },
    );
    assert.deepEqual(f.sent, []);
    assert.equal(f.audits.at(-1).result, 'denied');
});
