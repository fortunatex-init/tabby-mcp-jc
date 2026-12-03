import { Component, Input, ViewEncapsulation } from '@angular/core';
import { NgbActiveModal } from '@ng-bootstrap/ng-bootstrap';

import { MCP_MODAL_STYLES } from './modal-style';
import { MCP_UI_STYLES } from './shared-ui-styles';

/** 一行差异的两侧保持对齐；空白占位不等于文件中的空行。 */
export interface SkillDiffRow {
    before: string | null;
    after: string | null;
    beforeNumber?: number;
    afterNumber?: number;
    changed: boolean;
}

/** 通过行级 LCS 对齐增删；大文件保留共同首尾，避免构造无界矩阵。 */
export function skillDiff(before: string | null, after: string): SkillDiffRow[] {
    const a = before === null ? [] : before.split('\n');
    const b = after.split('\n');
    const rows: SkillDiffRow[] = [];
    let ai = 0;
    let bi = 0;
    const equal = () =>
        rows.push({
            before: a[ai],
            after: b[bi],
            beforeNumber: ++ai,
            afterNumber: ++bi,
            changed: false,
        });
    const change = (endA: number, endB: number) => {
        while (ai < endA || bi < endB) {
            const row: SkillDiffRow = { before: null, after: null, changed: true };
            if (ai < endA) {
                row.before = a[ai];
                row.beforeNumber = ++ai;
            }
            if (bi < endB) {
                row.after = b[bi];
                row.afterNumber = ++bi;
            }
            rows.push(row);
        }
    };
    while (ai < a.length && bi < b.length && a[ai] === b[bi]) equal();
    let endA = a.length;
    let endB = b.length;
    while (endA > ai && endB > bi && a[endA - 1] === b[endB - 1]) {
        endA--;
        endB--;
    }
    const width = endB - bi + 1;
    const height = endA - ai + 1;
    if (width * height > 250000) {
        change(endA, endB);
    } else {
        const startA = ai;
        const startB = bi;
        const dp = new Uint32Array(width * height);
        for (let i = height - 2; i >= 0; i--) {
            for (let j = width - 2; j >= 0; j--) {
                dp[i * width + j] =
                    a[startA + i] === b[startB + j]
                        ? dp[(i + 1) * width + j + 1] + 1
                        : Math.max(dp[(i + 1) * width + j], dp[i * width + j + 1]);
            }
        }
        while (ai < endA && bi < endB) {
            if (a[ai] === b[bi]) {
                equal();
                continue;
            }
            let nextA = ai;
            let nextB = bi;
            while (nextA < endA && nextB < endB && a[nextA] !== b[nextB]) {
                const i = nextA - startA;
                const j = nextB - startB;
                if (dp[(i + 1) * width + j] >= dp[i * width + j + 1]) nextA++;
                else nextB++;
            }
            // 末尾没有共同锚点时，把剩余移除和新增并排，避免替换行被拆成两行。
            if (nextA === endA || nextB === endB) {
                nextA = endA;
                nextB = endB;
            }
            change(nextA, nextB);
        }
        change(endA, endB);
    }
    while (ai < a.length && bi < b.length) equal();
    return rows;
}

@Component({
    encapsulation: ViewEncapsulation.None,
    styles: [
        MCP_MODAL_STYLES,
        MCP_UI_STYLES,
        `
            .mcp-skill-review-meta {
                display: grid;
                grid-template-columns: auto minmax(0, 1fr);
                gap: 6px 14px;
                margin-bottom: 14px;
            }
            .mcp-skill-review-meta dd {
                margin: 0;
                overflow-wrap: anywhere;
                white-space: pre-wrap;
            }
            .mcp-skill-review-table {
                width: 100%;
                table-layout: fixed;
                border-collapse: collapse;
                font-size: 12px;
            }
            .mcp-skill-review-table td,
            .mcp-skill-review-table th {
                width: 50%;
                vertical-align: top;
                border: 1px solid var(--bs-border-color, rgba(127, 127, 127, 0.3));
                padding: 5px 8px;
            }
            .mcp-skill-review-table td {
                white-space: pre-wrap;
                overflow-wrap: anywhere;
            }
            .mcp-skill-review-table .removed {
                background: rgba(220, 53, 69, 0.16);
            }
            .mcp-skill-review-table .added {
                background: rgba(25, 135, 84, 0.2);
            }
            .mcp-skill-review-number {
                display: inline-block;
                min-width: 3em;
                margin-right: 6px;
                opacity: 0.55;
                user-select: none;
            }
            .mcp-skill-review-scroll {
                max-height: 55vh;
                overflow: auto;
            }
            .mcp-skill-review-table th {
                position: sticky;
                top: 0;
                background: var(--bs-body-bg);
                z-index: 1;
            }
        `,
    ],
    template: `
        <div class="modal-header py-2">
            <h5 id="mcp-skill-confirm-title" class="modal-title fs-6">
                <i class="fas fa-fw fa-file-signature mcp-modal-title-icon"></i
                >{{ (mode === 'upgrade' ? 'skills.upgradeTitle' : 'skills.confirmTitle') | mcpT }}
            </h5>
        </div>
        <div class="modal-body">
            <dl class="mcp-skill-review-meta small">
                <dt>{{ 'skills.source' | mcpT }}</dt>
                <dd>{{ source }}</dd>
                <dt>{{ 'skills.relativePath' | mcpT }}</dt>
                <dd class="mcp-mono">{{ relativePath }}</dd>
                <dt>{{ 'skills.description' | mcpT }}</dt>
                <dd>{{ description }}</dd>
            </dl>
            <div class="mcp-skill-review-scroll">
                <table class="mcp-skill-review-table mcp-mono">
                    <thead>
                        <tr>
                            <th>{{ 'skills.currentContent' | mcpT }}</th>
                            <th>{{ 'skills.proposedContent' | mcpT }}</th>
                        </tr>
                    </thead>
                    <tbody>
                        <tr *ngFor="let row of diffRows">
                            <td [class.removed]="row.changed && row.before !== null">
                                <span class="mcp-skill-review-number">{{ row.beforeNumber }}</span
                                >{{ row.before }}
                            </td>
                            <td [class.added]="row.changed && row.after !== null">
                                <span class="mcp-skill-review-number">{{ row.afterNumber }}</span
                                >{{ row.after }}
                            </td>
                        </tr>
                    </tbody>
                </table>
            </div>
            <p class="small mcp-dim mt-2 mb-0">{{ 'skills.reviewHint' | mcpT }}</p>
        </div>
        <div class="modal-footer">
            <button class="btn btn-ghost" (click)="modal.close(false)" ngbAutofocus>
                {{ (mode === 'upgrade' ? 'skills.keepCurrent' : 'skills.reject') | mcpT }}
            </button>
            <button class="btn btn-primary" (click)="modal.close(true)">
                {{ (mode === 'upgrade' ? 'skills.useUpdated' : 'skills.confirmSave') | mcpT }}
            </button>
        </div>
    `,
})
export class SkillConfirmModalComponent {
    @Input() source = '';
    @Input() relativePath = '';
    @Input() description = '';
    @Input() mode: 'save' | 'upgrade' = 'save';
    private before: string | null = null;
    private after = '';
    diffRows: SkillDiffRow[] = [];

    /** 属性赋值也会重算，兼容 NgbModal.open 后逐个写入 componentInstance。 */
    @Input() set currentContent(value: string | null) {
        this.before = value;
        this.refreshDiff();
    }
    get currentContent(): string | null {
        return this.before;
    }
    @Input() set proposedContent(value: string) {
        this.after = value;
        this.refreshDiff();
    }
    get proposedContent(): string {
        return this.after;
    }

    constructor(public modal: NgbActiveModal) {}

    private refreshDiff(): void {
        this.diffRows = skillDiff(this.before, this.after);
    }
}
