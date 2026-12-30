import assert from 'node:assert/strict';
import { test } from 'node:test';
import { encode } from 'gpt-tokenizer/encoding/o200k_base';
import { loadService } from '../helpers/load-service.mjs';
import { assertToolResult } from '../helpers/tool-result.mts';
import { TOOL_DEFINITIONS, toolsForProtocol } from '../../src/core/tool-definitions.ts';
import { SUPPORTED_PROTOCOL_VERSIONS } from '../../src/core/protocol.ts';
import { TOOL_RESULTS } from '../../src/core/tool-results.ts';

test('工具元数据不将改变会话、文件或技能的操作标为只读', () => {
    const writes = new Set([
        'connect_tab',
        'close_tab',
        'send_keys',
        'write_terminal',
        'upload_file',
        'download_file',
        'save_skill',
    ]);
    assert.deepEqual(TOOL_DEFINITIONS.map(t => t.name).sort(), Object.keys(TOOL_RESULTS).sort());
    for (const { name, annotations: a, outputSchema: s } of TOOL_DEFINITIONS) {
        assert.equal(a.readOnlyHint, !writes.has(name), name);
        assert.equal(
            a.openWorldHint,
            name === 'list_files' || (writes.has(name) && name !== 'save_skill'),
            name,
        );
        if (writes.has(name)) {
            assert.equal(a.idempotentHint, false, name);
            assert.equal(a.destructiveHint, name !== 'connect_tab', name);
        }
        assert.equal(s.type, 'object');
        assert.ok(s.required.length > 0);
        for (const key of s.required) assert.ok(Object.hasOwn(s.properties, key), name + '.' + key);
    }
});

test('每个协议版本只公布支持的元数据，工具名称、顺序及参数保持一致', async () => {
    const { handleMcpMessage } = loadService('src/core/mcp-handlers.ts');
    for (const version of SUPPORTED_PROTOCOL_VERSIONS) {
        const ctx = {};
        const init = await handleMcpMessage(
            {
                jsonrpc: '2.0',
                id: 1,
                method: 'initialize',
                params: { protocolVersion: version, clientInfo: { name: 'contract-test' } },
            },
            ctx,
        );
        assert.equal(init.result.protocolVersion, version);
        const { result } = await handleMcpMessage(
            { jsonrpc: '2.0', id: 2, method: 'tools/list' },
            ctx,
        );
        assert.deepEqual(
            result.tools,
            TOOL_DEFINITIONS.map(({ annotations, outputSchema, ...original }) => ({
                ...original,
                ...(version >= '2025-03-26' && { annotations }),
                ...(version >= '2025-06-18' && { outputSchema }),
            })),
        );
    }
});

test('响应校验区分内置指南、片段、等待快照、未知退出码与工具错误', () => {
    assertToolResult('read_skill', { path: 'SKILL.md', builtin: true, content: 'Guide' });
    assertToolResult('await_enter', {
        submitted: true,
        timed_out: true,
        output: { text: 'running', lines_returned: 1 },
    });
    assertToolResult('await_output', {
        status: 'disconnected',
        timed_out: false,
        completed: null,
        exit_code: null,
    });
    assert.throws(
        () => assertToolResult('read_skill', { path: 'x.md', content: 'x', partial: 'true' }),
        /partial/,
    );
    assert.throws(
        () => assertToolResult('send_keys', { ok: true, sent: false, key: 'Esc' }),
        /sent/,
    );
    assert.throws(() => assertToolResult('list_profiles', { profiles: [{ id: 'a' }] }), /profiles/);
    const { toolErrorBody } = loadService('src/core/pipe-client.ts');
    const denied = toolErrorBody('write_disabled', '禁止写入');
    assert.equal(denied.isError, true);
    assert.equal(denied.structuredContent, undefined);
    assert.equal(JSON.parse(denied.content[0].text).error, 'write_disabled');
});

test('工具清单开销按紧凑 JSON 和 o200k_base 计量，区分模型输入与完整传输', t => {
    // 0.8.4 的名称、描述与参数共 4890 tokens。单独检查元数据，避免为精简文案漏掉响应约定。
    const tokens = (data: unknown) => encode(JSON.stringify(data)).length;
    const base = tokens(toolsForProtocol('2024-11-05'));
    const full = tokens(TOOL_DEFINITIONS);
    t.diagnostic('tool inputs ' + base + ', complete definitions ' + full + ' tokens');
    assert.ok(base <= 4890);
    assert.ok(full <= 7500);
});
