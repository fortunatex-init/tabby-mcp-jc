import * as fs from 'fs';
import { Injectable, NgZone, OnDestroy } from '@angular/core';
import { NgbModal, NgbModalRef } from '@ng-bootstrap/ng-bootstrap';
import { Subject } from 'rxjs';
import { ConfigService } from 'tabby-core';
import { requirePermission } from '../core/model-permissions';

import {
    BaseSkillConflict,
    SkillDiscoveryOptions,
    SkillDiscoveryResult,
    SkillEntry,
    SkillStore,
} from '../core/skill-store';
import { BASE_SKILL_PATH } from '../core/base-skill';
import { SkillConfirmModalComponent } from '../components/skillConfirmModal.component';
import { mcpModalOptions } from '../components/modal-style';
import { McpControlService } from './mcp-control.service';
import { ToastService } from './toast.service';
import { t } from '../i18n/t';
import { getPauseFlagPath } from '../core/pause-flag';

/** 设置页使用的完整文件树，path 始终为技能根目录下的相对路径。 */
export interface SkillTreeNode {
    name: string;
    path: string;
    kind: 'directory' | 'file';
    children?: SkillTreeNode[];
    revision?: string;
}

/** 在文件存储之外协调确认弹窗，不把待确认内容或修改历史持久化。 */
@Injectable({ providedIn: 'root' })
export class SkillService implements OnDestroy {
    readonly store = new SkillStore();
    readonly rootDir = this.store.rootPath;
    readonly changed$ = new Subject<void>();
    pendingCount = 0;
    private ready: Promise<void> | undefined;
    private confirmationQueue: Promise<void> = Promise.resolve();
    private watcher: fs.FSWatcher | undefined;
    private watchTimer: ReturnType<typeof setTimeout> | undefined;
    /** 独立监听排序文件，其他窗口拖动后也能更新节点树。 */
    private orderWatching = false;
    private readonly orderChanged = () => this.notify();
    private modals = new Set<NgbModalRef>();
    private activeCalls = new Set<AbortController>();
    private destroyed = false;

    constructor(
        private zone: NgZone,
        private modal: NgbModal,
        private toast: ToastService,
        private control: McpControlService,
        private config: ConfigService,
    ) {}

    /** 首次使用创建入口技能；升级冲突独立等待确认，不阻塞目录读取。 */
    initialize(): Promise<void> {
        if (!this.ready) {
            this.ready = this.store
                .initialize()
                .then(result => {
                    this.watch();
                    if (result.status === 'conflict') {
                        void this.confirmBaseUpgrade(result.conflict).catch(error => {
                            if (!this.destroyed) this.toast.error(error.message || String(error));
                        });
                    }
                    this.notify();
                })
                .catch(error => {
                    this.ready = undefined;
                    throw error;
                });
        }
        return this.ready;
    }

    /** 模型只查摘要，避免为整个设置页文件树计算每个文件的版本。 */
    async discover(options: SkillDiscoveryOptions): Promise<SkillDiscoveryResult> {
        await this.initialize();
        return this.store.discover(options);
    }

    async list(): Promise<SkillTreeNode[]> {
        await this.initialize();
        const convert = (entry: SkillEntry): SkillTreeNode => ({
            name: entry.name,
            path: entry.path,
            kind: entry.type,
            revision: entry.hash,
            ...(entry.children ? { children: entry.children.map(convert) } : {}),
        });
        return (await this.store.list()).map(convert);
    }

    async read(path: string): Promise<{ content: string; revision: string }> {
        await this.initialize();
        const file = await this.store.read(path);
        return { content: file.content, revision: file.hash };
    }

    /** 手动编辑携带读入时的版本标识，防止覆盖别的窗口或智能体刚保存的文件。 */
    async save(path: string, content: string, expectedRevision: string): Promise<void> {
        await this.initialize();
        await this.store.save(path, content, expectedRevision);
        this.notify();
    }

    /** 恢复本版默认指南，使用界面确认的版本检测其他窗口的修改。 */
    async restoreGuide(expectedRevision: string): Promise<void> {
        await this.initialize();
        await this.store.restoreGuide(expectedRevision);
        this.notify();
    }

    async createFile(path: string, content = ''): Promise<void> {
        await this.initialize();
        await this.store.save(path, content, null);
        this.notify();
    }

    async createDirectory(path: string): Promise<void> {
        await this.initialize();
        await this.store.createFolder(path);
        this.notify();
    }

    async rename(path: string, newPath: string, expectedRevision?: string): Promise<void> {
        await this.initialize();
        const entry = await this.store.stat(path);
        if (!entry) throw this.error('not_found', t('skills.fileMissing'));
        await this.store.rename(path, newPath, expectedRevision ?? entry.hash);
        this.notify();
    }

    /** 仅保存同级节点顺序，既不修改文件内容，也不要求丢弃当前草稿。 */
    async reorder(parentPath: string, orderedPaths: string[]): Promise<void> {
        await this.initialize();
        await this.store.reorder(parentPath, orderedPaths);
        this.notify();
    }

    async delete(path: string, expectedRevision?: string): Promise<void> {
        await this.initialize();
        const entry = await this.store.stat(path);
        if (!entry) throw this.error('not_found', t('skills.fileMissing'));
        await this.store.delete(path, expectedRevision ?? entry.hash);
        this.notify();
    }

    /** 模型仅能提出保存；确认前不创建目录或写文件，取消、暂停和过期确认都不能落盘。 */
    async saveFromModel(
        args: { path: string; content: string; description: string; expected_revision?: string },
        caller?: string,
        signal?: AbortSignal,
    ): Promise<{ ok: boolean; path: string; revision: string }> {
        if (
            typeof args.path !== 'string' ||
            !args.path.trim() ||
            typeof args.content !== 'string' ||
            typeof args.description !== 'string' ||
            !args.description.trim() ||
            (args.expected_revision !== undefined && typeof args.expected_revision !== 'string')
        ) {
            throw this.error('invalid_args', t('skills.saveArgsRequired'));
        }
        const controller = new AbortController();
        this.activeCalls.add(controller);
        const onAbort = () => controller.abort();
        const onPause = () => {
            if (this.control.paused) controller.abort();
        };
        const paused = this.control.cancelWaits$.subscribe(onAbort);
        fs.watchFile(getPauseFlagPath(), { interval: 250, persistent: false }, onPause);
        signal?.addEventListener('abort', onAbort, { once: true });
        if (signal?.aborted || this.control.paused) controller.abort();
        const assertActive = () => {
            // 仅约束模型保存，在审批和等待文件锁之后也要复查。手动编辑不受影响。
            requirePermission(this.config.store.tabbyMcp, 'allowSaveSkill');
            if (this.control.paused || controller.signal.aborted || this.destroyed) {
                throw this.error('client_cancelled', t('skills.callCancelled'));
            }
        };
        try {
            assertActive();
            await this.initialize();
            const relativePath = this.store.modelSavePath(args.path);
            const current = await this.store.readIfExists(relativePath);
            if (args.expected_revision !== undefined && args.expected_revision !== current?.hash) {
                throw this.error('skill_conflict', t('skills.conflict'));
            }
            assertActive();
            const accepted = await this.confirm(
                {
                    source: caller || t('skills.unknownModel'),
                    relativePath,
                    description: args.description.trim(),
                    currentContent: current?.content ?? null,
                    proposedContent: args.content,
                    mode: 'save',
                },
                controller.signal,
            );
            assertActive();
            if (!accepted) throw this.error('skill_save_denied', t('skills.saveDenied'));
            const saved = await this.store.save(
                relativePath,
                args.content,
                current?.hash ?? null,
                assertActive,
            );
            this.notify();
            return { ok: true, path: saved.path, revision: saved.hash };
        } finally {
            this.activeCalls.delete(controller);
            paused.unsubscribe();
            fs.unwatchFile(getPauseFlagPath(), onPause);
            signal?.removeEventListener('abort', onAbort);
        }
    }

    /** 基础模板与用户文件都变化时，复用同一差异确认界面。 */
    private async confirmBaseUpgrade(conflict: BaseSkillConflict): Promise<void> {
        const accepted = await this.confirm({
            source: t('skills.upgradeSource'),
            relativePath: BASE_SKILL_PATH,
            description: t('skills.upgradeDescription'),
            currentContent: conflict.currentContent,
            proposedContent: conflict.templateContent,
            mode: 'upgrade',
        });
        if (this.destroyed) return;
        await this.store.resolveBaseSkill(accepted ? 'use_new' : 'keep_current', conflict);
        this.notify();
    }

    /** 同一窗口依次展示确认，调用方断开时及时关闭对应弹窗并释放队列。 */
    private async confirm(
        proposal: {
            source: string;
            relativePath: string;
            description: string;
            currentContent: string | null;
            proposedContent: string;
            mode: 'save' | 'upgrade';
        },
        signal?: AbortSignal,
    ): Promise<boolean> {
        this.pendingCount++;
        this.notify();
        const previous = this.confirmationQueue;
        let release!: () => void;
        this.confirmationQueue = new Promise<void>(resolve => {
            release = resolve;
        });
        let ref: NgbModalRef | undefined;
        const cancelled = () => ref?.dismiss('cancelled');
        let turnStarted = false;
        let abortWhileQueued: (() => void) | undefined;
        try {
            // 队列中的调用也能立即响应断开，但不能让后续确认越过前面尚未完成的弹窗。
            const turn = await new Promise<boolean>(resolve => {
                abortWhileQueued = () => resolve(false);
                signal?.addEventListener('abort', abortWhileQueued, { once: true });
                if (signal?.aborted || this.destroyed) resolve(false);
                previous.then(() => resolve(true));
            });
            signal?.removeEventListener('abort', abortWhileQueued);
            if (!turn) return false;
            turnStarted = true;
            if (signal?.aborted || this.destroyed) return false;
            ref = this.zone.run(() => {
                const opened = this.modal.open(SkillConfirmModalComponent, {
                    ...mcpModalOptions('warning', 'mcp-skill-confirm-title'),
                    size: 'xl',
                    keyboard: false,
                });
                // 管道回调运行在 Angular 外部，说明与差异必须在同一轮变更检测前赋值。
                Object.assign(opened.componentInstance, proposal);
                return opened;
            });
            this.modals.add(ref);
            signal?.addEventListener('abort', cancelled, { once: true });
            if (signal?.aborted) cancelled();
            try {
                return (await ref.result) === true;
            } catch {
                return false;
            }
        } finally {
            if (ref) this.modals.delete(ref);
            signal?.removeEventListener('abort', cancelled);
            if (abortWhileQueued) signal?.removeEventListener('abort', abortWhileQueued);
            this.pendingCount--;
            if (turnStarted) release();
            else void previous.then(release);
            this.notify();
        }
    }

    /** 文件监视让其他窗口、智能体和外部编辑器保存后，当前文件树也能及时刷新。 */
    private watch(): void {
        if (!this.orderWatching && !this.destroyed) {
            fs.watchFile(
                this.store.orderPath,
                { persistent: false, interval: 250 },
                this.orderChanged,
            );
            this.orderWatching = true;
        }
        if (this.watcher || this.destroyed) return;
        try {
            this.watcher = fs.watch(this.rootDir, { recursive: true, persistent: false }, () => {
                clearTimeout(this.watchTimer);
                this.watchTimer = setTimeout(() => this.notify(), 100);
            });
            this.watcher.on('error', () => {
                this.watcher?.close();
                this.watcher = undefined;
            });
        } catch {
            /* 不支持递归监视的平台仍可通过页面刷新读取最新磁盘内容。 */
        }
    }

    private notify(): void {
        if (!this.destroyed) this.zone.run(() => this.changed$.next());
    }

    private error(code: string, message: string): Error & { code: string } {
        return Object.assign(new Error(message), { code });
    }

    ngOnDestroy(): void {
        this.destroyed = true;
        for (const controller of this.activeCalls) controller.abort();
        this.watcher?.close();
        if (this.orderWatching) fs.unwatchFile(this.store.orderPath, this.orderChanged);
        clearTimeout(this.watchTimer);
        for (const modal of this.modals) modal.dismiss('destroyed');
        this.changed$.complete();
    }
}
