import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadService } from './load-service.mjs';

/** 各实例只共享指定目录，观察者互相独立，以模拟多个正在运行的窗口或独立进程。 */
export function isolatedPauseState(t, directory) {
    const dir = directory ?? fs.mkdtempSync(path.join(os.tmpdir(), 'tabby-pause-state-'));
    if (!directory) t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    return loadService('src/core/pause-flag.ts', {
        './paths': { getStateDir: () => dir, listSocketPaths: () => [] },
    });
}
