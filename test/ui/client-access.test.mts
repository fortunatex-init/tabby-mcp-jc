import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NEVER } from 'rxjs';
import { loadService } from '../helpers/load-service.mjs';

const LOCAL = '127.0.0.1';
const LAN = '192.0.2.20';
const PUBLIC = 'https://mcp.example.test';
const TOKEN = 'fixture-token-for-client-access';

const { TabbyMcpClientsTabComponent } = loadService(
    'src/components/settings/clientsTab.component.ts',
    {
        '../../core/http-endpoint': {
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
            success: () => {},
        },
        null,
        config,
        null,
        { getTokenPlain: () => TOKEN },
        control,
        http,
        { write: (entry: { text: string }) => audit.push(entry) },
        null,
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

test('实际只监听回环时阻止局域网地址复制，配置值和 HTTP 运行状态不能覆盖该判断', async () => {
    const { ui, http, clipboard, notices, audit } = clientAccess();
    ui.addressKind = `lan:${LAN}`;

    assert.equal(ui.otherAvailable, true);
    assert.equal(ui.otherStatusLabel, 'HTTP 入口运行中');
    assert.equal(ui.copyRemoteDisabled, true);
    assert.match(ui.bindSummary, /仅本机/);
    assert.match(ui.remoteCopyWarning, /仅监听本机/);
    await ui.copySelectedAddress();
    await ui.copyRemoteInfo();
    assert.deepEqual(clipboard, []);
    assert.deepEqual(audit, []);
    assert.equal(notices.length, 2);
    assert.ok(notices.every(note => note.includes('仅监听本机')));

    ui.config.store.tabbyMcp.httpBindHost = LOCAL;
    http.liveBindHost = '0.0.0.0';
    http.livePort = 18766;
    assert.equal(ui.copyRemoteDisabled, false);
    assert.match(ui.bindSummary, /局域网 · 端口 18766/);
    assert.equal(ui.selectedMcpUrl, `http://${LAN}:18766/mcp`);
    await ui.copySelectedAddress();
    assert.deepEqual(clipboard, [`http://${LAN}:18766/mcp`]);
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
    assert.match(clipboard[0], /URL: https:\/\/mcp\.example\.test\/mcp/);
    assert.ok(clipboard[0].includes(`Bearer ${TOKEN}`));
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

test('监听范围保存一次并等待入口确认，切换前后提示始终反映实际监听', async () => {
    const { ui, http, config, notices } = clientAccess();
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
    assert.match(ui.bindNotice, /127\.0\.0\.1/);
    assert.equal(ui.publicUrlDraft, PUBLIC);
});

test('范围保存失败恢复选项，重绑失败保留已保存的选择并提示真实风险', async () => {
    const { ui, http, config, errors } = clientAccess();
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
