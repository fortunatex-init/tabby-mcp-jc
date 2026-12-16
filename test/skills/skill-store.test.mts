import { test } from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import nativeFs from 'node:fs';
import { loadService } from '../helpers/load-service.mjs';
import path from 'node:path';
import os from 'node:os';
import { createHash, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { projectPath } from '../helpers/paths.mjs';
import { SkillStore, SkillStoreError } from '../../src/core/skill-store.ts';

const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const errorCode = (code: string) => (error: any) =>
    error instanceof SkillStoreError && error.code === code;

/** 每个测试独占真实临时状态目录，永不访问用户技能目录。 */
async function fixture(t: any, template = 'template v1') {
    const stateDir = await fs.mkdtemp(path.join(os.tmpdir(), 'tabby-skills-'));
    t.after(() => fs.rm(stateDir, { recursive: true, force: true }));
    const store = new SkillStore({ stateDir, baseSkill: template });
    return {
        stateDir,
        store,
        root: store.rootPath,
        next: (baseSkill: string) => new SkillStore({ stateDir, baseSkill }),
    };
}

test('首次启动创建基础技能，基线位于技能目录外且只含摘要', async t => {
    const { store, stateDir, root } = await fixture(t);
    assert.equal((await store.initialize()).status, 'created');
    assert.equal((await store.read('SKILL.md')).content, 'template v1');
    assert.deepEqual(
        JSON.parse(await fs.readFile(path.join(stateDir, 'base-skill.json'), 'utf8')),
        { templateHash: hash('template v1') },
    );
    assert.deepEqual(await fs.readdir(root), ['SKILL.md']);
    assert.equal((await store.initialize()).status, 'unchanged');
});

test('新建嵌套 Markdown、读取、树、改名与删除使用真实文件系统', async t => {
    const { store, root } = await fixture(t);
    assert.equal(await store.stat('中文/子目录/操作.md'), null);
    await assert.rejects(fs.stat(root), { code: 'ENOENT' });
    const doc = await store.save('中文\\子目录/操作.md', '# 操作', null);
    assert.equal(doc.path, '中文/子目录/操作.md');
    assert.equal((await store.read(doc.path)).hash, doc.hash);
    const list = await store.list();
    assert.equal(list[0].children?.[0].children?.[0].name, '操作.md');
    const moved = await store.rename(doc.path, '中文/子目录/新版.MD', doc.hash);
    await store.delete(moved.path, moved.hash);
    assert.equal(await store.stat(moved.path), null);
    await store.createFolder('empty');
    await assert.rejects(store.createFolder('empty'), errorCode('already_exists'));
});

test('无法持久化顺序时不提交文件或目录，恢复后可重试原请求', async t => {
    const { store, root } = await fixture(t);
    const existing = await store.save('old.md', 'original', null);
    const metadata = await fs.readFile(store.orderPath);
    // 用目录占据元数据文件名，Windows 和 POSIX 都会拒绝读写。
    await fs.unlink(store.orderPath);
    await fs.mkdir(store.orderPath);
    await assert.rejects(store.save('nested/new.md', 'text', null), errorCode('skill_io_error'));
    await assert.rejects(store.createFolder('new-folder'), errorCode('skill_io_error'));
    await assert.rejects(
        store.rename('old.md', 'new.md', existing.hash),
        errorCode('skill_io_error'),
    );
    await assert.rejects(store.delete('old.md', existing.hash), errorCode('skill_io_error'));
    assert.deepEqual(await fs.readdir(root), ['old.md']);
    await fs.rmdir(store.orderPath);
    await fs.writeFile(store.orderPath, metadata);
    assert.equal((await store.save('nested/new.md', 'text', null)).content, 'text');
});

test('一次技能树刷新只读一次各文件，隐藏文件更新仍可令目录版本失效', async t => {
    const { root, stateDir } = await fixture(t);
    const deep = path.join(root, 'a', 'b', 'c');
    await fs.mkdir(deep, { recursive: true });
    const visible = path.join(deep, 'sample.md'),
        hidden = path.join(deep, 'data.bin');
    await fs.writeFile(visible, Buffer.from([0xff]));
    await fs.writeFile(hidden, 'binary');
    const reads = new Map<string, number>();
    const count = (file: string) => reads.set(file, (reads.get(file) ?? 0) + 1);
    const { SkillStore: ObservedStore } = loadService('src/core/skill-store.ts', {
        fs: {
            ...nativeFs,
            promises: {
                ...fs,
                async open(file, ...args) {
                    count(file);
                    return fs.open(file, ...args);
                },
                async readFile(file, ...args) {
                    count(file);
                    return fs.readFile(file, ...args);
                },
            },
        },
    });
    const store = new ObservedStore({ stateDir });
    const [entry] = await store.list();
    assert.equal(reads.get(visible), 1);
    assert.equal(reads.get(hidden), 1);
    const node = entry.children[0].children[0].children[0];
    assert.equal(node.hash, (await store.read(node.path)).hash);
    await fs.writeFile(hidden, 'changed');
    assert.notEqual((await store.list())[0].hash, entry.hash);
});

test('同级顺序跨 Store 保留，各级独立排序且不改技能内容和目录摘要', async t => {
    const { store, stateDir, root } = await fixture(t);
    const a = await store.save('a.md', 'A', null);
    await store.save('b.md', 'B', null);
    await store.save('folder/x.md', 'X', null);
    await store.save('folder/y.md', 'Y', null);
    const before = (await store.stat('folder'))!.hash;
    await store.reorder('', ['b.md', 'folder', 'a.md']);
    await store.reorder('folder', ['folder/y.md', 'folder/x.md']);
    const reopened = new SkillStore({ stateDir });
    const tree = await reopened.list();
    assert.deepEqual(
        tree.map(entry => entry.path),
        ['b.md', 'folder', 'a.md'],
    );
    assert.deepEqual(
        tree[1].children?.map(entry => entry.name),
        ['y.md', 'x.md'],
    );
    assert.equal((await reopened.read('a.md')).hash, a.hash);
    assert.equal((await reopened.stat('folder'))!.hash, before);
    assert.equal(path.dirname(store.orderPath), stateDir);
    assert.deepEqual((await fs.readdir(root)).sort(), ['a.md', 'b.md', 'folder']);
    await reopened.save('0.md', 'new', null);
    assert.deepEqual(
        (await store.list()).map(entry => entry.name),
        ['b.md', 'folder', 'a.md', '0.md'],
    );
});

test('首次拖动前新节点也追加到末尾，自动创建的祖先目录不打乱已有节点', async t => {
    const { store } = await fixture(t);
    await store.save('z.md', 'Z', null);
    await store.save('a.md', 'A', null);
    await store.save('0-folder/deep/note.md', 'N', null);
    await store.createFolder('0-empty');
    assert.deepEqual(
        (await store.list()).map(entry => entry.name),
        ['z.md', 'a.md', '0-folder', '0-empty'],
    );
    const document = await store.read('z.md');
    await store.save('z.md', 'changed', document.hash);
    assert.deepEqual(
        (await store.list()).map(entry => entry.name),
        ['z.md', 'a.md', '0-folder', '0-empty'],
    );
});

test('排序拒绝跨层、重复、遗漏及过期节点列表，错误不覆盖已有顺序', async t => {
    const { store } = await fixture(t);
    await store.save('a.md', 'A', null);
    await store.save('b.md', 'B', null);
    await store.save('folder/x.md', 'X', null);
    await store.reorder('', ['b.md', 'folder', 'a.md']);
    for (const invalid of [
        ['a.md', 'folder/x.md'],
        ['a.md', 'a.md'],
    ])
        await assert.rejects(store.reorder('', invalid), errorCode('invalid_args'));
    for (const stale of [['a.md'], ['a.md', 'b.md', 'missing']])
        await assert.rejects(store.reorder('', stale), errorCode('skill_conflict'));
    await assert.rejects(store.reorder('missing', []), errorCode('not_found'));
    assert.deepEqual(
        (await store.list()).map(entry => entry.name),
        ['b.md', 'folder', 'a.md'],
    );
});

test('改名保留位置，移动目录迁移子级顺序，删除后同名新节点追加末尾', async t => {
    const { store } = await fixture(t);
    const a = await store.save('a.md', 'A', null);
    await store.save('b.md', 'B', null);
    await store.save('folder/x.md', 'X', null);
    await store.save('folder/y.md', 'Y', null);
    await store.createFolder('destination');
    await store.reorder('', ['b.md', 'folder', 'a.md', 'destination']);
    await store.reorder('folder', ['folder/y.md', 'folder/x.md']);
    await store.rename('a.md', 'renamed.md', a.hash);
    assert.deepEqual(
        (await store.list()).map(entry => entry.name),
        ['b.md', 'folder', 'renamed.md', 'destination'],
    );
    const directory = (await store.stat('folder'))!;
    await store.rename('folder', 'destination/moved', directory.hash);
    assert.deepEqual(
        (await store.list('destination/moved')).map(entry => entry.name),
        ['y.md', 'x.md'],
    );
    assert.deepEqual(
        (await store.list()).map(entry => entry.name),
        ['b.md', 'renamed.md', 'destination'],
    );
    await store.delete('b.md', (await store.read('b.md')).hash);
    await store.save('b.md', 'new B', null);
    assert.deepEqual(
        (await store.list()).map(entry => entry.name),
        ['renamed.md', 'destination', 'b.md'],
    );
    await store.delete('destination', (await store.stat('destination'))!.hash);
    const orders = JSON.parse(await fs.readFile(store.orderPath, 'utf8'));
    assert.equal(
        Object.keys(orders).some(key => key.startsWith('destination')),
        false,
    );
});

test('并发排序不同父目录不会丢失对方记录，损坏记录回退名称顺序后可重新保存', async t => {
    const { store, stateDir } = await fixture(t);
    for (const directory of ['one', 'two']) {
        await store.save(directory + '/a.md', 'A', null);
        await store.save(directory + '/b.md', 'B', null);
    }
    const other = new SkillStore({ stateDir });
    await Promise.all([
        store.reorder('one', ['one/b.md', 'one/a.md']),
        other.reorder('two', ['two/b.md', 'two/a.md']),
    ]);
    for (const directory of ['one', 'two'])
        assert.deepEqual(
            (await other.list(directory)).map(entry => entry.name),
            ['b.md', 'a.md'],
        );
    await fs.writeFile(store.orderPath, '{broken');
    assert.deepEqual(
        (await store.list('one')).map(entry => entry.name),
        ['a.md', 'b.md'],
    );
    await store.reorder('one', ['one/b.md', 'one/a.md']);
    assert.deepEqual(
        (await other.list('one')).map(entry => entry.name),
        ['b.md', 'a.md'],
    );
});

test('拒绝绝对路径、父级跳转、根目录修改和非 Markdown 文件操作', async t => {
    const { store } = await fixture(t);
    for (const candidate of [
        '../outside.md',
        'a/../outside.md',
        'a\\..\\outside.md',
        '/x.md',
        'C:\\x.md',
        'C:x.md',
        '\\\\server\\share\\x.md',
        'bad\0.md',
    ]) {
        await assert.rejects(store.save(candidate, 'x', null), errorCode('invalid_path'));
    }
    await assert.rejects(store.delete('', 'x'), errorCode('invalid_path'));
    await assert.rejects(store.save('x.txt', 'x', null), errorCode('unsupported_file'));
    await assert.rejects(store.read('x.txt'), errorCode('unsupported_file'));
    await assert.rejects(store.read('missing.md'), errorCode('not_found'));
});

test('缺失路径读取不创建父目录，已有非目录祖先被拒绝', async t => {
    const { store, root } = await fixture(t);
    await store.initialize();
    assert.equal(await store.stat('missing/child.md'), null);
    assert.equal((await fs.readdir(root)).includes('missing'), false);
    await fs.writeFile(path.join(root, 'parent.md'), 'file');
    await assert.rejects(store.save('parent.md/child.md', 'x', null), errorCode('invalid_path'));
});

test('现有符号链接及链接祖先不可读写，目录删除不跟随链接', async t => {
    const { store, root, stateDir } = await fixture(t);
    await store.initialize();
    const outside = path.join(stateDir, 'outside');
    await fs.mkdir(outside);
    await fs.writeFile(path.join(outside, 'safe.md'), 'outside');
    await fs.symlink(
        outside,
        path.join(root, 'escape'),
        os.platform() === 'win32' ? 'junction' : 'dir',
    );
    await assert.rejects(store.read('escape/safe.md'), errorCode('invalid_path'));
    await assert.rejects(store.save('escape/new/deep.md', 'x', null), errorCode('invalid_path'));
    assert.equal(
        (await store.list()).some(item => item.name === 'escape'),
        false,
    );
    await store.createFolder('container');
    await fs.symlink(
        outside,
        path.join(root, 'container', 'link'),
        os.platform() === 'win32' ? 'junction' : 'dir',
    );
    const snapshot = await store.stat('container');
    await store.delete('container', snapshot!.hash);
    assert.equal(await fs.readFile(path.join(outside, 'safe.md'), 'utf8'), 'outside');
    assert.equal((await fs.readdir(outside)).includes('new'), false);
});

test('根目录本身为链接时不能初始化或读取', async t => {
    const { stateDir } = await fixture(t);
    const outside = path.join(stateDir, 'outside');
    await fs.mkdir(outside);
    const rootDir = path.join(stateDir, 'link-root');
    await fs.symlink(outside, rootDir, os.platform() === 'win32' ? 'junction' : 'dir');
    const store = new SkillStore({ stateDir, rootDir });
    await assert.rejects(store.initialize(), errorCode('invalid_path'));
    await assert.rejects(store.stat('missing.md'), errorCode('invalid_path'));
});

test('乐观并发阻止过期保存、改名、删除以及未确认覆盖', async t => {
    const { store, root } = await fixture(t);
    const original = await store.save('a.md', 'first', null);
    await fs.writeFile(path.join(root, 'a.md'), 'external');
    await assert.rejects(store.save('a.md', 'lost', original.hash), errorCode('skill_conflict'));
    await assert.rejects(store.rename('a.md', 'b.md', original.hash), errorCode('skill_conflict'));
    await assert.rejects(store.delete('a.md', original.hash), errorCode('skill_conflict'));
    const current = await store.read('a.md');
    const dest = await store.save('b.md', 'destination', null);
    await assert.rejects(store.rename('a.md', 'b.md', current.hash), errorCode('skill_conflict'));
    await store.rename('a.md', 'b.md', current.hash, dest.hash);
    assert.equal((await store.read('b.md')).content, 'external');
    assert.equal(
        (await fs.readdir(root)).some(name => name.endsWith('.tmp')),
        false,
    );
});

test('目录摘要检测展示文件和未展示文件变化，删除覆盖全部内容', async t => {
    const { store, root } = await fixture(t);
    await store.save('dir/a.md', 'original', null);
    await fs.writeFile(path.join(root, 'dir', 'hidden.bin'), 'hidden');
    const before = await store.stat('dir');
    await fs.writeFile(path.join(root, 'dir', 'hidden.bin'), 'edited');
    await assert.rejects(store.delete('dir', before!.hash), errorCode('skill_conflict'));
    await assert.rejects(store.rename('dir', 'moved', before!.hash), errorCode('skill_conflict'));
    assert.deepEqual(
        (await store.list('dir')).map(x => x.name),
        ['a.md'],
    );
    const current = await store.stat('dir');
    await store.delete('dir', current!.hash);
    assert.equal(await store.stat('dir'), null);
});

test('两个 Store 实例对同一 expectedHash 同时保存只能一个成功', async t => {
    const { store, stateDir, root } = await fixture(t);
    const second = new SkillStore({ stateDir });
    const original = await store.save('same.md', 'start', null);
    const results = await Promise.allSettled([
        store.save('same.md', 'first', original.hash),
        second.save('same.md', 'second', original.hash),
    ]);
    assert.equal(results.filter(x => x.status === 'fulfilled').length, 1);
    const rejected = results.find(x => x.status === 'rejected') as PromiseRejectedResult;
    assert.equal(rejected.reason.code, 'skill_conflict');
    assert.equal(
        (await fs.readdir(root)).some(name => name.endsWith('.tmp')),
        false,
    );
    assert.equal(
        (await fs.readdir(stateDir)).some(name => name.endsWith('.lock')),
        false,
    );
});

/** 通过独立 Node 进程验证各实例共享同一文件锁。 */
function saveInChild(stateDir: string, content: string, revision: string): Promise<string> {
    const moduleURL = new URL('../../src/core/skill-store.ts', import.meta.url).href;
    const script = `import {SkillStore} from ${JSON.stringify(moduleURL)};const s=new SkillStore({stateDir:process.argv[1]});try{await s.save('same.md',process.argv[2],process.argv[3]);process.stdout.write('ok')}catch(e){process.stdout.write(e.code);}`;
    return new Promise<string>((resolve, reject) => {
        const child = spawn(
            process.execPath,
            [
                '--import',
                new URL('../helpers/register-ts.mjs', import.meta.url).href,
                '--input-type=module',
                '-e',
                script,
                stateDir,
                content,
                revision,
            ],
            { cwd: projectPath(), windowsHide: true },
        );
        let out = '';
        let stderr = '';
        child.stdout.on('data', chunk => (out += chunk));
        child.stderr.on('data', chunk => (stderr += chunk));
        child.on('error', reject);
        child.on('close', code => (code ? reject(new Error(stderr)) : resolve(out)));
    });
}

test('跨 Node 进程写入共享同一文件锁', async t => {
    const { store, stateDir } = await fixture(t);
    const original = await store.save('same.md', 'start', null);
    const run = (content: string) => saveInChild(stateDir, content, original.hash);
    assert.deepEqual((await Promise.all([run('child1'), run('child2')])).sort(), [
        'ok',
        'skill_conflict',
    ]);
});

test('保存前调用方取消阻止提交并清理临时文件', async t => {
    const { store, root } = await fixture(t);
    const original = await store.save('a.md', 'original', null);
    let checks = 0;
    await assert.rejects(
        store.save('a.md', 'cancelled', original.hash, () => {
            if (++checks === 4) throw new Error('caller disconnected');
        }),
        /caller disconnected/,
    );
    assert.equal((await store.read('a.md')).content, 'original');
    assert.deepEqual(await fs.readdir(root), ['a.md']);
});

test('临时文件清理失败时保留先发生的技能保存错误', async t => {
    const { store, root, stateDir } = await fixture(t);
    const original = await store.save('a.md', 'original', null);
    const before = await fs.readdir(stateDir);
    const unlink = fs.unlink;
    let cleanupFailed = false;
    t.mock.method(fs, 'unlink', async (file: string) => {
        await unlink(file);
        if (path.basename(file).startsWith('.skill-')) {
            cleanupFailed = true;
            throw Object.assign(new Error('temporary cleanup failed'), { code: 'EIO' });
        }
    });

    let checks = 0;
    await assert.rejects(
        store.save('a.md', 'cancelled', original.hash, () => {
            if (++checks === 4) throw new Error('caller disconnected');
        }),
        /caller disconnected/,
    );
    assert.equal(cleanupFailed, true);
    assert.equal((await store.read('a.md')).content, 'original');
    assert.deepEqual(await fs.readdir(root), ['a.md']);
    assert.deepEqual(await fs.readdir(stateDir), before);
});

test('模板升级自动更新未修改内容；已修改内容在同模板重启时保留', async t => {
    const { store, next } = await fixture(t, 'v1');
    await store.initialize();
    const v2 = next('v2');
    assert.equal((await v2.initialize()).status, 'updated');
    const doc = await v2.read('SKILL.md');
    await v2.save('SKILL.md', 'user', doc.hash);
    assert.equal((await v2.initialize()).status, 'unchanged');
    assert.equal((await v2.read('SKILL.md')).content, 'user');
});

test('本地内容已经等于新模板时只前移基线', async t => {
    const { store, next } = await fixture(t, 'v1');
    await store.initialize();
    await store.save('SKILL.md', 'v2', hash('v1'));
    assert.equal((await next('v2').initialize()).status, 'unchanged');
    assert.equal((await next('v3').initialize()).status, 'updated');
});

test('双方修改返回冲突，保留当前只更新基线且不重复询问', async t => {
    const { store, next } = await fixture(t, 'v1');
    await store.initialize();
    await store.save('SKILL.md', 'user', hash('v1'));
    const upgraded = next('v2');
    const result = await upgraded.initialize();
    assert.equal(result.status, 'conflict');
    if (result.status !== 'conflict') return;
    assert.equal(result.conflict.currentContent, 'user');
    assert.equal(result.conflict.templateContent, 'v2');
    await upgraded.resolveBaseSkill('keep_current', result.conflict);
    assert.equal((await upgraded.initialize()).status, 'unchanged');
    assert.equal((await upgraded.read('SKILL.md')).content, 'user');
});

test('接受新版原子替换；确认窗口期间修改则拒绝过期决定', async t => {
    const { store, next } = await fixture(t, 'v1');
    await store.initialize();
    await store.save('SKILL.md', 'user', hash('v1'));
    const upgraded = next('v2');
    const first = await upgraded.initialize();
    if (first.status !== 'conflict') return assert.fail('expected conflict');
    await upgraded.save('SKILL.md', 'newer user', hash('user'));
    await assert.rejects(
        upgraded.resolveBaseSkill('use_new', first.conflict),
        errorCode('skill_conflict'),
    );
    const second = await upgraded.initialize();
    if (second.status !== 'conflict') return assert.fail('expected conflict');
    await upgraded.resolveBaseSkill('use_new', second.conflict);
    assert.equal((await upgraded.read('SKILL.md')).content, 'v2');
    assert.equal((await upgraded.initialize()).status, 'unchanged');
});

test('已有自定义指南无基线时保留并要求确认，旧版已移走的指南在下次启动时补齐', async t => {
    const { store, root, next } = await fixture(t, 'v1');
    await fs.mkdir(root);
    await fs.writeFile(path.join(root, 'SKILL.md'), 'preexisting');
    const conflict = await store.initialize();
    if (conflict.status !== 'conflict') return assert.fail('expected conflict');
    await store.resolveBaseSkill('keep_current', conflict.conflict);
    assert.equal((await store.read('SKILL.md')).content, 'preexisting');
    await fs.rename(path.join(root, 'SKILL.md'), path.join(root, 'MCP使用指南.md'));
    assert.equal((await store.initialize()).status, 'created');
    assert.equal((await store.read('SKILL.md')).content, 'v1');
    assert.equal((await store.read('MCP使用指南.md')).content, 'preexisting');
    await fs.unlink(path.join(root, 'SKILL.md'));
    assert.equal((await next('v2').initialize()).status, 'created');
    assert.equal((await store.read('SKILL.md')).content, 'v2');
});

test('根指南优先于旧顺序并禁止删除、移动、覆盖改名，子目录同名文件可管理', async t => {
    const { store } = await fixture(t);
    await store.initialize();
    const guide = await store.read('SKILL.md');
    const own = await store.save('MCP使用指南.md', 'other', null);
    const nested = await store.save('folder/SKILL.md', 'nested', null);
    await fs.writeFile(store.orderPath, JSON.stringify({ '': [own.path, 'folder', guide.path] }));
    assert.deepEqual(
        (await store.list()).map(entry => entry.path),
        [guide.path, own.path, 'folder'],
    );
    await assert.rejects(
        store.reorder('', [own.path, guide.path, 'folder']),
        errorCode('invalid_args'),
    );
    await assert.rejects(
        store.rename(guide.path, 'folder/moved.md', guide.hash),
        errorCode('invalid_path'),
    );
    await assert.rejects(
        store.rename(own.path, guide.path, own.hash, guide.hash),
        errorCode('invalid_path'),
    );
    await assert.rejects(store.delete('./SKILL.md', guide.hash), errorCode('invalid_path'));
    await store.delete(nested.path, nested.hash);
    assert.equal((await store.read(guide.path)).content, guide.content);
    assert.equal((await store.read(own.path)).content, own.content);
});

test('按实际卷是否区分大小写保护指南，独立的小写文件允许正常删除', async t => {
    const { store, root } = await fixture(t);
    await fs.mkdir(root);
    await fs.writeFile(path.join(root, 'skill.md'), 'existing');
    const alias = Boolean(await store.stat('SKILL.md'));
    await store.initialize();
    if (alias) {
        assert.deepEqual(
            (await store.list()).map(entry => entry.path),
            ['SKILL.md'],
        );
        await assert.rejects(store.delete('skill.md', hash('existing')), errorCode('invalid_path'));
        await assert.rejects(
            store.rename('sKiLL.mD', 'other.md', hash('existing')),
            errorCode('invalid_path'),
        );
        assert.equal((await store.read('SKILL.md')).content, 'existing');
    } else {
        assert.deepEqual(
            (await store.list()).map(entry => entry.path),
            ['SKILL.md', 'skill.md'],
        );
        await store.delete('skill.md', hash('existing'));
        assert.equal((await store.read('SKILL.md')).content, 'template v1');
    }
});

/** 用已经结束的真实进程模拟上次写入期间崩溃，避免误用正在运行的 PID。 */
async function exitedChildPid(): Promise<number> {
    return new Promise<number>((resolve, reject) => {
        const child = spawn(process.execPath, ['-e', ''], { windowsHide: true });
        child.on('error', reject);
        child.on('close', () => resolve(child.pid!));
    });
}

test('回收标记前若锁已交给新进程，旧清理不会移除新锁', async t => {
    const { store, stateDir, root } = await fixture(t);
    const guard = path.join(stateDir, `skills-${hash(root).slice(0, 16)}.lock.guard`);
    const stale = path.join(guard, (await exitedChildPid()) + '-' + randomUUID());
    const liveName = process.pid + '-' + randomUUID();
    await fs.mkdir(guard);
    await fs.writeFile(stale, '');
    const unlink = fs.unlink;
    let swapped = false;
    t.mock.method(fs, 'unlink', async (file: string) => {
        if (file === stale && !swapped) {
            // 精确模拟原持有者被其他回收者清理，随后另一位写入者抢先获得锁。
            await unlink(stale);
            await fs.rmdir(guard);
            await fs.mkdir(guard);
            await fs.writeFile(path.join(guard, liveName), 'keep');
            swapped = true;
        }
        await unlink(file);
    });
    let calls = 0;
    await assert.rejects(
        store.save('same.md', 'test', null, () => {
            if (swapped || ++calls > 5) throw new Error('cancelled');
        }),
        /cancelled/,
    );
    assert.ok(swapped);
    assert.deepEqual(await fs.readdir(guard), [liveName]);
    assert.deepEqual(await fs.readdir(stateDir), [path.basename(guard)]);
});

test('上次释放中断留下空锁目录，下一次保存仍能成功并完整释放', async t => {
    const { store, stateDir, root } = await fixture(t);
    const guard = path.join(stateDir, `skills-${hash(root).slice(0, 16)}.lock.guard`);
    await fs.mkdir(guard);
    await store.save('empty.md', 'done', null);
    assert.equal((await store.read('empty.md')).content, 'done');
    assert.equal(
        (await fs.readdir(stateDir)).some(name => name.includes('.lock')),
        false,
    );
});

test(
    'Windows 释放锁遇到短暂文件占用时只重试释放',
    { skip: process.platform !== 'win32' },
    async t => {
        const { store, stateDir, root } = await fixture(t);
        const lock = path.join(stateDir, `skills-${hash(root).slice(0, 16)}.lock`);
        const unlink = fs.unlink;
        let attempts = 0;
        t.mock.method(fs, 'unlink', async (file: string) => {
            if (file === lock && ++attempts === 1)
                throw Object.assign(new Error('sharing violation'), { code: 'EPERM' });
            await unlink(file);
        });
        await store.save('retry.md', 'once', null);
        assert.equal(attempts, 2);
        assert.equal((await store.read('retry.md')).content, 'once');
        assert.equal(
            (await fs.readdir(stateDir)).some(name => name.includes('.lock')),
            false,
        );
    },
);

test('退出进程遗留锁自动回收，保存不会永久等待', async t => {
    const { store, stateDir, root } = await fixture(t);
    const deadPid = await exitedChildPid();
    const lockPath = path.join(stateDir, `skills-${hash(root).slice(0, 16)}.lock`);
    await fs.writeFile(lockPath, JSON.stringify({ pid: deadPid, token: 'dead-owner' }));
    await store.save('recovered.md', 'recovered', null);
    assert.equal((await store.read('recovered.md')).content, 'recovered');
    assert.equal(
        (await fs.readdir(stateDir)).some(name => name.endsWith('.lock')),
        false,
    );
});

test('等待其他窗口的活进程锁时可取消且不抢锁', async t => {
    const { store, stateDir, root } = await fixture(t);
    const lockPath = path.join(stateDir, `skills-${hash(root).slice(0, 16)}.lock`);
    const record = JSON.stringify({ pid: process.pid, token: 'another-window' });
    await fs.writeFile(lockPath, record);
    let checks = 0;
    await assert.rejects(
        store.save('cancelled.md', 'cancelled', null, () => {
            if (++checks >= 3) throw new Error('caller paused');
        }),
        /caller paused/,
    );
    assert.equal(await fs.readFile(lockPath, 'utf8'), record);
    assert.equal(await store.stat('cancelled.md'), null);
    assert.deepEqual(await fs.readdir(stateDir), [path.basename(lockPath)]);
});

test('多个进程同时回收已退出进程的锁仍只能一个提交', async t => {
    const { store, stateDir, root } = await fixture(t);
    const original = await store.save('same.md', 'start', null);
    const deadPid = await exitedChildPid();
    await fs.writeFile(
        path.join(stateDir, `skills-${hash(root).slice(0, 16)}.lock`),
        JSON.stringify({ pid: deadPid, token: 'dead' }),
    );
    const guard = path.join(stateDir, `skills-${hash(root).slice(0, 16)}.lock.guard`);
    await fs.mkdir(guard);
    await fs.writeFile(path.join(guard, deadPid + '-' + randomUUID()), '');
    const run = (content: string) => saveInChild(stateDir, content, original.hash);
    const outcomes = await Promise.all(Array.from({ length: 8 }, (_, i) => run('child' + i)));
    assert.deepEqual(outcomes.slice().sort(), ['ok', ...Array(7).fill('skill_conflict')]);
    assert.equal((await store.read('same.md')).content, 'child' + outcomes.indexOf('ok'));
    assert.equal(
        (await fs.readdir(stateDir)).some(name => name.includes('.lock')),
        false,
    );
});
