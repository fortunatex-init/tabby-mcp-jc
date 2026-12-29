import { Component, NgZone, OnDestroy } from '@angular/core';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { Subscription } from 'rxjs';
import { ConfigService } from 'tabby-core';

import { isConfirmNonWhitelisted } from '../../core/confirm-non-whitelisted';
import { DEFAULT_WHITELIST, parseWhitelistRegex } from '../../core/whitelist';
import { t } from '../../i18n/t';
import { ConfirmService } from '../../services/confirm.service';
import { ToastService } from '../../services/toast.service';
import {
    configuredWhitelist,
    editWhitelistRule,
    sameRules,
    saveWhitelist,
} from '../whitelistRuleModal.component';
import { openWhitelistTest } from '../whitelistTestModal.component';

interface RuleItem {
    /** 归一后规则数组的序号，分组不改变规则顺序。 */
    index: number;
    text: string;
}

interface RuleGroup {
    key: string;
    prefix?: string;
    rules: RuleItem[];
}

@Component({
    selector: 'tabby-mcp-whitelist-tab',
    template: `
        <header class="mcp-page-head">
            <h2>{{ 'settings.whitelist' | mcpT }}</h2>
            <div class="mcp-page-actions">
                <button type="button" class="btn btn-sm btn-outline-secondary" (click)="editRule()">
                    <i class="fas fa-plus me-1" aria-hidden="true"></i
                    >{{ 'whitelist.addRule' | mcpT }}
                </button>
                <button type="button" class="btn btn-sm btn-primary" (click)="openTest()">
                    <i class="fas fa-terminal me-1" aria-hidden="true"></i
                    >{{ 'whitelist.testCommand' | mcpT }}
                </button>
            </div>
        </header>
        <div class="mcp-cfg-section mcp-wl-policy">
            <div class="mcp-cfg-row">
                <div>
                    <label class="form-check-label mcp-pointer" for="cmcp-confirm">{{
                        'config.confirmOutside' | mcpT
                    }}</label>
                    <div class="mcp-cfg-help" id="cmcp-confirm-help">
                        {{ 'config.confirmHelp' | mcpT }}
                    </div>
                </div>
                <div class="form-check form-switch mb-0">
                    <input
                        type="checkbox"
                        role="switch"
                        class="form-check-input"
                        id="cmcp-confirm"
                        aria-describedby="cmcp-confirm-help"
                        [checked]="confirmNonWhitelisted"
                        [disabled]="confirmationSaving"
                        (change)="changeConfirmation($event)"
                    />
                </div>
            </div>
        </div>
        <section class="mcp-wl-panel" [attr.aria-label]="'whitelist.rulesTitle' | mcpT">
            <div class="mcp-wl-body">
                <mcp-ui-state
                    *ngIf="!rules.length"
                    kind="empty"
                    titleKey="whitelist.emptyTitle"
                    hintKey="whitelist.emptyWarning"
                    icon="fa-shield-alt"
                ></mcp-ui-state>
                <section
                    *ngFor="let group of groups; trackBy: groupKey"
                    class="mcp-wl-group"
                    [class.patterns]="group.key === 'regex'"
                >
                    <button
                        type="button"
                        class="mcp-wl-label"
                        (click)="toggleGroup(group.key)"
                        [attr.aria-expanded]="!collapsed.has(group.key)"
                    >
                        <i
                            class="fas"
                            [class.fa-chevron-down]="!collapsed.has(group.key)"
                            [class.fa-chevron-right]="collapsed.has(group.key)"
                            aria-hidden="true"
                        ></i>
                        <span>{{
                            group.prefix ||
                                ((group.key === 'regex'
                                    ? 'whitelist.regexGroup'
                                    : 'whitelist.simpleGroup'
                                ) | mcpT)
                        }}</span>
                        <small
                            class="mcp-wl-summary"
                            *ngIf="group.key === 'regex' && collapsed.has(group.key)"
                            >{{ 'whitelist.countPill' | mcpT: { n: group.rules.length } }}</small
                        >
                    </button>
                    <span
                        class="mcp-wl-summary"
                        *ngIf="group.key !== 'regex' && collapsed.has(group.key)"
                        >{{ 'whitelist.countPill' | mcpT: { n: group.rules.length } }}</span
                    >
                    <div class="mcp-wl-items" *ngIf="!collapsed.has(group.key)">
                        <button
                            type="button"
                            class="mcp-wl-rule"
                            *ngFor="let item of group.rules"
                            (click)="editRule(item.index, item.text)"
                        >
                            {{ item.text }}
                        </button>
                    </div>
                </section>
            </div>
            <footer class="mcp-wl-bottom">
                <button class="mcp-wl-btn" type="button" (click)="editBulk()">
                    {{ 'whitelist.bulk' | mcpT }}
                </button>
                <button class="mcp-wl-link" type="button" (click)="reset()">
                    {{ 'whitelist.restore' | mcpT }}
                </button>
                <span class="mcp-wl-total">{{
                    'whitelist.countPill' | mcpT: { n: rules.length }
                }}</span>
            </footer>
        </section>
        <details class="mcp-wl-help">
            <summary>{{ 'whitelist.syntax' | mcpT }}</summary>
            <p class="mt-1 mb-0">{{ 'whitelist.groupHint' | mcpT }}</p>
            <p class="mt-1 mb-0" [innerHTML]="'whitelist.help' | mcpT"></p>
        </details>
    `,
    styles: [
        `
            .mcp-wl-policy .mcp-cfg-row {
                border-top: 0;
            }
            .mcp-wl-panel {
                --wl-base: var(--bs-body-bg, #151923);
                --wl-border: color-mix(in srgb, var(--wl-base) 59%, #6e8bc8);
                --wl-line: color-mix(in srgb, var(--wl-base) 73%, #6e8bc8);
                --wl-ink: var(--bs-body-color, #e4edff);
                --wl-muted: color-mix(in srgb, var(--wl-ink) 78%, var(--wl-base));
                --wl-accent: color-mix(in srgb, var(--bs-primary, #6e9aff) 68%, var(--wl-ink));
                --wl-panel: color-mix(in srgb, var(--wl-base) 87%, #456ab0);
                --wl-chip: color-mix(in srgb, var(--wl-base) 78%, #5578b5);
                --wl-chip-hover: color-mix(in srgb, var(--wl-base) 66%, #5578b5);
                --wl-pattern-accent: #937bd1;
                min-width: 0;
                overflow: hidden;
                border: 1px solid var(--wl-border);
                border-radius: var(--mcp-panel-radius, 10px);
                color: var(--wl-ink);
                background: var(--wl-panel);
            }
            .mcp-wl-bottom {
                display: flex;
                align-items: center;
                flex-wrap: wrap;
                gap: 8px 12px;
                padding: 12px 14px;
            }
            .mcp-wl-btn,
            .mcp-wl-link,
            .mcp-wl-label,
            .mcp-wl-rule {
                cursor: pointer;
                font: inherit;
            }
            .mcp-wl-btn {
                display: inline-flex;
                align-items: center;
                gap: 6px;
                padding: 4px 9px;
                border: 1px solid var(--wl-border);
                border-radius: 5px;
                background: var(--wl-chip);
                color: var(--wl-ink);
                font-size: 12px;
                line-height: 1.5;
            }
            .mcp-wl-btn:hover {
                background: var(--wl-chip-hover);
            }
            .mcp-wl-panel button:focus-visible {
                outline: 2px solid var(--wl-accent);
                outline-offset: 2px;
            }
            .mcp-wl-body {
                padding: 12px 14px;
            }
            .mcp-wl-summary,
            .mcp-wl-total {
                color: var(--wl-muted);
                font-size: 12px;
            }
            .mcp-wl-group {
                display: grid;
                grid-template-columns: minmax(64px, 7.5em) minmax(0, 1fr);
                gap: 4px 10px;
                align-items: start;
                padding: 8px 0;
                border-bottom: 1px solid var(--wl-line);
            }
            .mcp-wl-group:last-child {
                padding-bottom: 0;
                border-bottom: 0;
            }
            .mcp-wl-label {
                display: flex;
                align-items: baseline;
                gap: 7px;
                text-align: start;
                padding: 3px 0;
                min-width: 0;
                border: 0;
                background: transparent;
                color: var(--wl-ink);
                font-size: 13px;
                font-weight: 600;
                overflow-wrap: anywhere;
            }
            .mcp-wl-label i {
                flex: 0 0 9px;
                font-size: 9px;
                color: var(--wl-accent);
            }
            .mcp-wl-items {
                display: flex;
                flex-wrap: wrap;
                gap: 5px;
                min-width: 0;
            }
            .mcp-wl-rule {
                max-width: 100%;
                padding: 3px 7px;
                border: 1px solid var(--wl-border);
                border-radius: 5px;
                background: var(--wl-chip);
                color: var(--wl-ink);
                font:
                    13px/1.45 'Cascadia Mono',
                    Consolas,
                    monospace;
                overflow-wrap: anywhere;
                white-space: pre-wrap;
                text-align: start;
            }
            .mcp-wl-rule:hover {
                border-color: var(--wl-accent);
                background: var(--wl-chip-hover);
            }
            .mcp-wl-group.patterns {
                grid-template-columns: minmax(0, 1fr);
            }
            .patterns .mcp-wl-items {
                display: grid;
                gap: 6px;
            }
            .patterns .mcp-wl-rule {
                width: 100%;
                padding: 6px 9px;
                border-color: color-mix(in srgb, var(--wl-base) 67%, var(--wl-pattern-accent));
                border-inline-start: 2px solid var(--wl-pattern-accent);
                background: color-mix(in srgb, var(--wl-base) 87%, var(--wl-pattern-accent));
            }
            .patterns .mcp-wl-rule:hover {
                background: color-mix(in srgb, var(--wl-base) 76%, var(--wl-pattern-accent));
                border-color: var(--wl-pattern-accent);
            }
            .mcp-wl-summary {
                align-self: center;
            }
            .mcp-wl-bottom {
                border-top: 1px solid var(--wl-line);
                padding-top: 9px;
                padding-bottom: 9px;
            }
            .mcp-wl-link {
                padding: 2px 0;
                border: 0;
                color: var(--wl-ink);
                background: transparent;
                font-size: 12px;
            }
            .mcp-wl-link:hover {
                text-decoration: underline;
            }
            .mcp-wl-total {
                margin-inline-start: auto;
            }
            .mcp-wl-help {
                margin-top: 8px;
                font-size: 12px;
            }
            .mcp-wl-help summary {
                cursor: pointer;
            }
            @media (max-width: 480px) {
                .mcp-wl-bottom,
                .mcp-wl-body {
                    padding-inline: 9px;
                }
                .mcp-wl-group {
                    grid-template-columns: minmax(56px, 5em) minmax(0, 1fr);
                    gap: 5px;
                }
            }
        `,
    ],
})
export class TabbyMcpWhitelistTabComponent implements OnDestroy {
    rules: string[] = [];
    groups: RuleGroup[] = [];
    /** 首次打开时收起正则分组，用户展开后在当前页面保留状态。 */
    readonly collapsed = new Set<string>(['regex']);
    /** 一次保存完成前锁住全局确认开关，避免快速切换导致写入倒序。 */
    confirmationSaving = false;
    private readonly configChanges: Subscription;

    constructor(
        private config: ConfigService,
        private toast: ToastService,
        private confirm: ConfirmService,
        private modal: NgbModal,
        private zone: NgZone,
    ) {
        this.refresh();
        this.configChanges = this.config.changed$.subscribe(() =>
            this.zone.run(() => this.refresh()),
        );
    }

    get confirmNonWhitelisted(): boolean {
        return isConfirmNonWhitelisted(this.config.store.tabbyMcp?.confirmNonWhitelisted);
    }

    /** 仍保存原有全局字段；失败时恢复开关与未落盘的值。 */
    async changeConfirmation(event: Event): Promise<void> {
        const input = event.target as HTMLInputElement;
        const enabled = input.checked;
        if (this.confirmationSaving || enabled === this.confirmNonWhitelisted) {
            input.checked = this.confirmNonWhitelisted;
            return;
        }
        const settings = (this.config.store.tabbyMcp ??= {});
        const previous = settings.confirmNonWhitelisted;
        settings.confirmNonWhitelisted = enabled;
        this.confirmationSaving = true;
        try {
            await this.config.save();
        } catch (error) {
            if (
                this.config.store.tabbyMcp === settings &&
                settings.confirmNonWhitelisted === enabled
            ) {
                if (previous === undefined) delete settings.confirmNonWhitelisted;
                else settings.confirmNonWhitelisted = previous;
            }
            input.checked = this.confirmNonWhitelisted;
            this.toast.error(
                t('whitelist.confirmationSaveFailed', {
                    error: error instanceof Error ? error.message : String(error),
                }),
            );
        } finally {
            // 配置广播可能先于保存完成，成功和回滚后都要立即解除开关禁用。
            this.zone.run(() => {
                this.confirmationSaving = false;
            });
        }
    }

    /** 按完整首词归类，正则沿用匹配器识别语法。 */
    private refresh(): void {
        const current = configuredWhitelist(this.config);
        if (sameRules(this.rules, current)) return;
        this.rules = [...current];
        const simple: RuleGroup = { key: 'simple', rules: [] };
        const patterns: RuleGroup = { key: 'regex', rules: [] };
        const prefixes = new Map<string, RuleGroup>();
        this.rules.forEach((text, index) => {
            const item = { text, index };
            const rule = text.trim();
            if (parseWhitelistRegex(rule)) {
                patterns.rules.push(item);
                return;
            }
            const prefix = rule.match(/^(\S+)\s+\S/);
            if (!prefix) {
                simple.rules.push(item);
                return;
            }
            const key = prefix[1];
            if (!prefixes.has(key))
                prefixes.set(key, { key: 'prefix:' + key, prefix: key, rules: [] });
            prefixes.get(key).rules.push(item);
        });
        this.groups = [simple, ...prefixes.values(), patterns].filter(group => group.rules.length);
    }

    groupKey(_index: number, group: RuleGroup): string {
        return group.key;
    }

    toggleGroup(key: string): void {
        if (this.collapsed.has(key)) this.collapsed.delete(key);
        else this.collapsed.add(key);
    }

    openTest(): void {
        openWhitelistTest(this.modal);
    }

    /** 按规则在归一后的名单中的位置编辑，列表过时则重新读取。 */
    async editRule(index?: number, expected?: string): Promise<void> {
        if (expected !== undefined && configuredWhitelist(this.config)[index] !== expected) {
            this.refresh();
            this.toast.warning(t('whitelist.editConflict'));
            return;
        }
        if (await editWhitelistRule(this.modal, this.config, { index })) this.refresh();
    }

    async editBulk(): Promise<void> {
        if (await editWhitelistRule(this.modal, this.config, { bulk: true })) this.refresh();
    }

    /** 恢复属于整表替换；确认期间名单发生变化时保留新的配置。 */
    async reset(): Promise<void> {
        const before = [...configuredWhitelist(this.config)];
        const ok = await this.confirm.ask(
            t('whitelist.restoreTitle'),
            t('whitelist.restoreBody', { before: before.length, after: DEFAULT_WHITELIST.length }),
            t('whitelist.restore'),
            'danger',
        );
        if (!ok) return;
        if (!sameRules(before, configuredWhitelist(this.config))) {
            this.toast.warning(t('whitelist.editConflict'));
            return;
        }
        try {
            await saveWhitelist(this.config, [...DEFAULT_WHITELIST]);
            this.refresh();
            this.toast.success(
                t('whitelist.savedCount', {
                    before: before.length,
                    after: DEFAULT_WHITELIST.length,
                }),
                'whitelist.restored',
            );
        } catch (error) {
            this.toast.error(
                t('whitelist.saveFailed', {
                    error: error instanceof Error ? error.message : String(error),
                }),
            );
        }
    }

    ngOnDestroy(): void {
        this.configChanges.unsubscribe();
    }
}
