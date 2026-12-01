import {
    Component,
    EventEmitter,
    NgZone,
    OnDestroy,
    Output,
    ViewEncapsulation,
} from '@angular/core';
import { Subscription } from 'rxjs';

import { ActionResult, ClientStatus, clientStatusTone } from '../../clients/client-config';

import { ClaudeDesktopService, MCP_SERVER_KEY } from '../../clients/claude-desktop.service';

import { CodexService, CODEX_SERVER_KEY } from '../../clients/codex.service';
import { CursorService, CURSOR_SERVER_KEY } from '../../clients/cursor.service';

import { ConfirmService } from '../../services/confirm.service';
import { ConfigService } from 'tabby-core';
import { buildRemotePrompt, normalizeMcpHttpUrl } from '../../core/remote-prompt';
import { maskToken } from '../../core/token-mask';
import { readTokenMeta } from '../../core/token-meta';
import { TokenRotationService, RotateResult } from '../../services/token-rotation.service';
import { McpServerService } from '../../services/mcp-server.service';
import { McpControlService } from '../../services/mcp-control.service';
import { HttpProcessService } from '../../services/http-process.service';
import { AuditService } from '../../services/audit.service';

import { getLocalMcpUrl, readBearerToken, readHttpPort } from '../../core/http-endpoint';

import { ToastService } from '../../services/toast.service';
import { t } from '../../i18n/t';
import { MCP_UI_STYLES } from '../shared-ui-styles';
import flatMap from 'lodash/flatMap';
import sortBy from 'lodash/sortBy';
import uniqBy from 'lodash/uniqBy';

type ClientPill = 'claude' | 'codex' | 'cursor' | 'other';

/** 客户端导航的选项，状态文字同时提供给悬停提示和屏幕阅读器。 */
interface ClientOption {
    id: ClientPill;
    nameKey: string;
    tone: ReturnType<typeof clientStatusTone> | 'ready' | 'unavailable';
    label: string;
}

@Component({
    selector: 'tabby-mcp-clients-tab',
    encapsulation: ViewEncapsulation.None,
    styles: [
        MCP_UI_STYLES,
        `
            .mcp-address-source {
                display: flex;
                align-items: center;
                gap: 12px;
                margin-bottom: 12px;
            }
            .mcp-address-source label {
                flex: 0 0 56px;
                white-space: nowrap;
            }
            .mcp-addr-select {
                flex: 1;
                min-width: 0;
                max-width: 440px;
            }
            .mcp-address-editor {
                display: flex;
                align-items: center;
                gap: 8px;
                min-width: 0;
            }
            .mcp-address-editor .form-control {
                min-width: 0;
                font-family: 'Source Code Pro', ui-monospace, monospace;
                font-size: 12.5px;
            }
            .mcp-address-editor .btn {
                flex-shrink: 0;
            }
            .mcp-client-pills {
                display: flex;
                flex-wrap: wrap;
                gap: 4px;
            }
            .mcp-client-pills .nav-item,
            .mcp-client-pills .nav-link {
                max-width: 100%;
            }
            .mcp-client-pills .nav-link {
                display: inline-flex;
                align-items: center;
                gap: 7px;
                border: 1px solid transparent;
                border-radius: 5px;
                color: color-mix(in srgb, var(--bs-body-color) 76%, transparent);
                background: transparent;
                white-space: nowrap;
                padding: 5px 11px;
                font-size: 13px;
            }
            .mcp-client-pills .nav-link:hover {
                color: var(--bs-body-color);
                background: color-mix(in srgb, var(--bs-body-color) 6%, transparent);
            }
            .mcp-client-pills .nav-link.active {
                color: var(--bs-body-color);
                border-color: color-mix(in srgb, var(--bs-primary) 32%, transparent);
                background: color-mix(in srgb, var(--bs-primary) 10%, transparent);
            }
            .mcp-client-pills .nav-link small {
                white-space: normal;
                text-align: start;
            }
            .mcp-client-signal {
                flex: none;
                width: 8px;
                height: 8px;
                box-sizing: border-box;
                border: 1px solid currentColor;
                border-radius: 50%;
                color: color-mix(in srgb, var(--bs-body-color) 62%, transparent);
            }
            .mcp-client-signal.on {
                color: color-mix(in srgb, #65a889 78%, var(--bs-body-color));
                background: currentColor;
            }
            .mcp-client-signal.ready,
            .mcp-client-signal.unavailable {
                border-radius: 1px;
                transform: rotate(45deg);
            }
            .mcp-client-signal.ready {
                color: color-mix(in srgb, #69a9e7 78%, var(--bs-body-color));
            }
            .mcp-client-signal.unavailable {
                border-style: dashed;
            }
            .mcp-client-signal.warn {
                border: 0;
                border-radius: 0;
                background: var(--bs-warning);
                clip-path: polygon(50% 0, 100% 100%, 0 100%);
            }
            .mcp-client-signal.err {
                border: 0;
                border-radius: 1px;
                background: var(--bs-danger);
            }
            .mcp-client-legend {
                display: flex;
                flex-wrap: wrap;
                gap: 4px 17px;
                margin: 10px 0 16px;
                padding-top: 9px;
                border-top: 1px solid color-mix(in srgb, var(--bs-body-color) 14%, transparent);
                color: color-mix(in srgb, var(--bs-body-color) 72%, transparent);
                font-size: 12px;
            }
            .mcp-client-legend > span {
                display: inline-flex;
                align-items: center;
                gap: 7px;
            }
            .btn.btn-primary:disabled,
            .btn.btn-outline-secondary:disabled {
                opacity: 0.45;
                cursor: not-allowed;
                box-shadow: none;
            }
        `,
    ],

    template: `
        <ul class="nav nav-pills mcp-client-pills">
            <li class="nav-item" *ngFor="let client of clientOptions; trackBy: trackClient">
                <button
                    type="button"
                    class="nav-link"
                    [class.active]="clientPill === client.id"
                    [attr.aria-pressed]="clientPill === client.id"
                    [attr.aria-label]="(client.nameKey | mcpT) + ' · ' + client.label"
                    [title]="client.label"
                    (click)="clientPill = client.id"
                >
                    <span
                        class="mcp-client-signal"
                        [ngClass]="client.tone"
                        aria-hidden="true"
                    ></span>
                    {{ client.nameKey | mcpT }}
                    <small *ngIf="client.tone === 'warn' || client.tone === 'err'">{{
                        client.label
                    }}</small>
                </button>
            </li>
        </ul>
        <div class="mcp-client-legend">
            <span>
                <i class="mcp-client-signal on" aria-hidden="true"></i>
                {{ 'clients.connected' | mcpT }}
            </span>
            <span>
                <i class="mcp-client-signal off" aria-hidden="true"></i>
                {{ 'clients.notConnected' | mcpT }}
            </span>
            <span>
                <i
                    class="mcp-client-signal"
                    [ngClass]="otherAvailable ? 'ready' : 'unavailable'"
                    aria-hidden="true"
                ></i>
                {{ otherStatusLabel }}
            </span>
        </div>

        <mcp-client-card
            *ngIf="clientPill === 'claude'"
            brand="claude"
            nameKey="clients.claudeName"
            subtitleKey="clients.claudeSub"
            title="clients.claudeTitle"
            [status]="claude"
            [label]="claudeLabel"
            [recorded]="claude.recordedShimPath || ''"
            [expected]="shimPath"
            parsePrefix="card.parsePrefix"
            [conflictText]="claudeConflict"
            [busy]="busyClaude"
            (install)="installClaude()"
            (remove)="uninstallClaude()"
            (refresh)="refreshClaude(true)"
        >
        </mcp-client-card>

        <mcp-client-card
            *ngIf="clientPill === 'codex'"
            brand="codex"
            nameKey="clients.codexName"
            subtitleKey="clients.codexSub"
            title="clients.codexTitle"
            [status]="codexStatus"
            [label]="codexLabel"
            [recorded]="codexStatus.recordedEndpoint || codexStatus.recordedShimPath || ''"
            [expected]="httpMcpUrl"
            [conflictText]="codexConflict"
            [busy]="busyCodex"
            (install)="installCodex()"
            (remove)="uninstallCodex()"
            (refresh)="refreshCodex(true)"
        >
        </mcp-client-card>

        <mcp-client-card
            *ngIf="clientPill === 'cursor'"
            brand="cursor"
            nameKey="clients.cursorName"
            subtitleKey="clients.cursorSub"
            title="clients.cursorTitle"
            [status]="cursorStatus"
            [label]="cursorLabel"
            [recorded]="cursorStatus.recordedEndpoint || cursorStatus.recordedShimPath || ''"
            [expected]="httpMcpUrl"
            [conflictText]="cursorConflict"
            [busy]="busyCursor"
            (install)="installCursor()"
            (remove)="uninstallCursor()"
            (refresh)="refreshCursor(true)"
        >
        </mcp-client-card>

        <div class="mcp-client-card mb-0" *ngIf="clientPill === 'other'">
            <div class="mcp-client-head">
                <div class="mcp-avatar other" aria-hidden="true"><span>MCP</span></div>
                <div class="flex-grow-1 min-w-0">
                    <h5 class="mcp-client-name">{{ 'clients.otherName' | mcpT }}</h5>
                    <p class="mcp-client-sub">{{ 'clients.otherSub' | mcpT }}</p>
                </div>
                <span class="mcp-status-pill" [ngClass]="otherAvailable ? 'on' : 'off'">{{
                    otherStatusLabel
                }}</span>
            </div>

            <div class="alert alert-warning small" *ngIf="remoteHttpWarning">
                {{ remoteHttpWarning }}
            </div>
            <div
                class="alert alert-info small"
                *ngIf="!remoteHttpWarning && addressKind === 'public'"
            >
                {{ 'clients.publicWarning' | mcpT }}
            </div>

            <div class="mcp-address-source">
                <label class="form-label small mb-0" for="mcp-prompt-address">{{
                    'clients.promptAddress' | mcpT
                }}</label>
                <select
                    id="mcp-prompt-address"
                    class="form-select form-select-sm mcp-addr-select"
                    [(ngModel)]="addressKind"
                >
                    <option value="loopback">
                        {{ 'clients.addrLoopback' | mcpT: { url: loopbackUrl } }}
                    </option>
                    <option *ngFor="let lan of lanOptions" [value]="'lan:' + lan.url">
                        {{ 'clients.addrLan' | mcpT: { url: lan.url } }}
                    </option>
                    <option value="public">{{ 'clients.addrPublic' | mcpT }}</option>
                </select>
            </div>

            <div class="mcp-kv">
                <div class="k">{{ 'clients.kvAddress' | mcpT }}</div>
                <div class="v mono" *ngIf="addressKind !== 'public'" [title]="selectedMcpUrl || ''">
                    {{ selectedMcpUrl || ('clients.noAddress' | mcpT) }}
                </div>
                <div class="mcp-address-editor" *ngIf="addressKind === 'public'">
                    <input
                        id="mcp-public-url"
                        class="form-control form-control-sm"
                        [attr.aria-label]="'clients.publicUrlLabel' | mcpT"
                        placeholder="https://your-tunnel.example/mcp"
                        [(ngModel)]="publicUrlDraft"
                        (keydown.enter)="savePublicUrl()"
                    />
                    <button
                        class="btn btn-outline-secondary btn-sm"
                        type="button"
                        (click)="savePublicUrl()"
                    >
                        {{ 'common.save' | mcpT }}
                    </button>
                </div>
                <button
                    type="button"
                    class="ico"
                    [disabled]="!selectedMcpUrl"
                    [title]="'clients.copyAddress' | mcpT"
                    (click)="copySelectedAddress()"
                >
                    <i class="fas fa-copy" aria-hidden="true"></i>
                </button>
            </div>
            <div class="mcp-kv mcp-kv-tail">
                <div class="k">{{ 'clients.kvAuth' | mcpT }}</div>
                <div class="v mono" [title]="authPreview">{{ authPreview }}</div>
                <button
                    type="button"
                    class="ico"
                    [disabled]="!hasToken"
                    [title]="'clients.copyAuthToken' | mcpT"
                    (click)="copyToken()"
                >
                    <i class="fas fa-copy" aria-hidden="true"></i>
                </button>
            </div>

            <p class="small mcp-dim mb-3">{{ 'clients.bindPromptNote' | mcpT }}</p>

            <div class="mcp-client-actions">
                <button
                    class="btn btn-primary btn-sm"
                    type="button"
                    (click)="copyRemoteInfo()"
                    [disabled]="copyRemoteDisabled"
                >
                    {{ 'clients.copyPrompt' | mcpT }}
                </button>
                <button
                    class="btn btn-outline-secondary btn-sm"
                    type="button"
                    (click)="promptPreviewOpen = !promptPreviewOpen"
                >
                    {{ 'clients.previewPrompt' | mcpT }}
                </button>
            </div>

            <pre class="mcp-pre mcp-prompt-preview small mt-2 mb-0" *ngIf="promptPreviewOpen">{{
                remotePreview
            }}</pre>
        </div>

        <div class="mcp-token-band mt-3">
            <div class="flex-grow-1 min-w-0">
                <div class="lab">{{ 'clients.credentials' | mcpT }}</div>
                <p class="small mcp-dim mb-2">{{ 'clients.tokenHelp' | mcpT }}</p>
                <code class="px-2 py-1 rounded border mcp-code-chip">{{ tokenPreview }}</code>
            </div>
            <div class="mcp-client-actions">
                <button
                    class="btn btn-ghost btn-sm"
                    type="button"
                    (click)="tokenRevealed = !tokenRevealed"
                >
                    {{ tokenRevealed ? ('common.hide' | mcpT) : ('common.show' | mcpT) }}
                </button>
                <button
                    class="btn btn-primary btn-sm"
                    type="button"
                    (click)="copyToken()"
                    [disabled]="!hasToken"
                >
                    {{ 'common.copy' | mcpT }}
                </button>
                <button
                    class="btn btn-outline-danger btn-sm"
                    type="button"
                    (click)="rotateToken()"
                    [disabled]="rotating || !hasToken"
                >
                    {{ rotating ? ('clients.resetting' | mcpT) : ('clients.resetToken' | mcpT) }}
                </button>
            </div>
        </div>
        <div class="small mcp-dim mt-2" *ngIf="lastRotatedLabel">
            {{ 'clients.lastReset' | mcpT: { when: lastRotatedLabel } }}
        </div>
        <div class="alert alert-info small mt-2 mb-0" *ngIf="rotateResult">
            <div class="mcp-reset-summary">
                <strong>{{ 'clients.resetResult' | mcpT }}</strong
                >{{ 'clients.fingerprint' | mcpT: { fp: rotateResult.fingerprint } }}
            </div>
            <details class="mcp-reset-details">
                <summary class="mcp-details-summary" tabindex="0">
                    {{ 'clients.resetDetails' | mcpT }}
                </summary>
                <div class="mt-1">
                    <div>
                        {{
                            'clients.codexStatus'
                                | mcpT
                                    : {
                                          status: rotateResult.codex.status,
                                          message: rotateResult.codex.message,
                                      }
                        }}
                    </div>
                    <div>
                        {{
                            'clients.cursorStatus'
                                | mcpT
                                    : {
                                          status: rotateResult.cursor.status,
                                          message: rotateResult.cursor.message,
                                      }
                        }}
                    </div>
                    <div>
                        {{
                            'clients.claudeStatus'
                                | mcpT
                                    : {
                                          status: rotateResult.claude.status,
                                          message: rotateResult.claude.message,
                                      }
                        }}
                    </div>
                    <div>
                        {{
                            'clients.remoteStatus'
                                | mcpT
                                    : {
                                          status: rotateResult.remote.status,
                                          message: rotateResult.remote.message,
                                      }
                        }}
                    </div>
                </div>
            </details>
        </div>
    `,
})
export class TabbyMcpClientsTabComponent implements OnDestroy {
    @Output() changed = new EventEmitter<void>();
    @Output() openConfig = new EventEmitter<void>();

    clientPill: ClientPill = 'claude';

    claude: ClientStatus;

    codexStatus: ClientStatus;

    cursorStatus: ClientStatus;

    readonly serverKey = MCP_SERVER_KEY;

    readonly codexKey = CODEX_SERVER_KEY;

    readonly cursorKey = CURSOR_SERVER_KEY;

    tokenRevealed = false;
    rotating = false;
    rotateResult: RotateResult | null = null;
    addressKind: string = 'loopback';
    publicUrlDraft = '';
    lanOptions: Array<{ ip: string; url: string }> = [];
    promptPreviewOpen = false;

    busyClaude = false;
    busyCodex = false;
    busyCursor = false;

    private subs = new Subscription();

    constructor(
        private claudeDesktop: ClaudeDesktopService,
        private codex: CodexService,
        private cursorClient: CursorService,
        private toast: ToastService,
        private confirm: ConfirmService,
        private config: ConfigService,
        private rotation: TokenRotationService,
        private mcp: McpServerService,
        private control: McpControlService,
        private httpProcess: HttpProcessService,
        private audit: AuditService,
        private zone: NgZone,
    ) {
        this.claude = this.claudeDesktop.status();
        this.codexStatus = this.codex.status();
        this.cursorStatus = this.cursorClient.status();
        this.lanOptions = this.listLanUrls();
        this.publicUrlDraft = (this.config.store.tabbyMcp?.publicMcpUrl || '').trim();

        this.subs.add(
            this.httpProcess.changed$.subscribe(() => {
                this.zone.run(() => {});
            }),
        );
        this.subs.add(
            this.control.paused$.subscribe(() => {
                this.zone.run(() => {});
            }),
        );
    }

    ngOnDestroy(): void {
        this.subs.unsubscribe();
    }

    get shimPath(): string {
        return this.claudeDesktop.shimPath;
    }

    get claudeLabel(): string {
        return this.labelOf(this.claude, {
            parseError: t('clients.parseError'),

            conflict: t('clients.nameTaken', { name: MCP_SERVER_KEY }),
        });
    }

    get codexLabel(): string {
        return this.labelOf(this.codexStatus, {
            parseError: t('clients.unhandled'),

            conflict: t('clients.sectionTaken', { name: CODEX_SERVER_KEY }),
        });
    }

    get cursorLabel(): string {
        return this.labelOf(this.cursorStatus, {
            parseError: t('clients.parseError'),
            conflict: t('clients.nameTaken', { name: CURSOR_SERVER_KEY }),
        });
    }

    /** 本机客户端按配置判断是否接入，“其他”单独反映 HTTP 入口是否可用。 */
    get clientOptions(): ClientOption[] {
        return [
            this.localClientOption('claude', 'clients.claudeName', this.claude),
            this.localClientOption('codex', 'clients.codexName', this.codexStatus),
            this.localClientOption('cursor', 'clients.cursorName', this.cursorStatus),
            {
                id: 'other',
                nameKey: 'clients.otherPill',
                tone: this.otherAvailable ? 'ready' : 'unavailable',
                label: this.otherStatusLabel,
            },
        ];
    }

    /** 更新指示灯时复用原按钮，保留键盘焦点。 */
    trackClient(_index: number, client: ClientOption): ClientPill {
        return client.id;
    }

    get claudeConflict(): string {
        return t('clients.conflictEntry', {
            name: MCP_SERVER_KEY,
        });
    }

    get codexConflict(): string {
        return t('clients.conflictSection', {
            name: CODEX_SERVER_KEY,
        });
    }

    get cursorConflict(): string {
        return t('clients.conflictMcp', {
            name: CURSOR_SERVER_KEY,
        });
    }

    refreshClaude(notify = false): void {
        this.claude = this.claudeDesktop.status();

        this.changed.emit();

        if (notify) {
            this.toast.notice(`${t('clients.claudeName')}:${this.claudeLabel}`);
        }
    }

    /** 从最新状态判断是否覆盖，并在用户确认后传递覆盖许可。 */
    async installClaude(): Promise<void> {
        if (this.busyClaude) return;
        this.refreshClaude();
        const rewriting = !!this.claude.entryExists;

        const ok = await this.confirm.ask(
            rewriting ? t('clients.claude.rewriteTitle') : t('clients.claudeTitle'),

            t('clients.claude.installBody', {
                path: this.claude.configPath,
                verb: rewriting ? t('common.overwrite') : t('common.add'),
                name: MCP_SERVER_KEY,
                shim: this.shimPath,
            }) +
                (rewriting ? '\n\n' + t('clients.overwriteWarning', { name: MCP_SERVER_KEY }) : ''),

            rewriting ? t('common.overwrite') : t('common.connect'),
            rewriting,
        );

        if (!ok) {
            this.toast.notice(t('clients.cancelled'));

            return;
        }

        this.busyClaude = true;
        try {
            const r = this.claudeDesktop.install(rewriting);
            this.refreshClaude();
            this.report(r, t('clients.claude.connected'), t('clients.claude.failed'));
        } finally {
            this.busyClaude = false;
        }
    }

    async uninstallClaude(): Promise<void> {
        if (this.busyClaude) return;
        const ok = await this.confirm.ask(
            t('clients.claude.removeTitle'),

            t('clients.claude.removeBody', { path: this.claude.configPath, name: MCP_SERVER_KEY }),

            t('common.remove'),

            true,
        );

        if (!ok) {
            this.toast.notice(t('clients.cancelled'));

            return;
        }

        this.busyClaude = true;
        try {
            const r = this.claudeDesktop.uninstall();
            this.refreshClaude();
            this.report(r, t('clients.claude.removed'), t('clients.removeFailed'));
        } finally {
            this.busyClaude = false;
        }
    }

    refreshCodex(notify = false): void {
        this.codexStatus = this.codex.status();

        this.changed.emit();

        if (notify) {
            this.toast.notice(`Codex:${this.codexLabel}`);
        }
    }

    /** 确认覆盖同名配置后写入，归属冲突不再阻止用户主动替换。 */
    async installCodex(): Promise<void> {
        if (this.busyCodex) return;
        this.refreshCodex();
        const rewriting = !!this.codexStatus.entryExists;

        const ok = await this.confirm.ask(
            rewriting ? t('clients.codex.rewriteTitle') : t('clients.codexTitle'),

            t('clients.codex.installBody', {
                path: this.codexStatus.configPath,
                verb: rewriting ? t('common.overwrite') : t('common.add'),
                name: CODEX_SERVER_KEY,
                url: this.httpMcpUrl,
            }) +
                (rewriting
                    ? '\n\n' + t('clients.overwriteWarning', { name: CODEX_SERVER_KEY })
                    : ''),

            rewriting ? t('common.overwrite') : t('common.connect'),
            rewriting,
        );

        if (!ok) {
            this.toast.notice(t('clients.cancelled'));

            return;
        }

        this.busyCodex = true;
        try {
            const r = this.codex.install(rewriting);
            this.refreshCodex();
            this.report(r, t('clients.codex.connected'), t('clients.codex.failed'));
        } finally {
            this.busyCodex = false;
        }
    }

    async uninstallCodex(): Promise<void> {
        if (this.busyCodex) return;
        const orphanOnly = !!this.codexStatus.orphans && !this.codexStatus.installed;
        const ok = await this.confirm.ask(
            t('clients.codex.removeTitle'),

            t(orphanOnly ? 'clients.codex.removeOrphanBody' : 'clients.codex.removeBody', {
                path: this.codexStatus.configPath,
                name: CODEX_SERVER_KEY,
            }),

            t('common.remove'),

            true,
        );

        if (!ok) {
            this.toast.notice(t('clients.cancelled'));

            return;
        }

        this.busyCodex = true;
        try {
            const r = this.codex.uninstall();
            this.refreshCodex();
            this.report(r, t('clients.codex.removed'), t('clients.removeFailed'));
        } finally {
            this.busyCodex = false;
        }
    }

    refreshCursor(notify = false): void {
        this.cursorStatus = this.cursorClient.status();
        this.changed.emit();
        if (notify) {
            this.toast.notice(`Cursor:${this.cursorLabel}`);
        }
    }

    /** 显式提示同名条目将被覆盖，取消时不调用配置写入。 */
    async installCursor(): Promise<void> {
        if (this.busyCursor) return;
        this.refreshCursor();
        const rewriting = !!this.cursorStatus.entryExists;
        const ok = await this.confirm.ask(
            rewriting ? t('clients.cursor.rewriteTitle') : t('clients.cursorTitle'),
            t('clients.cursor.installBody', {
                path: this.cursorStatus.configPath,
                verb: rewriting ? t('common.overwrite') : t('common.add'),
                name: CURSOR_SERVER_KEY,
                url: this.httpMcpUrl,
            }) +
                (rewriting
                    ? '\n\n' + t('clients.overwriteWarning', { name: CURSOR_SERVER_KEY })
                    : ''),
            rewriting ? t('common.overwrite') : t('common.connect'),
            rewriting,
        );
        if (!ok) {
            this.toast.notice(t('clients.cancelled'));
            return;
        }
        this.busyCursor = true;
        try {
            const r = this.cursorClient.install(rewriting);
            this.refreshCursor();
            this.report(r, t('clients.cursor.connected'), t('clients.cursor.failed'));
        } finally {
            this.busyCursor = false;
        }
    }

    async uninstallCursor(): Promise<void> {
        if (this.busyCursor) return;
        const ok = await this.confirm.ask(
            t('clients.cursor.removeTitle'),
            t('clients.cursor.removeBody', {
                path: this.cursorStatus.configPath,
                name: CURSOR_SERVER_KEY,
            }),
            t('common.remove'),
            true,
        );
        if (!ok) {
            this.toast.notice(t('clients.cancelled'));
            return;
        }
        this.busyCursor = true;
        try {
            const r = this.cursorClient.uninstall();
            this.refreshCursor();
            this.report(r, t('clients.cursor.removed'), t('clients.removeFailed'));
        } finally {
            this.busyCursor = false;
        }
    }

    get hasToken(): boolean {
        return !!(this.mcp.getTokenPlain() || readBearerToken());
    }

    get tokenPlain(): string {
        return this.mcp.getTokenPlain() || readBearerToken() || '';
    }

    get tokenPreview(): string {
        const token = this.tokenPlain;
        if (!token) return t('clients.noTokenYet');
        return this.tokenRevealed ? token : maskToken(token);
    }

    get lastRotatedLabel(): string {
        const m = readTokenMeta();
        if (!m.lastRotatedAt) return '';
        try {
            return new Date(m.lastRotatedAt).toLocaleString();
        } catch {
            return String(m.lastRotatedAt);
        }
    }

    get loopbackUrl(): string {
        return getLocalMcpUrl(readHttpPort());
    }

    get httpMcpUrl(): string {
        return this.loopbackUrl;
    }

    get selectedMcpUrl(): string {
        let raw: string;
        if (this.addressKind === 'loopback') raw = this.loopbackUrl;
        // 复制地址和提示词均使用输入框当前值，避免编辑后仍复制旧的已保存地址。
        else if (this.addressKind === 'public') raw = this.publicUrlDraft.trim();
        else if (this.addressKind.startsWith('lan:')) raw = this.addressKind.slice(4);
        else raw = this.loopbackUrl;
        return normalizeMcpHttpUrl(raw);
    }

    get copyRemoteDisabled(): boolean {
        return this.control.paused || this.httpProcess.status !== 'running' || !this.selectedMcpUrl;
    }

    get otherAvailable(): boolean {
        return !this.control.paused && this.httpProcess.status === 'running';
    }

    get otherStatusLabel(): string {
        return this.otherAvailable ? t('clients.otherAvailable') : t('clients.otherUnavailable');
    }

    get authPreview(): string {
        const token = this.tokenPlain;
        if (!token) return t('clients.noTokenYet');
        const shown = this.tokenRevealed ? token : maskToken(token);
        return `Bearer ${shown}`;
    }

    get remoteHttpWarning(): string {
        if (this.control.paused) {
            return t('clients.pausedWarning');
        }
        if (this.httpProcess.status === 'error') {
            const msg = this.httpProcess.statusMessage;
            return msg ? t('clients.httpErrorDetail', { detail: msg }) : t('clients.httpError');
        }
        if (this.httpProcess.status !== 'running') {
            return t('clients.httpDown');
        }
        return '';
    }

    get remotePreview(): string {
        const tok = this.tokenPlain || '<YOUR_TOKEN>';
        const shown = this.tokenRevealed ? tok : maskToken(tok);
        return buildRemotePrompt({
            mcpUrl: this.selectedMcpUrl || '<MCP_URL>',
            token: shown,
            includeToken: true,
        });
    }

    get httpBindHost(): string {
        const v = this.config.store.tabbyMcp?.httpBindHost;
        return v === '0.0.0.0' ? '0.0.0.0' : '127.0.0.1';
    }

    get bindSummary(): string {
        const port = this.httpPort;
        return this.httpBindHost === '0.0.0.0'
            ? t('clients.bindSummaryLan', { port })
            : t('clients.bindSummaryLoopback', { port });
    }

    get httpPort(): number {
        return readHttpPort();
    }

    get httpStatusLabel(): string {
        const base =
            {
                running: t('settings.httpRunning'),
                stopped: t('settings.httpIdle'),
                starting: t('settings.httpStarting'),
                error: t('settings.httpError'),
            }[this.httpProcess.status] ?? this.httpProcess.status;
        const msg = this.httpProcess.statusMessage;
        if (!msg) return base;
        return `${base} — ${t(msg)}`;
    }

    /** 保存公网接入地址并统一 /mcp 路径，不修改 HTTP 监听配置。 */
    savePublicUrl(): void {
        const u = normalizeMcpHttpUrl(this.publicUrlDraft);
        this.publicUrlDraft = u;
        this.config.store.tabbyMcp.publicMcpUrl = u;
        void this.config.save();
        if (u) {
            this.addressKind = 'public';
            this.toast.success(t('clients.publicSavedToast'));
        } else {
            this.addressKind = 'loopback';
            this.toast.notice(t('clients.publicCleared'));
        }
    }

    listLanUrls(): Array<{ ip: string; url: string }> {
        const port = readHttpPort();
        try {
            // eslint-disable-next-line @typescript-eslint/no-var-requires
            const os = require('os') as typeof import('os');
            const rows = flatMap(os.networkInterfaces(), infos =>
                (infos || [])
                    .filter(
                        info =>
                            (info.family === 'IPv4' || (info.family as any) === 4) &&
                            !info.internal,
                    )
                    .map(info => {
                        const url = `http://${info.address}:${port}/mcp`;
                        return { ip: info.address, url };
                    }),
            );
            return sortBy(uniqBy(rows, 'ip'), 'ip');
        } catch {
            return [];
        }
    }

    async copyToken(): Promise<void> {
        const token = this.tokenPlain;
        if (!token) {
            this.toast.notice(t('clients.noToken'));
            return;
        }
        const ok = await this.copyText(token);
        if (ok) this.toast.success(t('clients.tokenCopied'));
        else this.toast.notice(t('common.copyFailed'));
    }

    async rotateToken(): Promise<void> {
        if (this.rotating) return;
        const plan = this.rotation.previewClients();
        const body = [
            t('clients.oldTokenDies'),
            '',
            t('clients.rotateCodex', { label: plan.codex.label, detail: plan.codex.detail }),
            t('clients.rotateCursor', {
                label: plan.cursor.label,
                detail: plan.cursor.detail,
            }),
            t('clients.rotateClaude', {
                label: plan.claude.label,
                detail: plan.claude.detail,
            }),
            t('clients.rotateRemote', { detail: plan.remote.detail }),
            '',
            t('common.continue'),
        ].join('\n');
        const ok = await this.confirm.ask(
            t('clients.resetToken'),
            body,
            t('clients.confirmReset'),
            true,
        );
        if (!ok) return;
        this.rotating = true;
        this.rotateResult = null;
        try {
            this.rotateResult = await this.rotation.rotate();
            if (this.rotateResult.ok) {
                this.toast.success(
                    t('clients.tokenReset'),
                    t('clients.fingerprintToast', { fp: this.rotateResult.fingerprint }),
                );
            } else {
                this.toast.error(this.rotateResult.error || t('clients.resetFailed'));
            }
        } catch (e: any) {
            this.toast.error(e?.message || String(e));
        } finally {
            this.rotating = false;
            this.tokenRevealed = false;
        }
    }

    async copySelectedAddress(): Promise<void> {
        if (!this.selectedMcpUrl) {
            this.toast.notice(t('clients.needAddress'));
            return;
        }
        const ok = await this.copyText(this.selectedMcpUrl);
        if (ok) this.toast.success(t('clients.addressCopied'));
        else this.toast.notice(t('common.copyFailed'));
    }

    async copyRemoteInfo(): Promise<void> {
        if (this.copyRemoteDisabled) {
            this.toast.notice(this.remoteHttpWarning || t('clients.httpDown'));
            return;
        }
        if (!this.selectedMcpUrl) {
            this.toast.notice(t('clients.needAddress'));
            return;
        }
        const text = buildRemotePrompt({
            mcpUrl: this.selectedMcpUrl,
            token: this.tokenPlain,
            includeToken: true,
        });
        const ok = await this.copyText(text);
        if (ok) {
            this.toast.success(t('clients.copiedWithToken'), t('clients.remoteNote'));
            try {
                this.audit.write({
                    tool: 'copy_remote_prompt',
                    result: 'ok',
                    explanation: 'with_token',
                    text: this.selectedMcpUrl,
                });
            } catch {}
        } else {
            this.toast.notice(t('common.copyFailedManual'));
        }
    }

    private async copyText(text: string): Promise<boolean> {
        try {
            if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(text);

                return true;
            }
        } catch {}

        try {
            const { clipboard } = require('electron');

            await clipboard.writeText(text);

            return true;
        } catch {
            return false;
        }
    }

    /** 使用与详情卡一致的错误优先级，区分配置冲突和端点过期。 */
    private localClientOption(
        id: Exclude<ClientPill, 'other'>,
        nameKey: string,
        status: ClientStatus,
    ): ClientOption {
        const tone = clientStatusTone(status);
        const labels = {
            on: 'clients.connected',
            off: 'clients.notConnected',
            err: 'clients.parseError',
            warn: status.conflict ? 'clients.pillConflict' : 'clients.stale',
        };
        return { id, nameKey, tone, label: t(labels[tone]) };
    }

    private labelOf(s: ClientStatus, text: { parseError: string; conflict: string }): string {
        if (s.parseError) {
            return text.parseError;
        }

        if (s.conflict) {
            return text.conflict;
        }

        if (s.installed && s.stale) {
            return t('clients.stale');
        }

        if (s.installed) {
            return t('clients.connected');
        }

        if (!s.configExists) {
            return t('clients.notConnectedYet');
        }

        return t('clients.notConnected');
    }

    private report(r: ActionResult, okTitle: string, failTitle: string): void {
        if (r.ok) {
            this.toast.success(r.message, okTitle);
        } else {
            this.toast.error(r.message, failTitle);
        }
    }
}
