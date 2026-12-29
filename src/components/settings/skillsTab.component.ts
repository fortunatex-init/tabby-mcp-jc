import {
    AfterViewInit,
    Component,
    ElementRef,
    NgZone,
    OnDestroy,
    OnInit,
    ViewChild,
    ViewEncapsulation,
} from '@angular/core';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { NestedTreeControl } from '@angular/cdk/tree';
import { CdkDrag, CdkDragDrop, CdkDropList } from '@angular/cdk/drag-drop';
import { marked } from 'marked';
import { Subscription } from 'rxjs';

import { SkillService } from '../../services/skill.service';
import { BASE_SKILL_NAME, BASE_SKILL_PATH } from '../../core/base-skill';
import {
    parseExplicitSkillMetadata,
    skillBody,
    updateSkillMetadata,
} from '../../core/skill-markdown';
import { ConfirmService } from '../../services/confirm.service';
import { ToastService } from '../../services/toast.service';
import { t } from '../../i18n/t';
import { MCP_UI_STYLES } from '../shared-ui-styles';
import { mcpModalOptions } from '../modal-style';
import { SkillCreateModalComponent, SkillCreateRequest } from '../skillCreateModal.component';

/** 所有路径相对专属技能根目录，目录节点即使为空也可展开。 */
interface SkillTreeNode {
    name: string;
    path: string;
    kind: 'directory' | 'file';
    revision?: string;
    children?: SkillTreeNode[];
}

/** 技能目录管理界面；编辑内容与文件树更新分离，冲突时不自动重载文件。 */
@Component({
    selector: 'tabby-mcp-skills-tab',
    encapsulation: ViewEncapsulation.None,
    styles: [
        MCP_UI_STYLES,
        `
            tabby-mcp-skills-tab {
                display: block;
                container: mcp-skills-page / inline-size;
            }
            .mcp-skills-layout {
                display: grid;
                grid-template-columns: 260px 5px minmax(0, 1fr);
                gap: 7px;
                height: max(490px, calc(100vh - 320px));
                min-height: 490px;
            }
            .mcp-skills-tree-pane,
            .mcp-skills-document {
                border: 1px solid var(--bs-border-color, rgba(127, 127, 127, 0.35));
                border-radius: 8px;
                background: rgba(127, 127, 127, 0.04);
                min-width: 0;
                min-height: 0;
                display: flex;
                flex-direction: column;
                overflow: hidden;
            }
            .mcp-skills-tree-toolbar,
            .mcp-skills-document-toolbar {
                padding: 10px;
                border-bottom: 1px solid var(--bs-border-color, rgba(127, 127, 127, 0.25));
                display: flex;
                gap: 5px;
                align-items: center;
                flex-wrap: wrap;
                flex: 0 0 auto;
            }
            .mcp-skills-tree-search {
                padding: 10px 10px 0;
            }
            /* Tabby 没有加载 CDK Overlay 样式。菜单需脱离可滚动的技能树，按视口定位。 */
            .cdk-overlay-container:has(.mcp-skills-context-menu) {
                position: fixed;
                inset: 0;
                z-index: 1000;
                pointer-events: none;
            }
            .cdk-overlay-connected-position-bounding-box:has(.mcp-skills-context-menu) {
                position: absolute;
                display: flex;
                flex-direction: column;
            }
            .cdk-overlay-pane:has(> .mcp-skills-context-menu) {
                position: absolute;
                display: flex;
                pointer-events: auto;
            }
            .mcp-skills-context-menu {
                position: static;
                margin: 0;
            }
            .mcp-skills-tree {
                display: block;
                padding: 8px;
                flex: 1;
                min-height: 0;
                overflow: auto;
                background: transparent;
            }
            .mcp-skills-tree-row {
                display: flex;
                align-items: center;
                min-height: 32px;
                border-radius: 5px;
                border-left: 2px solid transparent;
            }
            .mcp-skills-tree-row.selected {
                background: rgba(13, 110, 253, 0.16);
                border-left-color: var(--bs-primary);
            }
            .mcp-skills-tree-row > .btn {
                background: transparent !important;
                border: 0 !important;
                box-shadow: none !important;
                outline: none;
            }
            .mcp-skills-tree-row > .btn:focus-visible {
                outline: 2px solid var(--bs-primary) !important;
                outline-offset: -2px;
            }
            .mcp-skills-tree-name {
                flex: 1;
                min-width: 0;
                overflow: hidden;
                text-overflow: ellipsis;
                text-align: left;
                white-space: nowrap;
                padding: 5px;
            }
            .mcp-skills-drag-handle {
                flex: 0 0 22px;
                padding: 5px 3px;
                cursor: grab;
                opacity: 0.5;
            }
            .mcp-skills-drag-handle:active {
                cursor: grabbing;
            }
            .mcp-skills-drag-preview {
                padding: 7px 12px;
                border: 1px solid var(--bs-border-color, #777);
                border-radius: 5px;
                background: var(--bs-body-bg, #252525);
                color: var(--bs-body-color, #eee);
                box-shadow: 0 3px 10px #0004;
            }
            .mcp-skills-tree .cdk-drag-placeholder {
                opacity: 0.3;
            }
            .mcp-skills-tree-children {
                margin-left: 16px;
            }
            .mcp-skills-tree-hidden {
                display: none;
            }
            .mcp-skills-tree-toggle,
            .mcp-skills-tree-spacer {
                width: 26px;
                flex: 0 0 26px;
            }
            .mcp-skills-tree-toggle {
                padding: 5px 0;
            }
            .mcp-skills-path {
                flex: 1;
                min-width: 0;
                overflow-wrap: anywhere;
            }
            .mcp-skills-metadata {
                flex: none;
                padding: 0 14px;
                border-bottom: 1px solid var(--bs-border-color, rgba(127, 127, 127, 0.25));
                font-size: 0.875rem;
            }
            .mcp-skills-metadata summary {
                padding-block: 9px;
            }
            .mcp-skills-metadata summary strong {
                margin-inline-end: 8px;
            }
            .mcp-skills-fields {
                display: grid;
                grid-template-columns: repeat(auto-fit, minmax(min(185px, 100%), 1fr));
                gap: 8px 12px;
                padding-bottom: 12px;
            }
            .mcp-skills-fields label {
                min-width: 0;
                margin: 0;
            }
            .mcp-skills-fields .form-control {
                margin-top: 3px;
            }
            .mcp-skills-fields textarea.form-control {
                height: auto;
                max-height: 5rem;
                resize: vertical;
            }
            .mcp-skills-fields label:last-child {
                grid-column: 1 / -1;
            }
            /* 提高选择器优先级，避免宿主 textarea.form-control 将编辑区压成几行。 */
            .mcp-skills-document > .mcp-skills-editor {
                flex: 1;
                width: 100%;
                height: 100%;
                min-height: 0;
                resize: none;
                overflow: auto;
                border: 0;
                border-radius: 0 0 8px 8px;
                background: transparent;
                color: inherit;
                padding: 16px;
                line-height: 1.6;
                tab-size: 4;
            }
            .mcp-skills-preview {
                flex: 1;
                min-height: 0;
                overflow: auto;
                padding: 16px 20px;
                overflow-wrap: anywhere;
            }
            .mcp-skills-preview pre {
                white-space: pre-wrap;
                background: rgba(127, 127, 127, 0.12);
                padding: 12px;
                border-radius: 6px;
            }
            .mcp-skills-preview img {
                max-width: 100%;
            }
            .mcp-skills-preview table {
                border-collapse: collapse;
                width: 100%;
            }
            .mcp-skills-preview td,
            .mcp-skills-preview th {
                border: 1px solid var(--bs-border-color, rgba(127, 127, 127, 0.3));
                padding: 5px 8px;
            }
            .mcp-skills-root {
                margin-top: 12px;
                overflow-wrap: anywhere;
            }
            .mcp-skills-resizer {
                cursor: col-resize;
                touch-action: none;
                border-radius: 4px;
                background: rgba(127, 127, 127, 0.14);
            }
            .mcp-skills-resizer:hover,
            .mcp-skills-resizer:focus-visible {
                background: var(--bs-primary);
                outline: 0;
            }
            @container mcp-skills-page (max-width: 800px) {
                .mcp-skills-layout {
                    grid-template-columns: 1fr !important;
                    height: auto;
                    min-height: 0;
                }
                .mcp-skills-document {
                    height: max(360px, calc(100vh - 320px));
                }
                .mcp-skills-document:has(.mcp-skills-metadata[open]) {
                    min-height: 490px;
                }
                .mcp-skills-resizer {
                    display: none;
                }
                .mcp-skills-tree {
                    max-height: 240px;
                }
            }
        `,
    ],
    template: `
        <header class="mcp-page-head">
            <h2>{{ 'skills.title' | mcpT }}</h2>
            <div class="mcp-page-actions">
                <span class="mcp-count-pill" *ngIf="skills.pendingCount">{{
                    'skills.pendingCount' | mcpT: { n: skills.pendingCount }
                }}</span>
                <button
                    type="button"
                    class="btn btn-sm btn-primary"
                    [disabled]="busy"
                    (click)="create('')"
                >
                    <i class="fas fa-plus me-1" aria-hidden="true"></i>{{ 'skills.create' | mcpT }}
                </button>
            </div>
        </header>
        <div
            class="alert alert-danger py-2 small d-flex align-items-start gap-2"
            *ngIf="error"
            role="alert"
        >
            <i class="fas fa-exclamation-circle mt-1"></i
            ><span class="flex-grow-1">{{ error }}</span>
            <button
                class="btn btn-sm btn-ghost"
                (click)="error = ''"
                [attr.aria-label]="'skills.dismissError' | mcpT"
            >
                <i class="fas fa-times"></i>
            </button>
        </div>
        <div
            #layout
            class="mcp-skills-layout"
            [style.grid-template-columns]="columns"
            [attr.aria-busy]="busy"
        >
            <aside class="mcp-skills-tree-pane" [attr.aria-label]="'skills.files' | mcpT">
                <div class="mcp-skills-tree-toolbar">
                    <span class="small fw-semibold flex-grow-1">{{ 'skills.files' | mcpT }}</span>
                    <button
                        type="button"
                        class="btn btn-sm btn-ghost"
                        [disabled]="busy"
                        (click)="refreshTree()"
                        [title]="'skills.refresh' | mcpT"
                        [attr.aria-label]="'skills.refresh' | mcpT"
                    >
                        <i class="fas fa-rotate"></i>
                    </button>
                </div>
                <div class="mcp-skills-tree-search">
                    <input
                        type="search"
                        class="form-control form-control-sm"
                        [(ngModel)]="search"
                        (ngModelChange)="applyFilter()"
                        [placeholder]="'skills.search' | mcpT"
                        [attr.aria-label]="'skills.search' | mcpT"
                    />
                </div>
                <div
                    class="mcp-skills-tree"
                    role="tree"
                    [attr.aria-label]="'skills.files' | mcpT"
                    [cdkContextMenuTriggerFor]="treeBackgroundMenu"
                    [cdkContextMenuDisabled]="busy"
                >
                    <ng-container
                        *ngTemplateOutlet="skillNodes; context: { $implicit: visibleNodes }"
                    ></ng-container>
                </div>
                <p class="small text-muted px-3" *ngIf="!loading && !visibleNodes.length">
                    {{ (search ? 'skills.noMatches' : 'skills.empty') | mcpT }}
                </p>
                <p class="small text-muted px-3" *ngIf="loading">{{ 'skills.loading' | mcpT }}</p>
                <ng-template #treeBackgroundMenu>
                    <div
                        cdkMenu
                        class="dropdown-menu show mcp-skills-context-menu"
                        [attr.aria-label]="'skills.files' | mcpT"
                    >
                        <button
                            type="button"
                            cdkMenuItem
                            class="dropdown-item"
                            (cdkMenuItemTriggered)="create('')"
                        >
                            <i class="fas fa-plus me-2"></i>{{ 'skills.create' | mcpT }}
                        </button>
                    </div>
                </ng-template>
                <ng-template #nodeMenu let-node="node">
                    <div
                        cdkMenu
                        class="dropdown-menu show mcp-skills-context-menu"
                        [attr.aria-label]="node.name"
                    >
                        <button
                            *ngIf="node.path === guidePath; else commonNodeActions"
                            type="button"
                            cdkMenuItem
                            class="dropdown-item"
                            (cdkMenuItemTriggered)="restoreGuide()"
                        >
                            <i class="fas fa-rotate-left me-2"></i
                            >{{ 'skills.restoreGuide' | mcpT }}
                        </button>
                        <ng-template #commonNodeActions>
                            <button
                                *ngIf="node.kind === 'directory'"
                                type="button"
                                cdkMenuItem
                                class="dropdown-item"
                                (cdkMenuItemTriggered)="create(node.path)"
                            >
                                <i class="fas fa-plus me-2"></i>{{ 'skills.create' | mcpT }}
                            </button>
                            <button
                                type="button"
                                cdkMenuItem
                                class="dropdown-item"
                                (cdkMenuItemTriggered)="beginEdit(node)"
                            >
                                <i class="fas fa-pen me-2"></i>{{ 'skills.edit' | mcpT }}
                            </button>
                            <button
                                type="button"
                                cdkMenuItem
                                class="dropdown-item text-danger"
                                (cdkMenuItemTriggered)="removeNode(node)"
                            >
                                <i class="fas fa-trash me-2"></i>{{ 'skills.delete' | mcpT }}
                            </button>
                        </ng-template>
                    </div>
                </ng-template>
                <ng-template #skillNodes let-nodes>
                    <div
                        cdkDropList
                        [cdkDropListData]="nodes"
                        [cdkDropListDisabled]="busy"
                        [cdkDropListSortPredicate]="canSortAt"
                        (cdkDropListDropped)="reorder($event)"
                        role="group"
                    >
                        <div
                            *ngFor="let node of nodes"
                            class="mcp-skills-tree-node"
                            cdkDrag
                            [cdkDragData]="node"
                            [cdkDragDisabled]="node.path === guidePath"
                            role="treeitem"
                            [attr.aria-selected]="node.kind === 'file' ? isSelected(node) : null"
                            [attr.aria-current]="isSelected(node) ? 'true' : null"
                            [attr.aria-expanded]="
                                node.kind === 'directory' ? treeControl.isExpanded(node) : null
                            "
                        >
                            <div
                                class="mcp-skills-tree-row"
                                [class.selected]="isSelected(node)"
                                [cdkContextMenuTriggerFor]="nodeMenu"
                                [cdkContextMenuTriggerData]="{ node: node }"
                                [cdkContextMenuDisabled]="busy"
                            >
                                <button
                                    *ngIf="node.kind === 'directory'"
                                    type="button"
                                    class="btn btn-sm btn-ghost mcp-skills-tree-toggle"
                                    (click)="treeControl.toggle(node)"
                                    [attr.aria-expanded]="treeControl.isExpanded(node)"
                                    [attr.aria-label]="
                                        (treeControl.isExpanded(node)
                                            ? 'skills.collapseFolder'
                                            : 'skills.expandFolder'
                                        ) | mcpT
                                    "
                                >
                                    <i
                                        class="fas"
                                        [class.fa-chevron-right]="!treeControl.isExpanded(node)"
                                        [class.fa-chevron-down]="treeControl.isExpanded(node)"
                                    ></i>
                                </button>
                                <span
                                    *ngIf="node.kind === 'file'"
                                    class="mcp-skills-tree-spacer"
                                ></span>
                                <button
                                    type="button"
                                    class="btn btn-sm btn-ghost mcp-skills-tree-name"
                                    [disabled]="busy"
                                    (click)="select(node)"
                                    [title]="node.path"
                                >
                                    <i
                                        class="fas me-2"
                                        [class.fa-file-lines]="node.kind === 'file'"
                                        [class.fa-folder]="
                                            node.kind === 'directory' &&
                                            !treeControl.isExpanded(node)
                                        "
                                        [class.fa-folder-open]="
                                            node.kind === 'directory' &&
                                            treeControl.isExpanded(node)
                                        "
                                    ></i
                                    >{{ node.name }}
                                </button>
                                <button
                                    *ngIf="node.path !== guidePath"
                                    type="button"
                                    class="btn btn-sm btn-ghost mcp-skills-drag-handle"
                                    cdkDragHandle
                                    [disabled]="busy"
                                    [title]="'skills.dragSort' | mcpT"
                                    [attr.aria-label]="'skills.dragSort' | mcpT"
                                >
                                    <i class="fas fa-grip-vertical"></i>
                                </button>
                            </div>
                            <ng-template cdkDragPreview
                                ><div class="mcp-skills-drag-preview">
                                    {{ node.name }}
                                </div></ng-template
                            >
                            <div
                                *ngIf="node.kind === 'directory'"
                                class="mcp-skills-tree-children"
                                [class.mcp-skills-tree-hidden]="!treeControl.isExpanded(node)"
                            >
                                <ng-container
                                    *ngTemplateOutlet="
                                        skillNodes;
                                        context: { $implicit: node.children || [] }
                                    "
                                ></ng-container>
                            </div>
                        </div>
                    </div>
                </ng-template>
            </aside>
            <div
                class="mcp-skills-resizer"
                role="separator"
                aria-orientation="vertical"
                tabindex="0"
                [attr.aria-label]="'skills.resizeTree' | mcpT"
                [attr.aria-valuenow]="treeWidth"
                (pointerdown)="startResize($event)"
                (keydown)="resizeByKeyboard($event)"
            ></div>
            <section class="mcp-skills-document">
                <div class="mcp-skills-document-toolbar" *ngIf="openPath">
                    <span class="mcp-skills-path mcp-mono small" [title]="openPath"
                        >{{ openPath === guidePath ? guideName : openPath
                        }}<span
                            class="text-warning ms-1"
                            *ngIf="dirty"
                            [title]="'skills.unsaved' | mcpT"
                            >●</span
                        ></span
                    >
                    <button
                        class="btn btn-sm"
                        [class.btn-primary]="!editing"
                        [class.btn-ghost]="editing"
                        (click)="editing = false"
                    >
                        {{ 'skills.preview' | mcpT }}
                    </button>
                    <button
                        class="btn btn-sm"
                        [class.btn-primary]="editing"
                        [class.btn-ghost]="!editing"
                        (click)="editing = true"
                    >
                        {{ 'skills.edit' | mcpT }}
                    </button>
                    <button
                        class="btn btn-sm btn-ghost"
                        [disabled]="busy"
                        (click)="reloadFile()"
                        [title]="'skills.reload' | mcpT"
                        [attr.aria-label]="'skills.reload' | mcpT"
                    >
                        <i class="fas fa-rotate"></i>
                    </button>
                    <button
                        class="btn btn-sm btn-ghost"
                        *ngIf="editing || dirty"
                        [disabled]="busy"
                        (click)="cancelEdit()"
                    >
                        {{ 'skills.cancel' | mcpT }}
                    </button>
                    <button
                        class="btn btn-sm btn-primary"
                        *ngIf="editing || dirty"
                        [disabled]="busy || !dirty"
                        (click)="save()"
                    >
                        {{ 'skills.save' | mcpT }}
                    </button>
                </div>
                <details
                    *ngIf="openPath && editing && openPath !== guidePath"
                    class="mcp-skills-metadata"
                >
                    <summary class="mcp-details-summary">
                        <strong>{{ 'skills.metadata' | mcpT }}</strong>
                        <span class="text-muted">{{ 'skills.metadataHint' | mcpT }}</span>
                    </summary>
                    <div class="mcp-skills-fields" *ngIf="metadata as fields; else sourceOnly">
                        <label>
                            {{ 'skills.name' | mcpT }}
                            <input
                                class="form-control form-control-sm"
                                [disabled]="busy"
                                [ngModel]="fields.name"
                                (ngModelChange)="editMetadata('name', $event)"
                            />
                        </label>
                        <label>
                            {{ 'skills.keywords' | mcpT }}
                            <input
                                class="form-control form-control-sm"
                                [disabled]="busy"
                                [placeholder]="'skills.keywordsHint' | mcpT"
                                [ngModel]="fields.keywords"
                                (ngModelChange)="editMetadata('keywords', $event)"
                            />
                        </label>
                        <label>
                            {{ 'skills.purpose' | mcpT }}
                            <textarea
                                class="form-control form-control-sm"
                                rows="2"
                                [disabled]="busy"
                                [placeholder]="'skills.purposeHint' | mcpT"
                                [ngModel]="fields.description"
                                (ngModelChange)="editMetadata('description', $event)"
                            ></textarea>
                        </label>
                    </div>
                    <ng-template #sourceOnly>
                        <p class="text-muted mb-2">{{ 'skills.metadataSourceOnly' | mcpT }}</p>
                    </ng-template>
                </details>
                <textarea
                    *ngIf="openPath && editing"
                    class="form-control mcp-mono mcp-skills-editor"
                    [(ngModel)]="draft"
                    (ngModelChange)="updatePreview()"
                    [disabled]="busy"
                    [attr.aria-label]="'skills.editor' | mcpT"
                    spellcheck="false"
                ></textarea>
                <div
                    *ngIf="openPath && !editing"
                    class="mcp-skills-preview"
                    [innerHTML]="previewHtml"
                ></div>
                <div *ngIf="!openPath" class="p-4 text-muted small">
                    <i class="fas fa-book-open me-2"></i>{{ 'skills.selectFile' | mcpT }}
                </div>
            </section>
        </div>
        <div class="mcp-skills-root text-muted small">
            <i class="fas fa-folder me-1"></i>{{ 'skills.rootDirectory' | mcpT }}
            <code>{{ skills.rootDir }}</code>
        </div>
    `,
})
export class TabbyMcpSkillsTabComponent implements OnInit, AfterViewInit, OnDestroy {
    readonly guidePath = BASE_SKILL_PATH;
    readonly guideName = BASE_SKILL_NAME;
    readonly treeControl = new NestedTreeControl<SkillTreeNode>(node => node.children || []);
    visibleNodes: SkillTreeNode[] = [];
    search = '';
    openPath = '';
    draft = '';
    /** 保留输入中的分隔符和空格。完整 Markdown 草稿仍是唯一保存来源。 */
    metadata: { name: string; description: string; keywords: string } | null = null;
    previewHtml = '';
    editing = false;
    busy = false;
    loading = false;
    error = '';
    private nodes: SkillTreeNode[] = [];
    private original = '';
    private revision = '';
    private subscription?: Subscription;
    private refreshId = 0;
    private destroyed = false;
    treeWidth = 260;
    @ViewChild('layout') layoutRef?: ElementRef<HTMLElement>;
    private resizeObserver?: ResizeObserver;
    private resizeDocument?: Document;
    private resizePointer?: number;
    private resizeStartX = 0;
    private resizeStartWidth = 0;

    constructor(
        public skills: SkillService,
        private confirm: ConfirmService,
        private toast: ToastService,
        private zone: NgZone,
        private modal: NgbModal,
    ) {}

    /** 容器尺寸变化时重新约束左右面板，不把宽度写入用户配置。 */
    ngAfterViewInit(): void {
        if (this.layoutRef && typeof ResizeObserver !== 'undefined') {
            this.resizeObserver = new ResizeObserver(() =>
                this.zone.run(() => {
                    this.treeWidth = this.constrainWidth(this.treeWidth);
                }),
            );
            this.resizeObserver.observe(this.layoutRef.nativeElement);
        }
    }

    /** 订阅来自模型、其他窗口和文件监视器的目录变化。 */
    ngOnInit(): void {
        this.subscription = this.skills.changed$.subscribe(() =>
            this.zone.run(() => {
                void this.refreshTree();
            }),
        );
        void this.refreshTree();
    }

    /** 作废未返回的目录请求，防止销毁后再次回填界面。 */
    ngOnDestroy(): void {
        this.destroyed = true;
        this.refreshId++;
        this.subscription?.unsubscribe();
        this.stopResize();
        this.resizeObserver?.disconnect();
    }

    get dirty(): boolean {
        return this.draft !== this.original;
    }
    get columns(): string {
        return `${this.treeWidth}px 5px minmax(0, 1fr)`;
    }

    /** 高亮当前打开的文件。文件夹只有展开和收起状态。 */
    isSelected(node: SkillTreeNode): boolean {
        return node.kind === 'file' && this.openPath === node.path;
    }

    /** 指南的结构受保护。 */
    private canModify(node: SkillTreeNode): boolean {
        return !this.busy && !!node.path && node.path !== this.guidePath;
    }

    /** 直接展示技能根目录的子节点；刷新不读取编辑区或替换用户草稿。 */
    async refreshTree(): Promise<void> {
        const request = ++this.refreshId;
        this.loading = true;
        try {
            const nodes = await this.skills.list();
            if (this.destroyed || request !== this.refreshId) return;
            this.nodes = nodes.map(node =>
                node.path === this.guidePath ? { ...node, name: this.guideName } : node,
            );
            this.applyFilter();
        } catch (error) {
            if (request === this.refreshId) this.showError(error);
        } finally {
            if (request === this.refreshId) this.loading = false;
        }
    }

    /** 过滤时保留祖先目录，递归模板为每级创建独立拖动列表，并恢复节点展开状态。 */
    applyFilter(): void {
        const expanded = new Set(this.treeControl.expansionModel.selected.map(node => node.path));
        const query = this.search.trim().toLocaleLowerCase();
        const filter = (nodes: SkillTreeNode[]): SkillTreeNode[] =>
            nodes.flatMap(node => {
                const children = node.children ? filter(node.children) : undefined;
                if (
                    query &&
                    !node.path.toLocaleLowerCase().includes(query) &&
                    !node.name.toLocaleLowerCase().includes(query) &&
                    !children?.length
                )
                    return [];
                return [{ ...node, children }];
            });
        this.visibleNodes = filter(this.nodes);
        this.treeControl.collapseAll();
        this.treeControl.dataNodes = this.visibleNodes;
        const visit = (nodes: SkillTreeNode[]) =>
            nodes.forEach(node => {
                if (query || expanded.has(node.path)) this.treeControl.expand(node);
                if (node.children) visit(node.children);
            });
        visit(this.visibleNodes);
    }

    /** 在拖动预览和最终落点均保留根指南的位置。 */
    readonly canSortAt = (
        index: number,
        drag: CdkDrag<SkillTreeNode>,
        list: CdkDropList<SkillTreeNode[]>,
    ): boolean => drag.data?.path !== this.guidePath && list.data[index]?.path !== this.guidePath;

    /** 仅重排同一列表；搜索时把可见项的新顺序放回原有槽位，隐藏项保持原位。 */
    async reorder(event: CdkDragDrop<SkillTreeNode[]>): Promise<void> {
        if (
            this.busy ||
            !event.isPointerOverContainer ||
            event.previousContainer !== event.container ||
            event.previousIndex === event.currentIndex
        )
            return;
        const visible = event.container.data;
        const source = visible[event.previousIndex];
        if (
            !source ||
            source.path !== event.item.data?.path ||
            event.currentIndex < 0 ||
            event.currentIndex >= visible.length ||
            !this.canSortAt(event.currentIndex, event.item, event.container)
        )
            return;
        const parent = this.parentOf(source.path);
        const siblings = parent ? this.find(this.nodes, parent)?.children : this.nodes;
        if (!siblings || visible.some(node => this.parentOf(node.path) !== parent)) return;
        const paths = visible.map(node => node.path);
        const visibleSet = new Set(paths);
        if (siblings.filter(node => visibleSet.has(node.path)).length !== paths.length) return;
        paths.splice(event.currentIndex, 0, paths.splice(event.previousIndex, 1)[0]);
        let index = 0;
        const orderedPaths = siblings.map(node =>
            visibleSet.has(node.path) ? paths[index++] : node.path,
        );
        this.busy = true;
        try {
            await this.skills.reorder(parent, orderedPaths);
            await this.refreshTree();
            this.error = '';
        } catch (error) {
            this.showError(error);
            await this.refreshTree();
        } finally {
            this.busy = false;
        }
    }

    /** 点击文件夹名称时切换展开状态，切换文件前先保护未保存的草稿。 */
    async select(node: SkillTreeNode): Promise<void> {
        if (this.busy) return;
        if (node.kind === 'directory') {
            this.treeControl.toggle(node);
            return;
        }
        if (node.path === this.openPath) return;
        this.busy = true;
        try {
            if (!(await this.allowDiscard())) return;
            await this.loadFile(node.path);
        } catch (error) {
            this.showError(error);
        } finally {
            // 原生 async 文件读取完成后显式回到 Angular，立即显示选中状态和预览。
            this.zone.run(() => {
                this.busy = false;
            });
        }
    }

    /** 载入文件、撤销或直接改写源码时同步表单。不将标题回退值写入旧文件。 */
    updatePreview(): void {
        const fields =
            this.openPath && this.openPath !== this.guidePath
                ? parseExplicitSkillMetadata(this.draft)
                : null;
        // 单行名称和逗号分隔的关键词无法无损表示这些内容，保留源码编辑。
        const sourceOnly =
            /[\r\n]/.test(fields?.name ?? '') ||
            fields?.keywords?.some(word => /[,，\r\n]/.test(word));
        this.metadata =
            fields && !sourceOnly
                ? {
                      name: fields.name ?? '',
                      description: fields.description ?? '',
                      keywords: fields.keywords?.join(', ') ?? '',
                  }
                : null;
        // 普通字符串交给 Angular innerHTML 的 HTML sanitizer；不使用信任绕过接口。
        this.previewHtml = marked.parse(skillBody(this.draft), { async: false }) as string;
    }

    /** 只修改用户输入的字段，保留其余文件头和正文，沿用现有草稿冲突保护。 */
    editMetadata(key: 'name' | 'description' | 'keywords', value: string): void {
        if (this.busy || !this.editing || !this.metadata || this.openPath === this.guidePath)
            return;
        const patch =
            key === 'keywords'
                ? {
                      keywords: value
                          .split(/[,，]/)
                          .map(word => word.trim())
                          .filter(Boolean),
                  }
                : { [key]: value };
        try {
            this.draft = updateSkillMetadata(this.draft, patch);
            this.metadata[key] = value;
        } catch {
            // 无法保留原格式时回到源码编辑，不将半成品写入文件。
            this.metadata = null;
        }
    }

    /** 携带读入版本保存，成功核对后才移动草稿基线。 */
    async save(): Promise<void> {
        if (this.busy || !this.openPath || !this.dirty) return;
        this.busy = true;
        const content = this.draft;
        try {
            await this.skills.save(this.openPath, content, this.revision);
            const saved = await this.skills.read(this.openPath);
            if (saved.content !== content) {
                this.error = t('skills.changedAgain');
                await this.refreshTree();
                return;
            }
            this.original = content;
            this.revision = saved.revision;
            this.error = '';
            this.toast.success('skills.saved');
        } catch (error) {
            this.showError(error);
            await this.refreshTree();
        } finally {
            this.zone.run(() => {
                this.busy = false;
            });
        }
    }

    /** 取消只还原本次读入的内容，不隐式接受外部文件变更。 */
    async cancelEdit(): Promise<void> {
        if (this.busy) return;
        this.busy = true;
        try {
            if (!(await this.allowDiscard())) return;
            this.draft = this.original;
            this.updatePreview();
            this.editing = false;
        } finally {
            this.zone.run(() => {
                this.busy = false;
            });
        }
    }

    /** 冲突后可显式重新读取；读取失败时原有草稿仍然保留。 */
    async reloadFile(): Promise<void> {
        if (this.busy || !this.openPath) return;
        this.busy = true;
        try {
            if (!(await this.allowDiscard())) return;
            await this.loadFile(this.openPath);
        } catch (error) {
            this.showError(error);
        } finally {
            this.zone.run(() => {
                this.busy = false;
            });
        }
    }

    /** 通过右键恢复固定指南，只有当前打开指南时才回填编辑区。 */
    async restoreGuide(): Promise<void> {
        if (this.busy) return;
        const guideIsOpen = this.openPath === this.guidePath;
        this.busy = true;
        try {
            const expectedRevision = guideIsOpen
                ? this.revision
                : (await this.skills.read(this.guidePath)).revision;
            const ok = await this.confirm.ask(
                'skills.restoreGuideTitle',
                t(
                    guideIsOpen && this.dirty
                        ? 'skills.restoreGuideDraftBody'
                        : 'skills.restoreGuideBody',
                ),
                'skills.restoreGuide',
                'danger',
            );
            if (!ok) return;
            await this.skills.restoreGuide(expectedRevision);
            if (guideIsOpen) await this.loadFile(this.guidePath);
            this.error = '';
            this.toast.success('skills.guideRestored');
        } catch (error) {
            this.showError(error);
            await this.refreshTree();
        } finally {
            this.zone.run(() => {
                this.busy = false;
            });
        }
    }

    /** 默认使用右键点到的文件夹，树空白区域传空路径表示根目录。 */
    async create(defaultParent: string): Promise<void> {
        if (this.busy) return;
        const parentDirectories = this.parentDirectories();
        if (!parentDirectories.includes(defaultParent)) return;
        this.busy = true;
        try {
            const ref = this.modal.open(
                SkillCreateModalComponent,
                mcpModalOptions('primary', 'mcp-skill-create-title'),
            );
            Object.assign(ref.componentInstance, { parentPath: defaultParent, parentDirectories });
            let request: SkillCreateRequest;
            try {
                request = await ref.result;
            } catch {
                return;
            }
            if (!request || !['file', 'directory'].includes(request.kind)) return;
            const name = request.name?.trim();
            if (!name || name === '.' || name === '..' || /[\\/]/.test(name)) {
                this.error = t('skills.invalidName');
                return;
            }
            const parent = request.parentPath;
            if (!parentDirectories.includes(parent)) {
                this.error = t('skills.invalidParentDirectory');
                return;
            }
            if (request.kind === 'file' && !(await this.allowDiscard())) return;
            const newPath = [parent, name].filter(Boolean).join('/');
            if (request.kind === 'file') {
                await this.skills.createFile(newPath, '');
                await this.loadFile(newPath);
                this.editing = true;
            } else await this.skills.createDirectory(newPath);
            await this.refreshTree();
            this.expandDirectoryPath(parent);
            this.error = '';
        } catch (error) {
            this.showError(error);
            await this.refreshTree();
        } finally {
            this.zone.run(() => {
                this.busy = false;
            });
        }
    }

    /** 固定原节点类型及版本，确认名称与上级文件夹后统一移动，保留草稿保护。 */
    async beginEdit(node: SkillTreeNode): Promise<void> {
        if (!this.canModify(node)) return;
        const target = { ...node };
        const parent = this.parentOf(target.path);
        const parentDirectories = this.parentDirectories(target);
        this.busy = true;
        try {
            const ref = this.modal.open(
                SkillCreateModalComponent,
                mcpModalOptions('primary', 'mcp-skill-create-title'),
            );
            Object.assign(ref.componentInstance, {
                mode: 'edit',
                parentPath: parent,
                parentDirectories,
                name: target.kind === 'file' ? target.name.replace(/\.md$/i, '') : target.name,
                originalName: target.name,
                kind: target.kind,
            });
            let request: SkillCreateRequest;
            try {
                request = await ref.result;
            } catch {
                return;
            }
            if (!request || request.kind !== target.kind) return;
            const name = request.name?.trim();
            if (!name || name === '.' || name === '..' || /[\\/]/.test(name)) {
                this.error = t('skills.invalidName');
                return;
            }
            const newParent = request.parentPath;
            if (!parentDirectories.includes(newParent)) {
                this.error = t('skills.invalidParentDirectory');
                return;
            }
            const newPath = [newParent, name].filter(Boolean).join('/');
            if (newPath === target.path) return;
            const affectsOpen = this.containsOpen(target.path);
            if (affectsOpen && !(await this.allowDiscard())) return;
            await this.skills.rename(target.path, newPath, target.revision);
            if (affectsOpen) await this.loadFile(newPath + this.openPath.slice(target.path.length));
            await this.refreshTree();
            this.expandDirectoryPath(newParent);
            this.error = '';
        } catch (error) {
            this.showError(error);
            await this.refreshTree();
        } finally {
            this.zone.run(() => {
                this.busy = false;
            });
        }
    }

    /** 删除影响当前文件或其祖先时，另外保护尚未保存的编辑内容。 */
    async removeNode(node: SkillTreeNode): Promise<void> {
        if (!this.canModify(node)) return;
        const target = { ...node };
        this.busy = true;
        try {
            const ok = await this.confirm.ask(
                target.kind === 'directory' ? 'skills.deleteFolderTitle' : 'skills.deleteFileTitle',
                t(
                    target.kind === 'directory'
                        ? 'skills.deleteFolderBody'
                        : 'skills.deleteFileBody',
                    { path: target.path },
                ),
                'skills.delete',
                'danger',
            );
            if (!ok || (this.containsOpen(target.path) && !(await this.allowDiscard()))) return;
            await this.skills.delete(target.path, target.revision);
            if (this.containsOpen(target.path)) {
                this.openPath = '';
                this.original = '';
                this.draft = '';
                this.metadata = null;
                this.revision = '';
                this.previewHtml = '';
                this.editing = false;
            }
            await this.refreshTree();
            this.error = '';
        } catch (error) {
            this.showError(error);
            await this.refreshTree();
        } finally {
            this.zone.run(() => {
                this.busy = false;
            });
        }
    }

    /** 文件读取完整成功后一次性替换草稿与乐观并发版本。 */
    private async loadFile(relativePath: string): Promise<void> {
        const file = await this.skills.read(relativePath);
        this.openPath = relativePath;
        this.original = file.content;
        this.draft = file.content;
        this.revision = file.revision;
        this.editing = false;
        this.error = '';
        this.updatePreview();
    }

    /** 父设置页切换标签前调用；正在写入或处理弹窗时先保留当前页面。 */
    async confirmLeave(): Promise<boolean> {
        if (this.busy) return false;
        this.busy = true;
        try {
            return await this.allowDiscard();
        } finally {
            this.busy = false;
        }
    }

    private allowDiscard(): Promise<boolean> {
        return this.dirty
            ? this.confirm.ask(
                  'skills.unsaved',
                  t('skills.discardBody'),
                  'skills.discard',
                  'danger',
              )
            : Promise.resolve(true);
    }

    /** pointer 监听挂在所属文档，鼠标离开分隔线后仍可拖动并正常结束。 */
    startResize(event: PointerEvent): void {
        if (event.button !== 0 || !this.layoutRef) return;
        event.preventDefault();
        this.stopResize();
        this.resizeDocument = this.layoutRef.nativeElement.ownerDocument;
        this.resizePointer = event.pointerId;
        this.resizeStartX = event.clientX;
        this.resizeStartWidth = this.constrainWidth(this.treeWidth);
        this.resizeDocument.addEventListener('pointermove', this.moveResize);
        this.resizeDocument.addEventListener('pointerup', this.finishResize);
        this.resizeDocument.addEventListener('pointercancel', this.finishResize);
    }

    /** 键盘与拖动使用同一宽度约束，保持右侧编辑区可用。 */
    resizeByKeyboard(event: KeyboardEvent): void {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
        event.preventDefault();
        this.treeWidth = this.constrainWidth(
            this.treeWidth + (event.key === 'ArrowRight' ? 20 : -20),
        );
    }

    private moveResize = (event: PointerEvent): void => {
        if (event.pointerId !== this.resizePointer) return;
        this.treeWidth = this.constrainWidth(
            this.resizeStartWidth + event.clientX - this.resizeStartX,
        );
    };
    private finishResize = (event: PointerEvent): void => {
        if (event.pointerId === this.resizePointer) this.stopResize();
    };
    private stopResize(): void {
        this.resizeDocument?.removeEventListener('pointermove', this.moveResize);
        this.resizeDocument?.removeEventListener('pointerup', this.finishResize);
        this.resizeDocument?.removeEventListener('pointercancel', this.finishResize);
        this.resizeDocument = undefined;
        this.resizePointer = undefined;
    }
    private constrainWidth(width: number): number {
        const containerWidth = this.layoutRef?.nativeElement.getBoundingClientRect().width;
        if (containerWidth === undefined) return width;
        // 两侧 gap 共 14px，分隔线 5px，右侧至少保留约 300px。
        const maximum = Math.max(0, containerWidth - 319);
        return Math.min(maximum, Math.max(Math.min(200, maximum), width));
    }

    private containsOpen(relativePath: string): boolean {
        return (
            !!this.openPath &&
            (this.openPath === relativePath || this.openPath.startsWith(relativePath + '/'))
        );
    }
    /** 展开当前过滤树的节点及祖先，避免刷新后的克隆节点与原始节点身份不一致。 */
    private expandDirectoryPath(relativePath: string): void {
        const visit = (nodes: SkillTreeNode[]) =>
            nodes.forEach(node => {
                if (
                    node.kind !== 'directory' ||
                    (node.path !== '' &&
                        node.path !== relativePath &&
                        !relativePath.startsWith(node.path + '/'))
                )
                    return;
                this.treeControl.expand(node);
                visit(node.children || []);
            });
        visit(this.visibleNodes);
    }

    /** 从完整树生成目录选项，编辑文件夹时排除自身及后代。 */
    private parentDirectories(target?: SkillTreeNode): string[] {
        const directories = new Set<string>(['']);
        const visit = (nodes: SkillTreeNode[]) => {
            for (const node of nodes) {
                if (node.kind !== 'directory') continue;
                if (
                    target?.kind === 'directory' &&
                    (node.path === target.path || node.path.startsWith(target.path + '/'))
                )
                    continue;
                directories.add(node.path);
                visit(node.children || []);
            }
        };
        visit(this.nodes);
        if (target) directories.add(this.parentOf(target.path));
        return [...directories];
    }

    /** 获取节点在技能根目录内的父路径，根目录用空字符串表示。 */
    private parentOf(relativePath: string): string {
        return relativePath.includes('/')
            ? relativePath.slice(0, relativePath.lastIndexOf('/'))
            : '';
    }
    private find(nodes: SkillTreeNode[], relativePath: string): SkillTreeNode | null {
        for (const node of nodes) {
            if (node.path === relativePath) return node;
            const found = this.find(node.children || [], relativePath);
            if (found) return found;
        }
        return null;
    }
    private showError(error: unknown): void {
        this.error = error instanceof Error ? error.message : String(error);
    }
}
