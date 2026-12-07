import { Component, ElementRef, OnDestroy, ViewChild } from '@angular/core';

import { ConfigService } from 'tabby-core';

import { type TabbyMcpConfig } from '../../services/config';
import { ConfirmService } from '../../services/confirm.service';
import { HttpProcessService } from '../../services/http-process.service';
import { ToastService } from '../../services/toast.service';
import { t } from '../../i18n/t';

@Component({
    selector: 'tabby-mcp-config-tab',

    template: `
        <header class="mcp-page-head">
            <h2>{{ 'config.modelCanDo' | mcpT }}</h2>
            <span class="small text-muted">{{ 'config.modelPermissionsScope' | mcpT }}</span>
        </header>

        <section class="mcp-cfg-section">
            <h3 class="mcp-cfg-section-h mb-0">{{ 'config.terminalOperations' | mcpT }}</h3>
            <div class="mcp-cfg-row mcp-cfg-read-row">
                <div class="mcp-cfg-read-description">
                    <label class="form-check-label mcp-pointer" for="cmcp-read">{{
                        'config.allowRead' | mcpT
                    }}</label>
                    <div class="mcp-cfg-help" id="cmcp-read-help">
                        {{ 'config.allowReadHelp' | mcpT }}
                    </div>
                </div>
                <div class="mcp-cfg-read-controls">
                    <label class="form-label mb-0" for="cmcp-max-lines">
                        {{ 'config.maxLines' | mcpT }}
                    </label>
                    <input
                        type="number"
                        id="cmcp-max-lines"
                        class="form-control form-control-sm mcp-cfg-read-limit"
                        min="1"
                        max="5000"
                        step="1"
                        aria-describedby="cmcp-max-lines-help"
                        [(ngModel)]="cfg.maxReadLines"
                        [disabled]="!cfg.allowReadTerminal"
                        (change)="saveMaxReadLines()"
                    />
                    <span aria-hidden="true">{{ 'config.maxLinesUnit' | mcpT }}</span>
                    <span class="visually-hidden" id="cmcp-max-lines-help">{{
                        'config.maxLinesHelp' | mcpT
                    }}</span>
                    <div class="form-check form-switch mb-0 ms-2">
                        <input
                            type="checkbox"
                            role="switch"
                            class="form-check-input"
                            id="cmcp-read"
                            aria-describedby="cmcp-read-help"
                            [(ngModel)]="cfg.allowReadTerminal"
                            (ngModelChange)="save()"
                        />
                    </div>
                </div>
            </div>

            <div class="mcp-cfg-row">
                <div>
                    <label class="form-check-label mcp-pointer" for="cmcp-auto-enter">{{
                        'config.allowAutoEnter' | mcpT
                    }}</label>
                    <div class="mcp-cfg-help" id="cmcp-auto-enter-help">
                        {{ 'config.allowAutoEnterHelp' | mcpT }}
                    </div>
                </div>
                <div class="form-check form-switch mb-0">
                    <input
                        type="checkbox"
                        role="switch"
                        class="form-check-input"
                        id="cmcp-auto-enter"
                        aria-describedby="cmcp-auto-enter-help"
                        [checked]="allowAutoEnter"
                        [disabled]="autoEnterPending"
                        (change)="onAutoEnterChange($event)"
                    />
                </div>
            </div>

            <div class="mcp-cfg-row" *ngIf="!allowAutoEnter">
                <div>
                    <label class="form-check-label mcp-pointer" for="cmcp-wait">{{
                        'config.allowWait' | mcpT
                    }}</label>
                    <div class="mcp-cfg-help" id="cmcp-wait-help">
                        {{ 'config.allowWaitHelp' | mcpT }}
                    </div>
                </div>
                <div class="form-check form-switch mb-0">
                    <input
                        type="checkbox"
                        role="switch"
                        class="form-check-input"
                        id="cmcp-wait"
                        aria-describedby="cmcp-wait-help"
                        [(ngModel)]="cfg.waitForEnter"
                        (ngModelChange)="save()"
                    />
                </div>
            </div>
        </section>

        <section class="mcp-cfg-section">
            <div class="mcp-cfg-section-h">
                <h3 class="mb-0">{{ 'config.fileTransfer' | mcpT }}</h3>
                <span class="small text-muted ms-auto">{{
                    'config.fileTransferScope' | mcpT
                }}</span>
            </div>
            <div class="mcp-cfg-row">
                <div>
                    <label class="form-check-label mcp-pointer" for="cmcp-upload">{{
                        'config.allowUpload' | mcpT
                    }}</label>
                    <div class="mcp-cfg-help" id="cmcp-upload-help">
                        {{ 'config.allowUploadHelp' | mcpT }}
                    </div>
                </div>
                <div class="form-check form-switch mb-0">
                    <input
                        type="checkbox"
                        role="switch"
                        class="form-check-input"
                        id="cmcp-upload"
                        aria-describedby="cmcp-upload-help"
                        [(ngModel)]="cfg.allowUploadFile"
                        (ngModelChange)="save()"
                    />
                </div>
            </div>

            <div class="mcp-cfg-row">
                <div>
                    <label class="form-check-label mcp-pointer" for="cmcp-download">{{
                        'config.allowDownload' | mcpT
                    }}</label>
                    <div class="mcp-cfg-help" id="cmcp-download-help">
                        {{ 'config.allowDownloadHelp' | mcpT }}
                    </div>
                </div>
                <div class="form-check form-switch mb-0">
                    <input
                        type="checkbox"
                        role="switch"
                        class="form-check-input"
                        id="cmcp-download"
                        aria-describedby="cmcp-download-help"
                        [(ngModel)]="cfg.allowDownloadFile"
                        (ngModelChange)="save()"
                    />
                </div>
            </div>
        </section>

        <details
            #networkDetails
            class="mcp-cfg-section mcp-network mb-0"
            [attr.aria-label]="'config.networkBadge' | mcpT"
        >
            <summary class="mcp-cfg-section-h mcp-pointer">
                {{ 'config.networkSection' | mcpT }}
                <span class="small text-muted ms-2">{{
                    ((httpProcess.liveBindHost ?? httpProcess.configuredBindHost) === '0.0.0.0'
                        ? 'config.bindLan'
                        : 'config.bindLoopback'
                    ) | mcpT
                }}</span>
            </summary>
            <div class="mcp-cfg-row">
                <div>
                    <label class="form-label mb-1" for="cmcp-bind">{{
                        'config.bindAddress' | mcpT
                    }}</label>
                    <div class="mcp-cfg-help" id="cmcp-bind-help">
                        {{ 'config.bindHelp' | mcpT }}
                    </div>
                </div>
                <select
                    #networkSelect
                    id="cmcp-bind"
                    class="form-select form-select-sm"
                    style="max-width: 10rem;"
                    aria-describedby="cmcp-bind-help"
                    [(ngModel)]="httpBindHost"
                    (ngModelChange)="onHttpBindHostChange()"
                >
                    <option value="127.0.0.1">{{ 'config.bindLoopback' | mcpT }}</option>
                    <option value="0.0.0.0">{{ 'config.bindLan' | mcpT }}</option>
                </select>
            </div>
            <div
                class="mcp-cfg-help mx-3 mb-2"
                *ngIf="httpBindHost !== httpProcess.configuredBindHost"
            >
                {{ 'config.bindEnvOverride' | mcpT: { host: httpProcess.configuredBindHost } }}
            </div>
            <div
                class="alert alert-warning small mx-3 mb-2"
                *ngIf="httpProcess.liveBindHost === '0.0.0.0'"
            >
                {{ 'config.lanWarning' | mcpT }}
            </div>
        </details>
    `,

    styles: [
        `
            .mcp-cfg-section-h h3 {
                font: inherit;
            }
            .mcp-network > summary {
                display: list-item;
                list-style-position: inside;
            }
            .mcp-network:not([open]) {
                padding-bottom: 4px;
            }
        `,
    ],
})
export class TabbyMcpConfigTabComponent implements OnDestroy {
    /** 等待用户决定或配置保存时，同一次开关操作只处理一次。 */
    autoEnterPending = false;
    private destroyed = false;

    @ViewChild('networkDetails', { static: true })
    private networkDetails!: ElementRef<HTMLDetailsElement>;
    @ViewChild('networkSelect', { static: true })
    private networkSelect!: ElementRef<HTMLSelectElement>;

    constructor(
        private config: ConfigService,
        private toast: ToastService,
        public httpProcess: HttpProcessService,
        private confirm: ConfirmService,
    ) {}

    /** 已关闭的设置页不能用先前打开的确认框授予权限。 */
    ngOnDestroy(): void {
        this.destroyed = true;
    }

    /** 客户端入口跳转时，直接展开网络分组并聚焦监听范围。 */
    showNetworkSettings(): void {
        this.networkDetails.nativeElement.open = true;
        this.networkSelect.nativeElement.focus();
    }

    get httpBindHost(): string {
        const v = this.config.store.tabbyMcp?.httpBindHost;
        return v === '0.0.0.0' ? '0.0.0.0' : '127.0.0.1';
    }

    set httpBindHost(v: string) {
        this.cfg.httpBindHost = v === '0.0.0.0' ? '0.0.0.0' : '127.0.0.1';
    }

    async onHttpBindHostChange(): Promise<void> {
        try {
            await this.config.save();
            this.toast.notice(t('clients.rebindHttp'));
            await this.httpProcess.waitForConfiguredBinding();
        } catch (error) {
            this.toast.error(error instanceof Error ? error.message : String(error));
        }
    }

    /** 旧配置缺少该字段时，设置页与工具调用都默认由用户按回车。 */
    get allowAutoEnter(): boolean {
        return this.cfg.allowAutoEnter === true;
    }
    /** 先确认再授予全局权限；撤销权限从用户关闭开关时起生效。 */
    async onAutoEnterChange(event: Event): Promise<void> {
        const input = event.target as HTMLInputElement;
        const enabled = input.checked;
        if (this.autoEnterPending || this.destroyed || enabled === this.allowAutoEnter) {
            input.checked = this.allowAutoEnter;
            return;
        }
        this.autoEnterPending = true;
        try {
            if (enabled) {
                input.checked = false;
                const confirmed = await this.confirm.ask(
                    'config.confirmAutoEnterTitle',
                    t('config.confirmAutoEnterBody'),
                    'config.confirmAutoEnterEnable',
                    true,
                );
                if (!confirmed || this.destroyed) return;
            }
            this.cfg.allowAutoEnter = enabled;
            await this.config.save();
        } catch (error) {
            this.cfg.allowAutoEnter = false;
            this.toast.error(
                t('config.autoEnterChangeFailed', {
                    error: error instanceof Error ? error.message : String(error),
                }),
            );
        } finally {
            this.autoEnterPending = false;
        }
    }

    get cfg(): TabbyMcpConfig {
        return this.config.store.tabbyMcp;
    }

    save(): void {
        void this.config.save();
    }

    saveMaxReadLines(): void {
        const raw = this.cfg.maxReadLines;
        const n = typeof raw === 'number' ? raw : parseInt(String(raw), 10);
        if (!Number.isFinite(n) || n < 1 || n > 5000) {
            const fixed = Math.min(5000, Math.max(1, Number.isFinite(n) ? Math.floor(n) : 200));
            this.cfg.maxReadLines = fixed;
            this.toast.notice(t('config.maxLinesInvalid', { n: fixed }));
        } else {
            this.cfg.maxReadLines = Math.floor(n);
        }
        void this.config.save();
    }
}
