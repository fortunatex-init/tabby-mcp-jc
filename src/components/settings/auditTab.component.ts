import {
    Component,
    EventEmitter,
    NgZone,
    OnDestroy,
    Output,
    ViewEncapsulation,
} from '@angular/core';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { Subscription } from 'rxjs';
import { debounceTime } from 'rxjs/operators';
import { ConfigService } from 'tabby-core';

import { type AuditRow, AuditService } from '../../services/audit.service';
import { ConfirmService } from '../../services/confirm.service';
import { ToastService } from '../../services/toast.service';
import { t } from '../../i18n/t';
import { MCP_UI_STYLES } from '../shared-ui-styles';
import { openWhitelistTest } from '../whitelistTestModal.component';

@Component({
    selector: 'tabby-mcp-audit-tab',
    encapsulation: ViewEncapsulation.None,
    styles: [
        MCP_UI_STYLES,
        `
            tabby-mcp-audit-tab {
                display: block;
                container: mcp-audit-page / inline-size;
            }
            .mcp-audit-settings {
                position: relative;
            }
            .mcp-audit-settings > summary {
                list-style: none;
            }
            .mcp-audit-settings > summary::-webkit-details-marker {
                display: none;
            }
            .mcp-audit-settings[open] > summary .fa-chevron-down {
                transform: rotate(180deg);
            }
            .mcp-audit-popover {
                position: absolute;
                z-index: 3;
                inset-inline-end: 0;
                inset-block-start: calc(100% + 6px);
                width: min(22rem, 100cqi);
                background: var(--bs-body-bg);
                border: 1px solid var(--bs-border-color, rgba(127, 127, 127, 0.35));
                border-radius: 8px;
                padding: 12px;
                box-shadow: 0 8px 24px rgba(0, 0, 0, 0.25);
                overflow-wrap: anywhere;
            }
            .mcp-audit-bar .mcp-audit-search {
                flex: 1 1 180px;
            }
            .mcp-audit-table {
                table-layout: fixed;
                overflow-wrap: anywhere;
            }
            .mcp-audit-table .mcp-audit-col-time {
                width: 9.75rem;
            }
            .mcp-audit-table .mcp-audit-col-tool {
                width: 16%;
            }
            .mcp-audit-table .mcp-audit-col-caller,
            .mcp-audit-table .mcp-audit-col-tab {
                width: 13%;
            }
            .mcp-audit-table .mcp-audit-col-result {
                width: 5.25rem;
            }
            .mcp-audit-table time {
                font-variant-numeric: tabular-nums;
            }
            .mcp-audit-narrow {
                display: none;
            }
            @container mcp-audit-page (max-width: 44rem) {
                .mcp-audit-wide {
                    display: none;
                }
                .mcp-audit-narrow {
                    display: block;
                }
                .mcp-audit-table .mcp-audit-col-tool {
                    width: auto;
                }
                .mcp-audit-table .mcp-audit-col-time {
                    width: min(9.75rem, 32%);
                }
                .mcp-audit-table .mcp-audit-col-result {
                    width: min(5.25rem, 24%);
                }
            }
        `,
    ],
    template: `
        <header class="mcp-page-head">
            <h2>{{ 'settings.audit' | mcpT }}</h2>
            <div class="mcp-page-actions">
                <details
                    class="mcp-audit-settings"
                    #settings
                    (keydown.escape)="settings.open = false; settingsTrigger.focus()"
                >
                    <summary class="btn btn-sm btn-outline-secondary" #settingsTrigger>
                        <i class="fas fa-gear me-1" aria-hidden="true"></i>
                        {{ 'audit.settings' | mcpT }}
                        <i class="fas fa-chevron-down ms-1" aria-hidden="true"></i>
                    </summary>
                    <div class="mcp-audit-popover">
                        <div class="d-flex align-items-center justify-content-between gap-3">
                            <label for="cmcp-audit" class="form-check-label mcp-pointer">{{
                                'config.audit' | mcpT
                            }}</label>
                            <div class="form-check form-switch mb-0">
                                <input
                                    id="cmcp-audit"
                                    type="checkbox"
                                    class="form-check-input"
                                    [checked]="auditEnabled"
                                    [disabled]="savingAuditSetting"
                                    (change)="setAuditEnabled($event)"
                                />
                            </div>
                        </div>
                        <div class="text-muted small mt-2">
                            {{ 'config.auditHelp' | mcpT: { days: audit.retentionDays } }}
                            <div class="mt-1">
                                <code>{{ audit.logPath }}</code>
                            </div>
                        </div>
                        <button
                            type="button"
                            class="btn btn-sm btn-outline-danger mt-3"
                            [disabled]="clearing || !totalUnfiltered"
                            (click)="clear()"
                        >
                            {{ 'audit.clear' | mcpT }}
                        </button>
                    </div>
                </details>
            </div>
        </header>

        <div class="mcp-audit-bar">
            <ng-container *ngIf="totalUnfiltered || filterQ || filterCaller || filterResult">
                <input
                    type="search"
                    class="form-control form-control-sm mcp-audit-search"
                    [(ngModel)]="filterQ"
                    (ngModelChange)="queueTextFilter()"
                    [placeholder]="'audit.searchPlaceholder' | mcpT"
                    [attr.aria-label]="'audit.searchPlaceholder' | mcpT"
                />
                <select
                    class="form-select form-select-sm"
                    [attr.aria-label]="'audit.caller' | mcpT"
                    [(ngModel)]="filterCaller"
                    (ngModelChange)="setFilters()"
                >
                    <option value="">{{ 'audit.allCallers' | mcpT }}</option>
                    <option
                        *ngIf="filterCaller && !callers.includes(filterCaller)"
                        [value]="filterCaller"
                    >
                        {{ filterCaller }}
                    </option>
                    <option *ngFor="let c of callers" [value]="c">{{ c }}</option>
                </select>
                <select
                    class="form-select form-select-sm"
                    [attr.aria-label]="'audit.result' | mcpT"
                    [(ngModel)]="filterResult"
                    (ngModelChange)="setFilters()"
                >
                    <option value="">{{ 'audit.allResults' | mcpT }}</option>
                    <option value="ok">{{ 'audit.resultOk' | mcpT }}</option>
                    <option value="denied">{{ 'audit.resultDenied' | mcpT }}</option>
                    <option value="error">{{ 'audit.resultError' | mcpT }}</option>
                </select>
            </ng-container>
            <button
                type="button"
                class="btn btn-sm btn-ghost ms-auto"
                [disabled]="loading"
                (click)="refresh()"
            >
                <i class="fas fa-rotate me-1" aria-hidden="true"></i>{{ 'audit.refresh' | mcpT }}
            </button>
        </div>

        <mcp-ui-state
            *ngIf="loading"
            kind="loading"
            titleKey="common.loading"
            hintKey="audit.loadingHint"
        ></mcp-ui-state>

        <div *ngIf="readError" class="alert alert-danger" role="alert">{{ readError }}</div>

        <mcp-ui-state
            *ngIf="!loading && !readError && !totalUnfiltered"
            kind="empty"
            titleKey="audit.empty"
            [hintKey]="auditEnabled ? 'audit.emptyHint' : 'audit.emptyDisabled'"
            icon="fa-clipboard-list"
        ></mcp-ui-state>

        <mcp-ui-state
            *ngIf="!loading && !readError && totalUnfiltered && !total"
            kind="empty"
            titleKey="audit.filterEmpty"
            hintKey="audit.filterEmptyHint"
            icon="fa-filter"
        ></mcp-ui-state>

        <div class="mcp-table-wrap" *ngIf="!loading && !readError && entries.length">
            <table class="mcp-audit-table table table-sm align-middle mb-0">
                <colgroup>
                    <col class="mcp-audit-col-time" />
                    <col class="mcp-audit-col-caller mcp-audit-wide" />
                    <col class="mcp-audit-col-tool" />
                    <col class="mcp-audit-col-tab mcp-audit-wide" />
                    <col class="mcp-audit-wide" />
                    <col class="mcp-audit-wide" />
                    <col class="mcp-audit-col-result" />
                </colgroup>
                <thead>
                    <tr>
                        <th scope="col" aria-sort="descending">{{ 'audit.time' | mcpT }}</th>
                        <th scope="col" class="mcp-audit-wide">{{ 'audit.caller' | mcpT }}</th>
                        <th scope="col">
                            <span class="mcp-audit-wide">{{ 'audit.tool' | mcpT }}</span>
                            <span class="mcp-audit-narrow">{{ 'audit.toolCommand' | mcpT }}</span>
                        </th>
                        <th scope="col" class="mcp-audit-wide">{{ 'audit.tab' | mcpT }}</th>
                        <th scope="col" class="mcp-audit-wide">{{ 'audit.command' | mcpT }}</th>
                        <th scope="col" class="mcp-audit-wide">{{ 'audit.note' | mcpT }}</th>
                        <th scope="col">{{ 'audit.result' | mcpT }}</th>
                    </tr>
                </thead>
                <tbody>
                    <tr *ngFor="let e of entries">
                        <td class="small">
                            <time [attr.datetime]="e.ts || null">{{ executionTime(e.ts) }}</time>
                        </td>
                        <td class="small mcp-audit-wide">{{ e.caller || '-' }}</td>
                        <td class="small">
                            <span class="mcp-mono">{{ e.tool }}</span>
                            <div class="mcp-audit-narrow">
                                <div class="text-muted">
                                    {{ e.caller || '-'
                                    }}<ng-container *ngIf="e.tabTitle">
                                        · {{ e.tabTitle }}</ng-container
                                    >
                                </div>
                                <ng-container
                                    *ngTemplateOutlet="entryCommand; context: { $implicit: e }"
                                ></ng-container>
                                <ng-container
                                    *ngTemplateOutlet="entryNote; context: { $implicit: e }"
                                ></ng-container>
                            </div>
                        </td>
                        <td class="small mcp-audit-wide">{{ e.tabTitle }}</td>
                        <td class="small mcp-audit-wide">
                            <ng-container
                                *ngTemplateOutlet="entryCommand; context: { $implicit: e }"
                            >
                            </ng-container>
                        </td>
                        <td class="small mcp-audit-wide">
                            <ng-container
                                *ngTemplateOutlet="entryNote; context: { $implicit: e }"
                            ></ng-container>
                        </td>
                        <td class="small">
                            <span class="mcp-badge-result" [ngClass]="resultBadgeClass(e.result)">
                                {{ resultLabel(e.result) }}
                            </span>
                        </td>
                    </tr>
                </tbody>
            </table>
        </div>
        <ng-template #entryCommand let-e>
            <div *ngIf="e.text" class="mcp-mono">{{ e.text }}</div>
            <button
                type="button"
                class="btn btn-sm btn-ghost"
                *ngIf="canTestWhitelist(e)"
                (click)="testWhitelist(e)"
            >
                {{ 'audit.testWhitelist' | mcpT }}
            </button>
        </ng-template>
        <ng-template #entryNote let-e>
            <div *ngIf="e.explanation">{{ e.explanation }}</div>
            <div class="text-warning" *ngIf="e.feedback">
                {{ 'audit.reason' | mcpT: { reason: e.feedback } }}
            </div>
            <div class="text-warning" *ngIf="e.error === 'confirm_timeout'">
                {{ 'audit.timeout' | mcpT }}
            </div>
            <div class="text-warning" *ngIf="e.error === 'client_cancelled'">
                {{ 'audit.disconnected' | mcpT }}
            </div>
        </ng-template>
        <div
            class="d-flex align-items-center flex-wrap gap-2 mt-2"
            *ngIf="totalUnfiltered && !readError"
        >
            <label for="mcp-audit-page-size" class="small mb-0">{{
                'audit.pageSize' | mcpT
            }}</label>
            <select
                id="mcp-audit-page-size"
                class="form-select form-select-sm w-auto"
                [ngModel]="pageSize"
                (ngModelChange)="changePageSize($event)"
            >
                <option *ngFor="let size of pageSizes" [ngValue]="size">{{ size }}</option>
            </select>
            <span class="small ms-auto" aria-live="polite">
                {{ 'audit.pageCount' | mcpT: { page: page, pages: pageCount, total: total } }}
            </span>
            <button
                class="btn btn-sm btn-ghost"
                [disabled]="loading || page <= 1"
                (click)="loadPage(page - 1)"
            >
                {{ 'audit.previousPage' | mcpT }}
            </button>
            <button
                class="btn btn-sm btn-ghost"
                [disabled]="loading || page >= pageCount"
                (click)="loadPage(page + 1)"
            >
                {{ 'audit.nextPage' | mcpT }}
            </button>
        </div>
    `,
})
export class TabbyMcpAuditTabComponent implements OnDestroy {
    @Output() changed = new EventEmitter<void>();

    entries: AuditRow[] = [];
    loading = false;
    readError = '';
    clearing = false;
    savingAuditSetting = false;
    readonly pageSizes = [10, 20, 50, 100];
    page = 1;
    pageSize = 10;
    total = 0;
    totalUnfiltered = 0;
    callers: string[] = [];
    filterQ = '';
    filterCaller = '';
    filterResult = '';

    private sub: Subscription;
    /** 新的筛选、翻页或组件销毁都会使前一次异步读取失效。 */
    private generation = 0;
    private destroyed = false;
    private searchTimer?: ReturnType<typeof setTimeout>;

    constructor(
        public audit: AuditService,
        private toast: ToastService,
        private confirm: ConfirmService,
        private zone: NgZone,
        private modal: NgbModal,
        private config: ConfigService,
    ) {
        void this.loadPage();
        this.sub = this.audit.changed$.pipe(debounceTime(200)).subscribe(() => {
            this.zone.run(() => void this.loadPage());
        });
    }

    ngOnDestroy(): void {
        this.destroyed = true;
        this.generation++;
        clearTimeout(this.searchTimer);
        this.sub.unsubscribe();
    }

    get pageCount(): number {
        return Math.max(1, Math.ceil(this.total / this.pageSize));
    }

    get auditEnabled(): boolean {
        return this.config.store.tabbyMcp?.auditLog !== false;
    }

    /** 日志设置直接保存原有全局字段，关闭后保留已有的审计记录。 */
    async setAuditEnabled(event: Event): Promise<void> {
        const input = event.target as HTMLInputElement;
        if (this.savingAuditSetting || input.checked === this.auditEnabled) {
            input.checked = this.auditEnabled;
            return;
        }
        const settings = (this.config.store.tabbyMcp ??= {});
        const previous = settings.auditLog;
        const enabled = input.checked;
        this.savingAuditSetting = true;
        settings.auditLog = enabled;
        try {
            await this.config.save();
        } catch (error) {
            if (settings.auditLog === enabled) {
                if (previous === undefined) delete settings.auditLog;
                else settings.auditLog = previous;
            }
            input.checked = this.auditEnabled;
            this.toast.error(error instanceof Error ? error.message : String(error));
        } finally {
            this.zone.run(() => (this.savingAuditSetting = false));
        }
    }

    /** 旧日志可能没有命令；仅有实际输入内容的终端写入可以送去预览。 */
    canTestWhitelist(e: AuditRow): e is AuditRow & { text: string } {
        return e.tool === 'write_terminal' && typeof e.text === 'string' && !!e.text.trim();
    }

    testWhitelist(e: AuditRow): void {
        if (this.canTestWhitelist(e)) openWhitelistTest(this.modal, { command: e.text });
    }

    setFilters(): Promise<boolean> {
        return this.loadPage(1);
    }

    /** 连续输入只发起一次全历史搜索，同时作废输入前的在途页面。 */
    queueTextFilter(): void {
        this.generation++;
        this.page = 1;
        this.loading = true;
        this.readError = '';
        clearTimeout(this.searchTimer);
        this.searchTimer = setTimeout(() => void this.setFilters(), 200);
    }

    changePageSize(size: number): Promise<boolean> {
        if (!this.pageSizes.includes(size)) return Promise.resolve(false);
        this.pageSize = size;
        return this.loadPage(1);
    }

    /** 分页及筛选都作用于保留期内的全部日志，最后一页被清除时接受服务返回的页码。 */
    async loadPage(page = this.page): Promise<boolean> {
        if (this.destroyed) return false;
        clearTimeout(this.searchTimer);
        this.searchTimer = undefined;
        const request = ++this.generation;
        this.page = page;
        this.loading = true;
        this.readError = '';
        try {
            const data = await this.audit.readPage(page, this.pageSize, {
                query: this.filterQ,
                caller: this.filterCaller,
                result: this.filterResult,
            });
            if (request !== this.generation) return false;
            this.zone.run(() => {
                this.entries = data.entries;
                this.page = data.page;
                this.total = data.total;
                this.totalUnfiltered = data.totalUnfiltered;
                this.callers = data.callers;
                this.loading = false;
            });
            return true;
        } catch (error) {
            if (request === this.generation)
                this.zone.run(() => {
                    this.loading = false;
                    this.readError = error instanceof Error ? error.message : String(error);
                });
            return false;
        }
    }

    resultLabel(result: string): string {
        if (result === 'ok') return t('audit.resultOk');
        if (result === 'denied') return t('audit.resultDenied');
        if (result === 'error') return t('audit.resultError');
        return result;
    }

    resultBadgeClass(result: string): string {
        if (result === 'ok') return 'mcp-badge-ok';
        if (result === 'denied') return 'mcp-badge-denied';
        if (result === 'error') return 'mcp-badge-error';
        return '';
    }

    async refresh(): Promise<void> {
        if (this.loading) return;
        if (await this.loadPage()) {
            this.changed.emit();
            this.toast.notice(t('audit.refreshed', { n: this.total }));
        }
    }

    async clear(): Promise<void> {
        if (this.clearing || !this.totalUnfiltered) return;
        this.clearing = true;
        try {
            const ok = await this.confirm.ask(
                t('audit.clearTitle'),
                t('audit.clearBody', { n: this.totalUnfiltered }),
                t('audit.clear'),
                true,
            );
            if (!ok || this.destroyed) return;
            this.audit.clear();
            if (!(await this.loadPage(1))) return;
            this.changed.emit();
            if (this.totalUnfiltered) {
                this.toast.error(
                    t('audit.clearStillThere', { n: this.totalUnfiltered }),
                    t('audit.clearFailed'),
                );
            } else {
                this.toast.success(t('audit.cleared'));
            }
        } catch (error) {
            if (!this.destroyed)
                this.toast.error(error instanceof Error ? error.message : String(error));
        } finally {
            this.clearing = false;
        }
    }

    /** 使用本机时区显示完整执行时间，兼容缺少有效时间的历史记录。 */
    executionTime(timestamp: string): string {
        const date = new Date(timestamp);
        if (!Number.isFinite(date.getTime())) return '-';
        const twoDigits = (value: number) => String(value).padStart(2, '0');
        const year = String(date.getFullYear()).padStart(4, '0');
        const day = [year, twoDigits(date.getMonth() + 1), twoDigits(date.getDate())].join('-');
        const time = [date.getHours(), date.getMinutes(), date.getSeconds()]
            .map(twoDigits)
            .join(':');
        return day + ' ' + time;
    }
}
