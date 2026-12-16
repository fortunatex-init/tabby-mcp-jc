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
import {
    DEFAULT_HTTP_BIND_HOST,
    LAN_HTTP_BIND_HOST,
    resolveHttpBindHost,
} from '../../core/http-bind';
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
                flex: 0 0 auto;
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
            .mcp-remote-listener {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 4px 12px;
                flex-wrap: wrap;
                margin-bottom: 8px;
            }
            .mcp-access {
                --access-accent: color-mix(in srgb, #56a8f4 74%, var(--bs-body-color));
                --access-line: rgba(127, 127, 127, 0.26);
                --access-inset: var(--bs-body-bg);
                font-size: 13px;
            }
            .mcp-access svg {
                width: 15px;
                height: 15px;
                flex: none;
                stroke: currentColor;
                stroke-width: 1.8;
                fill: none;
                stroke-linecap: round;
                stroke-linejoin: round;
            }
            .mcp-access-head,
            .mcp-access-line,
            .mcp-access-head h3,
            .mcp-access-controls,
            .mcp-access-btn,
            .mcp-token-actions,
            .mcp-access-note {
                display: flex;
                align-items: center;
                gap: 7px;
            }
            .mcp-access-head,
            .mcp-access-line {
                flex-wrap: wrap;
                justify-content: space-between;
                gap: 9px;
            }
            .mcp-access-head {
                padding: 11px 15px;
            }
            .mcp-access-head h3 {
                margin: 0;
                font-size: 14px;
                font-weight: 600;
            }
            .mcp-access-head svg {
                width: 16px;
                height: 16px;
                color: var(--access-accent);
            }
            .mcp-access-block {
                padding: 15px;
                border-top: 1px solid var(--access-line);
            }
            .mcp-access .mcp-dim,
            .mcp-access-note,
            .mcp-access-btn,
            .mcp-token-maintenance summary {
                font-size: 12px;
            }
            .mcp-access-controls {
                min-width: 0;
                max-width: 100%;
                gap: 5px;
                flex-wrap: wrap;
            }
            .mcp-access-scope {
                background: var(--access-inset);
                border: 1px solid var(--bs-border-color);
                border-radius: 7px;
                padding: 2px;
                gap: 2px;
            }
            .mcp-access-btn {
                justify-content: center;
                gap: 6px;
                padding: 5px 9px;
                border: 1px solid transparent;
                border-radius: 5px;
                color: inherit;
                background: transparent;
                line-height: 1.45;
                cursor: pointer;
            }
            .mcp-access-scope .mcp-access-btn {
                flex: auto;
                padding: 5px 11px;
            }
            .mcp-access-btn:disabled {
                opacity: 0.55;
                cursor: default;
            }
            .mcp-access-btn:focus-visible {
                outline: 2px solid var(--access-accent);
                outline-offset: 1px;
            }
            .mcp-access-btn:hover:not(:disabled) {
                background: rgba(127, 127, 127, 0.15);
            }
            .mcp-access-scope [aria-pressed='true'] {
                color: var(--access-accent);
                font-weight: 600;
                border-color: color-mix(in srgb, currentColor 50%, transparent);
                background: color-mix(in srgb, currentColor 15%, transparent);
            }
            .mcp-access-note,
            .mcp-access-controls code,
            .mcp-access-copy {
                background: var(--access-inset);
                border: 1px solid var(--access-line);
                border-radius: 6px;
            }
            .mcp-access-note {
                margin-top: 12px;
                padding: 9px 11px;
                align-items: flex-start;
                color: color-mix(in srgb, var(--bs-body-color) 80%, transparent);
                overflow-wrap: anywhere;
            }
            .mcp-access-note svg {
                margin-top: 1px;
            }
            .mcp-access-note.lan {
                color: color-mix(in srgb, #efa922 62%, var(--bs-body-color));
                background: color-mix(in srgb, #c79417 10%, var(--access-inset));
                border-color: rgba(201, 145, 15, 0.43);
            }
            .mcp-access-controls code {
                min-width: 0;
                flex: 1 1 165px;
                padding: 6px 10px;
                font-size: 12px;
                letter-spacing: 0.3px;
                white-space: normal;
                overflow-wrap: anywhere;
                color: inherit;
            }
            .mcp-token-actions {
                gap: 5px;
                margin-left: auto;
                flex-wrap: wrap;
            }
            .mcp-token-maintenance {
                margin-top: 10px;
            }
            .mcp-token-maintenance summary {
                width: fit-content;
                opacity: 0.8;
            }
            .mcp-client-pills {
                display: flex;
                flex-wrap: wrap;
                gap: 4px;
                margin-bottom: 16px;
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
            .btn.btn-primary:disabled,
            .btn.btn-outline-secondary:disabled {
                opacity: 0.45;
                cursor: not-allowed;
                box-shadow: none;
            }
        `,
    ],

    template: `
        <header class="mcp-page-head">
            <h2>{{ 'clients.pageTitle' | mcpT }}</h2>
        </header>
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
                    <option *ngFor="let ip of lanAddresses" [value]="'lan:' + ip">
                        {{ 'clients.addrLan' | mcpT: { url: lanUrl(ip) } }}
                    </option>
                    <option value="public">{{ 'clients.addrPublic' | mcpT }}</option>
                </select>
            </div>

            <div class="mcp-remote-listener small">
                <span class="mcp-dim">{{ 'clients.bindReadonly' | mcpT }} · {{ bindSummary }}</span>
                <button
                    type="button"
                    class="btn btn-ghost btn-sm"
                    (click)="focusBindScope(scopeButtons)"
                >
                    {{ 'clients.viewBindScope' | mcpT }}
                </button>
            </div>
            <div
                class="alert alert-warning small"
                *ngIf="remoteCopyWarning as warning"
                role="status"
            >
                {{ warning }}
            </div>
            <div
                class="alert alert-info small"
                *ngIf="!remoteCopyWarning && addressKind === 'public'"
            >
                {{ 'clients.publicWarning' | mcpT }}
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
                    [disabled]="!selectedMcpUrl || lanAddressBlocked"
                    [attr.aria-label]="'clients.copyAddress' | mcpT"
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
                    [attr.aria-label]="'clients.copyAuthToken' | mcpT"
                    [title]="'clients.copyAuthToken' | mcpT"
                    (click)="copyToken()"
                >
                    <i class="fas fa-copy" aria-hidden="true"></i>
                </button>
            </div>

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
                    [attr.aria-expanded]="promptPreviewOpen"
                    (click)="promptPreviewOpen = !promptPreviewOpen"
                >
                    {{ 'clients.previewPrompt' | mcpT }}
                </button>
            </div>

            <pre class="mcp-pre mcp-prompt-preview small mt-2 mb-0" *ngIf="promptPreviewOpen">{{
                remotePreview
            }}</pre>
        </div>

        <section class="mcp-cfg-section mcp-access mt-3 mb-0" aria-labelledby="mcp-access-title">
            <header class="mcp-access-head">
                <h3 id="mcp-access-title">
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                        <path d="M12 2 4 5v6c0 5 3 9 8 11 5-2 8-6 8-11V5z M9 12l2 2 4-4" />
                    </svg>
                    {{ 'clients.networkCredentials' | mcpT }}
                </h3>
                <span class="mcp-dim">{{ 'clients.sharedAccess' | mcpT }}</span>
            </header>
            <div class="mcp-access-block">
                <div class="mcp-access-line">
                    <div>
                        <strong id="cmcp-bind-label">{{ 'clients.bindAddress' | mcpT }}</strong>
                        <div class="mcp-dim" id="cmcp-bind-help" aria-live="polite">
                            {{
                                (bindingPending ? 'clients.rebindHttp' : 'clients.bindHelp') | mcpT
                            }}
                        </div>
                    </div>
                    <div
                        #scopeButtons
                        class="mcp-access-controls mcp-access-scope"
                        role="group"
                        aria-labelledby="cmcp-bind-label"
                        aria-describedby="cmcp-bind-help cmcp-bind-status"
                        [attr.aria-busy]="bindingPending"
                    >
                        <button
                            type="button"
                            class="mcp-access-btn"
                            [attr.aria-pressed]="httpBindHost === localHost"
                            [disabled]="bindingPending"
                            (click)="setBindHost(localHost)"
                        >
                            <svg viewBox="0 0 24 24" aria-hidden="true">
                                <rect x="2" y="3" width="20" height="14" rx="2" />
                                <path d="M12 17v4 M8 21h8" />
                            </svg>
                            {{ 'clients.bindLoopback' | mcpT }}
                        </button>
                        <button
                            type="button"
                            class="mcp-access-btn"
                            [attr.aria-pressed]="httpBindHost === lanHost"
                            [disabled]="bindingPending"
                            (click)="setBindHost(lanHost)"
                        >
                            <svg viewBox="0 0 24 24" aria-hidden="true">
                                <rect x="9" y="2" width="6" height="6" rx="1" />
                                <rect x="2" y="16" width="6" height="6" rx="1" />
                                <rect x="16" y="16" width="6" height="6" rx="1" />
                                <path d="M12 8v4 M5 16v-4h14v4" />
                            </svg>
                            {{ 'clients.bindLan' | mcpT }}
                        </button>
                    </div>
                </div>
                <div id="cmcp-bind-status" role="status">
                    <div class="mcp-access-note" [class.lan]="liveBindHost === lanHost">
                        <svg
                            *ngIf="liveBindHost === lanHost"
                            viewBox="0 0 24 24"
                            aria-hidden="true"
                        >
                            <path
                                d="M10.3 4a2 2 0 0 1 3.4 0l8 14a2 2 0 0 1-1.7 3H4a2 2 0 0 1-1.7-3z M12 9v4 M12 17h.01"
                            />
                        </svg>
                        <svg
                            *ngIf="liveBindHost === localHost"
                            viewBox="0 0 24 24"
                            aria-hidden="true"
                        >
                            <rect x="4" y="10" width="16" height="11" rx="2" />
                            <path d="M7 10V7a5 5 0 0 1 10 0v3 M12 14v3" />
                        </svg>
                        {{ bindNotice }}
                    </div>
                    <div
                        class="mcp-dim mt-2"
                        *ngIf="httpBindHost !== httpProcess.configuredBindHost"
                    >
                        {{
                            'clients.bindEnvOverride'
                                | mcpT: { host: httpProcess.configuredBindHost }
                        }}
                    </div>
                </div>
            </div>
            <div class="mcp-access-block">
                <div class="mcp-access-line">
                    <div>
                        <strong>{{ 'clients.credentials' | mcpT }}</strong>
                        <div class="mcp-dim">Bearer Token</div>
                    </div>
                    <div class="mcp-access-controls">
                        <code class="mcp-mono">{{ tokenPreview }}</code>
                        <div class="mcp-token-actions">
                            <button
                                type="button"
                                class="mcp-access-btn"
                                (click)="tokenRevealed = !tokenRevealed"
                                [disabled]="!hasToken"
                            >
                                <svg viewBox="0 0 24 24" aria-hidden="true">
                                    <path d="M2 12Q12 -4 22 12Q12 28 2 12Z" />
                                    <circle cx="12" cy="12" r="3" />
                                    <path *ngIf="tokenRevealed" d="M3 3l18 18" />
                                </svg>
                                {{ (tokenRevealed ? 'common.hide' : 'common.show') | mcpT }}
                            </button>
                            <button
                                type="button"
                                class="mcp-access-btn mcp-access-copy"
                                (click)="copyToken()"
                                [disabled]="!hasToken"
                            >
                                <svg viewBox="0 0 24 24" aria-hidden="true">
                                    <rect x="8" y="8" width="13" height="13" rx="2" />
                                    <path
                                        d="M4 16a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2"
                                    />
                                </svg>
                                {{ 'common.copy' | mcpT }}
                            </button>
                        </div>
                    </div>
                </div>
                <details class="mcp-token-maintenance">
                    <summary class="mcp-details-summary">
                        {{ 'clients.manageCredentials' | mcpT }}
                    </summary>
                    <p class="small mcp-dim mt-2 mb-2">{{ 'clients.tokenHelp' | mcpT }}</p>
                    <button
                        class="btn btn-outline-danger btn-sm"
                        type="button"
                        (click)="rotateToken()"
                        [disabled]="rotating || !hasToken"
                    >
                        {{
                            rotating ? ('clients.resetting' | mcpT) : ('clients.resetToken' | mcpT)
                        }}
                    </button>
                    <div class="small mcp-dim mt-2" *ngIf="lastRotatedLabel as when">
                        {{ 'clients.lastReset' | mcpT: { when: when } }}
                    </div>
                </details>
            </div>
        </section>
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

    /** 两个选项共用服务端的监听地址，切换期间禁止重复提交。 */
    readonly localHost = DEFAULT_HTTP_BIND_HOST;
    readonly lanHost = LAN_HTTP_BIND_HOST;
    bindingPending = false;

    /** 初次打开时选中导航首项，后续切换由用户控制。 */
    clientPill: ClientPill = 'codex';

    claude: ClientStatus;

    codexStatus: ClientStatus;

    cursorStatus: ClientStatus;

    tokenRevealed = false;
    rotating = false;
    rotateResult: RotateResult | null = null;
    addressKind: string = 'loopback';
    publicUrlDraft = '';
    readonly lanAddresses: string[];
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
        public readonly httpProcess: HttpProcessService,
        private audit: AuditService,
        private zone: NgZone,
    ) {
        this.claude = this.claudeDesktop.status();
        this.codexStatus = this.codex.status();
        this.cursorStatus = this.cursorClient.status();
        this.lanAddresses = this.listLanAddresses();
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

    /** 本机客户端显示配置状态，“其他”反映 HTTP 入口本身的运行状态。 */
    get clientOptions(): ClientOption[] {
        return [
            this.localClientOption('codex', 'clients.codexName', this.codexStatus),
            this.localClientOption('claude', 'clients.claudeName', this.claude),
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

    /** 重新读取兼容配置，并使用客户端当前名称提示状态。 */
    refreshCursor(notify = false): void {
        this.cursorStatus = this.cursorClient.status();
        this.changed.emit();
        if (notify) {
            this.toast.notice(`${t('clients.cursorName')}:${this.cursorLabel}`);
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

    /** “其他客户端”保留当前的地址输入，并就地定位到选中的监听范围。 */
    focusBindScope(group: HTMLElement): void {
        group.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus();
    }

    /** 按钮反映已选配置，提示单独反映 HTTP 入口已确认的监听状态。 */
    get httpBindHost(): string {
        return resolveHttpBindHost(null, this.config.store.tabbyMcp?.httpBindHost);
    }

    /** 共享入口尚未确认绑定时不推断为本机监听。 */
    get liveBindHost(): string | null {
        return this.httpProcess.liveBindHost;
    }

    /** 环境变量或另一个窗口可能让实际监听与当前选项不同。 */
    get bindNotice(): string {
        if (this.liveBindHost === this.lanHost) return t('clients.lanWarning');
        if (this.liveBindHost === this.localHost) return t('clients.loopbackNote');
        return t('clients.awaitingBind');
    }

    /** 保存失败时恢复先前选择。保存成功后由共享 HTTP 入口确认是否切换完成。 */
    async setBindHost(
        host: typeof DEFAULT_HTTP_BIND_HOST | typeof LAN_HTTP_BIND_HOST,
    ): Promise<void> {
        if (this.bindingPending || host === this.httpBindHost) return;
        const cfg = this.config.store.tabbyMcp;
        const previous = cfg.httpBindHost;
        this.bindingPending = true;
        try {
            cfg.httpBindHost = host;
            try {
                await this.config.save();
            } catch (error) {
                cfg.httpBindHost = previous;
                throw error;
            }
            await this.httpProcess.waitForConfiguredBinding();
        } catch (error) {
            this.toast.error(error instanceof Error ? error.message : String(error));
        } finally {
            this.bindingPending = false;
        }
    }

    get hasToken(): boolean {
        return !!this.tokenPlain;
    }

    get tokenPlain(): string {
        return this.mcp.getTokenPlain() || readBearerToken() || '';
    }

    get tokenPreview(): string {
        const token = this.tokenPlain;
        if (!token) return t('clients.noTokenYet');
        return this.tokenRevealed ? token : maskToken(token, '••••••••••••');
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
        return getLocalMcpUrl(this.httpPort);
    }

    get httpMcpUrl(): string {
        return this.loopbackUrl;
    }

    get selectedMcpUrl(): string {
        // 复制地址和提示词均使用输入框当前值，避免编辑后仍复制旧的已保存地址。
        if (this.addressKind === 'public') return normalizeMcpHttpUrl(this.publicUrlDraft);
        if (this.addressKind.startsWith('lan:')) return this.lanUrl(this.addressKind.slice(4));
        return this.loopbackUrl;
    }

    get copyRemoteDisabled(): boolean {
        return !!this.remoteCopyWarning;
    }

    get remoteCopyWarning(): string {
        return this.remoteCopyIssue(this.selectedMcpUrl, this.tokenPlain);
    }

    /** 根据当前窗口经验证的实际监听地址判断，配置值可能被环境变量覆盖。 */
    get lanAddressBlocked(): boolean {
        return this.addressKind.startsWith('lan:') && this.liveBindHost === this.localHost;
    }

    get otherAvailable(): boolean {
        return !this.control.paused && this.httpProcess.status === 'running';
    }

    get otherStatusLabel(): string {
        if (this.control.paused) return t('clients.otherPaused');
        return this.otherAvailable ? t('clients.otherAvailable') : t('clients.otherUnavailable');
    }

    get authPreview(): string {
        const token = this.tokenPlain;
        if (!token) return t('clients.noTokenYet');
        const shown = this.tokenRevealed ? token : maskToken(token);
        return `Bearer ${shown}`;
    }

    /** 展示与复制操作共用阻断原因；公网地址仍可用于已配置的本机转发隧道。 */
    private remoteCopyIssue(url: string, token: string): string {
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
        if (this.lanAddressBlocked) return t('clients.lanLoopbackOnly');
        if (!url) return t('clients.needAddress');
        if (!token) return t('clients.noToken');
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

    get bindSummary(): string {
        const host = this.liveBindHost;
        if (!host) return t('clients.bindUnknown');
        return t(host === this.lanHost ? 'clients.bindSummaryLan' : 'clients.bindSummaryLoopback', {
            port: this.httpPort,
        });
    }

    get httpPort(): number {
        return this.httpProcess.livePort ?? readHttpPort();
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

    /** 端口重绑后，已选择的网卡仍生成实际监听端口的 URL。 */
    lanUrl(ip: string): string {
        return `http://${ip}:${this.httpPort}/mcp`;
    }

    private listLanAddresses(): string[] {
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
                    .map(info => info.address),
            );
            return [...new Set(rows)].sort();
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
        const url = this.selectedMcpUrl;
        if (this.lanAddressBlocked) {
            this.toast.notice(t('clients.lanLoopbackOnly'));
            return;
        }
        if (!url) {
            this.toast.notice(t('clients.needAddress'));
            return;
        }
        const ok = await this.copyText(url);
        if (ok) this.toast.success(t('clients.addressCopied'));
        else this.toast.notice(t('common.copyFailed'));
    }

    async copyRemoteInfo(): Promise<void> {
        const url = this.selectedMcpUrl;
        const token = this.tokenPlain;
        const warning = this.remoteCopyIssue(url, token);
        if (warning) {
            this.toast.notice(warning);
            return;
        }
        const text = buildRemotePrompt({
            mcpUrl: url,
            token,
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
                    text: url,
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
