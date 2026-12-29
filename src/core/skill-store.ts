import * as fs from 'fs';
import * as path from 'path';
import { createHash, randomUUID } from 'crypto';
import { getStateDir } from './paths';
import { BASE_SKILL_CONTENT, BASE_SKILL_NAME, BASE_SKILL_PATH } from './base-skill';
import { withCleanup } from './async-cleanup';
import { withSkillLock } from './skill-lock';
import {
    SkillIndex,
    skillTerms,
    relevance,
    summarizeSkill,
    type SkillDiscoveryEntry,
    type SkillDiscoveryOptions,
    type SkillDiscoveryResult,
} from './skill-index';

export type {
    SkillDiscoveryEntry,
    SkillDiscoveryOptions,
    SkillDiscoveryResult,
} from './skill-index';

const io = fs.promises;

/** 每个父目录分别记录直接子节点名称；根目录的键为空字符串。 */
type SkillOrders = Record<string, string[]>;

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
    path: typeof BASE_SKILL_PATH;
    currentHash: string | null;
    currentContent: string | null;
    templateHash: string;
    templateContent: string;
    previousTemplateHash: string | null;
}
export type BaseSkillSyncResult =
    | {
          status: 'created' | 'updated' | 'unchanged';
          path: typeof BASE_SKILL_PATH;
          hash: string | null;
      }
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

/** 已原子重命名的临时文件无需再次删除。 */
async function unlinkIfPresent(file: string): Promise<void> {
    try {
        await io.unlink(file);
    } catch (error) {
        if (!missing(error)) throw error;
    }
}

function fail(code: string, message: string): never {
    throw new SkillStoreError(code, message);
}

/** 技能文件的统一存储入口；修改操作跨窗口共用排他锁。 */
export class SkillStore {
    readonly rootPath: string;
    /** 排序状态位于技能目录之外，不影响 Markdown 内容或目录版本摘要。 */
    readonly orderPath: string;
    private readonly stateDir: string;
    private readonly template: string;
    private readonly baselinePath: string;
    private readonly lockPath: string;
    private readonly index = new SkillIndex();

    constructor(options: SkillStoreOptions = {}) {
        this.stateDir = path.resolve(options.stateDir ?? getStateDir());
        this.rootPath = path.resolve(options.rootDir ?? path.join(this.stateDir, 'skills'));
        this.template = options.baseSkill ?? BASE_SKILL_CONTENT;
        this.baselinePath = path.join(this.stateDir, 'base-skill.json');
        this.orderPath = path.join(this.stateDir, 'skills-order.json');
        this.lockPath = path.join(
            this.stateDir,
            `skills-${digest(this.rootPath).slice(0, 16)}.lock`,
        );
        if ([this.baselinePath, this.orderPath].some(file => this.inside(this.rootPath, file))) {
            fail('invalid_path', '技能状态文件必须位于技能目录之外');
        }
    }

    /** 补齐首次使用或旧版已移除的指南，并按分发摘要升级仍在原位的内容。 */
    async initialize(): Promise<BaseSkillSyncResult> {
        return this.mutate(async () => {
            const previous = await this.baseline();
            const current = await this.optionalDocument(BASE_SKILL_PATH);
            const next = digest(this.template);
            if (!current) {
                await this.atomicSkill(BASE_SKILL_PATH, this.template, null);
                await this.writeBaseline(next);
                return { status: 'created', path: BASE_SKILL_PATH, hash: next };
            }
            if (current.hash === next) {
                await this.writeBaseline(next);
                return { status: 'unchanged', path: BASE_SKILL_PATH, hash: next };
            }
            if (previous === next) {
                return { status: 'unchanged', path: BASE_SKILL_PATH, hash: current.hash };
            }
            if (current.hash === previous) {
                await this.atomicSkill(BASE_SKILL_PATH, this.template, current.hash);
                await this.writeBaseline(next);
                return { status: 'updated', path: BASE_SKILL_PATH, hash: next };
            }
            return {
                status: 'conflict',
                conflict: {
                    path: BASE_SKILL_PATH,
                    currentHash: current.hash,
                    currentContent: current.content,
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
            const current = await this.optionalDocument(BASE_SKILL_PATH);
            if (
                conflict.path !== BASE_SKILL_PATH ||
                conflict.templateHash !== digest(this.template) ||
                conflict.previousTemplateHash !== (await this.baseline()) ||
                conflict.currentHash !== (current?.hash ?? null)
            ) {
                fail('skill_conflict', `${BASE_SKILL_NAME}已变化，请重新读取后确认`);
            }
            if (choice === 'use_new')
                await this.atomicSkill(BASE_SKILL_PATH, this.template, conflict.currentHash);
            await this.writeBaseline(digest(this.template));
            return {
                status: choice === 'use_new' ? 'updated' : 'unchanged',
                path: BASE_SKILL_PATH,
                hash: choice === 'use_new' ? digest(this.template) : (current?.hash ?? null),
            };
        });
    }

    /** 用本版分发模板恢复唯一的根指南，确认期间被修改的内容需要重新确认。 */
    async restoreGuide(expectedHash: string): Promise<void> {
        if (typeof expectedHash !== 'string') fail('invalid_args', '恢复指南需要当前版本');
        await this.mutate(async () => {
            await this.atomicSkill(BASE_SKILL_PATH, this.template, expectedHash);
            await this.writeBaseline(digest(this.template));
        });
    }

    /** 按已保存的同级顺序列出目录树，指南始终排在根目录首位。 */
    async list(relative = ''): Promise<SkillEntry[]> {
        return this.checked(async () => {
            const rel = this.normalize(relative, true);
            const target = await this.guard(rel);
            if (!target) return [];
            if (!target.isDirectory()) fail('invalid_path', '路径不是目录');
            const children = (await this.entry(rel, target)).children ?? [];
            return this.applyOrder(children, rel, await this.readOrders());
        });
    }

    /** 模型发现只读摘要；无关键词时只解析当前页的文件，完整树与目录版本仍供管理界面使用。 */
    async discover(options: SkillDiscoveryOptions = {}): Promise<SkillDiscoveryResult> {
        if (
            !options ||
            typeof options !== 'object' ||
            Array.isArray(options) ||
            Object.keys(options).some(
                key => !['path', 'query', 'recursive', 'offset', 'limit'].includes(key),
            )
        )
            fail('invalid_args', '技能查询参数无效');
        const { path: relative = '', query = '', offset = 0, limit = 20 } = options;
        if (
            typeof relative !== 'string' ||
            typeof query !== 'string' ||
            (options.recursive !== undefined && typeof options.recursive !== 'boolean') ||
            !Number.isSafeInteger(offset) ||
            offset < 0 ||
            !Number.isInteger(limit) ||
            limit < 1 ||
            limit > 100
        )
            fail(
                'invalid_args',
                'path 和 query 应为字符串，recursive 应为布尔值，offset 应为非负整数，limit 应为 1 至 100 的整数',
            );
        const parent = this.normalize(relative, true);
        const terms = skillTerms(query);
        const recursive = options.recursive ?? terms.length > 0;
        return this.checked(async () => {
            const entries: SkillDiscoveryEntry[] = [];
            const results: Array<{ entry: SkillDiscoveryEntry; matches: number; score: number }> =
                [];
            const seen = new Set<string>();
            let total = 0;
            const orders = await this.readOrders();
            for await (const item of this.discoverPaths(parent, recursive, orders)) {
                if (item.type === 'file') seen.add(item.path);
                if (!terms.length) {
                    total++;
                    if (total <= offset || entries.length >= limit) continue;
                }
                if (item.type === 'directory') {
                    if (!terms.length) entries.push(item);
                    continue;
                }
                const info = await this.guard(item.path);
                if (!info?.isFile()) continue;
                const entry = await this.index.lookup(item.path, this.absolute(item.path), info);
                if (!entry) continue;
                if (terms.length) {
                    const rank = relevance(entry, terms);
                    if (rank.matches) results.push({ entry, ...rank });
                } else entries.push(entry);
            }
            this.index.prune(parent, recursive, seen);
            if (terms.length) {
                results.sort((a, b) => b.matches - a.matches || b.score - a.score);
                total = results.length;
                for (const result of results.slice(offset, offset + limit))
                    entries.push(result.entry);
            }
            return {
                entries: entries.map(summarizeSkill),
                total,
                offset,
                has_more: offset + limit < total,
            };
        });
    }

    /** 保持同级手动顺序，递归时按深度优先展开。非 Markdown 和符号链接不参与索引。 */
    private async *discoverPaths(
        parent: string,
        recursive: boolean,
        orders: SkillOrders,
    ): AsyncGenerator<SkillDiscoveryEntry> {
        const target = await this.guard(parent);
        if (!target) return;
        if (!target.isDirectory()) fail('invalid_path', '路径不是目录');
        const nodes = await io.readdir(this.absolute(parent), { withFileTypes: true });
        const children: SkillDiscoveryEntry[] = [];
        for (const node of nodes) {
            if (!node.isDirectory() && !(node.isFile() && /\.md$/i.test(node.name))) continue;
            let relative = parent ? parent + '/' + node.name : node.name;
            if (await this.isGuide(relative)) relative = BASE_SKILL_PATH;
            children.push({
                path: relative,
                name: path.posix.basename(relative),
                type: node.isDirectory() ? 'directory' : 'file',
            });
        }
        children.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
        this.orderSiblings(children, parent, orders);
        for (const child of children) {
            yield child;
            if (recursive && child.type === 'directory')
                yield* this.discoverPaths(child.path, true, orders);
        }
    }

    /** 仅接受当前目录全部直接子节点的排列，拒绝跨层移动或过期的节点集合。 */
    async reorder(relative: string, orderedPaths: string[]): Promise<void> {
        const parent = this.normalize(relative, true);
        if (!Array.isArray(orderedPaths)) fail('invalid_args', '排序必须提供同级节点列表');
        const paths = orderedPaths.map(item => this.normalize(item));
        if (
            new Set(paths).size !== paths.length ||
            paths.some(item => this.parentOf(item) !== parent)
        )
            fail('invalid_args', '只能调整同级节点顺序');
        return this.mutate(async () => {
            if (!(await this.guard(parent))?.isDirectory()) fail('not_found', '排序的父目录不存在');
            const current = await this.list(parent);
            const expected = new Set(current.map(entry => entry.path));
            if (paths.length !== expected.size || paths.some(item => !expected.has(item)))
                fail('skill_conflict', '技能节点已变化，请刷新后重新排序');
            if (expected.has(BASE_SKILL_PATH) && paths[0] !== BASE_SKILL_PATH)
                fail('invalid_args', `${BASE_SKILL_NAME}固定在首位`);
            const orders = await this.readOrders();
            orders[parent] = paths.map(item => path.posix.basename(item));
            await this.writeOrders(orders);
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
            return this.entry(rel, info);
        });
    }

    /** 读取单个 Markdown 文件及其内容摘要。 */
    async read(relative: string): Promise<SkillDocument> {
        const result = await this.readIfExists(relative);
        if (!result) fail('not_found', '技能文件不存在');
        return result;
    }

    /** 编辑确认可一次读取当前正文与版本；新文件返回 null。 */
    async readIfExists(relative: string): Promise<SkillDocument | null> {
        return this.checked(async () => {
            const rel = this.normalize(relative);
            this.markdown(rel);
            return this.optionalDocument(rel);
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
            await this.withNewNodeOrder(rel, () =>
                this.atomicSkill(rel, content, expectedHash, assertActive),
            );
            return { path: rel, content, hash: digest(content) };
        }, assertActive);
    }

    /** 创建目录；已有同名目录或文件均明确返回冲突。 */
    async createFolder(relative: string): Promise<SkillEntry> {
        const rel = this.normalize(relative);
        return this.mutate(async () => {
            if (await this.guard(rel)) fail('already_exists', '同名路径已存在');
            await this.withNewNodeOrder(rel, async () => {
                await this.parents(rel);
                await io.mkdir(this.absolute(rel));
            });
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
            if ((await this.isGuide(source)) || (await this.isGuide(destination)))
                fail('invalid_path', `${BASE_SKILL_NAME}的名称和位置固定`);
            const info = await this.guard(source);
            if (!info) fail('not_found', '源路径不存在');
            if (info.isFile()) {
                this.markdown(source);
                this.markdown(destination);
            }
            if (source === destination) {
                const original = await this.entry(source, info);
                if (original.hash !== expectedHash)
                    fail('skill_conflict', '技能内容已变化，请重新读取后确认');
                return original;
            }
            if (destination.startsWith(source + '/'))
                fail('invalid_path', '不能将目录移动到自身内部');
            const parent = path.posix.dirname(destination);
            const parentInfo = await this.guard(parent === '.' ? '' : parent);
            if (!parentInfo?.isDirectory()) fail('not_found', '目标父目录不存在');
            const orders = await this.readOrders();
            await this.withOrderChange(
                orders,
                this.relocateOrder(orders, source, destination),
                async () => {
                    await this.expect(source, expectedHash);
                    await this.expect(destination, expectedDestinationHash);
                    await io.rename(this.absolute(source), this.absolute(destination));
                },
            );
            return this.entry(destination);
        });
    }

    /** 目录删除覆盖其中全部内容；只 unlink 符号链接，绝不遍历链接目标。 */
    async delete(relative: string, expectedHash: string): Promise<void> {
        const rel = this.normalize(relative);
        return this.mutate(async () => {
            if (await this.isGuide(rel)) fail('invalid_path', `${BASE_SKILL_NAME}不能删除`);
            const orders = await this.readOrders();
            await this.withOrderChange(orders, this.relocateOrder(orders, rel), async () => {
                await this.expect(rel, expectedHash);
                await this.remove(this.absolute(rel));
            });
        });
    }

    /** 忽略损坏的排序记录并恢复名称顺序，正常 IO 错误仍交给统一错误映射。 */
    private async readOrders(): Promise<SkillOrders> {
        const orders: SkillOrders = Object.create(null);
        let parsed: unknown;
        try {
            parsed = JSON.parse(await io.readFile(this.orderPath, 'utf8'));
        } catch (error) {
            if (missing(error) || error instanceof SyntaxError) return orders;
            throw error;
        }
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return orders;
        for (const [parent, names] of Object.entries(parsed)) {
            if (Array.isArray(names) && names.every(name => typeof name === 'string'))
                orders[parent] = [...new Set(names)];
        }
        return orders;
    }

    /** 写入前记录缺失节点，包含保存嵌套技能时自动创建的祖先文件夹。 */
    private async missingNodes(relative: string): Promise<string[]> {
        const created: string[] = [];
        let current = '';
        let absent = false;
        for (const name of relative.split('/')) {
            current = current ? `${current}/${name}` : name;
            absent = absent || !(await this.guard(current));
            if (absent) created.push(current);
        }
        return created;
    }

    /** 新节点追加到所在同级末尾；首次创建前已有的节点保留当前名称顺序。 */
    private async withNewNodeOrder(
        relativePath: string,
        create: () => Promise<void>,
    ): Promise<void> {
        const created = await this.missingNodes(relativePath);
        if (!created.length) return create();
        const orders = await this.readOrders();
        const next: SkillOrders = Object.assign(Object.create(null), orders);
        for (const [index, relative] of created.entries()) {
            const parent = this.parentOf(relative);
            // 仅需直接子节点的名称。尚待创建的父目录没有旧同级项。
            const names =
                index > 0
                    ? []
                    : (await io.readdir(this.absolute(parent), { withFileTypes: true }))
                          .filter(
                              entry =>
                                  entry.isDirectory() ||
                                  (entry.isFile() && /\.md$/i.test(entry.name)),
                          )
                          .map(entry => entry.name)
                          .sort();
            const remaining = new Set(names);
            const ranked = (orders[parent] ?? []).filter(name => remaining.delete(name));
            next[parent] = [...ranked, ...remaining, path.posix.basename(relative)];
        }
        await this.withOrderChange(orders, next, create);
    }

    /** 在同一把跨窗口锁下先持久化顺序；排序写入失败时不提交文件操作。 */
    private async withOrderChange(
        previous: SkillOrders,
        next: SkillOrders,
        commit: () => Promise<void>,
    ): Promise<void> {
        if (!Object.keys(next).length && !Object.keys(previous).length) return commit();
        await this.writeOrders(next);
        try {
            await commit();
        } catch (error) {
            await this.writeOrders(previous);
            throw error;
        }
    }

    /** 在技能状态目录内原子替换排序记录，写入失败时清理临时文件。 */
    private async writeOrders(orders: SkillOrders): Promise<void> {
        const temporary = this.orderPath + '.' + randomUUID() + '.tmp';
        try {
            await io.writeFile(temporary, JSON.stringify(orders, null, 2) + '\n', {
                flag: 'wx',
                mode: 0o600,
            });
            await io.rename(temporary, this.orderPath);
        } finally {
            await io.rm(temporary, { force: true });
        }
    }

    /** 发现与完整树采用一致的同级顺序，未记录节点保持原本的名称顺序。 */
    private orderSiblings(entries: { name: string }[], parent: string, orders: SkillOrders): void {
        const ranks = new Map((orders[parent] || []).map((name, index) => [name, index]));
        if (!parent) ranks.set(BASE_SKILL_PATH, -1);
        entries.sort(
            (a, b) => (ranks.get(a.name) ?? ranks.size) - (ranks.get(b.name) ?? ranks.size),
        );
    }

    /** 各级目录独立应用已保存顺序。 */
    private applyOrder(entries: SkillEntry[], parent: string, orders: SkillOrders): SkillEntry[] {
        this.orderSiblings(entries, parent, orders);
        for (const entry of entries)
            if (entry.children) this.applyOrder(entry.children, entry.path, orders);
        return entries;
    }

    /** 改名保留原位置，跨目录移动追加到目标末尾，并迁移或删除整个子树的排序记录。 */
    private relocateOrder(orders: SkillOrders, source: string, destination?: string): SkillOrders {
        const sourceParent = this.parentOf(source);
        const targetParent = destination === undefined ? undefined : this.parentOf(destination);
        const sourceName = path.posix.basename(source);
        const targetName = destination === undefined ? undefined : path.posix.basename(destination);
        const next: SkillOrders = Object.create(null);
        for (const [parent, names] of Object.entries(orders)) {
            if (parent === source || parent.startsWith(source + '/')) {
                if (destination !== undefined)
                    next[destination + parent.slice(source.length)] = names;
            } else if (
                destination === undefined ||
                (parent !== destination && !parent.startsWith(destination + '/'))
            )
                next[parent] = [...names];
        }
        if (next[sourceParent]) {
            next[sourceParent] = next[sourceParent].flatMap(name => {
                if (name === sourceName) return sourceParent === targetParent ? [targetName!] : [];
                return sourceParent === targetParent && name === targetName ? [] : [name];
            });
        }
        if (targetParent !== undefined && sourceParent !== targetParent && next[targetParent]) {
            next[targetParent] = next[targetParent].filter(name => name !== targetName);
            next[targetParent].push(targetName!);
        }
        return next;
    }

    /** 排序与移动共用根目录为空字符串的父路径表示。 */
    private parentOf(relative: string): string {
        const parent = path.posix.dirname(relative);
        return parent === '.' ? '' : parent;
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

    /** 所有写入在独占锁内再次检查修订，避免两个窗口同时覆盖同一份技能。 */
    private async mutate<T>(operation: () => Promise<T>, assertActive?: () => void): Promise<T> {
        return this.checked(async () => {
            await io.mkdir(this.stateDir, { recursive: true });
            return withSkillLock(
                this.lockPath,
                async () => {
                    await this.ensureRoot();
                    return operation();
                },
                assertActive,
            );
        });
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

    /** 在大小写不敏感的卷上识别同一入口，同时保留其他卷上实际独立的小写文件。 */
    private async isGuide(relative: string): Promise<boolean> {
        if (relative === BASE_SKILL_PATH) return true;
        if (relative.toLowerCase() !== BASE_SKILL_PATH.toLowerCase()) return false;
        if (!(await this.guard(BASE_SKILL_PATH)) || !(await this.guard(relative))) return false;
        const names = await io.readdir(this.rootPath);
        return !(names.includes(BASE_SKILL_PATH) && names.includes(relative));
    }
    private absolute(relative: string): string {
        return path.join(this.rootPath, ...relative.split('/'));
    }
    private inside(root: string, target: string): boolean {
        const rel = path.relative(root, target);
        return !path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep);
    }

    /** 逐级检查已有祖先；缺失路径返回 null，读取预检不创建任何目录。 */
    private async guard(relative: string, allowLeafLink = false): Promise<fs.BigIntStats | null> {
        let current = this.rootPath;
        const target = this.absolute(relative);
        let canonical: string | undefined;
        for (const segment of ['', ...relative.split('/').filter(Boolean)]) {
            if (segment) current = path.join(current, segment);
            let info: fs.BigIntStats;
            try {
                info = await io.lstat(current, { bigint: true });
            } catch (error) {
                if (missing(error)) return null;
                throw error;
            }
            if (info.isSymbolicLink()) {
                if (allowLeafLink && current === target) return info;
                fail('invalid_path', '技能路径不能使用符号链接');
            }
            const real = await io.realpath(current);
            if (!canonical) canonical = real;
            if (!this.inside(canonical, real)) fail('invalid_path', '技能路径越出根目录');
            if (current === target) return info;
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

    /** 一趟遍历同时构造树和各级摘要，不在父目录重新读取已经处理的文件。 */
    private async entry(relative: string, info?: fs.BigIntStats): Promise<SkillEntry> {
        const result = await this.scanNode(relative, info ?? (await this.guard(relative)));
        if (!result.entry) fail('unsupported_file', '只支持 Markdown 文件及目录');
        return result.entry;
    }

    /** 不展示的文件和链接仍参与目录摘要；链接只读取链接自身。 */
    private async scanNode(
        relative: string,
        info: fs.BigIntStats | null,
    ): Promise<{ hash: string; entry?: SkillEntry }> {
        if (!info) fail('not_found', '路径不存在');
        const target = this.absolute(relative);
        if (info.isSymbolicLink())
            return { hash: digest(`link:${await io.readlink(target)}:${info.ctimeNs}`) };
        if (info.isFile()) {
            const handle = await io.open(
                target,
                fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0),
            );
            try {
                const bytes = await handle.readFile();
                const hash = digest(bytes);
                if (!/\.md$/i.test(relative)) return { hash };
                // 目录使用原始字节摘要，文件修订与 read() 的 UTF-8 文本摘要兼容。
                const text = bytes.toString('utf8');
                const revision = text.includes('\uFFFD') ? digest(text) : hash;
                const filePath = (await this.isGuide(relative)) ? BASE_SKILL_PATH : relative;
                return {
                    hash,
                    entry: {
                        path: filePath,
                        name: path.posix.basename(filePath),
                        type: 'file',
                        hash: revision,
                    },
                };
            } finally {
                await handle.close();
            }
        }
        if (!info.isDirectory())
            return { hash: digest(`${info.mode}:${info.size}:${info.mtimeNs}:${info.ctimeNs}`) };
        const parts = [`directory:${info.mtimeNs}:${info.ctimeNs}`];
        const children: SkillEntry[] = [];
        for (const name of (await io.readdir(target)).sort()) {
            const childPath = relative ? `${relative}/${name}` : name;
            const child = await this.scanNode(childPath, await this.guard(childPath, true));
            parts.push(`${name}:${child.hash}`);
            if (child.entry) children.push(child.entry);
        }
        const hash = digest(parts.join('\0'));
        return {
            hash,
            entry: {
                path: relative,
                name: path.basename(target),
                type: 'directory',
                hash,
                children,
            },
        };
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
        await withCleanup(
            async () => {
                const file = await io.open(temp, 'wx', 0o600);
                await withCleanup(
                    async () => {
                        await file.writeFile(content, 'utf8');
                        await file.sync();
                    },
                    () => file.close(),
                );
                await this.expect(relative, expectedHash);
                await this.guard(
                    path.posix.dirname(relative) === '.' ? '' : path.posix.dirname(relative),
                );
                assertActive?.();
                await io.rename(temp, target);
            },
            () => unlinkIfPresent(temp),
        );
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
        let data: { templateHash?: unknown } | null = null;
        try {
            data = JSON.parse(await io.readFile(this.baselinePath, 'utf8'));
        } catch (error) {
            if (missing(error)) return null;
        }
        const hash = data?.templateHash;
        if (typeof hash === 'string' && /^[a-f0-9]{64}$/.test(hash)) return hash;
        fail('skill_io_error', `${BASE_SKILL_NAME}的状态文件无法读取`);
    }
    private async writeBaseline(hash: string): Promise<void> {
        const temp = path.join(this.stateDir, `.base-skill-${randomUUID()}.tmp`);
        await withCleanup(
            async () => {
                await io.writeFile(temp, JSON.stringify({ templateHash: hash }), {
                    flag: 'wx',
                    mode: 0o600,
                });
                await io.rename(temp, this.baselinePath);
            },
            () => unlinkIfPresent(temp),
        );
    }
}
