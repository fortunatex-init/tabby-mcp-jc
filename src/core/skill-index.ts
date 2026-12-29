import * as fs from 'fs';
import * as path from 'path';
import { parseSkillMetadata } from './skill-markdown';

/** 索引只解析文档开头，不持有正文，也不生成可供写入的版本号。 */
const PREFIX_BYTES = 8192;

/** 模型端目录与搜索共用扁平分页，避免递归嵌套占用上下文。 */
export interface SkillDiscoveryOptions {
    path?: string;
    query?: string;
    recursive?: boolean;
    offset?: number;
    limit?: number;
}

/** path 是读取时使用的原始相对路径，name 可以是元数据名或 Markdown 标题。 */
export interface SkillDiscoveryEntry {
    path: string;
    name: string;
    type: 'file' | 'directory';
    /** 正文首个标题和显式名称不同时提供，便于理解命中原因。 */
    title?: string;
    description?: string;
    keywords?: string[];
}

/** total 统计所有匹配项，offset 为当前页的零基起点。 */
export interface SkillDiscoveryResult {
    entries: SkillDiscoveryEntry[];
    total: number;
    offset: number;
    has_more: boolean;
}

/** 按 Unicode 码点截断，省略号计入上限，避免把表情符号截成半个代理对。 */
function shorten(value: string, limit: number): string {
    if (value.length <= limit) return value;
    const characters = Array.from(value);
    return characters.length <= limit ? value : characters.slice(0, limit - 1).join('') + '…';
}

/** 仅压缩返回页的展示字段，读取路径和索引中用于匹配的原始元数据保持完整。 */
export function summarizeSkill(entry: SkillDiscoveryEntry): SkillDiscoveryEntry {
    const result = { ...entry, name: shorten(entry.name, 100) };
    if (entry.title) result.title = shorten(entry.title, 100);
    if (entry.description) result.description = shorten(entry.description, 200);
    if (entry.keywords)
        result.keywords = entry.keywords.slice(0, 12).map(word => shorten(word, 40));
    return result;
}

/** 同时检测原子替换和外部编辑器就地修改，文件内容版本仍由 read_skill 计算。 */
function stamp(info: fs.BigIntStats): string {
    return [info.dev, info.ino, info.size, info.mtimeNs, info.ctimeNs].join(':');
}

/** 路径和词条以相同形式比对，原始文件名保留给后续读取。 */
function fold(value: string): string {
    return value.normalize('NFKC').toLowerCase();
}

/** 多个词可分别命中不同技能，同一词只计一次。 */
export function skillTerms(query: string): string[] {
    return [
        ...new Set(
            fold(query)
                .split(/[\s,、]+/)
                .filter(Boolean),
        ),
    ];
}

/** 先按覆盖词数排序，覆盖相同则优先精确名称、关键词和标题，最后匹配路径或说明。 */
export function relevance(entry: SkillDiscoveryEntry, terms: string[]) {
    const names = [entry.name, entry.title ?? '', path.posix.basename(entry.path)].map(s =>
        fold(s).replace(/\.md$/, ''),
    );
    const keys = (entry.keywords ?? []).map(fold);
    const labels = [...names, ...keys];
    const location = fold(entry.path);
    const description = fold(entry.description ?? '');
    let matches = 0;
    let score = 0;
    for (const term of terms) {
        if (names.includes(term) || location === term) score += 5;
        else if (keys.includes(term)) score += 4;
        else if (labels.some(s => s.includes(term))) score += 3;
        else if (location.includes(term)) score += 2;
        else if (description.includes(term)) score++;
        else continue;
        matches++;
    }
    return { matches, score };
}

/** 每份技能库独立缓存元数据，查询时按文件状态增量刷新，不在磁盘写第二份索引。 */
export class SkillIndex {
    private readonly cache = new Map<string, { stamp: string; entry: SkillDiscoveryEntry }>();

    /** 仅接受 SkillStore 已逐级校验过的 Markdown 路径。打开后再次确认文件身份。 */
    async lookup(
        relative: string,
        absolute: string,
        info: fs.BigIntStats,
    ): Promise<SkillDiscoveryEntry | null> {
        const key = stamp(info);
        const cached = this.cache.get(relative);
        if (cached?.stamp === key) return cached.entry;
        const handle = await fs.promises.open(
            absolute,
            fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0),
        );
        try {
            const current = await handle.stat({ bigint: true });
            if (!current.isFile() || stamp(current) !== key) return null;
            const buffer = Buffer.alloc(PREFIX_BYTES);
            const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
            // 截断处的半个字符或未完成行不能当成完整标题或元数据结束标记。
            const prefix = buffer.subarray(0, bytesRead);
            const end = info.size > BigInt(bytesRead) ? prefix.lastIndexOf(10) + 1 : bytesRead;
            const metadata = parseSkillMetadata(prefix.toString('utf8', 0, end));
            const entry: SkillDiscoveryEntry = {
                path: relative,
                type: 'file',
                name: metadata.name || path.posix.basename(relative),
            };
            if (metadata.title) entry.title = metadata.title;
            if (metadata.description) entry.description = metadata.description;
            if (metadata.keywords?.length) entry.keywords = metadata.keywords;
            this.cache.set(relative, { stamp: key, entry });
            return entry;
        } finally {
            await handle.close();
        }
    }

    /** 只回收已完整枚举范围内的旧路径，局部查找不清空其他目录的索引。 */
    prune(parent: string, recursive: boolean, seen: Set<string>): void {
        const prefix = parent ? parent + '/' : '';
        for (const key of this.cache.keys()) {
            if (!key.startsWith(prefix) || seen.has(key)) continue;
            if (recursive || !key.slice(prefix.length).includes('/')) this.cache.delete(key);
        }
    }
}
