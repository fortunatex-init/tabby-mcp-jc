import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Subject } from 'rxjs';
import { loadService } from '../helpers/load-service.mjs';

const { SkillStore } = loadService('src/core/skill-store.ts');

/** 保留真实磁盘存储，把确认弹窗和共享暂停文件隔离到本测试目录。 */
function fixture() {
    const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tabby-skill-boundary-'));
    const pauseFlag = path.join(stateDir, 'pause.flag');
    class TestStore extends SkillStore {
        constructor() {
            super({ stateDir, baseSkill: '# Base' });
        }
    }
    const { SkillService } = loadService('src/services/skill.service.ts', {
        '../core/skill-store': { SkillStore: TestStore },
        '../core/pause-flag': { getPauseFlagPath: () => pauseFlag },
        '../components/modal-style': loadService('src/components/modal-style.ts'),
    });
    const refs: any[] = [];
    const calls: Promise<any>[] = [];
    const control = {
        pausedOverride: false,
        get paused() {
            return this.pausedOverride || fs.existsSync(pauseFlag);
        },
        cancelWaits$: new Subject<void>(),
    };
    const settings = { allowSaveSkill: true };
    const service = new SkillService(
        { run: fn => fn() },
        {
            open() {
                let resolve!: (value: boolean) => void;
                let reject!: (reason: string) => void;
                const ref = {
                    componentInstance: {},
                    result: new Promise<boolean>((yes, no) => {
                        resolve = yes;
                        reject = no;
                    }),
                    close: value => resolve(value),
                    dismiss: reason => reject(reason),
                };
                refs.push(ref);
                return ref;
            },
        },
        { error: message => assert.fail(`Unexpected toast: ${message}`) },
        control,
        { store: { tabbyMcp: settings } },
    );
    return {
        settings,
        stateDir,
        pauseFlag,
        refs,
        control,
        service,
        request(relative: string, signal?: AbortSignal) {
            const call = service.saveFromModel(
                { path: relative, content: '# Confirmed', description: '确认后的技能更新' },
                'Boundary test',
                signal,
            );
            calls.push(call);
            void call.catch(() => {});
            return call;
        },
        async close() {
            service.ngOnDestroy();
            await Promise.allSettled(calls);
            fs.rmSync(stateDir, { recursive: true, force: true });
        },
    };
}

/** 只等待可观察条件；超时用于防止队列回归导致整个测试进程挂起。 */
async function until(predicate: () => boolean) {
    const deadline = Date.now() + 2000;
    while (!predicate()) {
        assert.ok(Date.now() < deadline, 'Expected asynchronous state did not arrive');
        await new Promise(resolve => setTimeout(resolve, 5));
    }
}

test('其它窗口已暂停时，即使当前弹窗立即确认也不写入', async () => {
    const f = fixture();
    try {
        const request = f.request('external-pause.md');
        await until(() => f.refs.length === 1);
        // 共享暂停状态改变，不发送本窗口 cancelWaits 事件。
        f.control.pausedOverride = true;
        f.refs[0].close(true);
        await assert.rejects(request, { code: 'client_cancelled' });
        assert.equal(await f.service.store.stat('external-pause.md'), null);
    } finally {
        await f.close();
    }
});

test('共享暂停文件能关闭待确认弹窗，不依赖另一个MCP请求触发同步', async () => {
    const f = fixture();
    try {
        const request = f.request('paused-by-file.md');
        await until(() => f.refs.length === 1);
        fs.writeFileSync(f.pauseFlag, 'other-window');
        await assert.rejects(request, { code: 'client_cancelled' });
        assert.equal(f.service.pendingCount, 0);
        assert.equal(await f.service.store.stat('paused-by-file.md'), null);
    } finally {
        await f.close();
    }
});

test('排队确认取消立即返回，后一个确认仍等待首个弹窗关闭', async () => {
    const f = fixture();
    const ac = new AbortController();
    try {
        const first = f.request('first.md');
        await until(() => f.refs.length === 1);
        const second = f.request('second.md', ac.signal);
        await until(() => f.service.pendingCount === 2);
        const third = f.request('third.md');
        await until(() => f.service.pendingCount === 3);
        ac.abort();
        let secondSettled = false;
        const cancelled = assert.rejects(second, { code: 'client_cancelled' }).then(() => {
            secondSettled = true;
        });
        await until(() => secondSettled);
        await cancelled;
        assert.equal(f.refs.length, 1);
        assert.equal(f.service.pendingCount, 2);
        f.refs[0].close(false);
        await assert.rejects(first, { code: 'skill_save_denied' });
        await until(() => f.refs.length === 2);
        assert.equal(f.refs[1].componentInstance.relativePath, 'third.md');
        f.refs[1].close(true);
        assert.equal((await third).ok, true);
        assert.equal(await f.service.store.stat('first.md'), null);
        assert.equal(await f.service.store.stat('second.md'), null);
        assert.equal((await f.service.store.read('third.md')).content, '# Confirmed');
    } finally {
        await f.close();
    }
});

test('保存响应保留本次提交的revision，即使随后被其它窗口更新', async () => {
    const f = fixture();
    try {
        const other = new SkillStore({ stateDir: f.stateDir, baseSkill: '# Base' });
        const save = f.service.store.save.bind(f.service.store);
        let committedHash: string | undefined;
        // 在本次提交完成与服务构造响应之间，确定性插入另一个窗口的真实保存。
        f.service.store.save = async (...args) => {
            const committed = await save(...args);
            committedHash = committed.hash;
            await other.save(committed.path, '# Other window', committed.hash);
            return committed;
        };
        const request = f.request('concurrent.md');
        await until(() => f.refs.length === 1);
        f.refs[0].close(true);
        const response = await request;
        const latest = await other.read('concurrent.md');
        assert.equal(latest.content, '# Other window');
        assert.equal(response.revision, committedHash);
        assert.notEqual(response.revision, latest.hash);
    } finally {
        await f.close();
    }
});

test('批准前关闭保存权限，拒绝落盘且不影响手动编辑入口', async () => {
    const f = fixture();
    try {
        const request = f.request('private.md');
        await until(() => f.refs.length === 1);
        f.settings.allowSaveSkill = false;
        f.refs[0].close(true);
        await assert.rejects(request, { code: 'skill_save_disabled' });
        assert.equal(await f.service.store.stat('private.md'), null);
        await assert.rejects(f.request('next.md'), { code: 'skill_save_disabled' });
        assert.equal(f.refs.length, 1);
        assert.equal((await f.service.read('SKILL.md')).content, '# Base');
    } finally {
        await f.close();
    }
});
