import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadService } from '../helpers/load-service.mjs';
import {
    renderCodexInstall,
    inspectCodexConfig,
    renderCodexUninstall,
} from '../../src/core/codex-config.ts';
import { renderCursorInstall } from '../../src/core/cursor-mcp.ts';
import { updateCodexBearer } from '../../src/core/codex-bearer.ts';

const KEY = 'tabby-mcp-jc';
const URL = 'http://127.0.0.1:18765/mcp';
const TOKEN = 'test-token-for-overwrite';

test('Codex 支持不同引号形式的同名覆盖，且保留旧 tabby 和其它配置', () => {
    for (const key of [KEY, `"${KEY}"`, `'${KEY}'`]) {
        const raw = `[mcp_servers.tabby]\nurl = "https://legacy.example/mcp"\n\n[mcp_servers.${key}]\nurl = "https://foreign.example/mcp"\nhttp_headers = { Authorization = "Bearer FOREIGN" }\n\n[mcp_servers.other]\nurl = "https://other.example/mcp"\n`;
        const status = inspectCodexConfig(raw, URL);
        assert.equal(status.entryExists, true);
        assert.equal(status.conflict, true);
        assert.equal(renderCodexUninstall(raw).ok, false);
        const declined = renderCodexInstall(raw, URL, TOKEN);
        assert.equal(declined.ok, false);
        assert.equal(declined.text, raw);
        const confirmed = renderCodexInstall(raw, URL, TOKEN, true);
        assert.equal(confirmed.ok, true);
        assert.ok(
            confirmed.text.includes('[mcp_servers.tabby]\nurl = "https://legacy.example/mcp"'),
        );
        assert.ok(
            confirmed.text.includes('[mcp_servers.other]\nurl = "https://other.example/mcp"'),
        );
        assert.ok(!confirmed.text.includes('FOREIGN'));
        const rotated = updateCodexBearer(confirmed.text, {
            newToken: 'rotated',
            oldToken: TOKEN,
            expectedUrl: URL,
        });
        assert.equal(rotated.ok, true);
        assert.ok(rotated.text.includes('Bearer rotated'));
        const removed = renderCodexUninstall(rotated.text);
        assert.equal(removed.ok, true);
        assert.ok(removed.text.includes('[mcp_servers.tabby]'));
    }
});

test('Cursor 对已有但为空值的同名配置也要求覆盖确认', () => {
    for (const value of [null, false, 0, '']) {
        const raw = JSON.stringify({ mcpServers: { [KEY]: value, tabby: { command: 'legacy' } } });
        assert.equal(renderCursorInstall(raw, URL, TOKEN).ok, false);
        const confirmed = renderCursorInstall(raw, URL, TOKEN, true);
        assert.equal(confirmed.ok, true);
        if (!confirmed.ok) continue;
        const json = JSON.parse(confirmed.text);
        assert.equal(json.mcpServers[KEY].url, URL);
        assert.equal(json.mcpServers.tabby.command, 'legacy');
    }
});

test('服务名称本身不能代替 Token 更新时的归属标记', () => {
    const raw = `[mcp_servers.${KEY}]\nurl = "${URL}"\nhttp_headers = { Authorization = "Bearer FOREIGN" }\n`;
    const rotated = updateCodexBearer(raw, { newToken: TOKEN, expectedUrl: URL });
    assert.equal(rotated.status, 'skipped_foreign_token');
    assert.equal(rotated.text, raw);
});

test('Codex 覆盖独立认证子表时不会留下与内联 http_headers 冲突的定义', () => {
    const raw = `[mcp_servers."${KEY}"]\nurl = "https://foreign.example/mcp"\n\n[mcp_servers."${KEY}".http_headers]\nAuthorization = "Bearer OLD"\n\n[mcp_servers."${KEY}".tools.read_terminal]\napproval_mode = "approve"\n`;
    const result = renderCodexInstall(raw, URL, TOKEN, true);
    assert.equal(result.ok, true);
    assert.ok(result.text.includes('http_headers = { Authorization = "Bearer ' + TOKEN));
    assert.ok(!result.text.includes(`[mcp_servers."${KEY}".http_headers]`));
    assert.ok(result.text.includes(`[mcp_servers."${KEY}".tools.read_terminal]`));
});

for (const [name, source, exportName] of [
    ['Claude', 'src/clients/claude-desktop.service.ts', 'ClaudeDesktopService'],
    ['Codex', 'src/clients/codex.service.ts', 'CodexService'],
    ['Cursor', 'src/clients/cursor.service.ts', 'CursorService'],
]) {
    test(`${name} 真实写入流程：确认覆盖、备份原文件、新名称识别和移除`, () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tabby-overwrite-'));
        try {
            const configPath = path.join(dir, name === 'Codex' ? 'config.toml' : 'config.json');
            const backupPath = configPath + '.bak-tabby-mcp-jc';
            const legacy = { command: 'legacy-command' };
            const other = { command: 'other-command' };
            const original =
                name === 'Codex'
                    ? `[mcp_servers.${KEY}]\nurl = "https://foreign.example/mcp"\n\n[mcp_servers.tabby]\ncommand = "legacy-command"\n\n[mcp_servers.other]\ncommand = "other-command"\n`
                    : JSON.stringify({
                          mcpServers: {
                              [KEY]: { command: 'foreign-command' },
                              tabby: legacy,
                              other,
                          },
                      });
            fs.writeFileSync(configPath, original);
            const Service = loadService(source)[exportName];
            const service = new Service();
            Object.defineProperty(service, 'configPath', { value: configPath });
            if (name === 'Claude') {
                Object.defineProperty(service, 'shimPath', {
                    value: path.join(dir, 'bin', 'shim'),
                });
                const bundled = path.join(dir, 'bundled-shim');
                fs.writeFileSync(bundled, 'test bridge');
                Object.defineProperty(service, 'bundledShimPath', { value: bundled });
            }
            Object.defineProperty(service, 'bearerToken', { value: TOKEN });
            Object.defineProperty(service, 'mcpUrl', { value: URL });
            assert.equal(service.status().entryExists, true);
            assert.equal(service.status().conflict, true);
            assert.equal(service.install().ok, false);
            assert.equal(fs.readFileSync(configPath, 'utf8'), original);
            assert.equal(fs.existsSync(backupPath), false);
            assert.equal(service.install(true).ok, true);
            assert.equal(fs.readFileSync(backupPath, 'utf8'), original);
            assert.equal(service.status().installed, true);
            assert.equal(service.status().conflict, false);
            assert.equal(service.install().ok, false);
            assert.equal(service.uninstall().ok, true);
            const remaining = fs.readFileSync(configPath, 'utf8');
            if (name === 'Codex') {
                assert.ok(!remaining.includes(`[mcp_servers.${KEY}]`));
                assert.ok(remaining.includes('[mcp_servers.tabby]\ncommand = "legacy-command"'));
                assert.ok(remaining.includes('[mcp_servers.other]\ncommand = "other-command"'));
            } else {
                const json = JSON.parse(remaining);
                assert.equal(json.mcpServers[KEY], undefined);
                assert.deepEqual(json.mcpServers.tabby, legacy);
                assert.deepEqual(json.mcpServers.other, other);
            }
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });
}

for (const [name, source, exportName] of [
    ['Codex', 'src/clients/codex.service.ts', 'CodexService'],
    ['Grok Build', 'src/clients/cursor.service.ts', 'CursorService'],
]) {
    test(`${name} 同步端口只修改匹配的 URL，保留扩展字段、凭证和备份`, context => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tabby-port-sync-'));
        context.after(() => fs.rmSync(dir, { recursive: true, force: true }));
        const file = path.join(dir, 'client');
        const backup = file + '.bak-tabby-mcp-jc';
        const data =
            name === 'Codex'
                ? `[mcp_servers."${KEY}"]\r\nurl = "${URL}" # keep\r\nenabled = false\r\n[mcp_servers."${KEY}".http_headers]\r\nAuthorization = "Bearer ${TOKEN}"\r\n[mcp_servers.other]\r\nurl = "${URL}"\r\n`
                : JSON.stringify(
                      {
                          mcpServers: {
                              [KEY]: {
                                  url: URL,
                                  enabled: false,
                                  headers: { Authorization: 'Bearer ' + TOKEN },
                              },
                              other: { url: URL },
                          },
                      },
                      null,
                      2,
                  ) + '\n';
        const Service = loadService(source, {
            '../core/http-endpoint': {
                readHttpPort: () => 19000,
                readBearerToken: () => TOKEN,
                getLocalMcpUrl: port => URL.replace('18765', String(port)),
            },
        })[exportName];
        const client = new Service();
        Object.defineProperty(client, 'configPath', { value: file });
        for (const raw of [
            data.replace(TOKEN, 'DIFFERENT'),
            data.replace(URL, 'https://example.test/mcp'),
        ]) {
            fs.writeFileSync(file, raw);
            assert.equal(client.syncPort(18765, 19000), false);
            assert.equal(fs.readFileSync(file, 'utf8'), raw);
            assert.equal(fs.existsSync(backup), false);
        }
        fs.writeFileSync(file, data);
        assert.equal(client.syncPort(18765, 19001), false);
        assert.equal(client.syncPort(18765, 19000), true);
        assert.equal(fs.readFileSync(backup, 'utf8'), data);
        const next = fs.readFileSync(file, 'utf8');
        const expected = data.replace('18765', '19000');
        if (name === 'Codex') assert.equal(next, expected);
        else assert.deepEqual(JSON.parse(next), JSON.parse(expected));
        assert.equal(client.syncPort(18765, 19000), false);
    });
}

test('三个客户端均在覆盖前显示确认，取消不写入，同意后传递覆盖许可', async () => {
    const { TabbyMcpClientsTabComponent: Component } = loadService(
        'src/components/settings/clientsTab.component.ts',
        {
            '../../clients/claude-desktop.service': { MCP_SERVER_KEY: KEY },
            '../../clients/codex.service': { CODEX_SERVER_KEY: KEY },
            '../../clients/cursor.service': { CURSOR_SERVER_KEY: KEY },
        },
    );
    for (const [method, serviceField] of [
        ['installClaude', 'claudeDesktop'],
        ['installCodex', 'codex'],
        ['installCursor', 'cursorClient'],
    ]) {
        for (const approved of [false, true]) {
            const ui = Object.create(Component.prototype);
            let writes = 0;
            let confirmations = 0;
            ui[serviceField] = {
                status: () => ({
                    configPath: 'test-config',
                    entryExists: true,
                    conflict: true,
                    installed: false,
                }),
                install: (overwrite: boolean) => {
                    assert.equal(overwrite, true);
                    writes++;
                    return { ok: true, message: 'written' };
                },
            };
            //noinspection JSUnusedGlobalSymbols
            ui.changed = { emit() {} };
            ui.toast = { notice() {}, success() {}, error() {} };
            Object.defineProperty(ui, 'httpMcpUrl', { value: URL });
            Object.defineProperty(ui, 'shimPath', { value: 'test-shim' });
            ui.confirm = {
                ask: async (_title: string, message: string, button: string, accent: string) => {
                    confirmations++;
                    assert.ok(message.includes(KEY));
                    assert.ok(message.includes('继续将覆盖'));
                    assert.equal(button, '覆盖');
                    assert.equal(accent, 'danger');
                    assert.equal(writes, 0);
                    return approved;
                },
            };
            await ui[method]();
            assert.equal(confirmations, 1);
            assert.equal(writes, approved ? 1 : 0);
        }
    }
});
