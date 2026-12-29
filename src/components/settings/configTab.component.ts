import { ChangeDetectorRef, Component, OnDestroy } from '@angular/core';

import { ConfigService } from 'tabby-core';

import type { ModelPermission } from '../../core/model-permissions';
import { type TabbyMcpConfig } from '../../services/config';
import { ConfirmService } from '../../services/confirm.service';
import { ToastService } from '../../services/toast.service';
import { t } from '../../i18n/t';

@Component({
    selector: 'tabby-mcp-config-tab',

    template: `
        <header class="mcp-page-head">
            <h2>{{ 'config.modelCanDo' | mcpT }}</h2>
            <span class="small text-muted">{{ 'config.modelPermissionsScope' | mcpT }}</span>
        </header>

        <ng-template #permissionRow let-key>
            <div class="mcp-cfg-row">
                <div>
                    <label class="form-check-label mcp-pointer" [attr.for]="'cmcp-' + key">
                        {{ 'config.' + key | mcpT }}
                    </label>
                    <div class="mcp-cfg-help" [id]="'cmcp-' + key + '-help'">
                        {{ 'config.' + key + 'Help' | mcpT }}
                    </div>
                </div>
                <ng-container
                    *ngTemplateOutlet="permissionSwitch; context: { $implicit: key }"
                ></ng-container>
            </div>
        </ng-template>

        <ng-template #permissionSwitch let-key>
            <div class="form-check form-switch mb-0">
                <input
                    type="checkbox"
                    role="switch"
                    class="form-check-input"
                    [id]="'cmcp-' + key"
                    [attr.aria-describedby]="'cmcp-' + key + '-help'"
                    [checked]="cfg[key] === true"
                    [disabled]="savingPermissions.has(key)"
                    (change)="changePermission(key, $event)"
                />
            </div>
        </ng-template>

        <section class="mcp-cfg-section">
            <h3 class="mcp-cfg-section-h mb-0">{{ 'config.terminalOperations' | mcpT }}</h3>
            <div class="mcp-cfg-row mcp-cfg-inline-row">
                <div class="mcp-cfg-description">
                    <label class="form-check-label mcp-pointer" for="cmcp-read">{{
                        'config.allowRead' | mcpT
                    }}</label>
                    <div class="mcp-cfg-help" id="cmcp-read-help">
                        {{ 'config.allowReadHelp' | mcpT }}
                    </div>
                </div>
                <div class="mcp-cfg-controls">
                    <div class="mcp-inline-option" *ngIf="cfg.allowReadTerminal === true">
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
                            (change)="saveMaxReadLines()"
                        />
                        <span aria-hidden="true">{{ 'config.maxLinesUnit' | mcpT }}</span>
                        <span class="visually-hidden" id="cmcp-max-lines-help">{{
                            'config.maxLinesHelp' | mcpT
                        }}</span>
                    </div>
                    <div class="form-check form-switch mb-0">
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

            <div class="mcp-cfg-row mcp-write-row">
                <div class="mcp-cfg-description">
                    <label class="form-check-label mcp-pointer" for="cmcp-allowWriteTerminal">
                        {{ 'config.allowWriteTerminal' | mcpT }}
                    </label>
                    <div class="mcp-cfg-help" id="cmcp-allowWriteTerminal-help" aria-live="polite">
                        {{ writeHelp | mcpT }}
                    </div>
                </div>
                <div
                    *ngIf="writeEnabled"
                    class="mcp-enter-modes"
                    role="group"
                    [attr.aria-label]="'config.enterMode' | mcpT"
                >
                    <button
                        type="button"
                        id="cmcp-wait"
                        [attr.aria-pressed]="!allowAutoEnter"
                        [disabled]="autoEnterPending"
                        [title]="'config.allowWaitHelp' | mcpT"
                        (click)="selectEnterMode(false)"
                    >
                        <svg viewBox="0 0 24 24" aria-hidden="true">
                            <path d="M20 5v8a2 2 0 0 1-2 2H4m5-5-5 5 5 5" />
                        </svg>
                        {{ 'config.allowWait' | mcpT }}
                    </button>
                    <button
                        type="button"
                        id="cmcp-auto-enter"
                        class="mcp-enter-auto"
                        [attr.aria-pressed]="allowAutoEnter"
                        [disabled]="autoEnterPending"
                        [title]="'config.allowAutoEnter' | mcpT"
                        (click)="selectEnterMode(true)"
                    >
                        <svg viewBox="0 0 24 24" aria-hidden="true">
                            <path d="M13.5 2 4 14h7l-.5 8L20 10h-7z" />
                        </svg>
                        {{ 'config.autoEnterShort' | mcpT }}
                    </button>
                </div>
                <ng-container
                    *ngTemplateOutlet="
                        permissionSwitch;
                        context: { $implicit: 'allowWriteTerminal' }
                    "
                ></ng-container>
            </div>
            <ng-container
                *ngTemplateOutlet="permissionRow; context: { $implicit: 'allowSendKeys' }"
            ></ng-container>
        </section>

        <section class="mcp-cfg-section">
            <h3 class="mcp-cfg-section-h mb-0">{{ 'config.connections' | mcpT }}</h3>
            <ng-container
                *ngTemplateOutlet="permissionRow; context: { $implicit: 'allowListProfiles' }"
            ></ng-container>
            <ng-container
                *ngTemplateOutlet="permissionRow; context: { $implicit: 'allowConnectTab' }"
            ></ng-container>
            <ng-container
                *ngTemplateOutlet="permissionRow; context: { $implicit: 'allowCloseTab' }"
            ></ng-container>
        </section>

        <section class="mcp-cfg-section">
            <div class="mcp-cfg-section-h">
                <h3 class="mb-0">{{ 'config.fileTransfer' | mcpT }}</h3>
                <span class="small text-muted ms-auto">{{
                    'config.fileTransferScope' | mcpT
                }}</span>
            </div>
            <ng-container
                *ngTemplateOutlet="permissionRow; context: { $implicit: 'allowListFiles' }"
            ></ng-container>
            <div class="mcp-cfg-row mcp-cfg-inline-row">
                <div class="mcp-cfg-description">
                    <div>{{ 'config.sftpTransfer' | mcpT }}</div>
                    <div class="mcp-cfg-help" id="cmcp-transfer-help">
                        {{ 'config.sftpTransferHelp' | mcpT }}
                    </div>
                </div>
                <div class="mcp-cfg-controls">
                    <label
                        class="mcp-inline-option mcp-pointer"
                        for="cmcp-upload"
                        [title]="'config.allowUploadHelp' | mcpT"
                    >
                        {{ 'config.allowUpload' | mcpT }}
                        <span class="form-check form-switch mb-0">
                            <input
                                type="checkbox"
                                role="switch"
                                class="form-check-input"
                                id="cmcp-upload"
                                aria-describedby="cmcp-transfer-help"
                                [(ngModel)]="cfg.allowUploadFile"
                                (ngModelChange)="save()"
                            />
                        </span>
                    </label>
                    <label
                        class="mcp-inline-option mcp-pointer"
                        for="cmcp-download"
                        [title]="'config.allowDownloadHelp' | mcpT"
                    >
                        {{ 'config.allowDownload' | mcpT }}
                        <span class="form-check form-switch mb-0">
                            <input
                                type="checkbox"
                                role="switch"
                                class="form-check-input"
                                id="cmcp-download"
                                aria-describedby="cmcp-transfer-help"
                                [(ngModel)]="cfg.allowDownloadFile"
                                (ngModelChange)="save()"
                            />
                        </span>
                    </label>
                </div>
            </div>
        </section>

        <section class="mcp-cfg-section">
            <h3 class="mcp-cfg-section-h mb-0">{{ 'config.sharedSkills' | mcpT }}</h3>
            <ng-container
                *ngTemplateOutlet="permissionRow; context: { $implicit: 'allowReadSkills' }"
            ></ng-container>
            <ng-container
                *ngTemplateOutlet="permissionRow; context: { $implicit: 'allowSaveSkill' }"
            ></ng-container>
        </section>
    `,

    styles: [
        `
            .mcp-cfg-section-h h3 {
                font: inherit;
            }
            .mcp-cfg-section {
                container-type: inline-size;
            }
            .mcp-cfg-row.mcp-write-row {
                grid-template-columns: minmax(0, 1fr) auto auto;
                column-gap: 16px;
            }
            .mcp-write-row > .form-switch {
                grid-column: 3;
                grid-row: 1;
            }
            .mcp-enter-modes {
                display: flex;
                gap: 2px;
                background: var(--bs-body-bg);
                border: 1px solid var(--bs-border-color, rgba(127, 127, 127, 0.22));
                border-radius: 9px;
                padding: 3px;
            }
            .mcp-enter-modes button {
                display: inline-flex;
                flex: 1 0 auto;
                align-items: center;
                justify-content: center;
                gap: 6px;
                font-size: 13px;
                line-height: 1.5;
                color: inherit;
                background: transparent;
                border: 1px solid transparent;
                border-radius: 6px;
                padding: 5px 10px;
                transition:
                    background-color 150ms ease,
                    color 150ms ease;
            }
            .mcp-enter-modes svg {
                width: 15px;
                height: 15px;
                stroke: currentColor;
                stroke-width: 1.8;
                stroke-linejoin: round;
                stroke-linecap: round;
                fill: none;
            }
            .mcp-enter-modes button:hover:not(:disabled) {
                background: rgba(127, 127, 127, 0.12);
            }
            .mcp-enter-modes button[aria-pressed='true'] {
                --mode-color: var(--bs-primary);
                color: color-mix(in srgb, var(--mode-color) 75%, var(--bs-body-color));
                background: color-mix(in srgb, var(--mode-color) 16%, var(--bs-body-bg));
                border-color: color-mix(in srgb, var(--mode-color) 50%, transparent);
                font-weight: 600;
            }
            .mcp-enter-modes .mcp-enter-auto[aria-pressed='true'] {
                --mode-color: var(--bs-warning);
            }
            @container (max-width: 550px) {
                .mcp-enter-modes {
                    grid-column: 1 / -1;
                    grid-row: 2;
                }
                .mcp-enter-modes button {
                    flex: 1 1 0;
                    padding-inline: 3px;
                }
            }
            .mcp-inline-option {
                display: inline-flex;
                align-items: center;
                gap: 7px;
                margin: 0;
                white-space: nowrap;
            }
            .mcp-inline-option .form-check-input {
                margin-top: 0;
            }
            .mcp-inline-option .form-switch {
                min-height: 0;
            }
        `,
    ],
})
export class TabbyMcpConfigTabComponent implements OnDestroy {
    /** 等待用户决定或配置保存时，同一次开关操作只处理一次。 */
    autoEnterPending = false;
    private destroyed = false;
    /** 写入开关每次变更都让此前弹窗的授权失效。 */
    private writeRevision = 0;
    /** 保存期间只禁用当前开关，不改动原有权限。 */
    readonly savingPermissions = new Set<ModelPermission>();

    /** 授权必须显式开启。保存失败时保持关闭，同步还原界面状态。 */
    async changePermission(key: ModelPermission, event: Event): Promise<void> {
        const input = event.target as HTMLInputElement;
        if (this.destroyed || this.savingPermissions.has(key)) return;
        this.savingPermissions.add(key);
        if (key === 'allowWriteTerminal') this.writeRevision++;
        try {
            this.cfg[key] = input.checked;
            await this.config.save();
        } catch (error) {
            input.checked = false;
            this.cfg[key] = false;
            this.toast.error(
                t('config.permissionChangeFailed', {
                    error: error instanceof Error ? error.message : String(error),
                }),
            );
        } finally {
            this.savingPermissions.delete(key);
            // 宿主保存可能在 Angular 区域外完成，立即刷新子项和禁用状态。
            if (!this.destroyed) this.changes.detectChanges();
        }
    }

    constructor(
        private config: ConfigService,
        private toast: ToastService,
        private confirm: ConfirmService,
        private changes: ChangeDetectorRef,
    ) {}

    /** 已关闭的设置页不能用先前打开的确认框授予权限。 */
    ngOnDestroy(): void {
        this.destroyed = true;
    }

    /** 仅在写入权限保存成功后显示子选项，隐藏时保留用户的回车偏好。 */
    get writeEnabled(): boolean {
        return (
            this.cfg.allowWriteTerminal === true &&
            !this.savingPermissions.has('allowWriteTerminal')
        );
    }

    /** 旧配置缺少该字段时，设置页与工具调用都默认由用户按回车。 */
    get allowAutoEnter(): boolean {
        return this.writeEnabled && this.cfg.allowAutoEnter === true;
    }
    /** 说明始终对应当前可执行的操作，关闭写入时提示将恢复的自动授权。 */
    get writeHelp(): string {
        if (!this.writeEnabled) {
            return this.cfg.allowAutoEnter === true
                ? 'config.restoreAutoEnter'
                : 'config.allowWriteTerminalHelp';
        }
        return this.allowAutoEnter ? 'config.allowAutoEnterHelp' : 'config.waitModeHelp';
    }

    /** 只保存自动提交授权，等待模式与之互斥。用户确认前保持原选择。 */
    async selectEnterMode(enabled: boolean): Promise<void> {
        if (
            !this.writeEnabled ||
            this.autoEnterPending ||
            this.destroyed ||
            enabled === this.allowAutoEnter
        )
            return;
        const revision = this.writeRevision;
        this.autoEnterPending = true;
        try {
            if (enabled) {
                const confirmed = await this.confirm.ask(
                    'config.confirmAutoEnterTitle',
                    t('config.confirmAutoEnterBody'),
                    'config.confirmAutoEnterEnable',
                    'warning',
                );
                if (
                    !confirmed ||
                    this.destroyed ||
                    !this.writeEnabled ||
                    revision !== this.writeRevision
                )
                    return;
            }
            this.cfg.allowAutoEnter = enabled;
            await this.config.save();
            if (!this.destroyed && revision === this.writeRevision) {
                this.toast.success(enabled ? 'config.autoModeSaved' : 'config.waitModeSaved');
            }
        } catch (error) {
            this.cfg.allowAutoEnter = false;
            this.toast.error(
                t('config.autoEnterChangeFailed', {
                    error: error instanceof Error ? error.message : String(error),
                }),
            );
        } finally {
            this.autoEnterPending = false;
            if (!this.destroyed) this.changes.detectChanges();
        }
    }

    get cfg(): TabbyMcpConfig {
        return this.config.store.tabbyMcp;
    }

    save(): void {
        void this.config.save();
    }

    /** 读取关闭时忽略已经移除的行数输入框发出的变更。 */
    saveMaxReadLines(): void {
        if (this.cfg.allowReadTerminal !== true) return;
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
