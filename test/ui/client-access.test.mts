import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NEVER, of, Subject } from 'rxjs';
import { loadService } from '../helpers/load-service.mjs';

const LOCAL = '127.0.0.1';
const LAN = '192.0.2.20';
const PUBLIC = 'https://mcp.example.test';
const TOKEN = 'fixture-token-for-client-access';

const { TabbyMcpClientsTabComponent } = loadService(
    'src/components/settings/clientsTab.component.ts',
    {
        '../modal-style': loadService('src/components/modal-style.ts'),
        '../../core/http-endpoint': {
            DEFAULT_HTTP_PORT: 18765,
            //noinspection JSUnusedGlobalSymbols
            getLocalMcpUrl: (port: number) => `http://${LOCAL}:${port}/mcp`,
            readHttpPort: () => 18765,
            readBearerToken: () => '',
        },
    },
);

/** 复制、日志与系统状态使用内存替身，不读取真实 Token。 */
function clientAccess() {
    const client = { status: () => ({ installed: false }) };
    const http = {
        changed$: NEVER,
        status: 'running',
        liveBindHost: LOCAL as string | null,
        livePort: 18765,
        configuredPort: 18765,
        portOverridden: false,
        changePort: async (_port: number) => {},
        statusMessage: '',
        waitForConfiguredBinding: async () => {},
    };
    const control = { paused$: NEVER, paused: false };
    const clipboard: string[] = [];
    const notices: string[] = [];
    const errors: string[] = [];
    const audit: { text: string }[] = [];
    const config = {
        store: { tabbyMcp: { httpBindHost: '0.0.0.0', publicMcpUrl: PUBLIC } },
        save: async () => {},
    };
    const ui = new TabbyMcpClientsTabComponent(
        client,
        client,
        client,
        {
            notice: (note: string) => notices.push(note),
            error: (message: string) => errors.push(message),
            warning: (message: string) => errors.push(message),
            success: () => {},
        },
        null,
        config,
        null,
        { getTokenPlain: () => TOKEN },
        control,
        http,
        { write: (entry: { text: string }) => audit.push(entry) },
        { run: callback => callback() },
    );
    ui.copyText = async (text: string) => {
        clipboard.push(text);
        return true;
    };
    return { ui, http, control, clipboard, notices, errors, audit, config };
}

test('客户端页将 Codex 排在 Claude 前面，打开时默认选中 Codex', () => {
    const { ui } = clientAccess();
    assert.deepEqual(
        ui.clientOptions.map(({ id }: { id: string }) => id),
        ['codex', 'claude', 'cursor', 'other'],
    );
    assert.equal(ui.clientPill, 'codex');
    ui.ngOnDestroy();
});

test('离开其他客户端时重新遮盖凭证，切回不再显示明文', () => {
    const { ui } = clientAccess();
    for (const id of ['codex', 'claude', 'cursor']) {
        ui.selectClient('other');
        ui.tokenRevealed = true;
        ui.selectClient(id);
        assert.equal(ui.clientPill, id);
        ui.selectClient('other');
        assert.equal(ui.tokenRevealed, false);
        assert.notEqual(ui.tokenPreview, TOKEN);
    }
    ui.ngOnDestroy();
});

test('Markdown 弹窗使用脱敏配置，公网地址中的标记保持代码文本，关闭页面时回收弹窗', async () => {
    const { ui } = clientAccess();
    ui.selectClient('other');
    ui.addressKind = 'public';
    ui.publicUrlDraft = PUBLIC + '/<img src=x>';
    ui.tokenRevealed = true;
    const dialog = Promise.withResolvers<string>();
    let opens = 0;
    ui.modal = {
        open(_template, options) {
            opens++;
            assert.equal(options.ariaLabelledBy, 'mcp-preview-title');
            assert.equal(options.scrollable, true);
            return { result: dialog.promise, dismiss: () => dialog.reject('destroyed') };
        },
    };
    const opening = ui.openClientDialog({}, 'preview');
    await ui.openClientDialog({}, 'preview');
    assert.equal(opens, 1);
    assert.match(ui.previewHtml, /<h2>/);
    assert.match(ui.previewHtml, /<ol>/);
    assert.match(ui.previewHtml, /<pre><code class="language-json">/);
    assert.match(ui.previewHtml, /&lt;YOUR_TOKEN&gt;/);
    assert.doesNotMatch(ui.previewHtml, /<img/);
    assert.ok(!ui.previewHtml.includes(TOKEN));
    ui.ngOnDestroy();
    await opening;
    assert.equal(ui.clientDialog, undefined);
});

test('打开或取消凭证维护不重置，点重置仍需经过原确认框', async () => {
    const { ui } = clientAccess();
    ui.selectClient('other');
    let confirmations = 0;
    let rotations = 0;
    const plan = { label: 'test', detail: 'test' };
    ui.rotation = {
        previewClients: () => ({ codex: plan, cursor: plan, claude: plan, remote: plan }),
        rotate: async () => {
            rotations++;
            return { ok: true, fingerprint: 'test' };
        },
    };
    ui.confirm = { ask: async () => ++confirmations === 2 };
    for (const result of [undefined, 'reset', 'reset']) {
        ui.modal = { open: () => ({ result: Promise.resolve(result), hidden: of(undefined) }) };
        await ui.openClientDialog({}, 'maintenance');
        assert.equal(rotations, confirmations === 2 ? 1 : 0);
    }
    assert.equal(confirmations, 2);
    ui.ngOnDestroy();
});

test('维护弹窗完成关闭和焦点恢复后才二次确认，离开页面时放弃确认', async () => {
    for (const leave of [false, true]) {
        const { ui } = clientAccess();
        ui.selectClient('other');
        const hidden = new Subject<void>();
        const events: string[] = [];
        ui.modal = { open: () => ({ result: Promise.resolve('reset'), hidden, dismiss() {} }) };
        ui.rotateToken = () => events.push('confirm');
        const opening = ui.openClientDialog({}, 'maintenance');
        await new Promise(resolve => setTimeout(resolve, 0));
        assert.deepEqual(events, []);
        if (leave) ui.ngOnDestroy();
        // 模拟宿主在退出动画结束时排队恢复底层按钮焦点。
        setTimeout(() => events.push('focus'), 0);
        hidden.next();
        hidden.complete();
        await opening;
        assert.deepEqual(events, leave ? ['focus'] : ['focus', 'confirm']);
        if (!leave) ui.ngOnDestroy();
    }
});

test('重置前立即遮罩，服务提前发布新凭证时仍不可见，成功和异常都恢复操作', async () => {
    for (const fail of [false, true]) {
        const { ui, errors } = clientAccess();
        const pending = Promise.withResolvers<{ ok: boolean; fingerprint: string }>();
        const plan = { label: 'test', detail: 'test' };
        ui.tokenRevealed = true;
        ui.confirm = { ask: async () => true };
        const views: boolean[] = [];
        ui.zone = {
            run(fn) {
                fn();
                views.push(ui.rotating);
            },
        };
        ui.rotation = {
            previewClients: () => ({ codex: plan, cursor: plan, claude: plan, remote: plan }),
            rotate: () => {
                ui.mcp.getTokenPlain = () => 'next-credential-for-test';
                return pending.promise;
            },
        };
        const saving = ui.rotateToken();
        await Promise.resolve();
        assert.deepEqual(views, [true]);
        assert.equal(ui.tokenRevealed, false);
        assert.match(ui.tokenPreview, /^next•+test$/);
        if (fail) pending.reject(new Error('rotation failed'));
        else pending.resolve({ ok: true, fingerprint: 'fake' });
        await saving;
        assert.deepEqual(views, [true, false]);
        assert.match(ui.tokenPreview, /^next•+test$/);
        assert.deepEqual(errors, fail ? ['rotation failed'] : []);
        ui.ngOnDestroy();
    }
});

test('实际只监听回环时阻止局域网地址复制，配置值和 HTTP 运行状态不能覆盖该判断', async () => {
    const { ui, http, clipboard, notices, audit } = clientAccess();
    ui.addressKind = `lan:${LAN}`;

    assert.equal(ui.otherAvailable, true);
    assert.equal(ui.otherStatusLabel, 'HTTP 入口运行中');
    assert.equal(ui.copyRemoteDisabled, true);
    assert.match(ui.remoteCopyWarning, /仅监听本机/);
    await ui.copyRemoteInfo();
    assert.deepEqual(clipboard, []);
    assert.deepEqual(audit, []);
    assert.equal(notices.length, 1);
    assert.ok(notices.every(note => note.includes('仅监听本机')));

    ui.config.store.tabbyMcp.httpBindHost = LOCAL;
    http.liveBindHost = '0.0.0.0';
    http.livePort = 18766;
    assert.equal(ui.copyRemoteDisabled, false);
    assert.equal(ui.selectedMcpUrl, `http://${LAN}:18766/mcp`);
    await ui.copyRemoteInfo();
    assert.equal(clipboard.length, 1);
    assert.ok(clipboard[0].includes(`http://${LAN}:18766/mcp`));
    assert.match(clipboard[0], /局域网接入/);
});

test('凭证区显示明文时预览仍脱敏，实际复制仅在 JSON 中提供一次 Token', async () => {
    const { ui, clipboard } = clientAccess();
    ui.tokenRevealed = true;
    assert.equal(ui.tokenPreview, TOKEN);
    const preview = ui.remotePreview;
    assert.match(preview, /本机接入/);
    assert.ok(!preview.includes(TOKEN));
    await ui.copyRemoteInfo();
    assert.equal(clipboard[0].split(TOKEN).length, 2);
    assert.equal(clipboard[0].replace(TOKEN, '<YOUR_TOKEN>'), preview);
    ui.ngOnDestroy();
});

test('仅监听回环也可以为本机隧道复制接入信息，复制内容和日志取同一个地址', async () => {
    const { ui, clipboard, audit } = clientAccess();
    ui.addressKind = 'public';
    ui.publicUrlDraft = ` ${PUBLIC}/ `;
    ui.copyText = async (text: string) => {
        clipboard.push(text);
        ui.addressKind = 'loopback';
        return true;
    };

    assert.equal(ui.copyRemoteDisabled, false);
    assert.equal(ui.otherStatusLabel, 'HTTP 入口运行中');
    await ui.copyRemoteInfo();
    assert.ok(clipboard[0].includes(`"url": "${PUBLIC}/mcp"`));
    assert.ok(clipboard[0].includes(`Bearer ${TOKEN}`));
    assert.match(clipboard[0], /公网接入/);
    assert.equal(audit[0].text, `${PUBLIC}/mcp`);
    assert.ok(!JSON.stringify(audit).includes(TOKEN));
});

test('暂停、HTTP 异常或缺少 Token 时不生成凭证提示词', async () => {
    const { ui, http, control, clipboard, audit } = clientAccess();
    control.paused = true;
    assert.equal(ui.otherStatusLabel, 'HTTP 入口已暂停');
    assert.match(ui.remoteCopyWarning, /暂停/);
    await ui.copyRemoteInfo();

    control.paused = false;
    http.status = 'error';
    http.statusMessage = 'fixture error';
    assert.match(ui.remoteCopyWarning, /fixture error/);
    await ui.copyRemoteInfo();

    http.status = 'running';
    ui.mcp.getTokenPlain = () => '';
    assert.match(ui.remoteCopyWarning, /token/i);
    await ui.copyRemoteInfo();
    assert.deepEqual(clipboard, []);
    assert.deepEqual(audit, []);
});

test('端口草稿校验边界、环境变量覆盖、失败解锁及切换期间的互斥', async context => {
    const { ui, http, errors } = clientAccess();
    context.after(() => ui.ngOnDestroy());
    for (const value of ['', '0', '65536', '-1', '1.2', '1e3', ' ', '18765']) {
        ui.portDraft = value;
        assert.equal(ui.canApplyPort, false);
    }
    for (const value of ['1', '65535']) {
        ui.portDraft = value;
        assert.equal(ui.canApplyPort, true);
    }
    http.portOverridden = true;
    assert.equal(ui.canApplyPort, false);
    assert.match(ui.portHelp, /TABBY_MCP_HTTP_PORT/);
    http.portOverridden = false;
    const pending = Promise.withResolvers<void>();
    let attempts = 0;
    http.changePort = () => {
        attempts++;
        return pending.promise;
    };
    const applying = ui.applyPort();
    await ui.applyPort();
    await ui.setBindHost(LOCAL);
    assert.equal(ui.httpBindHost, '0.0.0.0');
    assert.equal(attempts, 1);
    pending.reject(Error('busy'));
    await applying;
    assert.deepEqual(errors, ['busy']);
    assert.equal(ui.httpPort, 18765);
    assert.equal(ui.canApplyPort, true);
});

test('应用后只为旧端口的已接入客户端询问同步，拒绝或部分失败均不回退新端口', async () => {
    for (const consent of [false, true]) {
        const { ui, http, errors } = clientAccess();
        const calls: number[][] = [];
        const original = ui.loopbackUrl;
        ui.codex = {
            status: () => ({ installed: true, recordedEndpoint: original }),
            syncPort: (...args: number[]) => {
                calls.push(args);
                return false;
            },
        };
        ui.cursorClient = {
            status: () => ({ installed: true, recordedEndpoint: PUBLIC }),
            syncPort: () => assert.fail(),
        };
        http.changePort = async port => {
            http.configuredPort = http.livePort = port;
        };
        ui.confirm = {
            ask: async (_title, body) => {
                assert.equal(ui.httpPort, 19000);
                assert.match(body, /Codex/);
                assert.doesNotMatch(body, /Grok Build/);
                return consent;
            },
        };
        ui.portDraft = '19000';
        await ui.applyPort();
        assert.equal(ui.portDraft, null);
        assert.equal(ui.loopbackUrl, 'http://127.0.0.1:19000/mcp');
        assert.deepEqual(calls, consent ? [[18765, 19000]] : []);
        assert.equal(errors.length, consent ? 1 : 0);
        ui.ngOnDestroy();
    }
});

test('监听范围保存一次并等待入口确认，切换前后提示始终反映实际监听', async () => {
    const { ui, http, config, notices } = clientAccess();
    let disabled = true;
    ui.zone = {
        run(fn) {
            fn();
            disabled = ui.bindingPending;
        },
    };
    const pending = Promise.withResolvers<void>();
    const saves: string[] = [];
    config.save = async () => {
        saves.push(config.store.tabbyMcp.httpBindHost);
    };
    http.waitForConfiguredBinding = () => pending.promise;
    http.liveBindHost = '0.0.0.0';
    await ui.setBindHost('0.0.0.0');
    assert.deepEqual(saves, []);
    const saving = ui.setBindHost(LOCAL);
    await ui.setBindHost('0.0.0.0');
    assert.equal(ui.bindingPending, true);
    assert.equal(ui.httpBindHost, LOCAL);
    assert.match(ui.bindNotice, /局域网.*Token/);
    assert.deepEqual(saves, [LOCAL]);
    // 切换进度就地展示，浮层不能遮挡局域网警告和凭证操作。
    assert.deepEqual(notices, []);
    http.liveBindHost = null;
    assert.match(ui.bindNotice, /等待确认/);
    http.liveBindHost = LOCAL;
    pending.resolve();
    await saving;
    assert.equal(ui.bindingPending, false);
    assert.equal(disabled, false);
    assert.match(ui.bindNotice, /127\.0\.0\.1/);
    assert.equal(ui.publicUrlDraft, PUBLIC);
});

test('范围保存失败恢复选项，重绑失败保留已保存的选择并提示真实风险', async () => {
    const { ui, http, config, errors } = clientAccess();
    const disabled: boolean[] = [];
    ui.zone = {
        run(fn) {
            fn();
            disabled.push(ui.bindingPending);
        },
    };
    http.liveBindHost = '0.0.0.0';
    http.waitForConfiguredBinding = async () => {
        throw new Error('bind failed');
    };
    config.save = async () => {
        throw new Error('save failed');
    };
    await ui.setBindHost(LOCAL);
    assert.equal(ui.httpBindHost, '0.0.0.0');
    assert.equal(ui.bindingPending, false);
    assert.deepEqual(errors, ['save failed']);
    config.save = async () => {};
    await ui.setBindHost(LOCAL);
    assert.equal(ui.httpBindHost, LOCAL);
    assert.equal(ui.bindingPending, false);
    assert.match(ui.bindNotice, /局域网.*Token/);
    assert.deepEqual(errors, ['save failed', 'bind failed']);
    assert.deepEqual(disabled, [false, false]);
});

test('共用凭证默认遮罩，复制完整内容不触发展示或写入日志', async () => {
    const { ui, clipboard, audit } = clientAccess();
    assert.match(ui.tokenPreview, /^fixt•+cess$/);
    await ui.copyToken();
    assert.deepEqual(clipboard, [TOKEN]);
    assert.equal(ui.tokenRevealed, false);
    assert.deepEqual(audit, []);
    ui.tokenRevealed = true;
    assert.equal(ui.tokenPreview, TOKEN);
});
