import * as fs from 'fs';
import * as path from 'path';
import { Injectable } from '@angular/core';
import { Observable, Subject } from 'rxjs';
import { ConfigService } from 'tabby-core';

import { auditDayStamp, getAuditDir, getAuditPath } from '../core/paths';
import {
    AuditLogIndex,
    type AuditEntry,
    type AuditFilters,
    type AuditPage,
} from '../core/audit-index';

export type { AuditEntry, AuditRow, AuditFilters, AuditPage } from '../core/audit-index';

const RETENTION_DAYS = 30;

const DATED_LOG = /^audit-(\d{4}-\d{2}-\d{2})\.log$/;

/** 日期文件按名称倒序，尾读和历史分页使用相同的日志范围。 */
function datedPaths(dir: string, names: string[]): string[] {
    return names
        .filter(name => DATED_LOG.test(name))
        .sort()
        .reverse()
        .map(name => path.join(dir, name));
}

@Injectable({ providedIn: 'root' })
export class AuditService {
    private warned = false;
    private cleanedOn = '';
    private changed = new Subject<void>();
    private readonly pages = new AuditLogIndex(async () => {
        const dir = getAuditDir();
        try {
            return datedPaths(dir, await fs.promises.readdir(dir));
        } catch (error: any) {
            if (error.code === 'ENOENT') return [];
            throw error;
        }
    });

    readonly changed$: Observable<void> = this.changed.asObservable();

    constructor(private config: ConfigService) {}

    /** 分页使用一基页码，按执行时间倒序；筛选与计数覆盖所有保留的日期文件。 */
    readPage(page = 1, pageSize = 10, filters: AuditFilters = {}): Promise<AuditPage> {
        return this.pages.readPage(page, pageSize, filters);
    }

    write(entry: AuditEntry): void {
        if (this.config.store?.tabbyMcp?.auditLog === false) {
            return;
        }
        const day = auditDayStamp();
        let written = false;
        try {
            fs.mkdirSync(getAuditDir(), { recursive: true });
            const line = JSON.stringify({ ts: new Date().toISOString(), ...entry }) + '\n';
            fs.appendFileSync(getAuditPath(day), line, 'utf8');
            written = true;
        } catch (e) {
            if (!this.warned) {
                this.warned = true;
                console.warn('[tabby-mcp-jc] 审计日志写入失败,后续不再提示:', e);
            }
        }
        this.maybePrune(day);

        if (written) {
            this.changed.next();
        }
    }

    /** 从最近的日志尾部倒读，只解析所需记录。按字节寻找换行以保留跨块的 UTF-8 字符。 */
    tail(lines = 50): AuditEntry[] {
        const latest: AuditEntry[] = [];
        for (const file of this.logFiles()) {
            if (latest.length >= lines) break;
            let fd: number | undefined;
            try {
                fd = fs.openSync(file, 'r');
                let position = fs.fstatSync(fd).size;
                const fragments: Buffer[] = [];
                const consume = (head: Buffer) => {
                    const bytes = fragments.length
                        ? Buffer.concat([head, ...fragments.reverse()])
                        : head;
                    fragments.length = 0;
                    if (!bytes.length) return;
                    try {
                        const entry = JSON.parse(bytes.toString('utf8'));
                        if (entry) latest.push(entry);
                    } catch {
                        // 忽略尚未写完或已损坏的记录，继续寻找更早的有效行。
                    }
                };
                while (position > 0 && latest.length < lines) {
                    const size = Math.min(position, 32 * 1024);
                    const chunk = Buffer.allocUnsafe(size);
                    position -= size;
                    let end = fs.readSync(fd, chunk, 0, size, position);
                    for (let i = end - 1; i >= 0 && latest.length < lines; i--) {
                        if (chunk[i] === 0x0a) {
                            consume(chunk.subarray(i + 1, end));
                            end = i;
                        }
                    }
                    if (end) fragments.push(chunk.subarray(0, end));
                }
                if (!position && latest.length < lines) consume(Buffer.alloc(0));
            } catch {
                // 日志清理可与查看并发，文件已消失时继续读取前一天。
            } finally {
                if (fd !== undefined) fs.closeSync(fd);
            }
        }
        return latest.reverse();
    }

    get logPath(): string {
        return getAuditPath(auditDayStamp());
    }

    get retentionDays(): number {
        return RETENTION_DAYS;
    }

    clear(): void {
        let removed = false;
        for (const f of this.logFiles()) {
            try {
                fs.unlinkSync(f);
                removed = true;
            } catch {}
        }
        if (removed) this.changed.next();
    }

    private logFiles(): string[] {
        const dir = getAuditDir();
        let names: string[];
        try {
            names = fs.readdirSync(dir);
        } catch {
            return [];
        }
        return datedPaths(dir, names);
    }

    private maybePrune(day: string): void {
        if (this.cleanedOn === day) {
            return;
        }
        this.cleanedOn = day;

        const cutoff = auditDayStamp(Date.now() - RETENTION_DAYS * 86400_000);
        try {
            for (const name of fs.readdirSync(getAuditDir())) {
                const m = DATED_LOG.exec(name);
                if (m && m[1] < cutoff) {
                    fs.unlinkSync(path.join(getAuditDir(), name));
                }
            }
        } catch {}
    }
}
