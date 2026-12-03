import { Component, ViewEncapsulation } from '@angular/core';
import { NgbActiveModal, NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { ConfigService } from 'tabby-core';

import { DEFAULT_WHITELIST, normalizeWhitelistRules, parseWhitelistRegex } from '../core/whitelist';
import { t } from '../i18n/t';
import { MCP_MODAL_STYLES, mcpModalOptions } from './modal-style';

/** index 标识要修改的原始数组项。仅有 initial 时是待用户确认的新增规则。 */
interface RuleEditOptions {
    index?: number;
    initial?: string;
    bulk?: boolean;
}

/** 读取时合并等价规则，显式空白名单保持为空。 */
export function configuredWhitelist(config: ConfigService): string[] {
    return normalizeWhitelistRules(config.store.tabbyMcp?.whitelist ?? DEFAULT_WHITELIST);
}

export function sameRules(a: string[], b: string[]): boolean {
    return a.length === b.length && a.every((rule, i) => rule === b[i]);
}

/** 仅保存实际改动。失败时回滚本次赋值，保留等待期间已收到的其他更新。 */
export async function saveWhitelist(config: ConfigService, next: string[]): Promise<void> {
    const normalized = normalizeWhitelistRules(next);
    if (sameRules(configuredWhitelist(config), normalized)) return;
    const settings = (config.store.tabbyMcp ??= {});
    const previous = settings.whitelist;
    settings.whitelist = normalized;
    try {
        await config.save();
    } catch (error) {
        if (sameRules(config.store.tabbyMcp?.whitelist ?? [], normalized))
            config.store.tabbyMcp.whitelist = previous;
        throw error;
    }
}

/** 所有新增、编辑和批量编辑都等用户明确保存后才写配置。 */
export async function editWhitelistRule(
    modal: NgbModal,
    config: ConfigService,
    options: RuleEditOptions = {},
): Promise<boolean> {
    const ref = modal.open(WhitelistRuleModalComponent, {
        ...mcpModalOptions('primary', 'mcp-whitelist-rule-title'),
        keyboard: true,
        size: options.bulk ? 'lg' : undefined,
    });
    (ref.componentInstance as WhitelistRuleModalComponent).initialize(config, options);
    try {
        return (await ref.result) === true;
    } catch {
        return false;
    }
}

@Component({
    selector: 'mcp-whitelist-rule-modal',
    encapsulation: ViewEncapsulation.None,
    styles: [
        MCP_MODAL_STYLES,
        `
            .mcp-rule-edit-body {
                max-height: calc(100vh - 10rem);
                overflow-y: auto;
            }
            .mcp-rule-edit-value {
                font-family: var(--bs-font-monospace, monospace);
                overflow-wrap: anywhere;
            }
        `,
    ],
    template: `
        <div class="modal-header">
            <h5 class="modal-title fs-6" id="mcp-whitelist-rule-title">
                {{
                    (bulk ? 'whitelist.bulk' : editing ? 'whitelist.editRule' : 'whitelist.addRule')
                        | mcpT
                }}
            </h5>
        </div>
        <div class="modal-body mcp-rule-edit-body">
            <label class="small mb-1" for="mcp-whitelist-rule-value">{{
                (bulk ? 'whitelist.onePerLine' : 'whitelist.ruleText') | mcpT
            }}</label>
            <textarea
                ngbAutofocus
                id="mcp-whitelist-rule-value"
                class="form-control mcp-rule-edit-value"
                [rows]="bulk ? 12 : 3"
                spellcheck="false"
                [ngModel]="value"
                (ngModelChange)="setValue($event)"
            ></textarea>
            <div class="small text-warning mt-1" *ngIf="invalidLines.length">
                {{ 'whitelist.invalidRegex' | mcpT: { lines: invalidLines.join(', ') } }}
            </div>
            <div class="small text-danger mt-2" *ngIf="error" role="alert">{{ error }}</div>
        </div>
        <div class="modal-footer">
            <button
                class="btn btn-outline-danger me-auto"
                type="button"
                *ngIf="editing"
                [disabled]="saving"
                (click)="commit(true)"
            >
                {{ 'whitelist.deleteRule' | mcpT }}
            </button>
            <button
                class="btn btn-ghost"
                type="button"
                [disabled]="saving"
                (click)="modal.dismiss()"
            >
                {{ 'common.cancel' | mcpT }}
            </button>
            <button
                class="btn btn-primary"
                type="button"
                [disabled]="saving || (!bulk && !value.trim())"
                (click)="commit()"
            >
                {{ 'whitelist.saveRule' | mcpT }}
            </button>
        </div>
    `,
})
export class WhitelistRuleModalComponent {
    value = '';
    bulk = false;
    editing = false;
    saving = false;
    error = '';
    invalidLines: number[] = [];
    private config: ConfigService;
    private baseline: string[];
    private index?: number;

    constructor(public modal: NgbActiveModal) {}

    /** 保存打开时的原顺序，以便区分用户草稿和其他窗口的修改。 */
    initialize(config: ConfigService, options: RuleEditOptions): void {
        this.config = config;
        this.baseline = [...configuredWhitelist(config)];
        this.index = options.index;
        this.bulk = options.bulk === true;
        this.editing = !this.bulk && this.index !== undefined;
        this.setValue(
            this.bulk
                ? this.baseline.join('\n')
                : this.editing
                  ? (this.baseline[this.index] ?? '')
                  : (options.initial ?? ''),
        );
    }

    setValue(value: string): void {
        this.value = value;
        this.error = '';
        this.invalidLines = [];
        value.split('\n').forEach((line, i) => {
            const rule = line.trim();
            if (rule.startsWith('/') && !parseWhitelistRegex(rule)) this.invalidLines.push(i + 1);
        });
    }

    /** 保存时重新读取当前数组，避免覆盖新增项或误改同名的另一条规则。 */
    async commit(remove = false): Promise<void> {
        if (this.saving || (remove && !this.editing)) return;
        const current = configuredWhitelist(this.config);
        let next = [...current];
        const rule = this.value.trim();
        if (this.bulk) {
            if (this.value === this.baseline.join('\n')) {
                this.modal.close(true);
                return;
            }
            next = normalizeWhitelistRules(this.value.split('\n'));
            if (!sameRules(current, this.baseline) && !sameRules(current, next)) {
                this.error = t('whitelist.editConflict');
                return;
            }
        } else {
            if (!remove && (!rule || /[\r\n]/.test(rule))) {
                this.error = t('whitelist.singleLine');
                return;
            }
            if (this.editing) {
                const original = this.baseline[this.index];
                let index = this.index;
                if (!sameRules(this.baseline, current)) {
                    // 同一原文有重复时，数组位置不是稳定标识，勿猜测用户选中的项。
                    const matches = current.indexOf(original);
                    index =
                        this.baseline.indexOf(original) === this.baseline.lastIndexOf(original) &&
                        matches === current.lastIndexOf(original)
                            ? matches
                            : -1;
                }
                if (index < 0 || original === undefined || current[index] !== original) {
                    this.error = t('whitelist.editConflict');
                    return;
                }
                if (remove) next.splice(index, 1);
                else if (this.value !== original) next[index] = rule;
            } else if (!current.includes(rule)) {
                next.push(rule);
            }
        }
        this.saving = true;
        try {
            await saveWhitelist(this.config, next);
            this.modal.close(true);
        } catch (error) {
            this.error = t('whitelist.saveFailed', {
                error: error instanceof Error ? error.message : String(error),
            });
        } finally {
            this.saving = false;
        }
    }
}
