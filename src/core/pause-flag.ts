import * as fs from 'fs';
import * as path from 'path';
import { randomUUID } from 'crypto';
import { writeAtomic } from './config-io';
import { getStateDir, listSocketPaths } from './paths';

const FLAG = 'pause.flag';
const generationPath = () => path.join(getStateDir(), 'pause.generation');

/** 代次在恢复后保留，其他窗口即使错过短暂的暂停也能撤销先前的会话。 */
interface PauseState {
    paused: boolean;
    generation: string;
}

type PauseListener = (state: PauseState, revoked: boolean) => void;
const listeners = new Set<PauseListener>();
let observed: PauseState | undefined;

export function getPauseFlagPath(): string {
    return path.join(getStateDir(), FLAG);
}

export function isPaused(): boolean {
    try {
        return fs.existsSync(getPauseFlagPath());
    } catch {
        return false;
    }
}

/** 在每次派发前和收到文件通知时同步。文件暂不可读时同样阻止旧会话继续。 */
export function syncPauseState(): PauseState {
    let paused = isPaused();
    let generation = '';
    try {
        generation = fs.readFileSync(generationPath(), 'utf8');
    } catch (error: any) {
        if (error.code !== 'ENOENT') paused = true;
    }
    if (observed?.paused === paused && observed.generation === generation) return observed;
    const revoked = !!observed && (observed.generation !== generation || paused);
    observed = { paused, generation };
    for (const notify of listeners) notify(observed, revoked);
    return observed;
}

/** 在同一进程共用文件监听；本地暂停同步通知，跨进程的静默连接也会主动撤销。 */
export function watchPauseState(listener: PauseListener): () => void {
    if (!listeners.size) {
        const options = { interval: 250, persistent: false };
        fs.watchFile(getPauseFlagPath(), options, syncPauseState);
        fs.watchFile(generationPath(), options, syncPauseState);
    }
    const state = syncPauseState();
    listeners.add(listener);
    listener(state, false);
    return () => {
        listeners.delete(listener);
        if (!listeners.size) {
            fs.unwatchFile(getPauseFlagPath(), syncPauseState);
            fs.unwatchFile(generationPath(), syncPauseState);
        }
    };
}

export function setPaused(paused: boolean): void {
    const p = getPauseFlagPath();
    if (paused) {
        fs.mkdirSync(path.dirname(p), { recursive: true });
        // 先封住新增会话，再撤销旧代次；恢复只删除原有标志，与旧版本兼容。
        writeAtomic(p, JSON.stringify({ windowPid: process.pid }));
        try {
            writeAtomic(generationPath(), randomUUID());
        } finally {
            syncPauseState();
        }
    } else {
        try {
            fs.unlinkSync(p);
        } catch (err: any) {
            if (err.code !== 'ENOENT') throw err;
        }
        syncPauseState();
    }
}

/** 首个窗口启动时恢复上次进程退出前的暂停；加入同一会话的窗口继承状态。 */
export function clearPauseOnStartup(): void {
    if (!isPaused()) return;
    const isLivePeer = (pid: number) => {
        if (!Number.isSafeInteger(pid) || pid <= 0 || pid === process.pid) return false;
        try {
            process.kill(pid, 0);
            return true;
        } catch (error: any) {
            return error.code === 'EPERM';
        }
    };
    // 发起暂停的窗口可能尚未成功绑定管道。旧版标志只含时间戳，继续检查活跃窗口。
    try {
        const owner = JSON.parse(fs.readFileSync(getPauseFlagPath(), 'utf8'));
        if (isLivePeer(owner?.windowPid)) return;
    } catch {
        // 旧标志和写入过程中读到的空文件仍通过已打开的窗口判定。
    }
    // 同一应用中的其它窗口持有各自的管道。崩溃退出在 Unix 上可能留下旧套接字。
    const hasPeer = listSocketPaths().some(({ pid }) => isLivePeer(pid));
    if (!hasPeer) setPaused(false);
}
