import { Component, NgZone, OnDestroy, ViewEncapsulation } from '@angular/core';
import { NgbActiveModal, NgbModal } from '@ng-bootstrap/ng-bootstrap';
import escapeRegExp from 'lodash/escapeRegExp';
import { Subscription } from 'rxjs';
import { ConfigService } from 'tabby-core';

import { isConfirmNonWhitelisted } from '../core/confirm-non-whitelisted';
import { sanitizeCommandText } from '../core/sanitize';
import {
    explainWhitelist,
    type WhitelistExplanation,
    type WhitelistSegment,
} from '../core/whitelist';
import { MCP_MODAL_STYLES, mcpModalOptions } from './modal-style';
import { editWhitelistRule } from './whitelistRuleModal.component';

/** 两个入口都读取当前生效的规则；从日志打开时立即检查记录中的原文。 */
export function openWhitelistTest(modal: NgbModal, options: { command?: string } = {}): void {
    const ref = modal.open(WhitelistTestModalComponent, {
        ...mcpModalOptions('primary', 'mcp-whitelist-test-title'),
        keyboard: true,
        size: 'lg',
    });
    if (options.command !== undefined) {
        const component = ref.componentInstance as WhitelistTestModalComponent;
        component.setCommand(options.command);
        component.previewCommand();
    }
    void ref.result.catch(() => {}); // Esc 关闭与点击关闭都无需调用方处理。
}

interface CommandPreview {
    text: string;
    modified: boolean;
    result: WhitelistExplanation;
}

@Component({
    selector: 'mcp-whitelist-test-modal',
    encapsulation: ViewEncapsulation.None,
    styles: [
        MCP_MODAL_STYLES,
        `
            .mcp-whitelist-test-body {
                max-height: calc(100vh - 10rem);
                overflow-y: auto;
            }
            .mcp-whitelist-test-body textarea,
            .mcp-whitelist-test-body code {
                font-family: var(--bs-font-monospace, monospace);
            }
            .mcp-whitelist-test-body code {
                white-space: pre-wrap;
                overflow-wrap: anywhere;
            }
            .mcp-whitelist-test-body table {
                width: 100%;
                table-layout: fixed;
            }
        `,
    ],
    template: `
        <div class="modal-header">
            <h5 id="mcp-whitelist-test-title" class="modal-title fs-6">
                <i class="fas fa-fw fa-terminal mcp-modal-title-icon" aria-hidden="true"></i>
                {{ 'whitelist.testCommand' | mcpT }}
            </h5>
        </div>
        <div class="modal-body mcp-whitelist-test-body">
            <div class="d-flex justify-content-between align-items-baseline gap-2 flex-wrap mb-1">
                <label for="mcp-whitelist-test" class="small">{{
                    'whitelist.testInput' | mcpT
                }}</label>
                <span class="small text-muted">{{
                    (confirmOutside
                        ? 'whitelist.testConfirmationOn'
                        : 'whitelist.testConfirmationOff'
                    ) | mcpT
                }}</span>
            </div>
            <textarea
                #commandInput
                id="mcp-whitelist-test"
                class="form-control"
                rows="3"
                spellcheck="false"
                ngbAutofocus
                [ngModel]="testCommand"
                (ngModelChange)="setCommand($event)"
                [placeholder]="'whitelist.testHint' | mcpT"
            ></textarea>
            <div aria-live="polite">
                <div class="mt-3" *ngIf="preview as p">
                    <div *ngIf="p.modified" class="small text-muted mb-1">
                        {{ 'whitelist.testCleaned' | mcpT }}
                        <code>{{ p.text.trim() ? p.text : ('whitelist.testBlank' | mcpT) }}</code>
                    </div>
                    <strong>{{ previewStatusKey | mcpT }}</strong>
                    <div class="small mt-1" *ngIf="p.result.policyReason as reason">
                        {{ 'whitelist.testReason.' + reason | mcpT }}
                    </div>
                    <div class="small mt-1" *ngIf="p.text.trim() && p.result.reason === 'empty'">
                        {{ 'whitelist.testNoSegments' | mcpT }}
                    </div>
                    <table class="table table-sm mt-2 mb-0" *ngIf="p.result.segments.length">
                        <thead>
                            <tr>
                                <th scope="col">{{ 'whitelist.testSegment' | mcpT }}</th>
                                <th scope="col">{{ 'whitelist.testRule' | mcpT }}</th>
                            </tr>
                        </thead>
                        <tbody>
                            <tr *ngFor="let segment of p.result.segments">
                                <td>
                                    <code>{{ segment.command }}</code>
                                </td>
                                <td>
                                    <code *ngIf="segment.matchedRule">{{
                                        segment.matchedRule
                                    }}</code>
                                    <ng-container *ngIf="!segment.matchedRule">
                                        <span class="text-warning">{{
                                            'whitelist.testMiss' | mcpT
                                        }}</span>
                                        <button
                                            *ngIf="p.result.reason === 'no-match'"
                                            type="button"
                                            class="btn btn-sm btn-outline-primary ms-1 mcp-whitelist-add-match"
                                            [disabled]="adding"
                                            (click)="addSegment(segment, commandInput)"
                                        >
                                            {{ 'whitelist.testAddRule' | mcpT }}
                                        </button>
                                    </ng-container>
                                </td>
                            </tr>
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
        <div class="modal-footer">
            <button type="button" class="btn btn-ghost" (click)="modal.close()">
                {{ 'common.close' | mcpT }}
            </button>
            <button type="button" class="btn btn-primary" (click)="previewCommand()">
                {{ 'whitelist.testMatch' | mcpT }}
            </button>
        </div>
    `,
})
export class WhitelistTestModalComponent implements OnDestroy {
    testCommand = '';
    preview: CommandPreview | null = null;
    /** 所有片段共用一个规则编辑弹窗，避免重复点击打开多个新增操作。 */
    adding = false;
    private readonly configChanges: Subscription;

    constructor(
        public modal: NgbActiveModal,
        private config: ConfigService,
        zone: NgZone,
        private dialogs: NgbModal,
    ) {
        this.configChanges = config.changed$.subscribe(() =>
            zone.run(() => {
                if (this.preview) this.previewCommand();
            }),
        );
    }

    /** 输入已改变时，清除上一条命令的结果。 */
    setCommand(text: string): void {
        this.testCommand = text;
        this.preview = null;
    }

    /** 复用真实终端写入的输入清理和白名单匹配，不触发终端或日志服务。 */
    previewCommand(): void {
        const { text, modified } = sanitizeCommandText(this.testCommand);
        const rules = this.config.store.tabbyMcp?.whitelist;
        this.preview = { text, modified, result: explainWhitelist(text, rules) };
    }

    /** 用参与匹配的完整片段生成字面匹配正则，用户在规则编辑弹窗中确认后才保存。 */
    async addSegment(segment: WhitelistSegment, commandInput?: HTMLTextAreaElement): Promise<void> {
        const result = this.preview?.result;
        if (
            this.adding ||
            result?.reason !== 'no-match' ||
            segment.matchedRule ||
            !result.segments.includes(segment)
        )
            return;
        this.adding = true;
        try {
            const exact = new RegExp(
                '^' + escapeRegExp(segment.matchText ?? segment.command) + '$',
            );
            const saved = await editWhitelistRule(this.dialogs, this.config, {
                initial: exact.toString(),
            });
            if (saved && !this.configChanges.closed && this.preview) {
                this.previewCommand();
                // 保存后原按钮会被匹配结果替换，在 NgbModal 完成默认焦点恢复后回到命令输入框。
                if (commandInput)
                    setTimeout(() => {
                        if (commandInput.isConnected) commandInput.focus({ preventScroll: true });
                    });
            }
        } finally {
            this.adding = false;
        }
    }

    get confirmOutside(): boolean {
        return isConfirmNonWhitelisted(this.config.store.tabbyMcp?.confirmNonWhitelisted);
    }

    get previewStatusKey(): string {
        if (!this.preview?.text.trim()) return 'whitelist.testEmpty';
        if (this.preview.result.allowed) return 'whitelist.testAllowed';
        return this.confirmOutside ? 'whitelist.testConfirm' : 'whitelist.testNoConfirm';
    }

    ngOnDestroy(): void {
        this.configChanges.unsubscribe();
    }
}
