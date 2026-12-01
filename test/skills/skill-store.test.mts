import { test } from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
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
        process.platform === 'win32' ? 'junction' : 'dir',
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
        process.platform === 'win32' ? 'junction' : 'dir',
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
    await fs.symlink(outside, rootDir, process.platform === 'win32' ? 'junction' : 'dir');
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

test('跨 Node 进程写入共享同一文件锁', async t => {
    const { store, stateDir } = await fixture(t);
    const original = await store.save('same.md', 'start', null);
    const moduleURL = new URL('../../src/core/skill-store.ts', import.meta.url).href;
    const script = `import {SkillStore} from ${JSON.stringify(moduleURL)};const s=new SkillStore({stateDir:process.argv[1]});try{await s.save('same.md',process.argv[2],process.argv[3]);process.stdout.write('ok')}catch(e){process.stdout.write(e.code);}`;
    const run = (content: string) =>
        new Promise<string>((resolve, reject) => {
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
                    original.hash,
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

test('已有自定义基础技能无基线时保留并要求确认，删除后重启不复活', async t => {
    const { store, root, next } = await fixture(t, 'v1');
    await fs.mkdir(root);
    await fs.writeFile(path.join(root, 'SKILL.md'), 'preexisting');
    const conflict = await store.initialize();
    if (conflict.status !== 'conflict') return assert.fail('expected conflict');
    await store.resolveBaseSkill('keep_current', conflict.conflict);
    await store.delete('SKILL.md', hash('preexisting'));
    assert.equal((await store.initialize()).status, 'unchanged');
    assert.equal(await store.stat('SKILL.md'), null);
    const newer = await next('v2').initialize();
    if (newer.status !== 'conflict') return assert.fail('expected conflict');
    assert.equal(newer.conflict.currentHash, null);
});

test('退出进程遗留锁自动回收，保存不会永久等待', async t => {
    const { store, stateDir, root } = await fixture(t);
    const deadPid = await new Promise<number>((resolve, reject) => {
        const child = spawn(process.execPath, ['-e', ''], { windowsHide: true });
        const pid = child.pid!;
        child.on('error', reject);
        child.on('close', () => resolve(pid));
    });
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
    const deadPid = await new Promise<number>((resolve, reject) => {
        const child = spawn(process.execPath, ['-e', ''], { windowsHide: true });
        const pid = child.pid!;
        child.on('error', reject);
        child.on('close', () => resolve(pid));
    });
    await fs.writeFile(
        path.join(stateDir, `skills-${hash(root).slice(0, 16)}.lock`),
        JSON.stringify({ pid: deadPid, token: 'dead' }),
    );
    const moduleURL = new URL('../../src/core/skill-store.ts', import.meta.url).href;
    const script = `import {SkillStore} from ${JSON.stringify(moduleURL)};const s=new SkillStore({stateDir:process.argv[1]});try{await s.save('same.md',process.argv[2],process.argv[3]);process.stdout.write('ok')}catch(e){process.stdout.write(e.code);}`;
    const run = (content: string) =>
        new Promise<string>((resolve, reject) => {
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
                    original.hash,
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
    const outcomes = await Promise.all(Array.from({ length: 8 }, (_, i) => run('child' + i)));
    assert.equal(outcomes.filter(x => x === 'ok').length, 1);
    assert.equal(outcomes.filter(x => x === 'skill_conflict').length, 7);
});
