import * as fs from 'fs';
import * as path from 'path';
import { createHash, randomUUID } from 'crypto';
import { getStateDir } from './paths';
import { BASE_SKILL_CONTENT } from './base-skill';

const io = fs.promises;

/** 稳定错误码供 UI 与 MCP 使用同一错误映射。 */
export class SkillStoreError extends Error {
    readonly code: string;
    constructor(code: string, message: string) {
        super(message);
        this.name = 'SkillStoreError';
        this.code = code;
    }
}

/** 树中只展示 Markdown 文件及目录；目录 hash 同时覆盖未展示的内容。 */
export interface SkillEntry {
    path: string;
    name: string;
    type: 'file' | 'directory';
    hash: string;
    children?: SkillEntry[];
}
export interface SkillDocument {
    path: string;
    content: string;
    hash: string;
}
export interface BaseSkillConflict {
    path: 'SKILL.md';
    currentHash: string | null;
    currentContent: string | null;
    templateHash: string;
    templateContent: string;
    previousTemplateHash: string | null;
}
export type BaseSkillSyncResult =
    | { status: 'created' | 'updated' | 'unchanged'; path: 'SKILL.md'; hash: string | null }
    | { status: 'conflict'; conflict: BaseSkillConflict };
export interface SkillStoreOptions {
    stateDir?: string;
    rootDir?: string;
    baseSkill?: string;
}

/** 内容摘要用于乐观并发，不保存历史版本或内容快照。 */
function digest(value: string | Buffer): string {
    return createHash('sha256').update(value).digest('hex');
}
function missing(error: any): boolean {
    return error?.code === 'ENOENT';
}
function fail(code: string, message: string): never {
    throw new SkillStoreError(code, message);
}

/** 技能文件的统一存储入口；修改操作跨窗口共用排他锁。 */
export class SkillStore {
    readonly rootPath: string;
    private readonly stateDir: string;
    private readonly template: string;
    private readonly baselinePath: string;
    private readonly lockPath: string;

    constructor(options: SkillStoreOptions = {}) {
        this.stateDir = path.resolve(options.stateDir ?? getStateDir());
        this.rootPath = path.resolve(options.rootDir ?? path.join(this.stateDir, 'skills'));
        this.template = options.baseSkill ?? BASE_SKILL_CONTENT;
        this.baselinePath = path.join(this.stateDir, 'base-skill.json');
        this.lockPath = path.join(
            this.stateDir,
            `skills-${digest(this.rootPath).slice(0, 16)}.lock`,
        );
        if (this.inside(this.rootPath, this.baselinePath)) {
            fail('invalid_path', '技能状态文件必须位于技能目录之外');
        }
    }

    /** 首次分发基础技能，或根据上次分发摘要执行无损模板升级。 */
    async initialize(): Promise<BaseSkillSyncResult> {
        return this.mutate(async () => {
            const previous = await this.baseline();
            const current = await this.optionalDocument('SKILL.md');
            const next = digest(this.template);
            if (!current && previous === null) {
                await this.atomicSkill('SKILL.md', this.template, null);
                await this.writeBaseline(next);
                return { status: 'created', path: 'SKILL.md', hash: next };
            }
            if (current?.hash === next) {
                await this.writeBaseline(next);
                return { status: 'unchanged', path: 'SKILL.md', hash: next };
            }
            if (previous === next) {
                return { status: 'unchanged', path: 'SKILL.md', hash: current?.hash ?? null };
            }
            if (current && current.hash === previous) {
                await this.atomicSkill('SKILL.md', this.template, current.hash);
                await this.writeBaseline(next);
                return { status: 'updated', path: 'SKILL.md', hash: next };
            }
            return {
                status: 'conflict',
                conflict: {
                    path: 'SKILL.md',
                    currentHash: current?.hash ?? null,
                    currentContent: current?.content ?? null,
                    templateHash: next,
                    templateContent: this.template,
                    previousTemplateHash: previous,
                },
            };
        });
    }

    /** 确认窗口返回后再次校验内容和基线，避免覆盖等待期间的修改。 */
    async resolveBaseSkill(
        choice: 'use_new' | 'keep_current',
        conflict: BaseSkillConflict,
    ): Promise<BaseSkillSyncResult> {
        return this.mutate(async () => {
            if (choice !== 'use_new' && choice !== 'keep_current')
                fail('invalid_args', '无效的模板处理方式');
            const current = await this.optionalDocument('SKILL.md');
            if (
                conflict.path !== 'SKILL.md' ||
                conflict.templateHash !== digest(this.template) ||
                conflict.previousTemplateHash !== (await this.baseline()) ||
                conflict.currentHash !== (current?.hash ?? null)
            ) {
                fail('skill_conflict', '基础技能已变化，请重新读取后确认');
            }
            if (choice === 'use_new')
                await this.atomicSkill('SKILL.md', this.template, conflict.currentHash);
            await this.writeBaseline(digest(this.template));
            return {
                status: choice === 'use_new' ? 'updated' : 'unchanged',
                path: 'SKILL.md',
                hash: choice === 'use_new' ? digest(this.template) : (current?.hash ?? null),
            };
        });
    }

    /** 列出可编辑的 Markdown 目录树，链接不进入树也不跟随。 */
    async list(relative = ''): Promise<SkillEntry[]> {
        return this.checked(async () => {
            const rel = this.normalize(relative, true);
            const target = await this.guard(rel);
            if (!target) return [];
            if (!target.isDirectory()) fail('invalid_path', '路径不是目录');
            return (await this.entry(rel)).children ?? [];
        });
    }

    /** 将模型给出的单个无扩展名技能名解析为根目录 Markdown 文件，显式路径沿用原位置。 */
    modelSavePath(relative: string): string {
        const rel = this.normalize(relative);
        if (!/[\\/]/.test(relative) && !path.extname(rel)) return rel + '.md';
        this.markdown(rel);
        return rel;
    }

    /** 确认操作前获取文件或整个目录的当前摘要；不存在时不创建目录。 */
    async stat(relative: string): Promise<SkillEntry | null> {
        return this.checked(async () => {
            const rel = this.normalize(relative, true);
            const info = await this.guard(rel);
            if (!info) return null;
            if (info.isFile()) this.markdown(rel);
            return this.entry(rel);
        });
    }

    /** 读取单个 Markdown 文件及其内容摘要。 */
    async read(relative: string): Promise<SkillDocument> {
        return this.checked(async () => {
            const rel = this.normalize(relative);
            this.markdown(rel);
            const result = await this.optionalDocument(rel);
            if (!result) fail('not_found', '技能文件不存在');
            return result;
        });
    }

    /** null 表示只允许新建；父目录仅在确认后的实际保存阶段创建。 */
    async save(
        relative: string,
        content: string,
        expectedHash: string | null,
        assertActive?: () => void,
    ): Promise<SkillDocument> {
        if (
            typeof content !== 'string' ||
            (expectedHash !== null && typeof expectedHash !== 'string')
        ) {
            fail('invalid_args', '内容和 expectedHash 参数无效');
        }
        const rel = this.normalize(relative);
        this.markdown(rel);
        return this.mutate(async () => {
            assertActive?.();
            await this.atomicSkill(rel, content, expectedHash, assertActive);
            return { path: rel, content, hash: digest(content) };
        }, assertActive);
    }

    /** 创建目录；已有同名目录或文件均明确返回冲突。 */
    async createFolder(relative: string): Promise<SkillEntry> {
        const rel = this.normalize(relative);
        return this.mutate(async () => {
            if (await this.guard(rel)) fail('already_exists', '同名路径已存在');
            await this.parents(rel);
            await io.mkdir(this.absolute(rel));
            return this.entry(rel);
        });
    }

    /** 移动文件或目录，源和覆盖目标均按确认时的摘要校验。 */
    async rename(
        from: string,
        to: string,
        expectedHash: string,
        expectedDestinationHash: string | null = null,
    ): Promise<SkillEntry> {
        const source = this.normalize(from);
        const destination = this.normalize(to);
        return this.mutate(async () => {
            const original = await this.stat(source);
            if (!original) fail('not_found', '源路径不存在');
            if (original.type === 'file') this.markdown(destination);
            if (source === destination) {
                await this.expect(source, expectedHash);
                return original;
            }
            if (destination.startsWith(source + '/'))
                fail('invalid_path', '不能将目录移动到自身内部');
            await this.expect(source, expectedHash);
            await this.expect(destination, expectedDestinationHash);
            const parent = path.posix.dirname(destination);
            const parentInfo = await this.guard(parent === '.' ? '' : parent);
            if (!parentInfo?.isDirectory()) fail('not_found', '目标父目录不存在');
            await this.expect(source, expectedHash);
            await this.expect(destination, expectedDestinationHash);
            await io.rename(this.absolute(source), this.absolute(destination));
            return this.entry(destination);
        });
    }

    /** 目录删除覆盖其中全部内容；只 unlink 符号链接，绝不遍历链接目标。 */
    async delete(relative: string, expectedHash: string): Promise<void> {
        const rel = this.normalize(relative);
        return this.mutate(async () => {
            await this.expect(rel, expectedHash);
            await this.remove(this.absolute(rel));
        });
    }

    /** 把系统 IO 异常转换为稳定错误，同时保留调用方主动中止异常。 */
    private async checked<T>(operation: () => Promise<T>): Promise<T> {
        try {
            return await operation();
        } catch (error: any) {
            if (error instanceof SkillStoreError || !error?.code || !/^E[A-Z]+$/.test(error.code))
                throw error;
            if (missing(error)) fail('not_found', '路径不存在');
            if (error.code === 'EEXIST') fail('already_exists', '同名路径已存在');
            fail('skill_io_error', `技能文件操作失败：${error.message}`);
        }
    }

    /** 先完整写入候选锁，再原子发布硬链接，避免进程在写 PID 前退出留下空锁。 */
    private async mutate<T>(operation: () => Promise<T>, assertActive?: () => void): Promise<T> {
        return this.checked(async () => {
            await io.mkdir(this.stateDir, { recursive: true });
            const token = randomUUID();
            const candidate = path.join(
                this.stateDir,
                '.skills-lock-' + process.pid + '-' + token + '.tmp',
            );
            let acquired = false;
            try {
                await io.writeFile(candidate, JSON.stringify({ pid: process.pid, token }), {
                    flag: 'wx',
                    mode: 0o600,
                });
                for (;;) {
                    assertActive?.();
                    try {
                        await io.link(candidate, this.lockPath);
                        acquired = true;
                        break;
                    } catch (error: any) {
                        if (error.code !== 'EEXIST') throw error;
                        await this.clearAbandonedLock();
                        await new Promise(resolve => setTimeout(resolve, 25));
                    }
                }
                assertActive?.();
                await this.ensureRoot();
                return await operation();
            } finally {
                if (acquired) {
                    try {
                        const lock = JSON.parse(await io.readFile(this.lockPath, 'utf8'));
                        if (lock.token === token) await io.unlink(this.lockPath);
                    } catch (error) {
                        if (!missing(error)) throw error;
                    }
                }
                try {
                    await io.unlink(candidate);
                } catch (error) {
                    if (!missing(error)) throw error;
                }
            }
        });
    }

    /** PID 探测失败为 EPERM 时视为活进程，不能抢占其锁。 */
    private async clearAbandonedLock(): Promise<void> {
        try {
            const content = await io.readFile(this.lockPath, 'utf8');
            let lock: { pid: number; token: string };
            try {
                lock = JSON.parse(content);
            } catch {
                return;
            }
            if (!Number.isSafeInteger(lock.pid) || lock.pid <= 0) return;
            try {
                process.kill(lock.pid, 0);
                return;
            } catch (error: any) {
                if (error.code !== 'ESRCH') return;
            }
            if ((await io.readFile(this.lockPath, 'utf8')) === content)
                await io.unlink(this.lockPath);
        } catch (error) {
            if (!missing(error)) throw error;
        }
    }

    /** 统一接受相对路径；禁止绝对路径、父级跳转和 Windows 备用数据流。 */
    private normalize(relative: string, allowRoot = false): string {
        if (
            typeof relative !== 'string' ||
            relative.includes('\0') ||
            path.posix.isAbsolute(relative) ||
            path.win32.isAbsolute(relative) ||
            /^[A-Za-z]:/.test(relative)
        )
            fail('invalid_path', '必须使用技能目录内的相对路径');
        const pieces = relative.replace(/\\/g, '/').split('/');
        if (
            pieces.includes('..') ||
            (process.platform === 'win32' &&
                pieces.some(p => p.includes(':') || (/[. ]$/.test(p) && p !== '.')))
        ) {
            fail('invalid_path', '路径不能越出技能目录');
        }
        const rel = pieces.filter(p => p && p !== '.').join('/');
        if (!rel && !allowRoot) fail('invalid_path', '不能修改技能根目录');
        return rel;
    }
    private markdown(relative: string): void {
        if (!/\.md$/i.test(relative)) fail('unsupported_file', '只支持 Markdown (.md) 文件');
    }
    private absolute(relative: string): string {
        return path.join(this.rootPath, ...relative.split('/'));
    }
    private inside(root: string, target: string): boolean {
        const rel = path.relative(root, target);
        return !path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep);
    }

    /** 逐级检查已有祖先；缺失路径返回 null，读取预检不创建任何目录。 */
    private async guard(relative: string): Promise<fs.Stats | null> {
        let current = this.rootPath;
        let canonical: string | undefined;
        for (const segment of ['', ...relative.split('/').filter(Boolean)]) {
            if (segment) current = path.join(current, segment);
            let info: fs.Stats;
            try {
                info = await io.lstat(current);
            } catch (error) {
                if (missing(error)) return null;
                throw error;
            }
            if (info.isSymbolicLink()) fail('invalid_path', '技能路径不能使用符号链接');
            const real = await io.realpath(current);
            if (!canonical) canonical = real;
            if (!this.inside(canonical, real)) fail('invalid_path', '技能路径越出根目录');
            if (current === this.absolute(relative)) return info;
            if (!info.isDirectory()) fail('invalid_path', '路径祖先不是目录');
        }
        return null;
    }
    private async ensureRoot(): Promise<void> {
        if (!(await this.guard(''))) await io.mkdir(this.rootPath, { recursive: true });
        if (!(await this.guard(''))?.isDirectory()) fail('invalid_path', '技能根路径不是目录');
    }
    /** 每创建一级目录即重新检查，避免把缺失父目录的创建委托给递归跟链。 */
    private async parents(relative: string): Promise<void> {
        const pieces = relative.split('/').slice(0, -1);
        for (let i = 1; i <= pieces.length; i++) {
            const parent = pieces.slice(0, i).join('/');
            let info = await this.guard(parent);
            if (!info) {
                try {
                    await io.mkdir(this.absolute(parent));
                } catch (error: any) {
                    if (error.code !== 'EEXIST') throw error;
                }
                info = await this.guard(parent);
            }
            if (!info?.isDirectory()) fail('invalid_path', '父路径不是目录');
        }
    }
    private async optionalDocument(relative: string): Promise<SkillDocument | null> {
        const info = await this.guard(relative);
        if (!info) return null;
        if (!info.isFile()) fail('unsupported_file', '路径不是 Markdown 文件');
        const handle = await io.open(
            this.absolute(relative),
            fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0),
        );
        try {
            const content = await handle.readFile('utf8');
            return { path: relative, content, hash: digest(content) };
        } finally {
            await handle.close();
        }
    }

    /** 目录摘要包含全部后代；非 Markdown 内容也参与校验但不展示。 */
    private async entry(relative: string): Promise<SkillEntry> {
        const info = await this.guard(relative);
        if (!info) fail('not_found', '路径不存在');
        if (info.isFile()) {
            this.markdown(relative);
            return {
                path: relative,
                name: path.posix.basename(relative),
                type: 'file',
                hash: (await this.optionalDocument(relative))!.hash,
            };
        }
        if (!info.isDirectory()) fail('unsupported_file', '不支持此文件类型');
        const children: SkillEntry[] = [];
        const names = (await io.readdir(this.absolute(relative))).sort();
        for (const name of names) {
            const child = relative ? `${relative}/${name}` : name;
            const childInfo = await io.lstat(this.absolute(child));
            if (
                !childInfo.isSymbolicLink() &&
                (childInfo.isDirectory() || (childInfo.isFile() && /\.md$/i.test(name)))
            ) {
                children.push(await this.entry(child));
            }
        }
        return {
            path: relative,
            name: path.posix.basename(relative) || path.basename(this.rootPath),
            type: 'directory',
            hash: await this.treeHash(this.absolute(relative)),
            children,
        };
    }
    private async treeHash(target: string): Promise<string> {
        const info = await io.lstat(target, { bigint: true });
        if (info.isSymbolicLink())
            return digest(`link:${await io.readlink(target)}:${info.ctimeNs}`);
        if (info.isDirectory()) {
            const parts = [`directory:${info.mtimeNs}:${info.ctimeNs}`];
            for (const name of (await io.readdir(target)).sort())
                parts.push(`${name}:${await this.treeHash(path.join(target, name))}`);
            return digest(parts.join('\0'));
        }
        if (info.isFile()) return digest(await io.readFile(target));
        return digest(`${info.mode}:${info.size}:${info.mtimeNs}:${info.ctimeNs}`);
    }
    private async expect(relative: string, expectedHash: string | null): Promise<void> {
        const current = await this.stat(relative);
        if ((current?.hash ?? null) !== expectedHash)
            fail('skill_conflict', '技能内容已变化，请重新读取后确认');
    }

    /** 同目录临时文件 + rename 保证目标不会出现部分内容，失败即清理临时文件。 */
    private async atomicSkill(
        relative: string,
        content: string,
        expectedHash: string | null,
        assertActive?: () => void,
    ): Promise<void> {
        await this.expect(relative, expectedHash);
        await this.parents(relative);
        const target = this.absolute(relative);
        const temp = path.join(path.dirname(target), `.skill-${randomUUID()}.tmp`);
        try {
            const file = await io.open(temp, 'wx', 0o600);
            try {
                await file.writeFile(content, 'utf8');
                await file.sync();
            } finally {
                await file.close();
            }
            await this.expect(relative, expectedHash);
            await this.guard(
                path.posix.dirname(relative) === '.' ? '' : path.posix.dirname(relative),
            );
            assertActive?.();
            await io.rename(temp, target);
        } finally {
            try {
                await io.unlink(temp);
            } catch (error) {
                if (!missing(error)) throw error;
            }
        }
    }
    private async remove(target: string): Promise<void> {
        const info = await io.lstat(target);
        if (info.isDirectory() && !info.isSymbolicLink()) {
            for (const name of await io.readdir(target)) await this.remove(path.join(target, name));
            await io.rmdir(target);
        } else await io.unlink(target);
    }
    /** 基线只持久化分发版本的 hash，不保留用户内容。 */
    private async baseline(): Promise<string | null> {
        try {
            const data = JSON.parse(await io.readFile(this.baselinePath, 'utf8'));
            if (typeof data.templateHash !== 'string' || !/^[a-f0-9]{64}$/.test(data.templateHash))
                throw new Error('invalid baseline');
            return data.templateHash;
        } catch (error) {
            if (missing(error)) return null;
            fail('skill_io_error', '基础技能状态文件无法读取');
        }
    }
    private async writeBaseline(hash: string): Promise<void> {
        const temp = path.join(this.stateDir, `.base-skill-${randomUUID()}.tmp`);
        try {
            await io.writeFile(temp, JSON.stringify({ templateHash: hash }), {
                flag: 'wx',
                mode: 0o600,
            });
            await io.rename(temp, this.baselinePath);
        } finally {
            try {
                await io.unlink(temp);
            } catch (error) {
                if (!missing(error)) throw error;
            }
        }
    }
}
