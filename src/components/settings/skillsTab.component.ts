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
import { ArrayDataSource } from '@angular/cdk/collections';
import { marked } from 'marked';
import { Subscription } from 'rxjs';

import { SkillService } from '../../services/skill.service';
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
            .mcp-skills-more.dropdown-toggle::after {
                display: none;
            }
            .mcp-skills-tree {
                display: block;
                padding: 8px;
                flex: 1;
                min-height: 0;
                overflow: auto;
                background: transparent;
            }
            .mcp-skills-tree cdk-tree-node,
            .mcp-skills-tree cdk-nested-tree-node {
                display: block;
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
            .mcp-skills-tree-row:hover:not(.selected) {
                background: rgba(127, 127, 127, 0.12);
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
            @media (max-width: 800px) {
                .mcp-skills-layout {
                    grid-template-columns: 1fr !important;
                    height: auto;
                }
                .mcp-skills-document {
                    height: max(490px, calc(100vh - 320px));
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
        <div class="d-flex align-items-center gap-2 mb-2">
            <p class="small text-muted mb-0 flex-grow-1">{{ 'skills.help' | mcpT }}</p>
            <span class="mcp-count-pill" *ngIf="skills.pendingCount">{{
                'skills.pendingCount' | mcpT: { n: skills.pendingCount }
            }}</span>
        </div>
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
                        class="btn btn-sm btn-ghost"
                        [disabled]="busy"
                        (click)="refreshTree()"
                        [title]="'skills.refresh' | mcpT"
                        [attr.aria-label]="'skills.refresh' | mcpT"
                    >
                        <i class="fas fa-rotate"></i>
                    </button>
                    <button
                        class="btn btn-sm btn-ghost"
                        *ngIf="selectedNode?.kind === 'directory'"
                        [disabled]="!canCreate"
                        (click)="create()"
                        [title]="'skills.create' | mcpT"
                        [attr.aria-label]="'skills.create' | mcpT"
                    >
                        <i class="fas fa-plus"></i>
                    </button>
                    <div ngbDropdown placement="bottom-end" *ngIf="selectedNode?.path">
                        <button
                            class="btn btn-sm btn-ghost mcp-skills-more"
                            ngbDropdownToggle
                            [disabled]="busy || !selectedNode"
                            [title]="'skills.moreActions' | mcpT"
                            [attr.aria-label]="'skills.moreActions' | mcpT"
                        >
                            <i class="fas fa-ellipsis"></i>
                        </button>
                        <div ngbDropdownMenu>
                            <div
                                class="dropdown-header small"
                                style="max-width: 240px; overflow-wrap: anywhere; white-space: normal;"
                            >
                                {{ selectedNode?.name }}
                            </div>
                            <button
                                ngbDropdownItem
                                [disabled]="!canModifySelected"
                                (click)="beginRename()"
                            >
                                <i class="fas fa-pen me-2"></i>{{ 'skills.rename' | mcpT }}
                            </button>
                            <button
                                ngbDropdownItem
                                class="text-danger"
                                [disabled]="!canModifySelected"
                                (click)="removeSelected()"
                            >
                                <i class="fas fa-trash me-2"></i>{{ 'skills.delete' | mcpT }}
                            </button>
                        </div>
                    </div>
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
                <cdk-tree
                    class="mcp-skills-tree"
                    [dataSource]="dataSource"
                    [treeControl]="treeControl"
                    [attr.aria-label]="'skills.files' | mcpT"
                >
                    <cdk-tree-node
                        *cdkTreeNodeDef="let node"
                        role="treeitem"
                        [attr.aria-selected]="isSelected(node)"
                        [attr.aria-current]="isSelected(node) ? 'true' : null"
                    >
                        <div class="mcp-skills-tree-row" [class.selected]="isSelected(node)">
                            <span class="mcp-skills-tree-spacer"></span>
                            <button
                                class="btn btn-sm btn-ghost mcp-skills-tree-name"
                                [disabled]="busy"
                                (click)="select(node)"
                                [title]="node.path"
                            >
                                <i class="fas fa-file-lines me-2"></i>{{ node.name }}
                            </button>
                        </div>
                    </cdk-tree-node>
                    <cdk-nested-tree-node
                        *cdkTreeNodeDef="let node; when: hasChildren"
                        role="treeitem"
                        [attr.aria-selected]="isSelected(node)"
                        [attr.aria-current]="isSelected(node) ? 'true' : null"
                    >
                        <div class="mcp-skills-tree-row" [class.selected]="isSelected(node)">
                            <button
                                class="btn btn-sm btn-ghost mcp-skills-tree-toggle"
                                cdkTreeNodeToggle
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
                            <button
                                class="btn btn-sm btn-ghost mcp-skills-tree-name"
                                [disabled]="busy"
                                (click)="select(node)"
                                [title]="node.path"
                            >
                                <i
                                    class="fas me-2"
                                    [class.fa-folder]="!treeControl.isExpanded(node)"
                                    [class.fa-folder-open]="treeControl.isExpanded(node)"
                                ></i
                                >{{ node.name }}
                            </button>
                        </div>
                        <div
                            class="mcp-skills-tree-children"
                            role="group"
                            [class.mcp-skills-tree-hidden]="!treeControl.isExpanded(node)"
                        >
                            <ng-container cdkTreeNodeOutlet></ng-container>
                        </div>
                    </cdk-nested-tree-node>
                </cdk-tree>
                <p class="small text-muted px-3" *ngIf="!loading && !visibleNodes.length">
                    {{ (search ? 'skills.noMatches' : 'skills.empty') | mcpT }}
                </p>
                <p class="small text-muted px-3" *ngIf="loading">{{ 'skills.loading' | mcpT }}</p>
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
                    <span class="mcp-skills-path mcp-mono small"
                        >{{ openPath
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
    readonly treeControl = new NestedTreeControl<SkillTreeNode>(node => node.children || []);
    dataSource = new ArrayDataSource<SkillTreeNode>([]);
    visibleNodes: SkillTreeNode[] = [];
    selectedNode: SkillTreeNode | null = null;
    search = '';
    openPath = '';
    draft = '';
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
    private treeInitialized = false;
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
    get canCreate(): boolean {
        return !this.busy && this.selectedNode?.kind === 'directory';
    }
    get canModifySelected(): boolean {
        return !this.busy && !!this.selectedNode?.path;
    }
    get columns(): string {
        return `${this.treeWidth}px 5px minmax(0, 1fr)`;
    }
    hasChildren = (_: number, node: SkillTreeNode): boolean => node.kind === 'directory';

    /** 选中状态只匹配节点自身路径，不随祖先目录的选中状态传播。 */
    isSelected(node: SkillTreeNode): boolean {
        return this.selectedNode?.path === node.path;
    }

    /** 树刷新不读取编辑区，来自模型的变更不能悄悄替换用户草稿。 */
    async refreshTree(): Promise<void> {
        const request = ++this.refreshId;
        this.loading = true;
        try {
            const nodes = await this.skills.list();
            if (this.destroyed || request !== this.refreshId) return;
            this.nodes = [{ name: 'skills', path: '', kind: 'directory', children: nodes }];
            this.applyFilter();
        } catch (error) {
            if (request === this.refreshId) this.showError(error);
        } finally {
            if (request === this.refreshId) this.loading = false;
        }
    }

    /** 过滤时保留祖先目录，并按相对路径恢复克隆节点的展开状态。 */
    applyFilter(): void {
        const expanded = new Set(this.treeControl.expansionModel.selected.map(node => node.path));
        const query = this.search.trim().toLocaleLowerCase();
        const filter = (nodes: SkillTreeNode[]): SkillTreeNode[] =>
            nodes.flatMap(node => {
                const children = node.children ? filter(node.children) : undefined;
                if (query && !node.path.toLocaleLowerCase().includes(query) && !children?.length)
                    return [];
                return [{ ...node, children }];
            });
        this.visibleNodes = filter(this.nodes);
        this.treeControl.collapseAll();
        this.treeControl.dataNodes = this.visibleNodes;
        this.dataSource = new ArrayDataSource(this.visibleNodes);
        const visit = (nodes: SkillTreeNode[]) =>
            nodes.forEach(node => {
                if (query || expanded.has(node.path) || (!this.treeInitialized && node.path === ''))
                    this.treeControl.expand(node);
                if (node.children) visit(node.children);
            });
        visit(this.visibleNodes);
        if (this.nodes.length) this.treeInitialized = true;
        if (this.selectedNode) this.selectedNode = this.find(this.nodes, this.selectedNode.path);
    }

    /** 用户明确同意丢弃草稿后才切换文件；busy 同时串行化异步读取。 */
    async select(node: SkillTreeNode): Promise<void> {
        if (this.busy) return;
        if (node.kind === 'directory') {
            this.selectedNode = node;
            return;
        }
        if (node.path === this.openPath) {
            this.selectedNode = node;
            return;
        }
        this.busy = true;
        try {
            if (!(await this.allowDiscard())) return;
            await this.loadFile(node.path);
            this.selectedNode = node;
        } catch (error) {
            this.showError(error);
        } finally {
            this.busy = false;
        }
    }

    updatePreview(): void {
        // 普通字符串交给 Angular innerHTML 的 HTML sanitizer；不使用信任绕过接口。
        this.previewHtml = marked.parse(this.draft, { async: false }) as string;
    }

    /** 携带读入版本保存，成功核对后才移动草稿基线。 */
    async save(): Promise<void> {
        if (this.busy || !this.openPath || !this.dirty) return;
        this.busy = true;
        const content = this.draft;
        try {
            await this.skills.save(this.openPath, content, this.revision);
            const saved = await this.skills.read(this.openPath);
            if (saved.content !== content) throw new Error(t('skills.changedAgain'));
            this.original = content;
            this.revision = saved.revision;
            this.error = '';
            this.toast.success('skills.saved');
        } catch (error) {
            this.showError(error);
            await this.refreshTree();
        } finally {
            this.busy = false;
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
            this.busy = false;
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
            this.busy = false;
        }
    }

    /** 只有显式选中的文件夹可创建；弹窗取消和拒绝丢稿都不会写文件。 */
    async create(): Promise<void> {
        if (!this.canCreate) return;
        const parent = this.selectedNode!.path;
        this.busy = true;
        try {
            const ref = this.modal.open(SkillCreateModalComponent, mcpModalOptions('primary'));
            ref.componentInstance.parentPath = parent;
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
            if (request.kind === 'file' && !(await this.allowDiscard())) return;
            const newPath = [parent, name].filter(Boolean).join('/');
            if (request.kind === 'file') {
                await this.skills.createFile(newPath, '');
                await this.loadFile(newPath);
                this.editing = true;
            } else await this.skills.createDirectory(newPath);
            await this.refreshTree();
            this.expandDirectoryPath(parent);
            this.selectedNode = this.find(this.nodes, newPath) || this.find(this.nodes, parent);
            this.error = '';
        } catch (error) {
            this.showError(error);
            await this.refreshTree();
        } finally {
            this.busy = false;
        }
    }

    /** 弹窗确认前固定路径与版本，取消或拒绝丢稿不会发起重命名。 */
    async beginRename(): Promise<void> {
        if (!this.canModifySelected) return;
        const target = { ...this.selectedNode! };
        const parent = this.parentOf(target.path);
        this.busy = true;
        try {
            const ref = this.modal.open(SkillCreateModalComponent, mcpModalOptions('primary'));
            Object.assign(ref.componentInstance, {
                mode: 'rename',
                parentPath: parent,
                name: target.name,
                originalName: target.name,
                kind: target.kind,
            });
            let request: SkillCreateRequest;
            try {
                request = await ref.result;
            } catch {
                return;
            }
            const name = request?.name?.trim();
            if (!name || name === '.' || name === '..' || /[\\/]/.test(name)) {
                this.error = t('skills.invalidName');
                return;
            }
            if (name === target.name) return;
            const newPath = [parent, name].filter(Boolean).join('/');
            const affectsOpen = this.containsOpen(target.path);
            if (affectsOpen && !(await this.allowDiscard())) return;
            await this.skills.rename(target.path, newPath, target.revision);
            if (affectsOpen) await this.loadFile(newPath + this.openPath.slice(target.path.length));
            await this.refreshTree();
            this.expandDirectoryPath(parent);
            const node = this.find(this.nodes, newPath);
            this.selectedNode = node;
            this.error = '';
        } catch (error) {
            this.showError(error);
            await this.refreshTree();
        } finally {
            this.busy = false;
        }
    }

    /** 删除影响当前文件或其祖先时，另外保护尚未保存的编辑内容。 */
    async removeSelected(): Promise<void> {
        if (!this.canModifySelected) return;
        const target = { ...this.selectedNode! };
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
                true,
            );
            if (!ok || (this.containsOpen(target.path) && !(await this.allowDiscard()))) return;
            await this.skills.delete(target.path, target.revision);
            if (this.containsOpen(target.path)) {
                this.openPath = '';
                this.original = '';
                this.draft = '';
                this.revision = '';
                this.previewHtml = '';
                this.editing = false;
            }
            this.selectedNode = null;
            await this.refreshTree();
            this.error = '';
        } catch (error) {
            this.showError(error);
            await this.refreshTree();
        } finally {
            this.busy = false;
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
            ? this.confirm.ask('skills.unsaved', t('skills.discardBody'), 'skills.discard', true)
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
