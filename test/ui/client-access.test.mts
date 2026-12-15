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
    const ui = Object.create(TabbyMcpClientsTabComponent.prototype);
    const http = { status: 'running', liveBindHost: LOCAL, livePort: 18765, statusMessage: '' };
    const control = { paused: false };
    const clipboard: string[] = [];
    const notices: string[] = [];
    const audit: { text: string }[] = [];
    ui.config = { store: { tabbyMcp: { httpBindHost: '0.0.0.0' } } };
    ui.httpProcess = http;
    ui.control = control;
    ui.mcp = { getTokenPlain: () => TOKEN };
    ui.addressKind = 'loopback';
    ui.publicUrlDraft = PUBLIC;
    ui.toast = { notice: (note: string) => notices.push(note), success: () => {} };
    ui.audit = { write: (entry: { text: string }) => audit.push(entry) };
    ui.copyText = async (text: string) => {
        clipboard.push(text);
        return true;
    };
    return { ui, http, control, clipboard, notices, audit };
}

test('客户端页将 Codex 排在 Claude 前面，打开时默认选中 Codex', () => {
    const client = { status: () => ({ installed: false }) };
    const ui = new TabbyMcpClientsTabComponent(
        client,
        client,
        client,
        null,
        null,
        { store: {} },
        null,
        null,
        { paused$: NEVER, paused: false },
        { changed$: NEVER, status: 'running' },
        null,
        null,
    );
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
