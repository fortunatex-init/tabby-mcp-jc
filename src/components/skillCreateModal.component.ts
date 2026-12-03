import { Component, Input, ViewEncapsulation } from '@angular/core';
import { NgbActiveModal } from '@ng-bootstrap/ng-bootstrap';

import { MCP_MODAL_STYLES } from './modal-style';
import { MCP_UI_STYLES } from './shared-ui-styles';
import { t } from '../i18n/t';

/** 新建与编辑节点共用输入结构；文件写入及草稿保护由调用方负责。 */
export interface SkillCreateRequest {
    kind: 'file' | 'directory';
    name: string;
    /** 选中的目标父目录。空字符串表示技能根目录。 */
    parentPath: string;
}

/** 新建和编辑均可选择上级文件夹，节点类型仅在新建时可选。 */
@Component({
    encapsulation: ViewEncapsulation.None,
    styles: [MCP_MODAL_STYLES, MCP_UI_STYLES],
    template: `
        <form (ngSubmit)="confirm()">
            <div class="modal-header py-2">
                <h5 id="mcp-skill-create-title" class="modal-title fs-6">
                    <i
                        class="fas fa-fw mcp-modal-title-icon"
                        [class.fa-plus]="mode === 'create'"
                        [class.fa-pen]="mode === 'edit'"
                    ></i
                    >{{ (mode === 'edit' ? 'skills.edit' : 'skills.create') | mcpT }}
                </h5>
            </div>
            <div class="modal-body">
                <label class="small mb-1" for="mcp-skill-parent">{{
                    'skills.parentDirectory' | mcpT
                }}</label>
                <select
                    id="mcp-skill-parent"
                    name="parentPath"
                    class="form-select form-select-sm mb-3"
                    [(ngModel)]="parentPath"
                    (ngModelChange)="error = ''"
                >
                    <option *ngFor="let directory of parentDirectories" [ngValue]="directory">
                        {{ directory ? 'skills/' + directory : 'skills/' }}
                    </option>
                </select>
                <div class="small mb-3" *ngIf="mode === 'edit'">
                    {{ 'skills.nodeKind' | mcpT }}
                    {{ (kind === 'file' ? 'skills.markdownFile' : 'skills.folder') | mcpT }}
                </div>
                <div class="small mb-3" *ngIf="mode === 'edit'">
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
                <div [class.input-group]="fileSuffix" [class.input-group-sm]="fileSuffix">
                    <input
                        id="mcp-skill-create-name"
                        name="name"
                        class="form-control form-control-sm"
                        [(ngModel)]="name"
                        (ngModelChange)="error = ''"
                        [placeholder]="fileSuffix ? 'example' : kind === 'file' ? 'example.md' : ''"
                        [attr.aria-describedby]="fileSuffix ? 'mcp-skill-suffix' : null"
                        autocomplete="off"
                        ngbAutofocus
                    />
                    <span *ngIf="fileSuffix" id="mcp-skill-suffix" class="input-group-text">{{
                        fileSuffix
                    }}</span>
                </div>
                <p class="small text-danger mb-0 mt-2" *ngIf="error" role="alert">{{ error }}</p>
            </div>
            <div class="modal-footer">
                <button type="button" class="btn btn-ghost" (click)="modal.dismiss()">
                    {{ 'skills.cancel' | mcpT }}
                </button>
                <button type="submit" class="btn btn-primary" [disabled]="!resolvedName">
                    {{ (mode === 'edit' ? 'skills.save' : 'skills.create') | mcpT }}
                </button>
            </div>
        </form>
    `,
})
export class SkillCreateModalComponent {
    @Input() parentPath = '';
    @Input() mode: 'create' | 'edit' = 'create';
    /** 由完整节点树生成；不包含被移动的文件夹及其后代。 */
    @Input() parentDirectories: string[] = [''];
    @Input() kind: 'file' | 'directory' = 'file';
    @Input() name = '';
    @Input() originalName = '';
    error = '';

    constructor(public modal: NgbActiveModal) {}

    /** 文件编辑时展示原后缀，保留已有 .MD 等大小写形式。 */
    get fileSuffix(): string {
        if (this.mode !== 'edit' || this.kind !== 'file') return '';
        return this.originalName.match(/\.md$/i)?.[0] ?? '.md';
    }

    /** 拼回只读后缀；粘贴完整文件名时避免重复，单独移动时保留原名。 */
    get resolvedName(): string {
        const suffix = this.fileSuffix;
        const name = this.name.trim();
        if (!suffix) return name;
        if (this.name === this.originalName.slice(0, -suffix.length)) return this.originalName;
        const stem = name.replace(/\.md$/i, '').trim();
        if (!stem || stem === '.' || stem === '..') return '';
        return stem + suffix;
    }

    /** 校验完整名称与目标父目录，新建 Markdown 文件时补齐后缀。 */
    confirm(): void {
        let name = this.resolvedName;
        if (!name || name === '.' || name === '..' || /[\\/]/.test(name)) {
            this.error = t('skills.invalidName');
            return;
        }
        if (this.kind === 'file' && !/\.md$/i.test(name)) {
            name += '.md';
        }
        if (!this.parentDirectories.includes(this.parentPath)) {
            this.error = t('skills.invalidParentDirectory');
            return;
        }
        this.modal.close({
            kind: this.kind,
            name,
            parentPath: this.parentPath,
        } satisfies SkillCreateRequest);
    }
}
