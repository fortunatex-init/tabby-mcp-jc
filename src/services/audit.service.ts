import * as fs from 'fs';
import * as path from 'path';
import { Injectable } from '@angular/core';
import { Observable, Subject } from 'rxjs';
import { ConfigService } from 'tabby-core';

import { auditDayStamp, getAuditDir, getAuditPath } from '../core/paths';
import { DEFAULT_AUDIT_RETENTION_DAYS, validRetentionDays } from '../core/audit-retention';
import {
    AuditLogIndex,
    type AuditEntry,
    type AuditFilters,
    type AuditPage,
} from '../core/audit-index';

export type { AuditEntry, AuditRow, AuditFilters, AuditPage } from '../core/audit-index';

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
    /** 保存期间禁止按未落盘的草稿清理文件。 */
    private savingSettings = false;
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
        const days = this.config.store?.tabbyMcp?.auditRetentionDays;
        return validRetentionDays(days) ? days : DEFAULT_AUDIT_RETENTION_DAYS;
    }

    /** 先持久化两个字段，保存失败恢复原配置。只有变更保留天数才立即清理过期日志。 */
    async saveSettings(enabled: boolean, days: number): Promise<void> {
        if (!validRetentionDays(days) || typeof enabled !== 'boolean')
            throw new Error('Invalid audit settings');
        if (this.savingSettings) throw new Error('Audit settings are being saved');
        const settings = (this.config.store.tabbyMcp ??= {});
        const oldEnabled = settings.auditLog;
        const oldDays = settings.auditRetentionDays;
        const changedDays = this.retentionDays !== days;
        if (!changedDays && (oldEnabled !== false) === enabled) return;
        this.savingSettings = true;
        try {
            settings.auditLog = enabled;
            if (changedDays) settings.auditRetentionDays = days;
            await this.config.save();
        } catch (error) {
            if (settings.auditLog === enabled) {
                if (oldEnabled === undefined) delete settings.auditLog;
                else settings.auditLog = oldEnabled;
            }
            if (changedDays && settings.auditRetentionDays === days) {
                if (oldDays === undefined) delete settings.auditRetentionDays;
                else settings.auditRetentionDays = oldDays;
            }
            throw error;
        } finally {
            this.savingSettings = false;
        }
        if (changedDays && this.maybePrune(auditDayStamp())) this.changed.next();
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

    /** 保留期含今天，按本机日历回退，跨夏令时也以日期文件名为准。 */
    private maybePrune(day: string): boolean {
        const days = this.retentionDays;
        const key = day + '/' + days;
        if (this.savingSettings || this.cleanedOn === key) return false;
        const first = new Date(day + 'T12:00:00');
        first.setDate(first.getDate() - days + 1);
        if (!Number.isFinite(first.getTime()) || first.getFullYear() < 1) return false;
        const cutoff = auditDayStamp(first.getTime());
        let removed = false;
        let failed = false;
        for (const file of this.logFiles()) {
            const date = DATED_LOG.exec(path.basename(file))?.[1];
            if (!date || date >= cutoff) continue;
            try {
                fs.unlinkSync(file);
                removed = true;
            } catch (error: any) {
                if (error.code !== 'ENOENT') failed = true;
            }
        }
        if (!failed) this.cleanedOn = key;
        return removed;
    }
}
