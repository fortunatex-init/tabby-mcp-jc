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
import { ConfigService, LocaleService } from 'tabby-core';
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
import type { TabbyMcpConfigTabComponent } from './configTab.component';
import { TabbyMcpSkillsTabComponent } from './skillsTab.component';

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
        <section class="mcp-hero" [class.paused]="paused" aria-labelledby="mcp-server-heading">
            <header class="mcp-hero-header">
                <div class="mcp-hero-title">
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
                        {{ (paused ? 'settings.resumeService' : 'settings.pauseService') | mcpT }}
                    </button>
                    <button
                        class="mcp-panel-btn secondary"
                        type="button"
                        (click)="restart()"
                        [disabled]="restarting"
                        [attr.title]="restartButtonTitle"
                    >
                        <span
                            class="spinner-border spinner-border-sm me-1"
                            role="status"
                            aria-hidden="true"
                            *ngIf="restarting"
                        ></span>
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
                            <i class="fas fa-terminal" aria-hidden="true"></i
                            >{{ 'settings.lanePipe' | mcpT }}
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
                            <i class="fas fa-globe" aria-hidden="true"></i
                            >{{ 'settings.laneHttp' | mcpT }}
                        </h3>
                        <strong class="mcp-lane-status" [attr.data-state]="httpState">{{
                            httpLaneLabel
                        }}</strong>
                    </div>
                    <div class="mcp-lane-body">
                        <span
                            class="mcp-chip"
                            [class.idle]="!httpLive"
                            [attr.title]="
                                (httpLive ? 'settings.portChipTitle' : 'settings.httpChipIdleTitle')
                                    | mcpT
                            "
                        >
                            {{ 'settings.portChip' | mcpT }} <b>{{ httpPort }}</b>
                        </span>
                        <span
                            *ngIf="httpProcess.mcpUrl as url"
                            class="mcp-chip mcp-address"
                            [class.idle]="!httpLive"
                            [attr.title]="httpLive ? url : ('settings.httpChipIdleTitle' | mcpT)"
                        >
                            URL <code>{{ url }}</code>
                        </span>
                        <span
                            class="mcp-chip lan"
                            *ngIf="lanExposed"
                            [attr.title]="'config.lanWarning' | mcpT"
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

        <div
            *ngFor="let item of tabs"
            [id]="'mcp-pane-' + item.id"
            role="tabpanel"
            [attr.aria-labelledby]="'mcp-tab-' + item.id"
            [hidden]="tab !== item.id"
        >
            <ng-container *ngIf="tab === item.id" [ngSwitch]="tab">
                <tabby-mcp-config-tab *ngSwitchCase="'config'" #mcpConfig></tabby-mcp-config-tab>
                <tabby-mcp-clients-tab
                    *ngSwitchCase="'clients'"
                    (changed)="refreshBadges()"
                    (openConfig)="openNetworkSettings()"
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
    private tabChangePending = false;
    private destroyed = false;
    /** 客户端发出的导航请求由新建的配置组件消费。 */
    private openNetworkOnRender = false;

    @ViewChild('mcpConfig') set configView(page: TabbyMcpConfigTabComponent | undefined) {
        if (!page || !this.openNetworkOnRender) return;
        this.openNetworkOnRender = false;
        queueMicrotask(() => {
            if (!this.destroyed && this.tab === 'config') page.showNetworkSettings();
        });
    }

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

    /** 从接入卡片直接展开配置区的监听控件。 */
    openNetworkSettings(): void {
        this.openNetworkOnRender = true;
        void this.setTab('config');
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
            this.restarting = false;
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
