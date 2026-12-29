import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import nativeFs, { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SkillStore } from '../../src/core/skill-store.ts';
import { loadService } from '../helpers/load-service.mjs';

/** 每项测试使用独立技能库，文件系统观测仅注入被测实例。 */
async function fixture(t: TestContext) {
    const stateDir = await fs.mkdtemp(path.join(os.tmpdir(), 'tabby-index-'));
    t.after(() => fs.rm(stateDir, { recursive: true, force: true }));
    const store = new SkillStore({ stateDir, baseSkill: '# Guide' });
    const root = store.rootPath;
    await fs.mkdir(root);
    return { stateDir, root, store };
}

test('默认仅列当前层，按目录顺序分页，显式递归也只返回扁平条目', async t => {
    const { store } = await fixture(t);
    await store.initialize();
    await store.save('Linux/Debian.md', '# Debian', null);
    await store.save('A.md', 'plain md', null);
    await store.reorder('', ['SKILL.md', 'Linux', 'A.md']);
    const page = await store.discover({ offset: 1, limit: 1 });
    assert.deepEqual(page, {
        entries: [{ path: 'Linux', name: 'Linux', type: 'directory' }],
        total: 3,
        offset: 1,
        has_more: true,
    });
    assert.deepEqual(
        (await store.discover()).entries.map(e => e.name),
        ['Guide', 'Linux', 'A.md'],
    );
    assert.deepEqual((await store.discover({ path: 'Linux' })).entries, [
        { name: 'Debian', path: 'Linux/Debian.md', type: 'file' },
    ]);
    assert.deepEqual(
        (await store.discover({ recursive: true })).entries.map(e => e.path),
        ['SKILL.md', 'Linux', 'Linux/Debian.md', 'A.md'],
    );
    assert.deepEqual(await store.discover({ offset: 3 }), {
        entries: [],
        total: 3,
        offset: 3,
        has_more: false,
    });
    assert.deepEqual((await store.discover({ path: 'missing' })).entries, []);
});

test('关键词默认递归并按覆盖量优先，支持元数据、标题和路径，正文不参与匹配', async t => {
    const { store } = await fixture(t);
    await store.save('Linux/Debian.md', '# Debian\nsecret-body-value', null);
    await store.save(
        'Docker/build.md',
        '---\nname: Build\ndescription: 镜像打包\nkeywords: [compose, container]\n---\n# deploy',
        null,
    );
    await store.save('setup.MD', '# Docker on Debian', null);
    const matches = await store.discover({ query: 'ｄｏｃｋｅｒ，DEBIAN Debian', limit: 1 });
    assert.equal(matches.total, 3);
    assert.equal(matches.has_more, true);
    assert.deepEqual(matches.entries, [
        { path: 'setup.MD', type: 'file', name: 'Docker on Debian' },
    ]);
    assert.deepEqual(
        (await store.discover({ query: 'Debian Docker', offset: 1 })).entries.map(e => e.path),
        ['Linux/Debian.md', 'Docker/build.md'],
    );
    assert.equal((await store.discover({ query: 'docker', recursive: false })).total, 1);
    assert.equal((await store.discover({ query: 'docker', path: 'Linux' })).total, 0);
    assert.equal((await store.discover({ query: 'secret-body-value' })).total, 0);
    for (const query of ['镜像', 'Compose', 'Build', 'docker/build.md', 'deploy']) {
        assert.deepEqual((await store.discover({ query })).entries, [
            {
                path: 'Docker/build.md',
                name: 'Build',
                title: 'deploy',
                type: 'file',
                description: '镜像打包',
                keywords: ['compose', 'container'],
            },
        ]);
    }
});

test('只截短模型看到的摘要，保留 Unicode 字符、读取路径和完整的检索字段', async t => {
    const { root, store } = await fixture(t);
    const file = 'x'.repeat(101) + 'pathend.md';
    const name = '技'.repeat(98) + '🪄';
    const description = '🍀'.repeat(199);
    const keyword = '容'.repeat(38) + '🚀';
    const keywords = [
        keyword + 'keyend',
        ...Array.from({ length: 11 }, (_, i) => 'kw' + i),
        'lastkey',
    ];
    const content = [
        '---',
        'name: ' + name + 'nameend',
        'description: ' + description + 'descend',
        'keywords: ' + JSON.stringify(keywords),
        '---',
        '# Body',
    ].join('\n');
    await fs.writeFile(path.join(root, file), content);
    const [summary] = (await store.discover()).entries;
    assert.equal(summary.path, file);
    assert.equal(summary.name, name + '…');
    assert.equal(summary.description, description + '…');
    assert.deepEqual(summary.keywords, [keyword + '…', ...keywords.slice(1, 12)]);
    for (const query of ['pathend', 'nameend', 'descend', 'keyend', 'lastkey'])
        assert.deepEqual((await store.discover({ query })).entries, [summary]);
    assert.equal((await store.read(summary.path)).content, content);
});

test('检索只读文件前缀，分页浏览不读其他页，未变化的条目不重复打开', async t => {
    const { stateDir, root } = await fixture(t);
    const large = path.join(root, '001.md');
    await fs.writeFile(large, '# docker\n' + 'x'.repeat(50000) + '\n# too-late');
    for (let i = 2; i <= 21; i++)
        await fs.writeFile(path.join(root, String(i).padStart(3, '0') + '.md'), '# other');
    await fs.writeFile(path.join(root, 'private.bin'), 'opaque');
    const opened: string[] = [];
    const { SkillStore: Observed } = loadService('src/core/skill-store.ts', {
        fs: {
            ...nativeFs,
            promises: {
                ...fs,
                async readFile(file, ...args) {
                    assert.notEqual(path.dirname(file), root);
                    return fs.readFile(file, ...args);
                },
                async open(file, ...args) {
                    opened.push(path.basename(file));
                    const h = await fs.open(file, ...args);
                    return {
                        stat: opts => h.stat(opts),
                        read: (buf, offset, length, position) => {
                            assert.ok(length <= 8192);
                            assert.equal(position, 0);
                            return h.read(buf, offset, length, position);
                        },
                        close: () => h.close(),
                    };
                },
            },
        },
    });
    const index = new Observed({ stateDir });
    await index.discover({ limit: 1 });
    assert.deepEqual(opened, ['001.md']);
    const first = await index.discover();
    assert.equal(first.total, 21);
    assert.equal(first.entries.length, 20);
    assert.equal(first.has_more, true);
    assert.equal((await index.discover({ query: 'docker' })).entries[0].name, 'docker');
    assert.equal(opened.length, 21);
    assert.equal((await index.discover({ query: 'too-late' })).total, 0);
    assert.equal(opened.length, 21);
    await fs.writeFile(large, '# updated');
    await fs.unlink(path.join(root, '003.md'));
    await fs.rename(path.join(root, '002.md'), path.join(root, 'replacement.md'));
    const changed = await index.discover({ query: 'docker updated replacement 002 003' });
    assert.deepEqual(
        changed.entries.map(item => item.path),
        ['001.md', 'replacement.md'],
    );
    assert.deepEqual(opened.slice(21), ['001.md', 'replacement.md']);
});

test('发现不跟随目录链接，不暴露非 Markdown 内容，错误参数不能触发全目录扫描', async t => {
    const { root, store, stateDir } = await fixture(t);
    const outside = path.join(stateDir, 'outside');
    await fs.mkdir(outside);
    await fs.writeFile(path.join(outside, 'secret.md'), '# secret');
    await fs.symlink(
        outside,
        path.join(root, 'link'),
        process.platform === 'win32' ? 'junction' : 'dir',
    );
    await fs.writeFile(path.join(root, 'data.json'), 'secret');
    await fs.writeFile(path.join(root, 'allowed.md'), '# allowed');
    assert.deepEqual(
        (await store.discover({ recursive: true })).entries.map(e => e.path),
        ['allowed.md'],
    );
    assert.equal((await store.discover({ query: 'secret' })).total, 0);
    for (const p of ['../outside', 'link', 'allowed.md', outside, 'nested/../../outside']) {
        await assert.rejects(store.discover({ path: p }), { code: 'invalid_path' });
    }
    for (const args of [
        null,
        [],
        { query: 3 },
        { path: null },
        { recursive: 1 },
        { limit: 0 },
        { limit: 101 },
        { limit: 1.2 },
        { offset: -1 },
        { offset: 0.2 },
        { offset: Infinity },
        { directory: 'x' },
    ]) {
        await assert.rejects(store.discover(args as any), { code: 'invalid_args' });
    }
});
