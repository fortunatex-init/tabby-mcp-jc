import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    parseExplicitSkillMetadata,
    parseSkillMetadata,
    readSkillSlice,
    skillBody,
    updateSkillMetadata,
} from '../../src/core/skill-markdown.ts';

test('旧技能以首个实际标题为索引名称，编辑器不把推断结果写回', () => {
    const raw = '~~~bash\n# 脚本注释\n~~~\n\n> # 引用\n\nDocker 部署\n===========\n';
    assert.deepEqual(parseSkillMetadata(raw), { name: 'Docker 部署' });
    assert.deepEqual(parseExplicitSkillMetadata(raw), {});
    assert.deepEqual(parseSkillMetadata('plain text'), {});
    assert.equal(updateSkillMetadata(raw, { name: '', keywords: [] }), raw);
    assert.equal(skillBody(raw), raw);
});

test('元数据的单引号、井号、行内逗号和独立注释可以安全往返', () => {
    const raw = [
        '---',
        "name: 'Docker''s #1' # keep",
        'description: "Check: app #1" # retained',
        'keywords: [docker, "dev,ops", \'A # B\', C#]',
        '---',
        '# 旧标题',
    ].join('\n');
    const parsed = {
        name: "Docker's #1",
        description: 'Check: app #1',
        keywords: ['docker', 'dev,ops', 'A # B', 'C#'],
    };
    assert.deepEqual(parseSkillMetadata(raw), { ...parsed, title: '旧标题' });
    assert.equal(updateSkillMetadata(raw, parsed), raw);
    const updated = updateSkillMetadata(raw, { description: 'Docker deploy ' });
    assert.equal(updated, raw.replace('"Check: app #1"', '"Docker deploy "'));
    assert.equal(parseExplicitSkillMetadata(updated)?.description, 'Docker deploy ');
});

test('写入新元数据不改变正文、BOM、换行或动态输入的特殊字符，删除后恢复原文', () => {
    const raw = '\uFEFF# 网络\r\n\r\n---\r\nbody\n';
    const data = {
        name: 'x:\n---\n# Test',
        description: '"quoted" # SSH',
        keywords: ['yes', 'A,B', '中文', 'C:\\dir'],
    };
    const changed = updateSkillMetadata(raw, data);
    assert.ok(changed.startsWith('\uFEFF---\r\n'));
    assert.equal(skillBody(changed), raw.slice(1));
    assert.deepEqual(parseExplicitSkillMetadata(changed), data);
    assert.equal(updateSkillMetadata(changed, { name: '', description: '', keywords: [] }), raw);
});

test('分行列表和多行摘要可检索，改动一个字段保留其他字段和自定义嵌套属性', () => {
    const custom = 'extensions:\r\n  name: custom-name\r\n  fields: [a, b]\r\n';
    const raw =
        '\uFEFF---\r\n' +
        custom +
        'description: >-\r\n  用于部署\r\n  Docker 镜像\r\nkeywords:\r\n  - docker # keep note\r\n  - compose\r\n---\r\n# Docker\r\n';
    assert.deepEqual(parseSkillMetadata(raw), {
        name: 'Docker',
        description: '用于部署 Docker 镜像',
        keywords: ['docker', 'compose'],
    });
    const next = updateSkillMetadata(raw, { keywords: ['K8s'] });
    assert.ok(next.includes(custom));
    assert.ok(next.includes('# keep note'));
    assert.ok(!next.includes('compose'));
    assert.deepEqual(parseExplicitSkillMetadata(next), {
        description: '用于部署 Docker 镜像',
        keywords: ['K8s'],
    });
    assert.equal(skillBody(next), '# Docker\r\n');
});

test('多行描述区分正文井号和 YAML 注释，更新不会遗留旧内容', () => {
    const raw = '---\ndescription: |-\n  # 标题\n\n  说明 # 内容\n# 原注释\n---\n# Docker';
    assert.deepEqual(parseSkillMetadata(raw), {
        name: 'Docker',
        description: '# 标题\n\n说明 # 内容',
    });
    assert.equal(
        updateSkillMetadata(raw, { description: '新用途' }),
        '---\ndescription: "新用途"\n# 原注释\n---\n# Docker',
    );
});

test('遇到重复键、标签、锚点和破损头部不重写或执行 YAML', () => {
    for (const raw of [
        '---\nname: original\nname: duplicate\n---\n# Test',
        '---\nkeywords: [unfinished\n---\n# Test',
        '---\nname: !!js/function "bad"\n---\n# Test',
        '---\nname: &a foo\ndescription: *a\n---\n# Test',
        '---\nname: "unclosed\n---\n# Test',
        '---\ndescription: |\n    first\n  broken\n---\n# Test',
        '---\nname: unclosed yaml',
        '---\nOld content\n---\n# Test',
    ]) {
        assert.equal(parseExplicitSkillMetadata(raw), null);
        assert.equal(skillBody(raw), raw);
        assert.throws(() => updateSkillMetadata(raw, { name: 'new' }), { code: 'invalid_args' });
    }
});

test('读取章节保留子标题，忽略围栏、引用块、HTML 注释中的伪标题和引用定义', () => {
    const section = [
        '## Docker ###',
        '~~~sh',
        '## 网络',
        '~~~',
        '> ## 引用',
        '',
        '<!--',
        '## hidden',
        '-->',
        '',
        '### 安装',
        '正文',
        '',
    ].join('\r\n');
    const raw =
        '---\r\n# Docker\r\nname: X\r\n---\r\n[ref]: https://example.test/\r\n# Guide\r\n' +
        section +
        '## 结束\r\nsecret';
    const result = readSkillSlice(raw, { section: ' docker ' });
    assert.equal(result.section, 'Docker');
    assert.equal(result.content, section);
    assert.equal(result.partial, true);
    assert.equal(result.has_more, false);
    assert.equal(result.total_lines, 12);
    assert.deepEqual(readSkillSlice(raw, { section: 'Docker', offset: 10, limit: 1 }), {
        section: 'Docker',
        content: '### 安装\r\n',
        partial: true,
        offset: 10,
        total_lines: 12,
        has_more: true,
    });
});

test('整文读取和相对章节分页不丢原文换行，指定偏移时默认返回 100 行', () => {
    const body =
        'Heading\n=======\n' + Array.from({ length: 110 }, (_, i) => '第 ' + i + ' 行').join('\n');
    const raw = '---\nname: example\n---\n' + body;
    assert.deepEqual(readSkillSlice(raw), {
        content: raw,
        partial: false,
        offset: 0,
        total_lines: 115,
        has_more: false,
    });
    const first = readSkillSlice(raw, { section: 'Heading', offset: 0 });
    const last = readSkillSlice(raw, { section: 'Heading', offset: 100 });
    assert.equal(first.has_more, true);
    assert.equal(first.content + last.content, body);
    assert.equal(last.has_more, false);
    assert.equal(readSkillSlice(raw, { offset: 115 }).content, '');
    assert.equal(readSkillSlice('', {}).total_lines, 0);
    assert.equal(readSkillSlice('a\nb\n', { limit: 1 }).content, 'a\n');
    assert.equal(readSkillSlice('a\nb\n', { offset: 1 }).content, 'b\n');
});

test('指南别名忽略大小写，优先使用实际标题且不匹配原型属性', () => {
    const raw = '## 读取终端\n实际内容\n';
    const aliases = { Read: '读取终端' };
    assert.equal(readSkillSlice(raw, { section: ' READ ' }, aliases).content, raw);
    const custom = '## Read\n自定义内容\n';
    assert.equal(readSkillSlice(raw + custom, { section: 'read' }, aliases).content, custom);
    for (const section of ['__proto__', 'constructor', 'toString']) {
        assert.throws(() => readSkillSlice(raw, { section }, aliases), {
            code: 'section_not_found',
        });
    }
    const inherited = Object.create({ read: '读取终端' });
    assert.throws(() => readSkillSlice(raw, { section: 'read' }, inherited), {
        code: 'section_not_found',
    });
});

test('重名和缺失标题有明确错误，分页参数拒绝隐式转换与越界', () => {
    const raw = '---\nname: duplicate\n---\n# A\n## A\n## B\n';
    assert.throws(() => readSkillSlice(raw, { section: 'A' }), {
        code: 'section_ambiguous',
        message: /3、4/,
    });
    assert.throws(() => readSkillSlice(raw, { section: 'Missing' }), {
        code: 'section_not_found',
        message: /B/,
    });
    for (const args of [
        { offset: -1 },
        { offset: 1.2 },
        { offset: Infinity },
        { offset: null },
        { section: '' },
        { section: 1 },
        { limit: 501 },
        { limit: 0 },
        { limit: '1' },
        { limit: null },
    ]) {
        assert.throws(() => readSkillSlice(raw, args as any), { code: 'invalid_args' });
    }
});
