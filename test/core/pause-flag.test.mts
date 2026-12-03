import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { filter, firstValueFrom, timeout } from 'rxjs';
import { loadService } from '../helpers/load-service.mjs';

test('首个窗口清理上次退出的标志，后续窗口继承暂停并同步恢复', async t => {
    const state = fs.mkdtempSync(path.join(os.tmpdir(), 'tabby-mcp-pause-'));
    const peerPids: number[] = [];
    const flag = loadService('src/core/pause-flag.ts', {
        './paths': {
            getStateDir: () => state,
            listSocketPaths: () => peerPids.map(pid => ({ pid })),
        },
    });
    const { McpControlService } = loadService('src/services/mcp-control.service.ts', {
        '../core/pause-flag': flag,
    });
    const first = new McpControlService();
    const second = new McpControlService();
    t.after(() => {
        first.ngOnDestroy();
        second.ngOnDestroy();
        fs.rmSync(state, { recursive: true, force: true });
    });

    // 上次会话留下的旧版标志只有时间戳，不依赖当前开发机上是否打开了 Tabby。
    fs.writeFileSync(flag.getPauseFlagPath(), String(Date.now()));
    first.initOnStartup();
    assert.equal(first.paused, false);
    fs.writeFileSync(flag.getPauseFlagPath(), JSON.stringify({ windowPid: process.ppid }));
    flag.clearPauseOnStartup();
    assert.equal(flag.isPaused(), true);
    flag.setPaused(false);
    first.pauseAll();
    peerPids.push(process.ppid);
    second.initOnStartup();
    assert.equal(second.paused$.value, true);

    const observe = (control: any, value: boolean) =>
        firstValueFrom(
            control.paused$.pipe(
                filter((paused: boolean) => paused === value),
                timeout(4000),
            ),
        );
    const resumed = observe(first, false);
    second.resume();
    await resumed;
    const cancelled = firstValueFrom(second.cancelWaits$.pipe(timeout(4000)));
    first.pauseAll();
    await cancelled;
    assert.equal(second.paused$.value, true);

    // 用户显式重启服务时保留既有恢复语义，两个窗口均恢复。
    const { McpServerService } = loadService('src/services/mcp-server.service.ts');
    const afterRestart = observe(second, false);
    await McpServerService.prototype.restart.call({
        control: first,
        httpProcess: { async restartServing() {} },
        async stop() {},
        async start() {},
    });
    await afterRestart;
    assert.equal(flag.isPaused(), false);
});
