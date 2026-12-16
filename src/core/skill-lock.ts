import { randomUUID } from 'crypto';
import { promises as fs } from 'fs';
import * as path from 'path';
import { withCleanup } from './async-cleanup';

/** 只在系统明确报告进程不存在时回收锁。无权探测的进程可能仍在写入。 */
function exited(pid: number): boolean {
    if (!Number.isSafeInteger(pid) || pid <= 0) return false;
    try {
        process.kill(pid, 0);
        return false;
    } catch (error: any) {
        return error.code === 'ESRCH';
    }
}

/** Windows 上并发打开、重命名和删除目录时，短暂的共享冲突也可能报告为权限错误。 */
function transient(error: NodeJS.ErrnoException): boolean {
    return process.platform === 'win32' && ['EPERM', 'EACCES', 'EBUSY'].includes(error.code);
}

/** 短暂的文件占用只重试锁操作，不重复执行已经提交的技能修改。 */
async function retrySharing<T>(operation: () => Promise<T>): Promise<T> {
    for (let retry = 0; ; retry++) {
        try {
            return await operation();
        } catch (error: any) {
            if (!transient(error) || retry >= 5) throw error;
            await new Promise(resolve => setTimeout(resolve, 25));
        }
    }
}

/** 只移除指定持有者的标记。即使路径已被新进程占用，非空目录也不会被删除。 */
async function release(directory: string, marker?: string): Promise<void> {
    if (marker) {
        try {
            await retrySharing(() => fs.unlink(path.join(directory, marker)));
        } catch (error: any) {
            if (error.code !== 'ENOENT') throw error;
        }
    }
    try {
        await retrySharing(() => fs.rmdir(directory));
    } catch (error: any) {
        if (!['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(error.code)) throw error;
    }
}

/** 目录里只有唯一持有者标记。空目录表示另一个进程已移除标记，可安全尝试回收。 */
async function recover(directory: string): Promise<void> {
    const stat = await fs.lstat(directory);
    if (!stat.isDirectory()) throw new Error('技能锁路径必须是目录');
    const entries = await fs.readdir(directory);
    if (!entries.length) return release(directory);
    const marker = entries[0];
    const owner = /^(\d+)-[a-f0-9-]{36}$/.exec(marker);
    if (entries.length !== 1 || !owner) throw new Error('技能锁目录包含未识别的文件');
    if (exited(Number(owner[1]))) await release(directory, marker);
}

/** 在目录锁内兼容旧窗口的 JSON 文件锁。只有一个新窗口能检查和回收旧文件。 */
async function publishFileLock(
    file: string,
    marker: string,
    assertActive?: () => void,
): Promise<void> {
    for (;;) {
        try {
            await retrySharing(() => fs.link(marker, file));
            return;
        } catch (error: any) {
            if (error.code !== 'EEXIST') throw error;
        }
        try {
            await retrySharing(async () => {
                const raw = await fs.readFile(file, 'utf8');
                if (exited(JSON.parse(raw).pid) && (await fs.readFile(file, 'utf8')) === raw)
                    await fs.unlink(file);
            });
        } catch (error: any) {
            if (error.code !== 'ENOENT') throw error;
        }
        await new Promise(resolve => setTimeout(resolve, 25));
        assertActive?.();
    }
}

/** 在同一文件系统上原子发布已包含唯一持有者标记的目录，避免未写入 PID 的空锁。 */
export async function withSkillLock<T>(
    file: string,
    operation: () => Promise<T>,
    assertActive?: () => void,
): Promise<T> {
    const directory = file + '.guard';
    const token = randomUUID();
    const marker = process.pid + '-' + token;
    const candidate = directory + '.' + marker + '.tmp';
    await fs.mkdir(candidate, { mode: 0o700 });
    let acquired = false;
    return withCleanup(
        async () => {
            await fs.writeFile(
                path.join(candidate, marker),
                JSON.stringify({ pid: process.pid, token }),
                { flag: 'wx', mode: 0o600 },
            );
            let failures = 0;
            for (;;) {
                assertActive?.();
                try {
                    // rename 不能覆盖非空目录。Windows 在目标已存在时也可能返回 EPERM。
                    await fs.rename(candidate, directory);
                    acquired = true;
                    break;
                } catch (error: any) {
                    if (
                        !['EEXIST', 'ENOTEMPTY', 'ENOTDIR', 'EISDIR'].includes(error.code) &&
                        !transient(error)
                    )
                        throw error;
                    try {
                        await recover(directory);
                        failures = 0;
                    } catch (race: any) {
                        // 检查期间其他进程可能已经释放目录锁。
                        if (
                            !['ENOENT', 'ENOTDIR', 'EISDIR'].includes(race.code) &&
                            !transient(race)
                        )
                            throw race;
                        if (++failures > 10 && transient(error)) throw error;
                    }
                    await new Promise(resolve => setTimeout(resolve, 25));
                }
            }
            await publishFileLock(file, path.join(directory, marker), assertActive);
            return withCleanup(
                async () => {
                    assertActive?.();
                    return operation();
                },
                () =>
                    retrySharing(async () => {
                        const lock = JSON.parse(await fs.readFile(file, 'utf8'));
                        if (lock.token === token) await fs.unlink(file);
                    }),
            );
        },
        () => release(acquired ? directory : candidate, marker),
    );
}
