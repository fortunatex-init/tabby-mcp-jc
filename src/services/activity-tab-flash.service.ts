import { Injectable, OnDestroy } from '@angular/core';
import { Subscription } from 'rxjs';
import { AppService, BaseTabComponent } from 'tabby-core';

import type { ActivityKind } from '../core/activity';
import { t } from '../i18n/t';
import { McpControlService } from './mcp-control.service';
import { TabRegistryService } from './tab-registry.service';

const FLASH_MS = 3000;

/** 仅将内置矢量图作为遮罩，避免 Tabby 主题对 SVG 路径的全局填色影响线条。 */
function activityMask(shapes: string): string {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="black" stroke-width="2.1" stroke-linecap="round">${shapes}</svg>`;
    return `url("data:image/svg+xml,${encodeURIComponent(svg)}") center / contain no-repeat`;
}

const SCREEN = activityMask(`
    <rect x="1.85" y="3.35" width="20.3" height="14.4" rx="2.15"/>
    <path d="M6.25 8.25h11.5m-11.5 4.4h7M12 17.9V21m-4.5 0h9"/>
`);
const KEYBOARD = activityMask(`
    <rect x="1.4" y="4.5" width="21.2" height="15" rx="2.3"/>
    <path d="M5.2 8.6h.25m4.2 0h.25m4.2 0h.25m4.2 0h.25M5.2 12.15h.25m4.2 0h.25m4.2 0h.25m4.2 0h.25M8 15.8h8" stroke-width="2.15"/>
`);

/** 只收窄带标记的标题，让标记紧跟文字。悬停时为 Tabby 的菜单和关闭按钮留出空间。 */
const BADGE_STYLES = `
    .tabs > tab-header > .name:has(+ .tabby-mcp-client-activity) {
        flex-grow: 0;
        -webkit-mask-image: none;
    }
    .tabs > tab-header > .tabby-mcp-client-activity {
        display: inline-flex;
        align-self: center;
        flex: none;
        gap: 4px;
        margin-left: 6px;
        -webkit-app-region: no-drag;
    }
    .tabs > tab-header:hover > .tabby-mcp-client-activity:has(~ .buttons button) {
        margin-right: 26px;
    }
    .tabs > tab-header:hover > .tabby-mcp-client-activity:has(~ .buttons button + button) {
        margin-right: 52px;
    }
    .tabby-mcp-client-activity[data-operation~="screen"]::before {
        content: "";
        width: 16px;
        height: 16px;
        background: #60dfc2;
        mask: ${SCREEN};
    }
    .tabby-mcp-client-activity[data-operation~="keyboard"]::after {
        content: "";
        width: 16px;
        height: 16px;
        background: #ffb966;
        mask: ${KEYBOARD};
    }
    .tabby-mcp-client-activity[data-light]::before { background: #067765; }
    .tabby-mcp-client-activity[data-light]::after { background: #b15406; }
`;

/** Tabby 可以单独切换终端配色，按实际窗口背景选用深色或浅色线条。 */
function lightBackground(): boolean {
    const rgb = getComputedStyle(document.body)
        .backgroundColor.match(/[\d.]+/g)
        ?.map(Number);
    if (!rgb || rgb.length < 3 || rgb[3] === 0) return false;
    return rgb[0] * 0.299 + rgb[1] * 0.587 + rgb[2] * 0.114 > 150;
}

/** 活跃请求不设过期时间。短调用结束后沿用三秒提示，以浅色图标区分。 */
interface TabActivity {
    tabId: string;
    caller: string;
    /** 按请求记录开始时间，列表查询不延长占用状态。 */
    started: number;
    /** 写入命令和上传文件显示键盘，查看、等待、下载及连接操作显示屏幕。 */
    operation: 'screen' | 'keyboard';
    recent?: ReturnType<typeof setTimeout>;
}

/** 标记终端读写活动，不改写 Tabby 的连接图标、颜色、标题或恢复数据。 */
@Injectable({ providedIn: 'root' })
export class ActivityTabFlashService implements OnDestroy {
    private readonly subscriptions = new Subscription();
    private readonly entries = new Set<TabActivity>();
    private readonly badges = new Map<HTMLElement, HTMLElement>();
    private readonly styles = document.createElement('style');
    private paintTimer?: ReturnType<typeof setTimeout>;
    private headerObserver?: MutationObserver;

    constructor(
        private app: AppService,
        private registry: TabRegistryService,
        control: McpControlService,
    ) {
        this.styles.textContent = BADGE_STYLES;
        document.head.appendChild(this.styles);
        this.subscriptions.add(this.app.tabsChanged$.subscribe(() => this.schedule()));
        this.subscriptions.add(control.cancelWaits$.subscribe(() => this.clear()));
    }

    /** 对每次调用单独计数，某个等待结束不能覆盖同标签上其他客户端的状态。 */
    begin(tabId: string, kind: ActivityKind, caller = 'AI'): (() => void) | undefined {
        if (!this.registry.get(tabId)) return;
        const operation =
            kind === 'write_terminal' || kind === 'upload_file' ? 'keyboard' : 'screen';
        const entry: TabActivity = { tabId, caller, operation, started: Date.now() };
        this.entries.add(entry);
        this.schedule();
        return () => {
            if (!this.entries.has(entry) || entry.recent) return;
            // 短操作连续发生时只保留最后结束的一次，避免把先前的操作显示为并发。
            for (const prior of this.entries) {
                if (prior.tabId === tabId && prior.recent) {
                    clearTimeout(prior.recent);
                    this.entries.delete(prior);
                }
            }
            entry.recent = setTimeout(() => {
                this.entries.delete(entry);
                this.schedule();
            }, FLASH_MS);
            this.schedule();
        };
    }

    /** 列表只报告当前终端正在进行的调用，排除淡出图标与同一分屏的其他终端。 */
    current(tabId: string) {
        const now = Date.now();
        const [latest, ...others] = [...this.entries]
            .reverse()
            .filter(entry => entry.tabId === tabId && !entry.recent)
            .map(entry => ({
                client: entry.caller,
                operation: entry.operation === 'keyboard' ? 'write' : 'read',
                duration_ms: Math.max(0, now - entry.started),
            }));
        return latest ? { ...latest, ...(others.length ? { concurrent: others } : {}) } : null;
    }

    /** 合并同一轮更新。窗口最小化后可能停止动画帧，使用任务队列保持后台标签状态同步。 */
    private schedule(): void {
        if (this.paintTimer !== undefined) return;
        if (!this.entries.size && !this.badges.size) {
            this.headerObserver?.disconnect();
            return;
        }
        this.paintTimer = setTimeout(() => {
            this.paintTimer = undefined;
            this.render();
        }, 0);
    }

    /** Tabby 按 app.tabs 顺序渲染 tab-header，分屏终端合并到对应的顶层标签。 */
    private render(): void {
        const headers = document.querySelectorAll<HTMLElement>('.tabs > tab-header');
        const groups = new Map<BaseTabComponent, TabActivity[]>();
        for (const entry of this.entries) {
            const tab = this.registry.get(entry.tabId);
            if (!tab) {
                clearTimeout(entry.recent);
                this.entries.delete(entry);
                continue;
            }
            const parent = tab.topmostParent ?? tab;
            if (!groups.has(parent)) groups.set(parent, []);
            groups.get(parent).push(entry);
        }
        const used = new Set<HTMLElement>();
        // 拖动或关闭动画期间，DOM 和宿主顺序可能暂时不一致，避免在其他连接上显示。
        this.headerObserver?.disconnect();
        if (groups.size && headers.length !== this.app.tabs.length) {
            const container = document.querySelector('.tabs');
            if (container) {
                this.headerObserver ??= new MutationObserver(() => this.schedule());
                this.headerObserver.observe(container, { childList: true });
            }
        }
        if (headers.length === this.app.tabs.length) {
            const light = lightBackground();
            this.app.tabs.forEach((tab, index) => {
                const group = groups.get(tab);
                const header = headers[index];
                const name = header.querySelector(':scope > .name');
                if (!group || !name) return;
                const current = group.filter(item => !item.recent);
                const badge = this.badges.get(header) ?? document.createElement('span');
                this.updateBadge(badge, current.length ? current : group, light);
                if (name.nextElementSibling !== badge) name.after(badge);
                this.badges.set(header, badge);
                used.add(header);
            });
        }
        for (const [header, badge] of this.badges) {
            if (used.has(header)) continue;
            badge.remove();
            this.badges.delete(header);
        }
    }

    /** 同类请求共用一个图标，读写同时进行时并排显示，客户端名称仅放在提示中。 */
    private updateBadge(badge: HTMLElement, entries: TabActivity[], light: boolean): void {
        const active = !entries[0].recent;
        const operations = [...new Set(entries.map(entry => entry.operation))];
        const label = operations
            .map(operation => {
                const clients = [
                    ...new Set(entries.filter(e => e.operation === operation).map(e => e.caller)),
                ];
                const key =
                    operation === 'keyboard'
                        ? active
                            ? 'activity.writing'
                            : 'activity.wrote'
                        : active
                          ? 'activity.operating'
                          : 'activity.recent';
                return t(key, { clients: clients.join(', ') });
            })
            .join('\n');
        badge.className = 'tabby-mcp-client-activity';
        badge.title = label;
        badge.setAttribute('role', 'img');
        badge.setAttribute('aria-label', label);
        badge.setAttribute('data-operation', operations.join(' '));
        badge.toggleAttribute('data-light', light);
        badge.style.opacity = active ? '1' : '0.6';
    }

    /** 暂停或销毁时立即移除所有标记，忽略随后返回的旧请求。 */
    private clear(): void {
        clearTimeout(this.paintTimer);
        this.paintTimer = undefined;
        this.headerObserver?.disconnect();
        for (const entry of this.entries) clearTimeout(entry.recent);
        this.entries.clear();
        for (const badge of this.badges.values()) badge.remove();
        this.badges.clear();
    }

    ngOnDestroy(): void {
        this.subscriptions.unsubscribe();
        this.clear();
        this.styles.remove();
    }
}
