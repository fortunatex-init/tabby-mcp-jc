import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assertToolResult } from '../helpers/tool-result.mts';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Subject } from 'rxjs';
import { loadService } from '../helpers/load-service.mjs';
import type { SkillStore as SkillStoreType } from '../../src/core/skill-store.js';
import type { SkillService as SkillServiceType } from '../../src/services/skill.service.js';

const { SkillStore } = loadService('src/core/skill-store.ts') as {
    SkillStore: typeof SkillStoreType;
};

/** 使用真实临时文件存储，仅替换宿主弹窗与 Angular 边界。 */
function fixture(options: { stateDir?: string; baseSkill?: string } = {}) {
    const stateDir =
        options.stateDir || fs.mkdtempSync(path.join(os.tmpdir(), 'tabby-skills-service-'));
    class TestStore extends SkillStore {
        constructor() {
            super({ stateDir, baseSkill: options.baseSkill || '# Base' });
        }
    }
    const { SkillService } = loadService('src/services/skill.service.ts', {
        '../core/skill-store': { SkillStore: TestStore },
        '../components/modal-style': loadService('src/components/modal-style.ts'),
    });
    const refs: any[] = [];
    const control = { paused: false, cancelWaits$: new Subject<void>() };
    const errors: string[] = [];
    let insideZone = false;
    const assignments: Array<{ key: PropertyKey; insideZone: boolean }> = [];
    const settings = { allowSaveSkill: true };
    const service: SkillServiceType = new SkillService(
        {
            run: fn => {
                insideZone = true;
                try {
                    return fn();
                } finally {
                    insideZone = false;
                }
            },
        },
        {
            open() {
                let resolve, reject;
                const ref = {
                    componentInstance: new Proxy(
                        {},
                        {
                            set(target, key, value) {
                                assignments.push({ key, insideZone });
                                target[key] = value;
                                return true;
                            },
                        },
                    ),
                    result: new Promise((a, b) => {
                        resolve = a;
                        reject = b;
                    }),
                    close: v => resolve(v),
                    dismiss: v => reject(v),
                };
                refs.push(ref);
                return ref;
            },
        },
        { error: message => errors.push(message) },
        control,
        { store: { tabbyMcp: settings } },
    );
    return {
        settings,
        service,
        stateDir,
        refs,
        control,
        errors,
        assignments,
        close() {
            service.ngOnDestroy();
            fs.rmSync(stateDir, { recursive: true, force: true });
        },
    };
}

async function until(predicate: () => boolean) {
    for (let i = 0; i < 200; i++) {
        if (predicate()) return;
        await new Promise(resolve => setTimeout(resolve, 5));
    }
    assert.fail('Expected asynchronous state did not arrive');
}

test('模型只查摘要，按章节分页，误传片段版本时不覆盖其他章节或弹出保存确认', async () => {
    const f = fixture({ baseSkill: '# 自定义指南\n## execution\n自定义步骤' });
    try {
        const { ToolsService } = loadService('src/services/tools.service.ts');
        Object.assign(f.settings, { allowReadSkills: true });
        const tools = new ToolsService(
            { list: () => [] },
            { store: { tabbyMcp: f.settings } },
            { write() {} },
            {},
            {},
            { ...f.control, record() {} },
            {},
            f.service,
        );
        const relative = 'ops/docker.md';
        const content =
            '---\nname: Docker\nkeywords: [镜像]\n---\n# Docker\n## 拉取\n步骤一\n步骤二\n## 构建\n其他内容';
        await f.service.initialize();
        await f.service.store.save(relative, content, null);
        f.service.store.list = async () => assert.fail('模型检索不应构造设置页文件树');
        const first = await tools.call('list_skills', {});
        assertToolResult('list_skills', first);
        assert.deepEqual(
            first.entries.map(item => item.kind),
            ['file', 'directory'],
        );
        assert.equal(first.entries[1].children, undefined);
        const page = await tools.call('list_skills', { query: '镜像', path: 'ops', limit: 1 });
        assert.equal(page.total, 1);
        assert.equal(page.has_more, false);
        assert.deepEqual(page.entries, [
            { path: relative, kind: 'file', name: 'Docker', keywords: ['镜像'] },
        ]);
        const custom = await tools.call('read_skill', { path: 'SKILL.md', section: 'execution' });
        assert.equal(custom.content, '## execution\n自定义步骤');
        assert.equal(custom.builtin, undefined);
        const part = await tools.call('read_skill', {
            path: relative,
            section: '拉取',
            offset: 1,
            limit: 1,
        });
        assert.equal(part.content, '步骤一\n');
        assert.equal(part.partial, true);
        assert.equal(part.total_lines, 3);
        assert.equal(part.has_more, true);
        assert.equal(part.offset, 1);
        const full = await tools.call('read_skill', { path: relative });
        assertToolResult('read_skill', part);
        assertToolResult('read_skill', full);
        assert.deepEqual(full, { path: relative, ...(await f.service.read(relative)) });
        assert.notEqual(full.revision, part.revision);
        await assert.rejects(
            tools.call('save_skill', {
                path: relative,
                content: part.content,
                description: '测试片段保护',
                expected_revision: part.revision,
            }),
            { code: 'skill_conflict' },
        );
        assert.equal(f.refs.length, 0);
        assert.equal((await f.service.read(relative)).content, content);
    } finally {
        f.close();
    }
});

test('服务保存排序并通知变化，另一个窗口能检测排序更新且不打开确认弹窗', async () => {
    const f = fixture();
    let other: ReturnType<typeof fixture> | undefined;
    try {
        await f.service.initialize();
        await f.service.createFile('a.md', 'A');
        await f.service.createFile('b.md', 'B');
        other = fixture({ stateDir: f.stateDir });
        await other.service.initialize();
        let firstChanges = 0;
        let otherChanges = 0;
        f.service.changed$.subscribe(() => firstChanges++);
        other.service.changed$.subscribe(() => otherChanges++);
        await f.service.reorder('', ['SKILL.md', 'b.md', 'a.md']);
        assert.ok(firstChanges > 0);
        await until(() => otherChanges > 0);
        assert.deepEqual(
            (await other.service.list()).map(node => node.path),
            ['SKILL.md', 'b.md', 'a.md'],
        );
        assert.equal(f.refs.length + other.refs.length, 0);
        assert.equal((await f.service.read('a.md')).content, 'A');
    } finally {
        other?.service.ngOnDestroy();
        f.close();
    }
});

test('按编辑版本恢复内置指南并通知界面，保留同名用户文件', async () => {
    const f = fixture();
    try {
        const original = await f.service.read('SKILL.md');
        await f.service.save('SKILL.md', '# 手动编辑', original.revision);
        await f.service.createFile('MCP使用指南.md', '# 同名文件');
        const edited = await f.service.read('SKILL.md');
        await assert.rejects(f.service.restoreGuide(original.revision), { code: 'skill_conflict' });
        let changes = 0;
        f.service.changed$.subscribe(() => changes++);
        await f.service.restoreGuide(edited.revision);
        assert.ok(changes > 0);
        assert.deepEqual(await f.service.read('SKILL.md'), original);
        assert.equal((await f.service.read('MCP使用指南.md')).content, '# 同名文件');
    } finally {
        f.close();
    }
});

test('模型确认展示说明和来源，确认前不创建父目录，拒绝不落盘', async () => {
    const f = fixture();
    try {
        const request = f.service.saveFromModel(
            { path: '项目/流程.md', content: '# Plan', description: '补充已确认的部署步骤' },
            'Codex',
        );
        const rejected = assert.rejects(request, { code: 'skill_save_denied' });
        await until(() => f.refs.length === 1);
        assert.equal(f.refs[0].componentInstance.description, '补充已确认的部署步骤');
        assert.equal(f.refs[0].componentInstance.source, 'Codex');
        assert.equal(f.refs[0].componentInstance.currentContent, null);
        assert.ok(f.assignments.length >= 6);
        assert.ok(
            f.assignments.every(write => write.insideZone),
            '确认内容必须在 Angular 同一轮变更检测中赋值',
        );
        assert.equal(fs.existsSync(path.join(f.stateDir, 'skills/项目')), false);
        f.refs[0].close(false);
        await rejected;
        assert.equal(fs.existsSync(path.join(f.stateDir, 'skills/项目')), false);
        assert.equal(f.service.pendingCount, 0);
    } finally {
        f.close();
    }
});

test('只给技能名时确认并保存根目录同名文件，显式指定的子目录文件可独立更新', async () => {
    const f = fixture();
    try {
        const request = f.service.saveFromModel({
            path: 'Debian',
            content: '# Debian',
            description: '新建 Debian 技能',
        });
        await until(() => f.refs.length === 1);
        assert.equal(f.refs[0].componentInstance.relativePath, 'Debian.md');
        assert.equal(await f.service.store.stat('Debian.md'), null);
        f.refs[0].close(true);
        assert.equal(assertToolResult('save_skill', await request).path, 'Debian.md');
        assert.equal(await f.service.store.stat('Debian'), null);

        const nestedPath = 'Debian/SKILL.md';
        await f.service.createFile(nestedPath, '# 原有说明');
        const original = await f.service.read(nestedPath);
        const update = f.service.saveFromModel({
            path: nestedPath,
            content: '# 更新后的说明',
            description: '更新已有文件',
            expected_revision: original.revision,
        });
        await until(() => f.refs.length === 2);
        assert.equal(f.refs[1].componentInstance.relativePath, nestedPath);
        f.refs[1].close(true);
        assert.equal((await update).path, nestedPath);
        assert.equal((await f.service.read(nestedPath)).content, '# 更新后的说明');
        assert.equal((await f.service.read('Debian.md')).content, '# Debian');
    } finally {
        f.close();
    }
});

test('明确同意后保存中文路径，第二个服务实例读取同一内容', async () => {
    const f = fixture();
    try {
        const request = f.service.saveFromModel(
            { path: '项目/流程.md', content: '# 已确认', description: '新增流程' },
            'Claude',
        );
        await until(() => f.refs.length === 1);
        f.refs[0].close(true);
        const saved = await request;
        const other = new SkillStore({ stateDir: f.stateDir, baseSkill: '# Base' });
        assert.equal((await other.read(saved.path)).content, '# 已确认');
        assert.equal((await f.service.read(saved.path)).revision, saved.revision);
        assert.equal((await f.service.list()).find(x => x.name === '项目').kind, 'directory');
    } finally {
        f.close();
    }
});

test('修改说明必填，空说明和无效路径不会显示确认框', async () => {
    const f = fixture();
    try {
        await assert.rejects(
            f.service.saveFromModel({ path: 'a.md', content: 'x', description: ' ' }),
            { code: 'invalid_args' },
        );
        await assert.rejects(
            f.service.saveFromModel({ path: '../outside.md', content: 'x', description: 'why' }),
            { code: 'invalid_path' },
        );
        assert.equal(f.refs.length, 0);
    } finally {
        f.close();
    }
});

test('等待用户确认期间文件变化，即使确认也拒绝覆盖', async () => {
    const f = fixture();
    try {
        await f.service.createFile('a.md', 'old');
        const request = f.service.saveFromModel({
            path: 'a.md',
            content: 'model',
            description: 'change',
        });
        const rejected = assert.rejects(request, { code: 'skill_conflict' });
        await until(() => f.refs.length === 1);
        const current = await f.service.read('a.md');
        await f.service.save('a.md', 'manual', current.revision);
        f.refs[0].close(true);
        await rejected;
        assert.equal((await f.service.read('a.md')).content, 'manual');
    } finally {
        f.close();
    }
});

test('传入过期revision时不弹窗；用户手动保存也不能覆盖别的写入', async () => {
    const f = fixture();
    try {
        await f.service.createFile('a.md', 'old');
        const old = await f.service.read('a.md');
        await f.service.save('a.md', 'new', old.revision);
        await assert.rejects(
            f.service.saveFromModel({
                path: 'a.md',
                content: 'model',
                description: 'change',
                expected_revision: old.revision,
            }),
            { code: 'skill_conflict' },
        );
        await assert.rejects(() => f.service.save('a.md', 'manual', old.revision), {
            code: 'skill_conflict',
        });
        assert.equal(f.refs.length, 0);
    } finally {
        f.close();
    }
});

for (const reason of ['disconnect', 'pause']) {
    test(`${reason}关闭待确认弹窗且不保存`, async () => {
        const f = fixture();
        const ac = new AbortController();
        try {
            const request = f.service.saveFromModel(
                { path: 'a.md', content: 'x', description: 'change' },
                'Cursor',
                ac.signal,
            );
            const rejected = assert.rejects(request, { code: 'client_cancelled' });
            await until(() => f.refs.length === 1);
            if (reason === 'pause') f.control.cancelWaits$.next();
            else ac.abort();
            await rejected;
            assert.equal(fs.existsSync(path.join(f.stateDir, 'skills/a.md')), false);
            assert.equal(f.service.pendingCount, 0);
        } finally {
            f.close();
        }
    });
}

for (const accepted of [true, false]) {
    test(`基础技能双方变更共用差异确认：${accepted ? '使用新版' : '保留当前'}`, async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tabby-skills-upgrade-'));
        const old = new SkillStore({ stateDir: dir, baseSkill: '# Old' });
        await old.initialize();
        const doc = await old.read('SKILL.md');
        await old.save('SKILL.md', '# User', doc.hash);
        const f = fixture({ stateDir: dir, baseSkill: '# New' });
        try {
            await f.service.initialize();
            await until(() => f.refs.length === 1);
            assert.equal(f.refs[0].componentInstance.mode, 'upgrade');
            assert.equal(f.refs[0].componentInstance.currentContent, '# User');
            assert.equal(f.refs[0].componentInstance.proposedContent, '# New');
            assert.ok(f.refs[0].componentInstance.description);
            const baselinePath = path.join(dir, 'base-skill.json');
            const previousBaseline = fs.readFileSync(baselinePath, 'utf8');
            f.refs[0].close(accepted);
            // 模态关闭只代表用户作出选择，等新模板基线真正写入后再读文件。
            await until(() => fs.readFileSync(baselinePath, 'utf8') !== previousBaseline);
            assert.equal((await f.service.read('SKILL.md')).content, accepted ? '# New' : '# User');
            assert.equal(
                (await new SkillStore({ stateDir: dir, baseSkill: '# New' }).initialize()).status,
                'unchanged',
            );
            assert.deepEqual(f.errors, []);
        } finally {
            f.close();
        }
    });
}
