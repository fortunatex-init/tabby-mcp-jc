import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
    buildGenericMcpServersJson,
    buildRemotePrompt,
    normalizeMcpHttpUrl,
} from '../../src/core/remote-prompt.ts';
import { setUiLocale } from '../../src/i18n/t.ts';

const URL = 'http://127.0.0.1:9/mcp';
const TOK = 'SECRETTOKENVALUE';

/** 仅检查接入说明中的 JSON 配置，避免正文出现相同地址时误判。 */
function promptConfig(prompt: string) {
    const snippet = prompt.match(/```json\n([\s\S]+?)\n```/);
    assert.ok(snippet, '接入说明缺少 JSON 配置');
    return JSON.parse(snippet[1]);
}

test('normalizeMcpHttpUrl: bare host gets /mcp', () => {
    assert.equal(
        normalizeMcpHttpUrl('https://tabby-mcp.example.com'),
        'https://tabby-mcp.example.com/mcp',
    );
});

test('normalizeMcpHttpUrl: trailing slash then /mcp', () => {
    assert.equal(
        normalizeMcpHttpUrl('https://tabby-mcp.example.com/'),
        'https://tabby-mcp.example.com/mcp',
    );
    assert.equal(
        normalizeMcpHttpUrl('https://tabby-mcp.example.com///'),
        'https://tabby-mcp.example.com/mcp',
    );
});

test('normalizeMcpHttpUrl: already /mcp no doubling', () => {
    assert.equal(
        normalizeMcpHttpUrl('https://tabby-mcp.example.com/mcp'),
        'https://tabby-mcp.example.com/mcp',
    );
    assert.equal(
        normalizeMcpHttpUrl('https://tabby-mcp.example.com/mcp/'),
        'https://tabby-mcp.example.com/mcp',
    );
    assert.equal(normalizeMcpHttpUrl(URL), URL);
});

test('normalizeMcpHttpUrl: trim whitespace', () => {
    assert.equal(
        normalizeMcpHttpUrl('  https://example.com/tunnel  '),
        'https://example.com/tunnel/mcp',
    );
});

test('prompt / JSON use normalized url', () => {
    const bare = 'https://tabby-mcp.example.com';
    const withTok = buildRemotePrompt({
        mcpUrl: bare,
        token: TOK,
        includeToken: true,
    });
    assert.equal(promptConfig(withTok).mcpServers['tabby-mcp-jc'].url, `${bare}/mcp`);
    assert.equal(withTok.split(bare).length, 2);
    const json = JSON.parse(buildGenericMcpServersJson(bare, TOK));
    assert.equal(json.mcpServers['tabby-mcp-jc'].url, `${bare}/mcp`);
});

test('prompt is actionable AI instruction with generic JSON only', () => {
    const withTok = buildRemotePrompt({
        mcpUrl: URL,
        token: TOK,
        includeToken: true,
    });
    assert.ok(withTok.includes('请将 Tabby MCP by JC 接入你当前使用的客户端'));
    assert.ok(withTok.includes('Streamable HTTP'));
    assert.ok(withTok.includes('list_tabs'));
    assert.ok(withTok.includes('保留其他服务器和已有设置'));
    assert.ok(withTok.includes('先说明差异并确认覆盖'));
    assert.ok(withTok.includes('返回空标签列表也表示调用成功'));
    assert.ok(withTok.includes('不要在回复中回显完整 Token'));
    const config = promptConfig(withTok);
    assert.deepEqual(config, JSON.parse(buildGenericMcpServersJson(URL, TOK)));
    assert.ok(withTok.includes('名称: tabby-mcp-jc'));
    assert.equal(withTok.match(/^## /gm)?.length, 4);
    assert.equal(config.mcpServers['tabby-mcp-jc'].url, URL);
    assert.equal(withTok.split(TOK).length, 2);
    assert.match(withTok, /tools\/list.*list_tabs.*\{\}.*tabs.*permissions/);
    assert.doesNotMatch(withTok, /read_skill|list_skills/);
    assert.match(withTok, /401.*403.*404.*503.*405/);
    assert.ok(withTok.includes('"mcpServers"'));
    assert.ok(withTok.includes('"type": "http"'));
    assert.ok(withTok.includes('若你无法修改自身配置，请把对应片段和配置文件位置告诉用户'));
    assert.ok(!withTok.includes('claude mcp add'));
    assert.ok(!withTok.includes('[mcp_servers.tabby-mcp-jc]'));
    assert.ok(!withTok.includes('Codex'));
    assert.ok(!withTok.includes('Claude'));
});

test('without token uses placeholder everywhere', () => {
    const noTok = buildRemotePrompt({
        mcpUrl: 'https://example.com/mcp',
        token: TOK,
        includeToken: false,
    });
    assert.ok(!noTok.includes(TOK));
    assert.ok(noTok.includes('<YOUR_TOKEN>'));
    assert.equal(promptConfig(noTok).mcpServers['tabby-mcp-jc'].url, 'https://example.com/mcp');
});

test('english locale translates the prompt prose', () => {
    setUiLocale('en-US');
    try {
        const text = buildRemotePrompt({
            mcpUrl: URL,
            token: TOK,
            includeToken: true,
        });
        assert.ok(text.startsWith('Connect Tabby MCP by JC to your current client'));
        assert.ok(text.includes('Name: tabby-mcp-jc'));
        assert.ok(text.includes('If you cannot edit your own configuration'));
        assert.match(text, /tools\/list.*list_tabs.*\{\}.*permissions/);
        assert.doesNotMatch(text, /read_skill|list_skills/);
        assert.equal(text.split(TOK).length, 2);
        assert.ok(!text.includes('请把下面这个 MCP 服务器'));
    } finally {
        setUiLocale('zh-CN');
    }
});

test('generic JSON helper shape', () => {
    const json = JSON.parse(buildGenericMcpServersJson(URL, TOK));
    assert.equal(json.mcpServers['tabby-mcp-jc'].type, 'http');
    assert.equal(json.mcpServers['tabby-mcp-jc'].url, URL);
    assert.equal(json.mcpServers['tabby-mcp-jc'].headers.Authorization, `Bearer ${TOK}`);
});
