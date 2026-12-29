import { Injectable, OnDestroy } from '@angular/core';
import { Subscription } from 'rxjs';
import { AppService, BaseTabComponent } from 'tabby-core';

import type { ActivityKind } from '../core/activity';
import { t } from '../i18n/t';
import { McpControlService } from './mcp-control.service';
import { TabRegistryService } from './tab-registry.service';

/** 淡出和标记移除共用同一时长，避免动画结束后仍占用标题空间。 */
const FLASH_MS = 3000;

/** 星光终端只用一个遮罩，避免 Tabby 主题的全局 SVG 样式干扰线条和镂空区域。 */
const SPARK_TERMINAL = encodeURIComponent(
    `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">
        <g fill="none" stroke="black" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 4.7H4.4A2.4 2.4 0 0 0 2 7.1v11.2a2.4 2.4 0 0 0 2.4 2.4h14.3a2.4 2.4 0 0 0 2.4-2.4V12"/>
            <path d="m6.3 9.4 3.2 3.2-3.2 3.2m6.2.1h3.6"/>
        </g>
        <path d="M18.45.65c.9 3.55 1.38 4.06 4.91 4.96.6.16.6.87 0 1.03-3.53.9-4.01 1.41-4.91 4.96-.16.6-.89.6-1.05 0-.9-3.55-1.38-4.06-4.91-4.96-.6-.16-.6-.87 0-1.03C16.02 4.71 16.5 4.2 17.4.65c.16-.6.89-.6 1.05 0Z"/>
    </svg>
`.trim(),
);

/** 只收窄带标记的标题，让标记紧跟文字。悬停时为 Tabby 的菜单和关闭按钮留出空间。 */
const BADGE_STYLES = `
    .tabs > tab-header > .name:has(+ .tabby-mcp-client-activity) {
        flex-grow: 0;
        -webkit-mask-image: none;
    }
    .tabs > tab-header > .tabby-mcp-client-activity {
        display: inline-block;
        align-self: center;
        flex: none;
        width: 16px;
        height: 16px;
        background: #60dfc2;
        mask: url("data:image/svg+xml,${SPARK_TERMINAL}") center / contain no-repeat;
        margin-left: 6px;
        -webkit-app-region: no-drag;
    }
    .tabs > tab-header:hover > .tabby-mcp-client-activity:has(~ .buttons button) {
        margin-right: 26px;
    }
    .tabs > tab-header:hover > .tabby-mcp-client-activity:has(~ .buttons button + button) {
        margin-right: 52px;
    }
    .tabs > tab-header > .tabby-mcp-client-activity[data-light] { background: #02796c; }
    @media (prefers-reduced-motion: no-preference) {
        @keyframes tabby-mcp-breathe {
            0%, 100% { opacity: 1; }
            50% { opacity: 0.68; }
        }
        @keyframes tabby-mcp-fade {
            0% { opacity: var(--tabby-mcp-fade-from, 1); }
            12%, 74% { opacity: 0.6; }
            100% { opacity: 0; }
        }
        .tabs > tab-header > .tabby-mcp-client-activity[data-active] {
            animation: tabby-mcp-breathe 2s ease-in-out infinite;
        }
        .tabs > tab-header > .tabby-mcp-client-activity:not([data-active]) {
            animation: tabby-mcp-fade ${FLASH_MS}ms ease-in-out forwards;
        }
    }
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
    /** 读写类型仅用于悬停提示和 MCP 活动查询，标签统一显示星光终端。 */
    operation: 'read' | 'write';
    /** 按最后一次结束时间对齐淡出进度，即使同一帧内连续发生多次短调用。 */
    endedAt?: number;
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
        const operation = ['write_terminal', 'upload_file', 'send_keys', 'close_tab'].includes(kind)
            ? 'write'
            : 'read';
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
            entry.endedAt = performance.now();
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
                operation: entry.operation,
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

    /** 并发读写共用一个图标，提示按操作类型分行列出客户端，保留无障碍说明。 */
    private updateBadge(badge: HTMLElement, entries: TabActivity[], light: boolean): void {
        const active = !entries[0].recent;
        const operations = [...new Set(entries.map(entry => entry.operation))];
        const label = operations
            .map(operation => {
                const clients = [
                    ...new Set(entries.filter(e => e.operation === operation).map(e => e.caller)),
                ];
                const key =
                    operation === 'write'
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
        badge.toggleAttribute('data-light', light);
        if (!active && badge.isConnected) this.prepareFade(badge, entries);
        badge.toggleAttribute('data-active', active);
        badge.style.opacity = active ? '1' : '0.6';
    }

    /** 呼吸中途结束时延续当前亮度，连续短调用则让已有淡出动画跟随最新结束时间。 */
    private prepareFade(badge: HTMLElement, entries: TabActivity[]): void {
        if (badge.hasAttribute('data-active')) {
            badge.style.setProperty('--tabby-mcp-fade-from', getComputedStyle(badge).opacity);
            return;
        }
        // 后台标签重绘或分屏中较早的提示过期时，不能重新开始完整的三秒动画。
        const lastEnd = Math.max(...entries.map(entry => entry.endedAt));
        for (const animation of badge.getAnimations()) {
            if ('animationName' in animation && animation.animationName === 'tabby-mcp-fade') {
                animation.currentTime = performance.now() - lastEnd;
            }
        }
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
