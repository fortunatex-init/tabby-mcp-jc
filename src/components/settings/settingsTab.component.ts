import {
    Component,
    Injectable,
    NgZone,
    OnDestroy,
    ViewChild,
    ViewEncapsulation,
} from '@angular/core';
import { Subscription } from 'rxjs';
import { debounceTime } from 'rxjs/operators';
import { ConfigService, LocaleService, PlatformService } from 'tabby-core';
import { SettingsTabProvider } from 'tabby-settings';

import { AuditService } from '../../services/audit.service';
import { ClaudeDesktopService } from '../../clients/claude-desktop.service';
import { CodexService } from '../../clients/codex.service';
import { CursorService } from '../../clients/cursor.service';
import { McpServerService } from '../../services/mcp-server.service';
import { HttpProcessService } from '../../services/http-process.service';
import { McpControlService } from '../../services/mcp-control.service';
import { McpI18nService } from '../../services/i18n.service';
import { ToastService } from '../../services/toast.service';
import { readHttpPort } from '../../core/http-endpoint';
import { VERSION } from '../../core/server-info';
import { t } from '../../i18n/t';
import { MCP_UI_STYLES } from '../shared-ui-styles';
import { configuredWhitelist } from '../whitelistRuleModal.component';
import { TabbyMcpSkillsTabComponent } from './skillsTab.component';
import type { TabbyMcpClientsTabComponent } from './clientsTab.component';

const SETTINGS_TABS = [
    { id: 'config', label: 'settings.config' },
    { id: 'clients', label: 'settings.clients' },
    { id: 'skills', label: 'skills.title' },
    { id: 'whitelist', label: 'settings.whitelist' },
    { id: 'audit', label: 'settings.audit' },
] as const;

type TabId = (typeof SETTINGS_TABS)[number]['id'];

@Component({
    host: { class: 'mcp-settings' },
    encapsulation: ViewEncapsulation.None,
    styles: [
        MCP_UI_STYLES,
        `
            settings-tab-body:has(> .mcp-settings) {
                max-width: 1280px;
            }

            .mcp-tab-count {
                margin-inline-start: 3px;
                color: color-mix(in srgb, var(--bs-body-color) 70%, transparent);
                font-size: 0.75rem;
                font-variant-numeric: tabular-nums;
                font-weight: 400;
                white-space: nowrap;
            }

            tabby-mcp-config-tab .text-muted,
            tabby-mcp-clients-tab .text-muted,
            tabby-mcp-skills-tab .text-muted,
            tabby-mcp-whitelist-tab .text-muted,
            tabby-mcp-audit-tab .text-muted {
                color: var(--bs-body-color) !important;
                opacity: 0.78;
            }

            tabby-mcp-config-tab code,
            tabby-mcp-clients-tab code,
            tabby-mcp-skills-tab code,
            tabby-mcp-whitelist-tab code,
            tabby-mcp-audit-tab code {
                background: rgba(127, 127, 127, 0.2);
                color: inherit;
                padding: 1px 5px;
                border-radius: 4px;
                overflow-wrap: anywhere;
            }
        `,
    ],
    template: `
        <section
            class="mcp-hero"
            [attr.data-motion]="heroMotion"
            aria-labelledby="mcp-server-heading"
        >
            <header class="mcp-hero-header">
                <svg
                    class="mcp-aurora"
                    viewBox="0 0 640 72"
                    preserveAspectRatio="none"
                    aria-hidden="true"
                    focusable="false"
                >
                    <defs>
                        <linearGradient id="mcp-ribbon">
                            <stop stop-color="#20ffd3" stop-opacity="0" />
                            <stop offset="22%" stop-color="#43ffd8" />
                            <stop offset="48%" stop-color="#35e2ff" />
                            <stop offset="73%" stop-color="#8680ff" />
                            <stop offset="92%" stop-color="#c586ff" />
                            <stop offset="100%" stop-color="#c586ff" stop-opacity="0" />
                        </linearGradient>
                    </defs>
                    <g class="mcp-wave" fill="none" stroke="url(#mcp-ribbon)">
                        <path d="M0 64 Q140 -40 318 32 T640 -2" />
                        <path d="M0 64 Q140 -31 318 34 T640 0" opacity=".58" />
                        <path d="M0 64 Q140 -22 318 36 T640 2" opacity=".4" />
                        <path d="M0 64 Q140 -13 318 38 T640 4" opacity=".26" />
                        <path d="M0 64 Q140 -4 318 40 T640 6" opacity=".18" />
                        <path
                            class="mcp-sparks"
                            pathLength="300"
                            d="M0 64 Q140 -40 318 32 T640 -2"
                        />
                    </g>
                    <g class="mcp-wave mcp-echo" fill="none" stroke="url(#mcp-ribbon)">
                        <path d="M0 6 Q185 70 336 28 T640 63" />
                        <path d="M0 6 Q185 78 336 29 T640 63" opacity=".5" />
                        <path d="M0 6 Q185 86 336 30 T640 63" opacity=".32" />
                        <path d="M0 6 Q185 94 336 31 T640 63" opacity=".2" />
                        <path class="mcp-sparks" pathLength="300" d="M0 6 Q185 70 336 28 T640 63" />
                    </g>
                </svg>
                <div class="mcp-hero-title">
                    <svg class="mcp-stack" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
                        <defs>
                            <linearGradient id="mcp-glass" x2="80%" y2="100%">
                                <stop stop-color="#f6fffe" />
                                <stop offset="48%" stop-color="#76ffda" />
                                <stop offset="100%" stop-color="#00b6eb" />
                            </linearGradient>
                        </defs>
                        <g fill="url(#mcp-glass)" stroke="#adfff6" stroke-linejoin="round">
                            <path d="M3 30 24 18 45 30 24 43Z" opacity=".55" />
                            <path d="M3 22 24 10 45 22 24 35Z" opacity=".8" />
                            <path d="M3 14 24 2 45 14 24 27Z" />
                        </g>
                        <path
                            d="M3 14 24 27V30L3 17ZM3 22 24 35V38L3 25ZM3 30 24 43V46L3 33Z"
                            fill="#16dcba"
                        />
                        <path
                            d="M45 14 24 27V30L45 17ZM45 22 24 35V38L45 25ZM45 30 24 43V46L45 33Z"
                            fill="#1386c5"
                        />
                        <path
                            d="m16 12 5 3-5 3m7-1 5 3"
                            stroke="#054968"
                            fill="none"
                            stroke-width="2"
                            stroke-linecap="round"
                            stroke-linejoin="round"
                        />
                    </svg>
                    <h2 id="mcp-server-heading">{{ 'settings.pluginTitle' | mcpT }}</h2>
                    <span class="mcp-ver">v{{ version }}</span>
                </div>
                <div class="mcp-hero-actions">
                    <button
                        class="mcp-panel-btn"
                        type="button"
                        (click)="togglePause()"
                        [disabled]="restarting"
                    >
                        <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
                            <path *ngIf="paused" d="M5 4 16 10 5 16Z" fill="currentColor" />
                            <path *ngIf="!paused" d="M7 5v10m6-10v10" stroke-width="2.5" />
                        </svg>
                        {{ (paused ? 'settings.resumeService' : 'settings.pauseService') | mcpT }}
                    </button>
                    <button
                        class="mcp-panel-btn secondary"
                        type="button"
                        (click)="restart()"
                        [disabled]="restarting"
                        [attr.title]="restartButtonTitle"
                    >
                        <svg
                            viewBox="0 0 20 20"
                            [class.fa-spin]="restarting"
                            aria-hidden="true"
                            focusable="false"
                        >
                            <path d="M3.3 7.2A7 7 0 1 1 3.4 13M3 2.8v4.7h4.8" />
                        </svg>
                        {{ (restarting ? 'settings.restarting' : 'settings.restart') | mcpT }}
                    </button>
                </div>
            </header>

            <div class="mcp-pause-bar" *ngIf="paused" role="status">
                <span>{{ 'settings.pauseBarBody' | mcpT }}</span>
            </div>

            <div class="mcp-lanes" aria-live="polite">
                <div class="mcp-lane">
                    <div class="mcp-lane-head">
                        <h3 class="mcp-lane-h">
                            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                                <rect x="2" y="4" width="20" height="16" rx="3" />
                                <path d="m6 9 3 3-3 3m6 0h5" />
                            </svg>
                            {{ 'settings.lanePipe' | mcpT }}
                        </h3>
                        <strong class="mcp-lane-status" [attr.data-state]="pipeState">{{
                            pipeStatusLabel
                        }}</strong>
                    </div>
                    <div class="mcp-lane-body" *ngIf="pipeRunning">
                        <span class="mcp-chip">
                            {{ 'settings.windowId' | mcpT }} <b>{{ server.windowId }}</b>
                        </span>
                    </div>
                    <div class="lane-msg" *ngIf="server.statusMessage">
                        {{ server.statusMessage | mcpT }}
                    </div>
                </div>
                <div class="mcp-lane">
                    <div class="mcp-lane-head">
                        <h3 class="mcp-lane-h">
                            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                                <circle cx="12" cy="12" r="9.5" />
                                <ellipse cx="12" cy="12" rx="4.3" ry="9.5" />
                                <path d="M2.6 12h18.8" />
                            </svg>
                            {{ 'settings.laneHttp' | mcpT }}
                        </h3>
                        <strong class="mcp-lane-status" [attr.data-state]="httpState">{{
                            httpLaneLabel
                        }}</strong>
                    </div>
                    <div class="mcp-lane-body">
                        <button
                            type="button"
                            class="mcp-chip mcp-port-edit"
                            [class.idle]="!httpLive"
                            [attr.title]="'clients.editPort' | mcpT"
                            [attr.aria-label]="('clients.editPort' | mcpT) + ' ' + httpPort"
                            (click)="editPort()"
                        >
                            {{ 'settings.portChip' | mcpT }} <b>{{ httpPort }}</b>
                            <svg viewBox="0 0 24 24" aria-hidden="true">
                                <path
                                    d="m15 5 4 4M4 16 17 3a1.5 1.5 0 0 1 2 0l2 2a1.5 1.5 0 0 1 0 2L8 20l-5 1Z"
                                />
                            </svg>
                        </button>
                        <span
                            *ngIf="httpProcess.mcpUrl as url"
                            class="mcp-chip mcp-address"
                            [class.idle]="!httpLive"
                            [attr.title]="httpLive ? url : ('settings.httpChipIdleTitle' | mcpT)"
                        >
                            <code>{{ url }}</code>
                        </span>
                        <span
                            class="mcp-chip lan"
                            *ngIf="lanExposed"
                            [attr.title]="'clients.lanWarning' | mcpT"
                        >
                            <i class="fas fa-network-wired" aria-hidden="true"></i
                            >{{ 'settings.lanChip' | mcpT }}
                        </span>
                    </div>
                    <div class="lane-msg" *ngIf="httpProcess.statusMessage">
                        {{ httpProcess.statusMessage | mcpT }}
                    </div>
                </div>
            </div>
        </section>

        <div class="mcp-nav-row">
            <ul
                class="nav nav-tabs mcp-settings-nav"
                role="tablist"
                [attr.aria-label]="'settings.navigation' | mcpT"
                (keydown)="onTabKeydown($event)"
            >
                <li class="nav-item" role="presentation" *ngFor="let item of tabs">
                    <button
                        class="nav-link"
                        type="button"
                        role="tab"
                        [id]="'mcp-tab-' + item.id"
                        [class.active]="tab === item.id"
                        [attr.aria-selected]="tab === item.id"
                        [attr.aria-controls]="'mcp-pane-' + item.id"
                        [attr.tabindex]="tab === item.id ? 0 : -1"
                        (click)="setTab(item.id)"
                    >
                        {{ item.label | mcpT }}
                        <ng-container [ngSwitch]="item.id">
                            <span *ngSwitchCase="'clients'" class="mcp-tab-count"
                                >{{ installedClients }} / 3</span
                            >
                            <span *ngSwitchCase="'whitelist'" class="mcp-tab-count">{{
                                whitelistCount
                            }}</span>
                            <ng-container *ngSwitchCase="'audit'">
                                <span class="mcp-tab-count" *ngIf="auditCount">{{
                                    auditCount > 50 ? '50+' : auditCount
                                }}</span>
                            </ng-container>
                        </ng-container>
                    </button>
                </li>
            </ul>
            <button
                type="button"
                class="mcp-github-star"
                [attr.title]="'settings.starHint' | mcpT"
                [attr.aria-label]="'settings.starHint' | mcpT"
                (click)="openRepository()"
            >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path
                        d="m12 2 3.1 6.4 7 1-5.05 4.93 1.2 7L12 18.05l-6.25 3.28 1.2-7L1.9 9.4l7-1Z"
                    />
                </svg>
                <span>GitHub Star</span>
            </button>
        </div>

        <div
            *ngFor="let item of tabs"
            [id]="'mcp-pane-' + item.id"
            role="tabpanel"
            [attr.aria-labelledby]="'mcp-tab-' + item.id"
            [hidden]="tab !== item.id"
        >
            <ng-container *ngIf="tab === item.id" [ngSwitch]="tab">
                <tabby-mcp-config-tab *ngSwitchCase="'config'"></tabby-mcp-config-tab>
                <tabby-mcp-clients-tab
                    #clientsPage
                    *ngSwitchCase="'clients'"
                    (changed)="refreshBadges()"
                ></tabby-mcp-clients-tab>
                <tabby-mcp-skills-tab *ngSwitchCase="'skills'"></tabby-mcp-skills-tab>
                <tabby-mcp-whitelist-tab *ngSwitchCase="'whitelist'"></tabby-mcp-whitelist-tab>
                <tabby-mcp-audit-tab
                    *ngSwitchCase="'audit'"
                    (changed)="refreshBadges()"
                ></tabby-mcp-audit-tab>
            </ng-container>
        </div>
    `,
})
export class TabbyMcpSettingsTabComponent implements OnDestroy {
    tab: TabId = 'config';

    readonly version = VERSION;
    readonly tabs = SETTINGS_TABS;

    installedClients = 0;
    auditCount = 0;
    restarting = false;
    paused = false;

    private subs = new Subscription();
    @ViewChild(TabbyMcpSkillsTabComponent) skillsTab?: TabbyMcpSkillsTabComponent;
    @ViewChild('clientsPage') clientsPage?: TabbyMcpClientsTabComponent;
    private tabChangePending = false;
    private destroyed = false;

    constructor(
        private config: ConfigService,
        public server: McpServerService,
        public httpProcess: HttpProcessService,
        private control: McpControlService,
        private audit: AuditService,
        private claudeDesktop: ClaudeDesktopService,
        private codex: CodexService,
        private cursor: CursorService,
        private toast: ToastService,
        private zone: NgZone,
        private platform: PlatformService,
    ) {
        this.paused = this.control.paused;
        this.refreshBadges();

        this.subs.add(
            this.audit.changed$.pipe(debounceTime(200)).subscribe(() => {
                this.zone.run(() => this.refreshAuditCount());
            }),
        );

        this.subs.add(
            this.server.changed$.subscribe(() => {
                this.zone.run(() => {});
            }),
        );

        this.subs.add(
            this.control.paused$.subscribe(v => {
                this.zone.run(() => {
                    this.paused = v;
                });
            }),
        );

        this.subs.add(
            this.httpProcess.changed$.subscribe(() => {
                this.zone.run(() => {});
            }),
        );
    }

    ngOnDestroy(): void {
        this.destroyed = true;
        this.subs.unsubscribe();
    }

    get whitelistCount(): number {
        return configuredWhitelist(this.config).length;
    }

    get pipeRunning(): boolean {
        return this.server.status === 'running';
    }

    /** 重启跨越先停后启的空档，始终保持快速流动。任一入口仍在运行时维持缓动。 */
    get heroMotion(): 'starting' | 'running' | 'idle' {
        if (this.restarting) return 'starting';
        if (this.paused) return 'idle';
        if (this.pipeState === 'starting' || this.httpState === 'starting') return 'starting';
        return this.pipeRunning || this.httpLive ? 'running' : 'idle';
    }

    get httpLive(): boolean {
        return this.httpProcess.status === 'running';
    }

    get lanExposed(): boolean {
        return this.httpProcess.liveBindHost === '0.0.0.0';
    }

    get httpPort(): number {
        return this.httpProcess.livePort ?? readHttpPort();
    }

    get pipeState(): 'paused' | McpServerService['status'] {
        return this.paused && this.pipeRunning ? 'paused' : this.server.status;
    }

    get httpState(): 'paused' | HttpProcessService['status'] {
        return this.paused && this.httpLive ? 'paused' : this.httpProcess.status;
    }

    get pipeStatusLabel(): string {
        return (
            {
                paused: t('settings.pauseBadge'),
                starting: t('settings.httpStarting'),
                running: t('settings.running'),
                stopped: t('settings.stopped'),
                error: t('settings.startFailed'),
            }[this.pipeState] ?? this.pipeState
        );
    }

    get httpLaneLabel(): string {
        return (
            {
                paused: t('settings.pauseBadge'),
                running: t('settings.httpRunning'),
                stopped: t('settings.httpIdle'),
                starting: t('settings.httpStarting'),
                error: t('settings.httpError'),
            }[this.httpState] ?? this.httpState
        );
    }

    /** 仅在用户点击后交给系统浏览器打开仓库，Star 操作由用户在 GitHub 上完成。 */
    async openRepository(): Promise<void> {
        try {
            await this.platform.openExternal('https://github.com/fortunatex-init/tabby-mcp-jc');
        } catch {
            this.toast.error('settings.openRepoFailed');
        }
    }

    /** 复用正常切页流程，用户取消离开技能页时不触发端口定位。 */
    async editPort(): Promise<void> {
        await this.setTab('clients');
        if (this.destroyed || this.tab !== 'clients') return;
        this.zone.run(() => this.clientsPage?.focusPort());
    }

    /** ngIf 销毁技能页前先保护草稿，确认期间忽略重复点击以免绕过检查。 */
    async setTab(next: TabId): Promise<void> {
        if (this.tabChangePending || this.tab === next || this.destroyed) return;
        this.tabChangePending = true;
        try {
            if (this.tab === 'skills' && this.skillsTab && !(await this.skillsTab.confirmLeave()))
                return;
            if (!this.destroyed) this.zone.run(() => (this.tab = next));
        } finally {
            this.tabChangePending = false;
        }
    }

    /** 键盘切页复用鼠标的草稿保护，取消离开后焦点回到原标签。 */
    async onTabKeydown(event: KeyboardEvent): Promise<void> {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
        const navigation = event.currentTarget as HTMLElement;
        const current = this.tabs.findIndex(item => item.id === this.tab);
        const last = this.tabs.length - 1;
        let next: number;
        if (event.key === 'Home') next = 0;
        else if (event.key === 'End') next = last;
        else if (event.key === 'ArrowRight') next = current === last ? 0 : current + 1;
        else next = current === 0 ? last : current - 1;
        event.preventDefault();
        await this.setTab(this.tabs[next].id);
        navigation.querySelector<HTMLElement>('#mcp-tab-' + this.tab)?.focus();
    }

    togglePause(): void {
        try {
            if (this.paused) {
                this.control.resume();
                this.toast.success('toolbar.resumed');
            } else {
                this.control.pauseAll();
                this.toast.notice('toolbar.pausedToast');
            }
        } catch (error) {
            this.toast.error(error instanceof Error ? error.message : String(error));
        }
    }

    get restartButtonTitle(): string {
        return t('settings.restartTitle');
    }

    async restart(): Promise<void> {
        if (this.restarting) return;
        this.restarting = true;
        try {
            await this.server.restart();
            if (this.server.status !== 'running') {
                this.toast.error(this.server.statusMessage || t('settings.startFailed'));
                return;
            }
            if (this.httpProcess.status !== 'running') {
                this.toast.error(this.httpProcess.statusMessage || t('clients.httpDown'));
                return;
            }
            this.toast.success('settings.restartedToast');
        } catch (e: any) {
            this.toast.error(e?.message ? String(e.message) : String(e));
        } finally {
            // 重启结束后立即切回实际入口状态，不等待下一次鼠标或键盘事件。
            this.zone.run(() => (this.restarting = false));
        }
    }

    refreshBadges(): void {
        this.installedClients =
            (this.claudeDesktop.status().installed ? 1 : 0) +
            (this.codex.status().installed ? 1 : 0) +
            (this.cursor.status().installed ? 1 : 0);
        this.refreshAuditCount();
    }

    private refreshAuditCount(): void {
        this.auditCount = this.audit.tail(51).length;
    }
}

@Injectable()
export class TabbyMcpSettingsTabProvider extends SettingsTabProvider implements OnDestroy {
    id = 'tabby-mcp';
    icon = 'network-wired';
    title: string;
    private readonly localeSubscription: Subscription;

    /** 初始化侧栏名称，并跟随 Tabby 的语言切换更新。 */
    constructor(locale: LocaleService, i18n: McpI18nService) {
        super();
        this.title = i18n.t('settings.pluginTitle');
        this.localeSubscription = locale.localeChanged$.subscribe(() => {
            this.title = i18n.t('settings.pluginTitle');
        });
    }

    ngOnDestroy(): void {
        this.localeSubscription.unsubscribe();
    }

    getComponentType(): any {
        return TabbyMcpSettingsTabComponent;
    }
}
