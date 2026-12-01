import { Component, Input, ViewEncapsulation } from '@angular/core';
import { NgbActiveModal } from '@ng-bootstrap/ng-bootstrap';

import { MCP_MODAL_STYLES } from './modal-style';
import { MCP_UI_STYLES } from './shared-ui-styles';
import { t } from '../i18n/t';

/** 新建与重命名共用输入结构；文件写入及草稿保护由调用方负责。 */
export interface SkillCreateRequest {
    kind: 'file' | 'directory';
    name: string;
}

@Component({
    encapsulation: ViewEncapsulation.None,
    styles: [MCP_MODAL_STYLES, MCP_UI_STYLES],
    template: `
        <form (ngSubmit)="confirm()">
            <div class="modal-header py-2">
                <h5 class="modal-title fs-6">
                    <i
                        class="fas fa-fw mcp-modal-title-icon"
                        [class.fa-plus]="mode === 'create'"
                        [class.fa-pen]="mode === 'rename'"
                    ></i
                    >{{ (mode === 'rename' ? 'skills.rename' : 'skills.create') | mcpT }}
                </h5>
            </div>
            <div class="modal-body">
                <div class="small mb-3">
                    {{ 'skills.parentDirectory' | mcpT }}
                    <code>{{ parentPath ? 'skills/' + parentPath : 'skills/' }}</code>
                </div>
                <div class="small mb-3" *ngIf="mode === 'rename'">
                    {{ 'skills.originalName' | mcpT }} <code>{{ originalName }}</code>
                </div>
                <ng-container *ngIf="mode === 'create'">
                    <label class="small mb-1" for="mcp-skill-create-kind">{{
                        'skills.createKind' | mcpT
                    }}</label>
                    <select
                        id="mcp-skill-create-kind"
                        name="kind"
                        class="form-select form-select-sm mb-3"
                        [(ngModel)]="kind"
                        (ngModelChange)="error = ''"
                    >
                        <option value="file">{{ 'skills.markdownFile' | mcpT }}</option>
                        <option value="directory">{{ 'skills.folder' | mcpT }}</option>
                    </select>
                </ng-container>
                <label class="small mb-1" for="mcp-skill-create-name">{{
                    'skills.name' | mcpT
                }}</label>
                <input
                    id="mcp-skill-create-name"
                    name="name"
                    class="form-control form-control-sm"
                    [(ngModel)]="name"
                    (ngModelChange)="error = ''"
                    [placeholder]="kind === 'file' ? 'example.md' : ''"
                    autocomplete="off"
                    ngbAutofocus
                />
                <p class="small text-danger mb-0 mt-2" *ngIf="error" role="alert">{{ error }}</p>
            </div>
            <div class="modal-footer">
                <button type="button" class="btn btn-ghost" (click)="modal.dismiss()">
                    {{ 'skills.cancel' | mcpT }}
                </button>
                <button type="submit" class="btn btn-primary" [disabled]="!name.trim()">
                    {{ (mode === 'rename' ? 'skills.rename' : 'skills.create') | mcpT }}
                </button>
            </div>
        </form>
    `,
})
export class SkillCreateModalComponent {
    @Input() parentPath = '';
    @Input() mode: 'create' | 'rename' = 'create';
    @Input() kind: 'file' | 'directory' = 'file';
    @Input() name = '';
    @Input() originalName = '';
    error = '';

    constructor(public modal: NgbActiveModal) {}

    /** 先校验单个名称，再为新建的 Markdown 文件补齐后缀。 */
    confirm(): void {
        let name = this.name.trim();
        if (!name || name === '.' || name === '..' || /[\\/]/.test(name)) {
            this.error = t('skills.invalidName');
            return;
        }
        if (this.kind === 'file' && !/\.md$/i.test(name)) {
            if (this.mode === 'rename') {
                this.error = t('skills.markdownNameRequired');
                return;
            }
            name += '.md';
        }
        this.modal.close({ kind: this.kind, name } satisfies SkillCreateRequest);
    }
}
