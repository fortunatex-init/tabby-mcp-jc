import * as fs from 'fs';
import * as path from 'path';
import { randomUUID } from 'crypto';
import { getStateDir } from './paths';

/** npm 包内按平台区分程序，Claude 始终使用插件目录外的同一启动路径。 */
const binary = process.platform === 'win32' ? 'tabby-mcp-shim.exe' : 'tabby-mcp-shim';

/** 运行中的程序不会占用 Tabby 插件管理器要替换的文件。 */
export function claudeShimPath(): string {
    return path.join(getStateDir(), 'bin', binary);
}

/** webpack 保留 __dirname，运行时它指向插件发布包的 dist 目录。 */
export function bundledClaudeShim(): string {
    return path.join(__dirname, 'native', process.platform + '-' + process.arch, binary);
}

/**
 * 先完整写入同目录临时文件再切换，避免并发启动读到半份程序。
 * Windows 无法直接覆盖在运行的 exe，先改名保留旧进程，退出后再清理旧文件。
 */
export function deployClaudeShim(source: string, target: string): void {
    const bytes = fs.readFileSync(source);
    const dir = path.dirname(target);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    if (process.platform === 'win32') {
        for (const file of fs.readdirSync(dir)) {
            if (/^tabby-mcp-shim\.exe\.[0-9a-f-]{36}\.old$/.test(file)) {
                try {
                    fs.unlinkSync(path.join(dir, file));
                } catch {
                    // 已经启动的 Claude 会话仍在使用这个旧版本。
                }
            }
        }
    }
    const current = fs.lstatSync(target, { throwIfNoEntry: false });
    if (current?.isFile() && bytes.equals(fs.readFileSync(target))) {
        if (process.platform !== 'win32' && !(current.mode & 0o100)) fs.chmodSync(target, 0o700);
        return;
    }
    const tmp = target + '.' + randomUUID();
    try {
        fs.writeFileSync(tmp, bytes, { flag: 'wx', mode: 0o700 });
        try {
            fs.renameSync(tmp, target);
        } catch (error: any) {
            if (
                process.platform !== 'win32' ||
                !current?.isFile() ||
                !['EPERM', 'EACCES', 'EBUSY'].includes(error.code)
            )
                throw error;
            const old = tmp + '.old';
            fs.renameSync(target, old);
            try {
                fs.renameSync(tmp, target);
            } catch (replacementError) {
                if (!fs.existsSync(target)) fs.renameSync(old, target);
                throw replacementError;
            }
        }
    } finally {
        if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
    }
}
