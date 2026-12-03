import { promises as fs, Stats } from 'fs';
import type { FileHandle } from 'fs/promises';
/** 当前和历史日志共用的审计记录；只在读取时附上写入时间。 */
export interface AuditEntry {
    tool: string;
    tabId?: string;
    tabTitle?: string;
    text?: string;
    explanation?: string;
    confirmed?: boolean;
    /** 本次写入是否实际发送了提交回车。旧记录不包含此字段。 */
    submitted?: boolean;
    whitelisted?: boolean;
    matchedRule?: string;
    result: 'ok' | 'denied' | 'error';
    error?: string;
    feedback?: string;
    caller?: string;
    /** 文件传输两端的路径；localPath 始终属于运行 Tabby 的电脑。 */
    localPath?: string;
    remotePath?: string;
    /** 成功传输的字节数，不记录文件内容。 */
    bytes?: number;
}

/** 旧日志可能没有执行时间；保留这类记录并将其排在有时间的记录之后。 */
export interface AuditRow extends AuditEntry {
    ts: string;
}

export interface AuditFilters {
    query?: string;
    caller?: string;
    result?: string;
}

export interface AuditPage {
    entries: AuditRow[];
    page: number;
    total: number;
    totalUnfiltered: number;
    callers: string[];
}

/** 常驻索引只保存位置、排序键和当前关键词是否命中，不保留命令或说明正文。 */
interface LineRef {
    file: string;
    offset: number;
    length: number;
    time: number;
    caller: string;
    result: string;
    matches: boolean;
}

interface FileIndex {
    stat: Stats;
    lines: LineRef[];
    query: string;
    /** 最后一个换行后的偏移；末行没有换行时，下次追加须从该行重新解析。 */
    resumeAt: number;
    boundary: Buffer;
}

const BLOCK_SIZE = 64 * 1024;

function parseRow(bytes: Buffer): AuditRow | null {
    try {
        const row = JSON.parse(bytes.toString('utf8'));
        if (!row || typeof row !== 'object' || Array.isArray(row)) return null;
        if (typeof row.ts !== 'string') row.ts = '';
        return row;
    } catch {
        return null;
    }
}

/** FileHandle.read 可能短读，只返回实际读到的字节。 */
async function readBytes(handle: FileHandle, offset: number, length: number): Promise<Buffer> {
    const bytes = Buffer.allocUnsafe(length);
    let used = 0;
    while (used < length) {
        const { bytesRead } = await handle.read(bytes, used, length - used, offset + used);
        if (!bytesRead) break;
        used += bytesRead;
    }
    return bytes.subarray(0, used);
}

function sameFile(first: Stats, second: Stats): boolean {
    return (
        first.dev === second.dev &&
        first.ino === second.ino &&
        first.birthtimeMs === second.birthtimeMs
    );
}

function sameSnapshot(first: Stats, second: Stats): boolean {
    return (
        sameFile(first, second) &&
        first.size === second.size &&
        first.mtimeMs === second.mtimeMs &&
        first.ctimeMs === second.ctimeMs
    );
}

/** 按块解码完整 JSON 行，UTF-8 字符或超长行可跨块。空行与损坏行不占分页位置。 */
async function scanLines(
    handle: FileHandle,
    file: string,
    from: number,
    end: number,
    query: string,
    lines: LineRef[],
): Promise<number> {
    let lineStart = from;
    let fragments: Buffer[] = [];
    const consume = (last: Buffer, next: number) => {
        const bytes = fragments.length ? Buffer.concat([...fragments, last]) : last;
        fragments = [];
        const row = parseRow(bytes);
        if (row) {
            const time = Date.parse(row.ts);
            const matches =
                !query ||
                [row.text, row.explanation, row.tool, row.caller, row.tabTitle]
                    .map(value => value || '')
                    .join(' ')
                    .toLowerCase()
                    .includes(query);
            lines.push({
                file,
                offset: lineStart,
                length: bytes.length,
                time: Number.isFinite(time) ? time : -Infinity,
                caller: row.caller || '',
                result: row.result || '',
                matches,
            });
        }
        lineStart = next;
    };
    let position = from;
    while (position < end) {
        const block = await readBytes(handle, position, Math.min(BLOCK_SIZE, end - position));
        if (!block.length) break;
        let start = 0;
        let newline: number;
        while ((newline = block.indexOf(10, start)) >= 0) {
            consume(block.subarray(start, newline), position + newline + 1);
            start = newline + 1;
        }
        if (start < block.length) fragments.push(block.subarray(start));
        position += block.length;
    }
    const resumeAt = lineStart;
    if (fragments.length) consume(Buffer.alloc(0), position);
    return resumeAt;
}

/** 独占更新内存索引；连续翻页使用相同的排序/筛选视图，仅按偏移读取所选正文。 */
export class AuditLogIndex {
    private files = new Map<string, FileIndex>();
    private ordered: LineRef[] = [];
    private callers: string[] = [];
    private view?: { query: string; caller: string; result: string; rows: LineRef[] };
    private pending = Promise.resolve();

    constructor(private listFiles: () => Promise<string[]>) {}

    readPage(page: number, pageSize: number, filters: AuditFilters): Promise<AuditPage> {
        const operation = this.pending.then(() => this.loadPage(page, pageSize, filters));
        this.pending = operation.then(
            () => {},
            () => {},
        );
        return operation;
    }

    /** 追加时验证旧末尾并仅扫描新增部分；截断、替换及修改关键词会重建相关文件索引。 */
    private async updateFile(file: string, query: string): Promise<boolean> {
        const previous = this.files.get(file);
        const stat = await fs.stat(file);
        const desiredQuery = query || previous?.query || '';
        if (previous && previous.query === desiredQuery && sameSnapshot(stat, previous.stat))
            return false;
        const handle = await fs.open(file, 'r');
        try {
            const current = await handle.stat();
            let from = 0;
            let lines: LineRef[] = [];
            if (
                previous &&
                previous.query === desiredQuery &&
                sameFile(current, previous.stat) &&
                current.size > previous.stat.size
            ) {
                const boundary = await readBytes(
                    handle,
                    previous.stat.size - previous.boundary.length,
                    previous.boundary.length,
                );
                if (boundary.equals(previous.boundary)) {
                    from = previous.resumeAt;
                    lines = previous.lines.slice();
                    if (lines.length && lines[lines.length - 1].offset >= from) lines.pop();
                }
            }
            const resumeAt = await scanLines(handle, file, from, current.size, desiredQuery, lines);
            const sampleSize = Math.min(128, current.size);
            const boundary = await readBytes(handle, current.size - sampleSize, sampleSize);
            this.files.set(file, { stat: current, lines, query: desiredQuery, resumeAt, boundary });
            return true;
        } finally {
            await handle.close();
        }
    }

    private async refresh(query: string): Promise<void> {
        const names = new Set(await this.listFiles());
        for (const file of this.files.keys()) {
            if (!names.has(file)) {
                this.files.delete(file);
                this.view = undefined;
            }
        }
        for (const file of names) {
            try {
                if (await this.updateFile(file, query)) this.view = undefined;
            } catch (error: any) {
                if (error.code !== 'ENOENT') throw error;
                if (this.files.delete(file)) this.view = undefined;
            }
        }
        // 即使上一轮在其它文件处遇到短暂读错，也需重建已失效的排序视图。
        if (!this.view) {
            this.ordered = [...this.files.values()]
                .flatMap(index => index.lines)
                .sort(
                    (a, b) =>
                        b.time - a.time || b.file.localeCompare(a.file) || b.offset - a.offset,
                );
            this.callers = [...new Set(this.ordered.map(row => row.caller).filter(Boolean))].sort();
        }
    }

    /** 清理或外部轮换恰好发生在读取当页时，重新获取一次完整快照。 */
    private async loadPage(
        page: number,
        pageSize: number,
        filters: AuditFilters,
    ): Promise<AuditPage> {
        const query = (filters.query || '').trim().toLowerCase();
        const caller = filters.caller || '';
        const result = filters.result || '';
        for (let attempt = 0; ; attempt++) {
            await this.refresh(query);
            if (
                this.view?.query !== query ||
                this.view.caller !== caller ||
                this.view.result !== result
            ) {
                const rows =
                    query || caller || result
                        ? this.ordered.filter(
                              row =>
                                  (!query || row.matches) &&
                                  (!caller || row.caller === caller) &&
                                  (!result || row.result === result),
                          )
                        : this.ordered;
                this.view = { query, caller, result, rows };
            }
            const rows = this.view.rows;
            const size = Number.isFinite(pageSize) && pageSize >= 1 ? Math.floor(pageSize) : 10;
            const last = Math.max(1, Math.ceil(rows.length / size));
            const current = Math.min(
                last,
                Math.max(1, Number.isFinite(page) ? Math.floor(page) : 1),
            );
            const start = (current - 1) * size;
            const entries = await this.readRows(rows.slice(start, start + size));
            if (entries)
                return {
                    entries,
                    page: current,
                    total: rows.length,
                    totalUnfiltered: this.ordered.length,
                    callers: this.callers.slice(),
                };
            if (attempt) throw new Error('日志正在被替换，请刷新重试');
        }
    }

    private async readRows(rows: LineRef[]): Promise<AuditRow[] | null> {
        const handles = new Map<string, FileHandle>();
        const entries: AuditRow[] = [];
        try {
            for (const ref of rows) {
                let handle = handles.get(ref.file);
                if (!handle) {
                    handle = await fs.open(ref.file, 'r');
                    handles.set(ref.file, handle);
                    const current = await handle.stat();
                    const indexed = this.files.get(ref.file)!.stat;
                    if (
                        !sameFile(current, indexed) ||
                        current.size < indexed.size ||
                        (current.size === indexed.size && !sameSnapshot(current, indexed))
                    )
                        return null;
                }
                const bytes = await readBytes(handle, ref.offset, ref.length);
                const row = bytes.length === ref.length ? parseRow(bytes) : null;
                if (!row) {
                    this.files.delete(ref.file);
                    this.view = undefined;
                    return null;
                }
                entries.push(row);
            }
            return entries;
        } catch (error: any) {
            if (error.code === 'ENOENT') return null;
            throw error;
        } finally {
            await Promise.all([...handles.values()].map(handle => handle.close()));
        }
    }
}
