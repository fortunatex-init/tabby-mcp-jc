import { test } from 'node:test';
import assert from 'node:assert/strict';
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
    const settings = { ...new configModule.TabbyMcpConfigProvider().defaults.tabbyMcp };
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
    const write = (args: Record<string, unknown> = {}, signal?: AbortSignal) =>
        tools.call(
            'write_terminal',
            { tab_id, text: 'echo hello', explanation: '显示问候', ...args },
            { signal },
        );
    return { tools, settings, registry, tab, tab_id, sent, audits, control, write };
}

test('自动回车默认关闭，旧配置和非布尔请求均不会写入半条命令', async () => {
    const f = fixture();
    assert.equal(f.settings.allowAutoEnter, false);
    assert.equal(f.settings.confirmNonWhitelisted, true);
    const listed = await f.tools.call('list_tabs', {});
    assert.equal('auto_enter_allowed' in listed, false);
    assert.equal('auto_enter_allowed' in listed.tabs[0], false);
    for (const value of [false, undefined]) {
        f.settings.allowAutoEnter = value;
        await assert.rejects(f.write({ submit: true }), { code: 'auto_enter_disabled' });
        assert.deepEqual(f.audits.at(-1).error, 'auto_enter_disabled');
        assert.equal(f.audits.at(-1).submitted, false);
    }
    f.settings.allowAutoEnter = true;
    for (const submit of ['true', 1, null]) {
        await assert.rejects(f.write({ submit }), { code: 'invalid_args' });
    }
    assert.deepEqual(f.sent, []);
    assert.deepEqual(await f.tools.call('list_tabs', {}), listed);
});

test('调用未请求或显式关闭提交时只填入，并保留未提交输入保护', async () => {
    for (const args of [{}, { submit: false }]) {
        const f = fixture();
        f.settings.allowAutoEnter = true;
        f.settings.waitForEnter = true;
        const result = await f.write(args);
        assert.equal(result.submitted, false);
        assert.match(result.next_step, /await_enter/);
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

test('实际打开的非白名单确认弹窗会收到本次命令的提交模式', async t => {
    for (const [key, value] of Object.entries({
        window: new EventTarget(),
        document: { activeElement: null, hasFocus: () => false },
    })) {
        const previous = Object.getOwnPropertyDescriptor(globalThis, key);
        Object.defineProperty(globalThis, key, { configurable: true, value });
        t.after(() => {
            if (previous) Object.defineProperty(globalThis, key, previous);
            else Reflect.deleteProperty(globalThis, key);
        });
    }
    for (const submit of [true, false]) {
        const f = fixture();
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
});

test('确认期间撤销权限、暂停、断开、关闭或切换会话、用户输入均终止自动提交', async () => {
    for (const code of [
        'auto_enter_disabled',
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
                case 'auto_enter_disabled':
                    f.settings.allowAutoEnter = false;
                    break;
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
