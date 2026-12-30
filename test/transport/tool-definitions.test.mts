import { test } from 'node:test';
import assert from 'node:assert/strict';

import { marked } from 'marked';
import { prepareOutputWait } from '../../src/core/await-output.ts';
import { searchTerminal } from '../../src/core/terminal-output.ts';
import { TOOL_DEFINITIONS } from '../../src/core/tool-definitions.ts';
import { SERVER_INSTRUCTIONS } from '../../src/core/server-info.ts';
import { BASE_SKILL_CONTENT, GUIDE_SECTIONS } from '../../src/core/base-skill.ts';
import { readSkillSlice } from '../../src/core/skill-markdown.ts';

const byName = (name: string) => TOOL_DEFINITIONS.find(d => d.name === name);

test('恒定暴露十六个工具，顺序固定', () => {
    assert.deepEqual(
        TOOL_DEFINITIONS.map(d => d.name),
        [
            'list_tabs',
            'list_profiles',
            'connect_tab',
            'close_tab',
            'read_terminal',
            'search_terminal',
            'await_output',
            'write_terminal',
            'send_keys',
            'await_enter',
            'list_files',
            'upload_file',
            'download_file',
            'list_skills',
            'read_skill',
            'save_skill',
        ],
    );
});

test('连接目标二选一，输出工具遵循读取权限', () => {
    assert.deepEqual(byName('list_profiles').inputSchema.properties, {});
    assert.deepEqual(byName('connect_tab').inputSchema.oneOf, [
        { required: ['profile_id'] },
        { required: ['tab_id'] },
    ]);
    assert.deepEqual(Object.keys(byName('connect_tab').inputSchema.properties), [
        'profile_id',
        'tab_id',
        'reuse_existing',
        'reconnect_if_disconnected',
        'wait_until_connected',
        'timeout',
    ]);
    assert.equal(byName('connect_tab').inputSchema.properties.reuse_existing.default, true);
    for (const name of ['read_terminal', 'search_terminal', 'await_output']) {
        assert.match(byName(name).description, /read_disabled/);
        assert.ok(byName(name).inputSchema.required.includes('tab_id'));
    }
    assert.deepEqual(byName('search_terminal').inputSchema.required, ['tab_id']);
    assert.equal(byName('search_terminal').inputSchema.properties.patterns.items.type, 'string');
    assert.ok(byName('read_terminal').inputSchema.properties.source.enum.includes('last_command'));
    for (const props of [
        byName('write_terminal').inputSchema.properties.wait.properties,
        byName('await_output').inputSchema.properties,
    ]) {
        assert.ok(props.condition.enum.includes('exit'));
        assert.equal(props.lines.minimum, 1);
    }
    assert.equal(byName('await_output').inputSchema.properties.patterns.items.type, 'string');
});

test('选区合入读取工具，原工具不再注册', () => {
    assert.ok(byName('read_terminal').inputSchema.properties.source.enum.includes('selection'));
    for (const name of ['read_selection', 'open_tab', 'reconnect_tab'])
        assert.equal(byName(name), undefined);
});

test('共享技能工具不要求终端标签，保存要求修改说明且每次确认', () => {
    for (const name of ['list_skills', 'read_skill', 'save_skill']) {
        assert.equal(byName(name).inputSchema.properties.tab_id, undefined);
    }
    assert.deepEqual(byName('save_skill').inputSchema.required, ['path', 'content', 'description']);
    assert.match(byName('save_skill').description, /用户确认/);
    assert.match(byName('save_skill').description, /不记录修改历史/);
    assert.equal(byName('read_skill').inputSchema.properties.path.type, 'string');
    assert.equal(byName('save_skill').inputSchema.properties.expected_revision.type, 'string');
});

test('模型可从初始化说明和工具描述找到 MCP使用指南的兼容路径', () => {
    assert.match(
        SERVER_INSTRUCTIONS,
        /MCP使用指南.*read_skill\(path: "SKILL\.md", section: "execution"\)/,
    );
    assert.match(SERVER_INSTRUCTIONS, /无需预读指南或列技能/);
    assert.ok(SERVER_INSTRUCTIONS.length <= 600);
    for (const description of [
        byName('list_skills').description,
        byName('read_skill').inputSchema.properties.path.description,
    ]) {
        assert.ok(description.includes('MCP使用指南'));
        assert.ok(description.includes('SKILL.md'));
    }
});

test('技能查询与章节读取均为可选参数，内置指南的每个简称都能定位真实章节', () => {
    const list = byName('list_skills').inputSchema;
    const read = byName('read_skill').inputSchema;
    assert.deepEqual(list.required ?? [], []);
    assert.deepEqual(Object.keys(list.properties).sort(), [
        'limit',
        'offset',
        'path',
        'query',
        'recursive',
    ]);
    assert.equal(list.properties.limit.maximum, 100);
    assert.deepEqual(read.required, ['path']);
    assert.deepEqual(Object.keys(read.properties).sort(), ['limit', 'offset', 'path', 'section']);
    assert.equal(read.properties.limit.maximum, 500);
    assert.equal(read.properties.limit.default, undefined);
    for (const [section, title] of Object.entries(GUIDE_SECTIONS)) {
        assert.ok(read.properties.section.description.includes(section));
        const slice = readSkillSlice(BASE_SKILL_CONTENT, { section }, GUIDE_SECTIONS);
        assert.equal(slice.section, title);
        assert.ok(slice.content.startsWith('## ' + title));
        assert.equal(slice.content.match(/^## /gm)?.length, 1);
    }
});

test('两个传输工具要求标签和两端路径，并描述独立的默认关闭权限', () => {
    for (const name of ['upload_file', 'download_file']) {
        const tool = byName(name);
        assert.deepEqual([...tool.inputSchema.required].sort(), [
            'local_path',
            'remote_path',
            'tab_id',
        ]);
        assert.ok(
            tool.description.includes(
                name === 'upload_file' ? 'upload_disabled' : 'download_disabled',
            ),
        );
        assert.ok(tool.description.includes('默认关闭'));
        assert.ok(tool.description.includes('运行 Tabby 的电脑'));
    }
});

test('read_terminal 暴露可选 cursor', () => {
    const props = byName('read_terminal').inputSchema.properties;
    assert.equal(props.cursor?.type, 'string');
    assert.ok(byName('read_terminal').description.includes('cursor'));
    assert.ok(byName('read_terminal').description.includes('cursor_invalid'));
});

test('区分终端快照、查找已有日志和等待未来输出，读取权限关闭时转由用户提供内容', () => {
    const read = byName('read_terminal').description;
    const search = byName('search_terminal').description;
    assert.match(read, /search_terminal/);
    assert.match(search, /read_terminal/);
    for (const text of [read, search]) {
        assert.match(text, /await_output/);
        assert.match(text, /read_disabled.*用户提供/);
    }
});

test('read_terminal 不再暴露 wait_for_enter', () => {
    const props = byName('read_terminal').inputSchema.properties;
    assert.equal(props.wait_for_enter, undefined);
});

test('write_terminal 不再暴露 wait_for_result', () => {
    const props = byName('write_terminal').inputSchema.properties;
    assert.equal(props.wait_for_result, undefined);
});

test('自动回车是可选请求，初始化和工具描述公布权限字段与后续读取方式', () => {
    const write = byName('write_terminal');
    assert.equal(write.inputSchema.properties.submit.type, 'boolean');
    assert.equal(write.inputSchema.properties.submit.default, false);
    assert.ok(!write.inputSchema.required.includes('submit'));
    assert.match(byName('list_tabs').description, /permissions/);
    for (const text of [write.description, SERVER_INSTRUCTIONS, BASE_SKILL_CONTENT]) {
        assert.match(text, /关闭时只填入命令/);
        assert.match(text, /auto_enter_allowed/);
        assert.match(text, /submitted: true/);
        assert.match(text, /read_terminal/);
    }
});

test('await_enter 有 tab_id 必填和可选 include_output', () => {
    const schema = byName('await_enter').inputSchema;
    assert.equal(schema.properties.tab_id?.type, 'string');
    assert.equal(schema.properties.include_output?.type, 'boolean');
    assert.ok(schema.required.includes('tab_id'));
    assert.ok(!schema.required.includes('include_output'));
    assert.ok(schema.properties.include_output.description.includes('read_disabled'));
    assert.ok(byName('await_enter').description.includes('wait_disabled'));
    assert.ok(byName('await_enter').description.includes('submitted'));
});

test('read_terminal 的描述里写明了可能被关闭', () => {
    const d = byName('read_terminal').description;
    assert.ok(d.includes('read_disabled'), '没告诉模型被拒时的错误码');
    assert.ok(d.includes('关闭'), '没说明这个能力可能是关着的');
});

test('read_terminal 描述指向 await_enter', () => {
    assert.ok(byName('read_terminal').description.includes('await_enter'));
});

test('write_terminal 的描述里写明了 pending_input', () => {
    const d = byName('write_terminal').description;
    assert.ok(d.includes('pending_input'), '没告诉模型被拒时的错误码');
    assert.ok(d.includes('别重试'), '没告诉模型不要重试');
});

test('write_terminal 描述指向 await_enter', () => {
    assert.ok(byName('write_terminal').description.includes('await_enter'));
});

test('write_terminal 的 explanation 是必填的 string 参数', () => {
    const schema = byName('write_terminal').inputSchema;
    assert.equal(schema.properties.explanation?.type, 'string');
    assert.ok(schema.required.includes('explanation'));
});

test('所有工具的 additionalProperties 都是 false', () => {
    for (const d of TOOL_DEFINITIONS) {
        assert.equal(d.inputSchema.additionalProperties, false, `${d.name}`);
        assert.equal(d.inputSchema.type, 'object', `${d.name}`);
    }
});

test('每个工具都有非空 description,required 里的字段必须已声明', () => {
    for (const d of TOOL_DEFINITIONS) {
        assert.ok(d.description?.length > 0, `${d.name} missing description`);
        for (const key of d.inputSchema.required ?? []) {
            assert.ok(d.inputSchema.properties[key], `${d.name} required refs undeclared ${key}`);
        }
    }
});

test('每个参数都有描述 —— 模型只能靠这个判断怎么传', () => {
    for (const d of TOOL_DEFINITIONS) {
        for (const [key, schema] of Object.entries(d.inputSchema.properties)) {
            assert.ok(schema.description?.length > 0, `${d.name}.${key} missing description`);
        }
    }
});
test('read_terminal 描述写明写入锚点 / 末尾 N 行兜底', () => {
    const d = byName('read_terminal').description;
    assert.ok(d.includes('write_terminal'), '应提到 write_terminal 锚点');
    assert.ok(d.includes('末尾'), '应提到末尾 N 行兜底');
});

test('await_enter include_output 描述与 read_terminal 同源逻辑', () => {
    const d = byName('await_enter').inputSchema.properties.include_output.description;
    assert.ok(d.includes('read_terminal') || d.includes('锚点'));
});

test('指南的选用表覆盖当前客户端的全部工具', () => {
    const table = marked.lexer(BASE_SKILL_CONTENT).find(token => token.type === 'table');
    assert.ok(table);
    const choices = table.rows.map(row => row[1].text).join(' ');
    for (const { name } of TOOL_DEFINITIONS) {
        assert.ok(choices.includes('`' + name + '`'), name);
    }
});

test('指南示例使用已声明的参数，并按真实的等待和搜索规则区分成功与失败', () => {
    const examples = marked
        .lexer(BASE_SKILL_CONTENT)
        .filter(token => token.type === 'code' && token.lang === 'json')
        .map(token => JSON.parse(token.text));
    const names = ['write_terminal', 'search_terminal', 'await_output'];
    assert.equal(examples.length, names.length);
    for (const [index, args] of examples.entries()) {
        const { properties, required } = byName(names[index]).inputSchema;
        for (const key of required) assert.ok(Object.hasOwn(args, key), key);
        for (const key of Object.keys(args)) assert.ok(Object.hasOwn(properties, key), key);
    }

    const [build, search, watch] = examples;
    const wait = byName('write_terminal').inputSchema.properties.wait;
    for (const key of Object.keys(build.wait)) assert.ok(Object.hasOwn(wait.properties, key), key);
    assert.equal(build.submit, true);
    assert.equal(prepareOutputWait(build.wait, true).condition, 'exit');

    const lines = ['Found 0 errors.', 'Found 10 errors.'];
    const result = searchTerminal(
        {
            type: 'normal',
            baseY: 0,
            length: lines.length,
            getLine: index => ({ translateToString: () => lines[index] }),
        },
        search,
        10,
    );
    assert.equal(search.scope, 'last_command');
    assert.deepEqual(
        result.matches.map(hit => hit.text),
        ['Found 10 errors.'],
    );

    const output = prepareOutputWait(watch);
    assert.equal(output.condition, 'match');
    const signals = ['Application started', 'Startup failed'];
    assert.deepEqual(
        output.match(signals).map(hit => hit.pattern),
        signals,
    );
});

test('初始化指令、指南和等待工具都说明未知退出码及等待中断后的处理', () => {
    for (const text of [
        SERVER_INSTRUCTIONS,
        BASE_SKILL_CONTENT,
        byName('await_output').description,
    ]) {
        assert.match(text, /exit_code.*null.*未知/);
        assert.match(text, /不要重发/);
        assert.match(text, /superseded/);
        assert.match(text, /matched_pattern/);
    }
});
