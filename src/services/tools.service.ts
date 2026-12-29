import { AsyncLocalStorage } from 'async_hooks';
import * as path from 'path';
import { Injectable, NgZone } from '@angular/core';
import { NEVER, from, merge, of, timer } from 'rxjs';
import { debounceTime, filter, ignoreElements, map, switchMap, take, tap } from 'rxjs/operators';
import { ConfigService, HostWindowService, PlatformService } from 'tabby-core';
import { NgbModal, NgbModalRef } from '@ng-bootstrap/ng-bootstrap';
import { BaseTerminalTabComponent, type ConnectableTerminalTabComponent } from 'tabby-terminal';

import { TERMINAL_KEYS, validConnectTarget } from '../core/tool-definitions';
import { permissionSnapshot, requirePermission } from '../core/model-permissions';
import { BASE_SKILL_CONTENT, BASE_SKILL_PATH, GUIDE_SECTIONS } from '../core/base-skill';
import { readSkillSlice, type SkillSliceOptions } from '../core/skill-markdown';

import { AuditEntry, AuditService } from './audit.service';
import { TabbyMcpConfig, isConfirmNonWhitelisted } from './config';
import { ConfirmModalComponent } from '../components/confirmModal.component';
import { mcpModalOptions } from '../components/modal-style';
import { TabRegistryService } from './tab-registry.service';
import { ActivityTabFlashService } from './activity-tab-flash.service';
import { McpControlService } from './mcp-control.service';
import { SkillService } from './skill.service';
import { assertNoSubmit, sanitizeCommandText } from '../core/sanitize';
import { describePending } from '../core/line-state';
import { encodeCursor, resolveReadWithCursor } from '../core/read-slice';
import { awaitOutput, prepareOutputWait, waitTerminal, timeoutMs } from '../core/await-output';
import {
    bufferRange,
    OutputChanges,
    searchTerminal,
    selectionResult,
} from '../core/terminal-output';
import { ToolError } from '../core/tool-error';
import { checkWhitelist } from '../core/whitelist';
import { FocusCountdown } from '../core/focus-countdown';
import { downloadFile, uploadFile, SftpSession, NativeTransfer } from '../core/sftp-transfer';

export { ToolError } from '../core/tool-error';

const IDLE_MS = 250;

const MAX_EXPLANATION_CHARS = 300;

const WAIT_DISABLED_REASON =
    '仅在「写入终端」开启且选择「等待回车」时可等待，本次未等待。请用户告知执行进度。';

const CONFIRM_TIMEOUT_SEC = 30;
const AWAIT_ENTER_TIMEOUT_SEC = 30;

/** 特殊按键和关闭标签使用专用确认文案，不能显示为普通命令粘贴。 */
interface ApprovalDetails {
    reason?: string;
    detail?: string;
    action?: 'send_keys' | 'close_tab';
}

interface ConfirmOutcome {
    confirmed: boolean;
    timedOut?: boolean;
    clientGone?: boolean;
    paused?: boolean;
    feedback?: string;
}

const toolCallCtx = new AsyncLocalStorage<{
    caller?: string;
    signal?: AbortSignal;
    /** 打开标签后或写入转入等待时切换图标，调用结束时统一释放。 */
    observing?: (id: string, kind: 'connect_tab' | 'await_output') => void;
}>();

@Injectable({ providedIn: 'root' })
export class ToolsService {
    /** Tabby 上传采用固定临时文件名，同一 SSH 目标需串行化以免互相覆盖。 */
    private uploadQueues = new WeakMap<object, Map<string, Promise<void>>>();
    /** 防止多个 MCP 调用同时在同一标签页建立会话。 */
    private readonly reconnectingTabs = new WeakSet<BaseTerminalTabComponent<any>>();
    /** 同一窗口的后台审批共用任务栏提醒，单个请求取消不能清除其他审批的提醒。 */
    private readonly flashingApprovals = new Set<NgbModalRef>();

    constructor(
        private registry: TabRegistryService,
        private config: ConfigService,
        private audit: AuditService,
        private zone: NgZone,
        private ngbModal: NgbModal,
        private control: McpControlService,
        private platform: PlatformService,
        private skills: SkillService,
        private hostWindow: HostWindowService,
        private tabActivity: ActivityTabFlashService,
    ) {}

    private get settings(): TabbyMcpConfig {
        return this.config.store?.tabbyMcp;
    }

    get readTerminalEnabled(): boolean {
        return this.settings?.allowReadTerminal === true;
    }

    /** 写入开启时二选一。旧配置的两个布尔值可能同时为真或同时为假，只以明确的自动授权为准。 */
    get waitForEnterEnabled(): boolean {
        return this.settings?.allowWriteTerminal === true && this.settings.allowAutoEnter !== true;
    }

    /** 工具快照和提交前复查都只报告实际生效的自动回车权限。 */
    private get autoEnterAllowed(): boolean {
        return this.settings?.allowWriteTerminal === true && this.settings.allowAutoEnter === true;
    }

    async call(
        name: string,
        args: any,
        opts?: { caller?: string; signal?: AbortSignal },
    ): Promise<any> {
        return toolCallCtx.run({ caller: opts?.caller, signal: opts?.signal }, () =>
            this.dispatch(name, args),
        );
    }

    private async dispatch(name: string, args: any): Promise<any> {
        if (this.control.paused) {
            throw new ToolError(
                'paused',
                '用户已「全部断开并暂停」MCP 服务。这不是故障 —— 等用户在 Tabby 里点「恢复服务」后再重试。',
            );
        }
        const kind =
            name === 'list_tabs' ||
            name === 'list_profiles' ||
            name === 'connect_tab' ||
            name === 'send_keys' ||
            name === 'close_tab' ||
            name === 'list_files' ||
            name === 'read_terminal' ||
            name === 'search_terminal' ||
            name === 'await_output' ||
            name === 'write_terminal' ||
            name === 'await_enter' ||
            name === 'upload_file' ||
            name === 'download_file'
                ? name
                : 'other';
        const caller = toolCallCtx.getStore()?.caller;
        // 列表与共享技能不占用终端。connect_tab 的目标 ID 只有宿主返回后才可用。
        const tabId =
            kind !== 'other' &&
            kind !== 'list_tabs' &&
            kind !== 'list_profiles' &&
            kind !== 'connect_tab'
                ? args?.tab_id
                : undefined;
        let finish = tabId ? this.tabActivity?.begin(tabId, kind, caller) : undefined;
        const context = toolCallCtx.getStore();
        if (context)
            context.observing = (id, operation) => {
                finish?.();
                finish = this.tabActivity?.begin(id, operation, caller);
            };
        try {
            const result = await this.dispatchInner(name, args);
            this.control.record(kind, name, { tabId: tabId ?? result?.tab_id, result: 'ok' });
            return result;
        } catch (e: any) {
            this.control.record(kind, `${name} 失败`, {
                tabId,
                result: e?.code || 'error',
            });
            throw e;
        } finally {
            finish?.();
        }
    }

    private async dispatchInner(name: string, args: any): Promise<any> {
        switch (name) {
            case 'list_tabs':
                return this.listTabs();
            case 'list_profiles':
            case 'connect_tab':
                return this.profileTool(name, args ?? {});
            case 'close_tab':
            case 'send_keys':
                return this.terminalAction(name, args ?? {});
            case 'read_terminal':
            case 'search_terminal':
            case 'await_output':
                return this.observeTerminal(name, args ?? {});
            case 'write_terminal':
                return this.writeTerminal(args ?? {});
            case 'await_enter':
                return this.awaitEnter(args ?? {});
            case 'list_files':
            case 'upload_file':
            case 'download_file':
                return this.sftpTool(name, args ?? {});
            case 'list_skills':
            case 'read_skill':
            case 'save_skill':
                return this.skillTool(name, args ?? {});
            default:
                throw new ToolError('unknown_tool', `unknown tool: ${name}`);
        }
    }

    /** 配置的读取和打开均保留调用来源。宿主异常可能带有连接参数，不能原样转发。 */
    private async profileTool(name: 'list_profiles' | 'connect_tab', args: any) {
        const signal = toolCallCtx.getStore()?.signal;
        const check = () => {
            if (signal?.aborted) throw new ToolError('client_cancelled', '调用方已断开');
            if (this.control.paused) throw new ToolError('paused', '服务已暂停');
            requirePermission(
                this.settings,
                name === 'list_profiles' ? 'allowListProfiles' : 'allowConnectTab',
            );
        };
        try {
            check();
            if (name === 'list_profiles') {
                const result = await this.registry.listProfiles();
                check();
                this.writeAudit({ tool: name, result: 'ok' });
                return result;
            }
            if (!validConnectTarget(args))
                throw new ToolError(
                    'invalid_args',
                    'profile_id 和 tab_id 必须且只能传一个非空字符串',
                );
            const { reconnect_if_disconnected = false, wait_until_connected = false } = args;
            if (
                typeof reconnect_if_disconnected !== 'boolean' ||
                typeof wait_until_connected !== 'boolean'
            )
                throw new ToolError(
                    'invalid_args',
                    'reconnect_if_disconnected 与 wait_until_connected 必须为布尔值',
                );
            const timeout = timeoutMs(args.timeout);
            const direct = args.tab_id !== undefined;
            const result = direct
                ? { tab_id: args.tab_id, reused: true }
                : await this.registry.openTab(args, check);
            const tab = this.requireTab(result.tab_id);
            check();
            toolCallCtx.getStore()?.observing?.(result.tab_id, 'connect_tab');
            const state =
                direct || reconnect_if_disconnected || wait_until_connected
                    ? await this.connectOpenedTab(
                          tab,
                          result.tab_id,
                          direct ? 'direct' : result.reused && reconnect_if_disconnected,
                          wait_until_connected,
                          timeout,
                          signal,
                      )
                    : undefined;
            check();
            this.writeAudit({
                tool: name,
                tabId: result.tab_id,
                tabTitle: tab.customTitle || tab.title,
                result: 'ok',
            });
            return state ? { ...result, ...state } : result;
        } catch (error) {
            const safe =
                error instanceof ToolError
                    ? error
                    : new ToolError(
                          'profile_error',
                          'Tabby 处理终端配置失败，请在 Tabby 中查看提示',
                      );
            this.writeAudit({
                tool: name,
                tabId: args.tab_id,
                result: safe.code.endsWith('_disabled') ? 'denied' : 'error',
                error: safe.code,
            });
            throw safe;
        }
    }

    /** 仅对已复用且确已断线的标签发起原生重连。Tabby 在握手期间也可能没有 session。 */
    private async connectOpenedTab(
        tab: BaseTerminalTabComponent<any>,
        tabId: string,
        reconnect: boolean | 'direct',
        wait: boolean,
        timeout: number,
        signal?: AbortSignal,
    ) {
        const host = tab as BaseTerminalTabComponent<any> & {
            activeKIPrompt?: unknown;
            reconnectOffered?: boolean;
            isDisconnectedByHand?: boolean;
        };
        const state = () => {
            requirePermission(this.settings, 'allowConnectTab');
            if (this.registry.get(tabId) !== tab)
                throw new ToolError('tab_closed', '连接期间标签已关闭');
            if (host.activeKIPrompt) return 'auth_required';
            if (tab.session?.open && tab.frontendIsReady) return 'connected';
            if (
                !tab.session?.open &&
                tab.frontendIsReady &&
                !this.reconnectingTabs.has(tab) &&
                (host.reconnectOffered ||
                    host.isDisconnectedByHand ||
                    (host.reconnectOffered === undefined && tab.session?.open === false))
            )
                return 'disconnected';
            return 'connecting';
        };
        let status = state();
        let attempt: Promise<{ status: string }> | undefined;
        const direct = reconnect === 'direct';
        if (direct && typeof (host as any).reconnect !== 'function') {
            throw new ToolError('reconnect_unsupported', '该标签页不支持 Tabby 原生重连');
        }
        // 指定标签时保留原生重连。宿主正握手或等待认证时不得重复启动连接。
        const explicitRetry =
            direct &&
            status === 'connecting' &&
            host.reconnectOffered === undefined &&
            !tab.session?.open;
        if ((reconnect && status === 'disconnected') || explicitRetry) {
            attempt = this.reconnectTab(tabId).then(
                () => ({ status: state() }),
                error => {
                    if (!direct && error instanceof ToolError && error.code === 'reconnect_failed')
                        return { status: 'reconnect_failed' };
                    throw error;
                },
            );
            status = 'connecting';
        }
        if (status === 'connecting' && (wait || attempt)) {
            // open 切换和交互认证提示在宿主中没有统一的可观察事件，等待期间短暂检查状态。
            const result = await waitTerminal(
                { tab, signal, cancel$: this.control.cancelWaits$ },
                timeout,
                merge(
                    attempt ? from(attempt) : NEVER,
                    timer(0, 100).pipe(map(() => ({ status: state() }))),
                ).pipe(filter(item => item.status !== 'connecting')),
            );
            status = result.status;
        }
        return {
            status:
                direct && status === 'connected'
                    ? attempt
                        ? 'reconnected'
                        : 'already_connected'
                    : status,
            timed_out: status === 'timed_out',
            connected: tab.session?.open === true,
            ready: tab.frontendIsReady === true,
        };
    }

    /** 全文沿用旧响应。片段的版本带独立前缀，误传给保存工具时无法通过整篇版本检查。 */
    private skillResponse(
        args: SkillSliceOptions & { path: string },
        content: string,
        revision?: string,
    ) {
        if (Object.keys(args).some(key => !['path', 'section', 'offset', 'limit'].includes(key))) {
            throw new ToolError('invalid_args', 'read_skill 仅支持 path、section、offset 和 limit');
        }
        const { path, section, offset, limit } = args;
        const slice =
            section === undefined && offset === undefined && limit === undefined
                ? undefined
                : readSkillSlice(
                      content,
                      { section, offset, limit },
                      path === BASE_SKILL_PATH ? GUIDE_SECTIONS : undefined,
                  );
        return {
            path,
            ...(slice ?? { content }),
            ...(revision === undefined
                ? { builtin: true }
                : { revision: slice?.partial ? 'partial:' + revision : revision }),
        };
    }

    /** 技能工具与终端标签无关，所有 MCP 客户端共享同一个本地技能目录。 */
    private async skillTool(name: string, args: any): Promise<any> {
        if (name === 'read_skill' && (typeof args.path !== 'string' || !args.path.trim())) {
            throw new ToolError('invalid_args', 'path 必须是技能目录下的相对文件路径');
        }
        try {
            // 读取关闭时仅公开插件随包指南，不访问技能目录或用户编辑版本。
            if (
                name === 'read_skill' &&
                args.path === BASE_SKILL_PATH &&
                this.settings?.allowReadSkills !== true
            ) {
                return this.skillResponse(args, BASE_SKILL_CONTENT);
            }
            const check = () =>
                requirePermission(
                    this.settings,
                    name === 'save_skill' ? 'allowSaveSkill' : 'allowReadSkills',
                );
            check();
            if (name === 'list_skills') {
                const page = await this.skills.discover(args);
                check();
                return {
                    root: this.skills.rootDir,
                    entrypoint: BASE_SKILL_PATH,
                    ...page,
                    entries: page.entries.map(({ type, ...entry }) => ({ ...entry, kind: type })),
                };
            }
            if (name === 'read_skill') {
                const file = await this.skills.read(args.path);
                check();
                return this.skillResponse(args, file.content, file.revision);
            }
            const context = toolCallCtx.getStore();
            return await this.skills.saveFromModel(args, context?.caller, context?.signal);
        } catch (error: any) {
            if (error?.code?.endsWith?.('_disabled'))
                this.writeAudit({ tool: name, result: 'denied', error: error.code });
            throw error instanceof ToolError
                ? error
                : new ToolError(error?.code || 'skill_io_error', error?.message || String(error));
        }
    }

    /** 共用 SSH 连接与暂停、取消检查。目录、上传和下载分别授权。 */
    private async sftpTool(
        name: 'list_files' | 'upload_file' | 'download_file',
        args: any,
    ): Promise<any> {
        const listing = name === 'list_files';
        const uploading = name === 'upload_file';
        const permission = () => {
            if (listing) return requirePermission(this.settings, 'allowListFiles');
            const enabled = uploading
                ? this.settings?.allowUploadFile
                : this.settings?.allowDownloadFile;
            if (enabled !== true) {
                throw new ToolError(
                    uploading ? 'upload_disabled' : 'download_disabled',
                    `用户在 Tabby 的模型权限中关闭了“${uploading ? '上传文件' : '下载文件'}”，本次不执行 SFTP 操作。请等待用户开启后再调用，不要重试。`,
                );
            }
        };
        let localPath: string | undefined = undefined;
        let tab: BaseTerminalTabComponent<any> | undefined;
        let cancelled: 'paused' | 'tab_closed' | undefined;
        const subscriptions: Array<{ unsubscribe(): void }> = [];
        try {
            permission();
            if (listing) {
                this.validateFilePath(args.remote_path, 'remote_path');
            } else {
                localPath = this.resolveTransferPath(args, uploading);
            }
            tab = this.requireTab(args.tab_id);
            const ssh = this.requireSshSession(tab);
            const signal = toolCallCtx.getStore()?.signal;
            const check = () => {
                permission();
                if (cancelled === 'paused' || this.control.paused) {
                    throw new ToolError('paused', '服务已暂停，文件传输已停止');
                }
                if (signal?.aborted)
                    throw new ToolError('client_cancelled', '调用方已断开，文件传输已停止');
                if (
                    cancelled === 'tab_closed' ||
                    this.registry.get(args.tab_id) !== tab ||
                    (tab as any).sshSession !== ssh ||
                    !ssh.open
                ) {
                    throw new ToolError('session_closed', '目标 SSH 会话已关闭，文件传输无法继续');
                }
            };
            subscriptions.push(
                this.control.cancelWaits$.subscribe(() => {
                    cancelled = 'paused';
                }),
            );
            subscriptions.push(
                tab.destroyed$.subscribe(() => {
                    cancelled = 'tab_closed';
                }),
            );
            check();
            const sftp: SftpSession = await ssh.openSFTP();
            check();
            if (listing) {
                const files = await sftp.readdir(args.remote_path);
                check();
                const entries = files
                    .filter(file => file.name !== '.' && file.name !== '..')
                    .map(file => ({
                        name: file.name,
                        type: file.isSymlink ? 'symlink' : file.isDirectory ? 'directory' : 'file',
                        size: file.size,
                        modified_at: file.modified?.toJSON() ?? null,
                    }));
                this.writeAudit({
                    tool: name,
                    tabId: args.tab_id,
                    tabTitle: tab.customTitle || tab.title,
                    remotePath: args.remote_path,
                    text: args.remote_path,
                    result: 'ok',
                });
                return { path: args.remote_path, entries };
            }
            const register = (transfer: NativeTransfer) => this.registerFileTransfer(transfer);
            const bytes = uploading
                ? await this.withUploadLock(ssh, args.remote_path, () =>
                      uploadFile(sftp, localPath!, args.remote_path, check, register, args.resume),
                  )
                : await downloadFile(sftp, args.remote_path, localPath, check, register);
            this.writeAudit({
                tool: name,
                tabId: args.tab_id,
                tabTitle: tab.customTitle || tab.title,
                text: `${localPath} ${uploading ? '→' : '←'} ${args.remote_path}`,
                localPath,
                remotePath: args.remote_path,
                bytes,
                result: 'ok',
            });
            return {
                ok: true,
                transport: 'sftp',
                local_path: localPath,
                remote_path: args.remote_path,
                bytes_transferred: bytes,
            };
        } catch (e: any) {
            const error =
                e instanceof ToolError
                    ? e
                    : new ToolError(
                          listing
                              ? 'list_failed'
                              : e?.code === 'transfer_cancelled'
                                ? 'transfer_cancelled'
                                : 'transfer_failed',
                          e?.message || String(e),
                      );
            this.writeAudit({
                tool: name,
                tabId: args.tab_id,
                tabTitle: tab?.customTitle || tab?.title,
                localPath,
                remotePath: args.remote_path,
                result: error.code.endsWith('_disabled') ? 'denied' : 'error',
                error: error.code,
            });
            throw error;
        } finally {
            for (const subscription of subscriptions) subscription.unsubscribe();
        }
    }

    /** 验证两端路径和上传选项后，返回本机绝对路径供传输和审计复用。 */
    private resolveTransferPath(args: any, uploading: boolean): string {
        if (uploading && args.resume !== undefined && typeof args.resume !== 'boolean') {
            throw new ToolError('invalid_args', 'resume 必须是布尔值');
        }
        for (const field of ['local_path', 'remote_path']) {
            this.validateFilePath(args[field], field);
        }
        return path.resolve(args.local_path);
    }

    /** 路径原样交给宿主，保留文件名中的空格。 */
    private validateFilePath(value: unknown, field: string): void {
        if (typeof value !== 'string' || !value.trim() || value.includes('\0')) {
            throw new ToolError('invalid_args', field + ' 必须是非空路径');
        }
    }

    /** 文件传输只借用宿主已连接的 SSH 会话。 */
    private requireSshSession(tab: BaseTerminalTabComponent<any>): {
        open: boolean;
        openSFTP(): Promise<SftpSession>;
    } {
        const ssh = (tab as any).sshSession;
        if (tab.profile?.type !== 'ssh' || !ssh || typeof ssh.openSFTP !== 'function') {
            throw new ToolError('not_ssh', 'SFTP 需要一个已连接的 Tabby SSH 标签页');
        }
        return ssh;
    }

    /** 将受控传输交给宿主原生列表，进度与取消共享同一个传输对象。 */
    private registerFileTransfer(transfer: NativeTransfer): void {
        // Electron 的注册入口未包含在旧版抽象 SDK 中，运行时校验避免悄悄丢失列表。
        const platform = this.platform as PlatformService & {
            _registerFileTransfer?: (transfer: NativeTransfer) => void;
        };
        if (typeof platform?._registerFileTransfer !== 'function') {
            throw new ToolError('transfer_unavailable', '当前 Tabby 不支持注册原生文件传输列表');
        }
        this.zone.run(() => platform._registerFileTransfer!(transfer));
    }

    /** 同一会话同一路径按调用顺序上传，不影响不同路径或不同会话的传输。 */
    private async withUploadLock(
        ssh: object,
        remotePath: string,
        upload: () => Promise<number>,
    ): Promise<number> {
        // 仅归一化锁标识；SFTP 仍接收原路径，避免等价写法竞争同一临时文件。
        const lockKey = path.posix.normalize(remotePath);
        let queue = this.uploadQueues.get(ssh);
        if (!queue) {
            queue = new Map();
            this.uploadQueues.set(ssh, queue);
        }
        const previous = queue.get(lockKey);
        let release!: () => void;
        const current = new Promise<void>(resolve => {
            release = resolve;
        });
        queue.set(lockKey, current);
        await previous;
        try {
            return await upload();
        } finally {
            release();
            // 有后续上传时，队尾已由下一次调用接管。
            //noinspection ES6MissingAwait
            if (queue.get(lockKey) === current) queue.delete(lockKey);
        }
    }

    /** 只返回权限快照，具体操作仍按执行时的设置鉴权。 */
    private listTabs(): any {
        const tabs = this.registry.list().map(({ id, tab, active }) => {
            const xterm = this.xtermOf(tab);
            return {
                id,
                title: tab.customTitle || tab.title || '(untitled)',
                type: tab.profile?.type ?? 'unknown',
                profile_name: tab.profile?.name,
                profile_id: tab.profile?.id ?? null,
                group: this.registry.groupName(tab.profile?.group),
                connected: tab.session?.open === true,
                created_by_mcp: this.registry.createdByMcp(tab),
                pending_input: this.registry.judgeLine(tab) !== null,
                ai_activity: this.tabActivity?.current?.(id) ?? null,
                active,
                ready: !!xterm,
                cols: xterm?.cols,
                rows: xterm?.rows,
                alt_screen: xterm?.buffer?.active?.type === 'alternate',
            };
        });
        this.writeAudit({ tool: 'list_tabs', result: 'ok' });
        return {
            tabs,
            permissions: {
                ...permissionSnapshot(this.settings),
                allow_read_terminal: this.readTerminalEnabled,
                allow_auto_enter: this.autoEnterAllowed,
                allow_wait_enter: this.waitForEnterEnabled,
                allow_upload_file: this.settings?.allowUploadFile === true,
                allow_download_file: this.settings?.allowDownloadFile === true,
                max_read_lines: this.readLimit(undefined),
            },
        };
    }

    /** 弹窗和审计使用同一份单行操作说明。 */
    private actionExplanation(value: unknown): string {
        if (typeof value !== 'string' || !value.trim()) {
            throw new ToolError('invalid_args', '请用 explanation 说明本次操作的原因');
        }
        return value.replace(/\s+/g, ' ').trim().slice(0, MAX_EXPLANATION_CHARS);
    }

    /** 单次按键和关闭操作会立即影响终端，每次向用户展示目标和真实动作。 */
    private async terminalAction(name: 'send_keys' | 'close_tab', args: any) {
        const { tab_id: id, key } = args;
        const closing = name === 'close_tab';
        try {
            requirePermission(this.settings, closing ? 'allowCloseTab' : 'allowSendKeys');
        } catch (error) {
            this.writeAudit({ tool: name, tabId: id, result: 'denied', error: error.code });
            throw error;
        }
        if (
            !closing &&
            (typeof key !== 'string' || !Object.prototype.hasOwnProperty.call(TERMINAL_KEYS, key))
        ) {
            throw new ToolError('invalid_args', 'key 必须是允许的单个按键');
        }
        const explanation = this.actionExplanation(args.explanation);
        const tab = this.requireTab(id);
        const title = tab.customTitle || tab.title || '(untitled)';
        const text = closing ? 'close_tab' : key;
        const audit: AuditEntry = {
            tool: name,
            tabId: id,
            tabTitle: title,
            text,
            explanation,
            result: 'denied',
        };
        const check = this.actionGuard(tab, id, closing, key);
        const signal = toolCallCtx.getStore()?.signal;
        try {
            check();
            const outcome = await this.confirm(
                [this.registry.groupName(tab.profile?.group), title, id]
                    .filter(Boolean)
                    .join(' / '),
                tab.profile?.type ?? '',
                text,
                explanation,
                { action: name },
                false,
                signal,
            );
            audit.confirmed = outcome.confirmed;
            if (!outcome.confirmed) {
                audit.feedback = outcome.feedback;
                if (outcome.clientGone) throw new ToolError('client_cancelled', '调用方已断开');
                if (outcome.paused) throw new ToolError('paused', '服务已暂停');
                if (outcome.timedOut)
                    throw new ToolError('confirm_timeout', '确认超时，重新发起前请询问用户');
                throw new ToolError(
                    'user_declined',
                    outcome.feedback || '用户拒绝了操作，请勿重试',
                );
            }
            check();
            if (closing) {
                await this.registry.closeTerminal(tab, check);
                audit.result = 'ok';
                return { ok: true, closed: true };
            }

            // 不创建新命令或发出回车事件，保留被中断命令的退出码和等待者。
            const alternate = this.xtermOf(tab)?.buffer?.active?.type === 'alternate';
            const data = TERMINAL_KEYS[key];
            this.registry.runAiWrite(tab, () => this.zone.run(() => tab.sendInput(data)));
            if (!alternate && (key === 'q' || key === 'Ctrl+C' || this.registry.judgeLine(tab))) {
                this.registry.recordInput(tab, Buffer.from(data), 'ai');
            }
            audit.result = 'ok';
            return { ok: true, sent: true, key };
        } catch (error) {
            const failure =
                error instanceof ToolError
                    ? error
                    : new ToolError(
                          closing ? 'close_failed' : 'send_failed',
                          'Tabby 操作失败，请核对终端状态',
                      );
            audit.error = failure.code;
            if (!(error instanceof ToolError)) audit.result = 'error';
            throw failure;
        } finally {
            this.writeAudit(audit);
        }
    }

    /** 确认前记录目标状态。弹窗返回和实际关闭前必须仍是同一会话、同一命令。 */
    private actionGuard(
        tab: BaseTerminalTabComponent<any>,
        id: string,
        closing: boolean,
        key?: string,
    ): () => void {
        const session = tab.session;
        const connected = session?.open;
        const parent = tab.parent;
        const signal = toolCallCtx.getStore()?.signal;
        const command = this.registry.command(tab);
        const running = command.running;
        const version = this.registry.inputVersion(tab);
        const screen = () => this.xtermOf(tab)?.buffer?.active?.type === 'alternate';
        const alternate = screen();
        // 用户确认和宿主 canClose 均可能跨越一次会话切换或命令提交。
        return () => {
            if (signal?.aborted) throw new ToolError('client_cancelled', '调用方已断开');
            if (this.control.paused) throw new ToolError('paused', '服务已暂停');
            requirePermission(this.settings, closing ? 'allowCloseTab' : 'allowSendKeys');
            if (this.registry.get(id) !== tab) throw new ToolError('tab_closed', '目标已关闭');
            if (tab.session !== session || session?.open !== connected || tab.parent !== parent)
                throw new ToolError('session_changed', '目标会话已切换');
            const pending = this.registry.judgeLine(tab);
            if (
                pending &&
                (closing || pending === 'ime_composing' || !['Ctrl+C', 'Ctrl+U'].includes(key))
            ) {
                throw new ToolError('pending_input', '终端有未提交输入，请先核对并处理');
            }
            if (closing) {
                this.checkCloseTarget(tab, id);
            } else if (!session?.open) {
                throw new ToolError('session_closed', '目标会话未连接');
            } else if (!tab.frontendIsReady) {
                throw new ToolError('tab_not_ready', '终端尚未就绪');
            }
            if (
                this.registry.inputVersion(tab) !== version ||
                this.registry.command(tab) !== command ||
                command.running !== running ||
                screen() !== alternate
            ) {
                throw new ToolError(
                    'target_changed',
                    '确认期间终端输入或前台任务已变化，请重新核对',
                );
            }
        };
    }

    /** 仅清理 MCP 新建的终端，尊重固定标签、分屏父级和已知前台任务。 */
    private checkCloseTarget(tab: BaseTerminalTabComponent<any>, id: string): void {
        if (!this.registry.createdByMcp(tab)) {
            throw new ToolError('not_mcp_tab', '不能关闭用户原有的终端');
        }
        for (let node: any = tab; node; node = node.parent) {
            if (node.pinned || node.effectivelyPinned)
                throw new ToolError('tab_pinned', '请保留固定标签');
        }
        if (this.tabActivity?.current(id)?.concurrent?.length) {
            throw new ToolError('tab_busy', '该终端仍有其他 MCP 操作');
        }
        if (
            tab.session?.open &&
            (this.registry.command(tab).running ||
                this.xtermOf(tab)?.buffer?.active?.type === 'alternate')
        ) {
            throw new ToolError('tab_busy', '终端仍有运行中的命令或全屏程序');
        }
    }

    /** 复用 Tabby 原生重连流程，等待新会话打开后再报告成功。 */
    private async reconnectTab(tabId: string): Promise<void> {
        if (typeof tabId !== 'string' || !tabId.trim()) {
            throw new ToolError('invalid_args', 'tab_id 必须是非空字符串');
        }
        const tab = this.requireTab(tabId) as BaseTerminalTabComponent<any> &
            Partial<Pick<ConnectableTerminalTabComponent<any>, 'reconnect'>>;
        const reconnect = tab.reconnect;
        if (typeof reconnect !== 'function') {
            throw new ToolError('reconnect_unsupported', '该标签页不支持 Tabby 原生重连');
        }
        if (this.reconnectingTabs.has(tab)) {
            throw new ToolError('reconnect_in_progress', '该标签页已有 MCP 重连请求正在进行');
        }
        if (tab.session?.open) {
            return;
        }
        if (!tab.frontendIsReady || !tab.frontend) {
            throw new ToolError('tab_not_ready', '请先在 Tabby 中打开该标签页，等待终端就绪');
        }
        if (toolCallCtx.getStore()?.signal?.aborted) {
            throw new ToolError('client_cancelled', '调用方已断开，未发起重连');
        }

        this.reconnectingTabs.add(tab);
        try {
            await this.zone.run(() => reconnect.call(tab));
            if (this.registry.get(tabId) !== tab) {
                throw new ToolError('tab_closed', '重连期间标签页已关闭，请重新调用 list_tabs');
            }
            // Tabby 的 SSH 初始化可能捕获连接异常，仅在终端里显示错误。
            if (!tab.session?.open) {
                throw new ToolError('reconnect_failed', '未能恢复连接，请查看 Tabby 中的连接提示');
            }
        } catch (e) {
            const error =
                e instanceof ToolError
                    ? e
                    : new ToolError('reconnect_failed', '未能恢复连接，请查看 Tabby 中的连接提示');
            throw error;
        } finally {
            this.reconnectingTabs.delete(tab);
        }
    }

    /** 单独读取和写入后等待均在返回数据之前重新检查权限。 */
    private checkRead(signal?: AbortSignal): void {
        if (!this.readTerminalEnabled)
            throw new ToolError(
                'read_disabled',
                '用户关闭了终端读取，请用户把需要查看的内容贴给你。',
            );
        if (signal?.aborted) throw new ToolError('client_cancelled', '调用方已断开');
    }

    /** 终端读取、搜索和等待共用权限和审计。审计只记录目标与状态，不保存选区、搜索词或输出。 */
    private async observeTerminal(name: string, args: any): Promise<any> {
        const signal = toolCallCtx.getStore()?.signal;
        const check = () => this.checkRead(signal);
        const audit: Pick<AuditEntry, 'tool' | 'tabId' | 'tabTitle'> = {
            tool: name,
            tabId: args.tab_id,
        };
        try {
            check();
            const tab = this.requireTab(args.tab_id);
            audit.tabTitle = tab.customTitle || tab.title;
            const frontend = tab.frontend;
            const xterm = this.xtermOf(tab);
            let result: any;
            const source = args.source ?? 'auto';
            if (name === 'read_terminal') {
                if (
                    ![
                        'auto',
                        'screen',
                        'scrollback',
                        'selection',
                        'last_command',
                        'incremental',
                    ].includes(source)
                )
                    throw new ToolError('invalid_args', '未知的读取来源');
                if (args.lines !== undefined && !Number.isFinite(args.lines))
                    throw new ToolError('invalid_args', 'lines 必须是数字');
                if (source === 'incremental' && (typeof args.cursor !== 'string' || !args.cursor))
                    throw new ToolError('invalid_args', 'incremental 需要上次读取的 cursor');
            }
            if (name === 'read_terminal' && source === 'selection') {
                if (!tab.frontendIsReady || !frontend?.getSelection) {
                    throw new ToolError('tab_not_ready', '终端前端无法读取选区');
                }
                result = selectionResult(frontend.getSelection(), this.readLimit(args.lines));
            } else if (!xterm) {
                throw new ToolError('tab_not_ready', '该标签页的终端前端尚未就绪');
            } else if (name === 'search_terminal') {
                const buf = xterm.buffer.active;
                const scope = args.scope ?? 'scrollback';
                if (!['scrollback', 'screen', 'last_command'].includes(scope))
                    throw new ToolError('invalid_args', '未知的搜索范围');
                const range =
                    scope === 'last_command'
                        ? this.registry.command(tab).range(buf, this.registry.getReadAnchor(tab))
                        : scope === 'screen'
                          ? {
                                start: buf.viewportY,
                                end: Math.min(buf.length, buf.viewportY + xterm.rows),
                            }
                          : undefined;
                result = searchTerminal(buf, args, this.readLimit(undefined), range);
            } else if (name === 'await_output') {
                result = await this.waitForOutput(
                    tab,
                    args.tab_id,
                    prepareOutputWait(args),
                    signal,
                );
            } else {
                result = this.snapshot(
                    tab,
                    this.readLimit(args.lines),
                    source === 'auto' ? args.include_scrollback !== false : source !== 'screen',
                    source === 'auto' || source === 'incremental' ? args.cursor : undefined,
                    source,
                );
            }
            this.writeAudit({ ...audit, result: 'ok' });
            return result;
        } catch (error: any) {
            this.writeAudit({
                ...audit,
                result: error?.code === 'read_disabled' ? 'denied' : 'error',
                error: error?.code ?? 'internal',
            });
            throw error;
        }
    }

    /** 只观察开始时的会话。等待期间暂停、换标签或失去读取权限时不能继续取快照。 */
    private async waitForOutput(
        tab: BaseTerminalTabComponent<any>,
        tabId: string,
        options: ReturnType<typeof prepareOutputWait>,
        signal?: AbortSignal,
    ) {
        const xterm = this.xtermOf(tab);
        const session = tab.session;
        const changes = new OutputChanges();
        const command = this.registry.command(tab);
        const check = () => {
            this.checkRead(signal);
            if (this.registry.get(tabId) !== tab) throw new ToolError('tab_closed', '标签页已关闭');
            if (this.xtermOf(tab) !== xterm) throw new ToolError('tab_not_ready', '终端前端已切换');
        };
        const result = await awaitOutput(
            {
                tab,
                signal,
                command,
                check,
                config: this.config,
                cancel$: this.control.cancelWaits$,
                capture: useAnchor =>
                    changes.capture(
                        xterm.buffer.active,
                        this.registry.readCursorFrame(tab),
                        useAnchor ? this.registry.getReadAnchor(tab) : undefined,
                    ),
            },
            options,
        );
        check();
        if (this.control.paused) throw new ToolError('paused', '等待输出时服务已暂停');
        if (
            tab.session !== session ||
            session?.open === false ||
            result.status === 'disconnected'
        ) {
            return {
                status: 'disconnected',
                timed_out: false,
                ...(options.condition === 'exit' ? { completed: null, exit_code: null } : {}),
            };
        }
        if (command !== this.registry.command(tab))
            return { status: 'superseded', timed_out: false, completed: null, exit_code: null };
        return options.include_output
            ? { ...result, output: this.snapshot(tab, this.readLimit(options.lines), true) }
            : result;
    }

    /** 读取数量默认采用用户设置，并始终收窄到整数上限。 */
    private readLimit(lines: unknown): number {
        const maxCfg = this.settings?.maxReadLines;
        const max = Number.isFinite(maxCfg) && maxCfg >= 1 ? Math.floor(maxCfg) : 200;
        const asked = typeof lines === 'number' ? lines : max;
        return Math.max(1, Math.min(Math.floor(asked), max));
    }

    /** 生成终端快照，所有读取模式均限制为调用方获准读取的行数。 */
    private snapshot(
        tab: BaseTerminalTabComponent<any>,
        want: number,
        includeScrollback: boolean,
        cursorRaw?: unknown,
        source = 'auto',
    ): any {
        const xterm = this.xtermOf(tab);
        if (!xterm) {
            throw new ToolError('tab_not_ready', '等待结束后终端前端已不可用');
        }

        const active = xterm.buffer.active;
        const command = source === 'last_command' ? this.registry.command(tab) : undefined;
        const range = command?.range(active, this.registry.getReadAnchor(tab));
        const buf = range ? bufferRange(active, range) : active;
        const total: number = buf.length;
        const altScreen = buf.type === 'alternate';

        const lineAt = (i: number): string => {
            const line = buf.getLine(i);
            return line ? line.translateToString(true) : '';
        };

        let start: number;
        let end: number;
        let cursorInvalid: boolean | undefined;
        let cursorInvalidReason: string | undefined;
        let nextCursor: string;

        // 普通屏幕与回滚历史共享同一套行坐标，切换到增量读取时仍能校验滚动位移。
        const frame = range || altScreen ? undefined : this.registry.readCursorFrame(tab);
        if (altScreen || !includeScrollback) {
            start = buf.viewportY;
            end = Math.min(total, start + xterm.rows);
            if (!altScreen) {
                while (end > start && !lineAt(end - 1).trim()) end--;
            }
            // 可视区域和全屏程序同样遵守读取上限，保留区域末尾的行。
            start = Math.max(start, end - want);
            const lastLine = end > 0 ? lineAt(end - 1) : '';
            nextCursor = encodeCursor(end, lastLine, frame);
            if (cursorRaw !== undefined && cursorRaw !== null && cursorRaw !== '') {
                cursorInvalid = true;
                cursorInvalidReason = 'cursor_not_applicable_viewport_or_alt';
            }
        } else {
            end = total;
            while (end > 0 && !lineAt(end - 1).trim()) {
                end--;
            }
            // 不支持行标记的宿主无法验证两次读取之间是否发生滚动，回退到当前快照。
            const cursorUntracked =
                !frame && cursorRaw !== undefined && cursorRaw !== null && cursorRaw !== '';
            const resolved = resolveReadWithCursor(
                lineAt,
                end,
                want,
                source === 'scrollback' || range ? undefined : this.registry.getReadAnchor(tab),
                cursorUntracked ? undefined : cursorRaw,
                frame,
            );
            start = resolved.range.start;
            end = resolved.range.end;
            nextCursor = resolved.nextCursor;
            cursorInvalid = cursorUntracked || resolved.cursor_invalid;
            cursorInvalidReason = cursorUntracked
                ? 'cursor_tracking_unavailable'
                : resolved.cursor_invalid_reason;
        }

        const out: string[] = [];
        for (let i = start; i < end; i++) {
            out.push(lineAt(i));
        }
        if (!altScreen) {
            while (out.length && !out[out.length - 1].trim()) {
                out.pop();
            }
        }

        const result: any = {
            text: out.join('\n'),
            lines_returned: out.length,
            total_buffer_lines: total,
            alt_screen: buf.type === 'alternate',

            term_cursor: { x: active.cursorX, y: active.cursorY },

            cursor: nextCursor,
        };
        if (command) {
            // 局部范围中的行号不能用作整个缓冲区的增量游标。
            delete result.cursor;
            result.completed = command.result?.completed ?? (command.running ? false : null);
            result.exit_code = command.result?.exit_code ?? null;
            result.duration_ms = command.result?.duration_ms;
            result.truncated = start > 0;
        }
        if (cursorInvalid) {
            result.cursor_invalid = true;
            result.cursor_invalid_reason = cursorInvalidReason;
        }
        return result;
    }

    /** 消费一次回车后等待输出稳定，实时通知不能留给后续调用重复使用。 */
    private async waitForEnter(
        tab: BaseTerminalTabComponent<any>,
        tabId: string,
        deadline: number = Date.now() + AWAIT_ENTER_TIMEOUT_SEC * 1000,
    ): Promise<{ enterDetected: boolean; timedOut: boolean }> {
        const signal = toolCallCtx.getStore()?.signal;
        if (signal?.aborted) {
            throw new ToolError('client_cancelled', '调用方已断开，已停止等待回车');
        }
        let enterDetected = this.registry.takePendingEnter(tab);
        const enter = enterDetected
            ? of(tab)
            : this.registry.enter$.pipe(
                  filter(t => t === tab && this.registry.takePendingEnter(tab)),
              );
        // 等回车及等待输出稳定共用取消订阅，断开的调用不能再消费回车或读取屏幕。
        const session = tab.session;
        const check = () => {
            if (this.config.store?.tabbyMcp && !this.waitForEnterEnabled)
                throw new ToolError('wait_disabled', '用户关闭了等待回车');
        };
        const outcome = await waitTerminal(
            { tab, signal, cancel$: this.control.cancelWaits$ },
            Math.max(0, deadline - Date.now()),
            merge(
                (this.config.changed$ ?? NEVER).pipe(tap(check), ignoreElements()),
                (tab.sessionChanged$ ?? NEVER).pipe(
                    filter(next => next !== session),
                    map((): never => {
                        throw new ToolError('session_changed', '等待回车时会话已切换');
                    }),
                ),
                enter.pipe(
                    take(1),
                    switchMap(() => {
                        enterDetected = true;
                        const updates = tab.frontend?.contentUpdated$;
                        return updates
                            ? merge(of(null), updates).pipe(debounceTime(IDLE_MS))
                            : of(null);
                    }),
                    map(() => ({ status: 'idle' })),
                ),
            ),
        );
        check();
        if (this.control.paused) throw new ToolError('paused', '等待回车时服务已暂停');
        if (tab.session !== session) throw new ToolError('session_changed', '等待回车时会话已切换');
        return { enterDetected, timedOut: outcome.status === 'timed_out' };
    }

    /** 提交前校验等待参数；只有实际发送了回车才开始观察结果。 */
    private async writeTerminal(args: any): Promise<any> {
        // 白名单和自动回车只在写入权限开启后生效，等待用户确认期间可以撤销授权。
        const checkWrite = () => {
            try {
                requirePermission(this.settings, 'allowWriteTerminal');
            } catch (error) {
                this.writeAudit({
                    tool: 'write_terminal',
                    tabId: args.tab_id,
                    result: 'denied',
                    error: error.code,
                });
                throw error;
            }
        };
        checkWrite();
        const tab = this.requireTab(args.tab_id);
        const session = tab.session;
        const tabTitle = tab.customTitle || tab.title || '(untitled)';
        const options = args.wait === undefined ? undefined : prepareOutputWait(args.wait, true);
        const wantsWait = options && options.condition !== 'none';

        if (args.submit !== undefined && typeof args.submit !== 'boolean') {
            throw new ToolError('invalid_args', 'submit 必须是布尔值');
        }
        const submitRequested = args.submit === true;
        if (typeof args.text !== 'string') {
            throw new ToolError('invalid_args', 'text 必须是字符串');
        }

        const explanation = this.actionExplanation(args.explanation);
        const clean = sanitizeCommandText(args.text);
        if (!clean.text.trim()) {
            throw new ToolError('empty_command', '清洗之后没有可写入的内容');
        }

        const check = checkWhitelist(clean.text, this.settings?.whitelist);
        const neededConfirmation =
            !check.allowed && isConfirmNonWhitelisted(this.settings?.confirmNonWhitelisted);
        let confirmed: boolean | undefined;
        let submitOnApproval = submitRequested;

        if (neededConfirmation) {
            // 确认框为「仅写入」时，本次只提交文本，即使等待期间开启了自动回车。
            submitOnApproval = submitRequested && this.autoEnterAllowed;
            this.refusePendingLine(tab, args.tab_id, tabTitle, clean.text);
            const outcome = await this.confirm(
                tabTitle,
                tab.profile?.type ?? '',
                clean.text,
                explanation,
                check,
                submitOnApproval,
                toolCallCtx.getStore()?.signal,
            );
            confirmed = outcome.confirmed;
            if (outcome.clientGone) {
                this.writeAudit({
                    tool: 'write_terminal',
                    tabId: args.tab_id,
                    tabTitle,
                    text: clean.text,
                    explanation,
                    whitelisted: false,
                    confirmed: false,
                    result: 'denied',
                    error: 'client_cancelled',
                });
                throw new ToolError(
                    'client_cancelled',
                    '调用方已经断开,确认框已关闭,命令没有写入。',
                );
            }
            if (!confirmed) {
                const error = outcome.paused
                    ? 'paused'
                    : outcome.timedOut
                      ? 'confirm_timeout'
                      : undefined;
                this.writeAudit({
                    tool: 'write_terminal',
                    tabId: args.tab_id,
                    tabTitle,
                    text: clean.text,
                    explanation,
                    whitelisted: false,
                    confirmed: false,
                    result: 'denied',
                    feedback: outcome.feedback,
                    error,
                });
                throw new ToolError(
                    error ?? 'user_declined',
                    outcome.paused ? '服务已暂停，命令没有写入。' : this.describeDecline(outcome),
                );
            }
        }

        checkWrite();
        assertNoSubmit(clean.text);

        if (this.control.paused) {
            throw new ToolError('paused', '服务已暂停，命令没有写入。');
        }
        if (toolCallCtx.getStore()?.signal?.aborted) {
            throw new ToolError('client_cancelled', '调用方已经断开,命令没有写入。');
        }

        const gone = this.notWritable(args.tab_id, tab, session);
        if (gone) {
            this.writeAudit({
                tool: 'write_terminal',
                tabId: args.tab_id,
                tabTitle,
                text: clean.text,
                explanation,
                whitelisted: check.allowed,
                matchedRule: check.matchedRule,
                confirmed,
                result: 'error',
                error: gone.message,
            });
            throw gone;
        }

        this.refusePendingLine(tab, args.tab_id, tabTitle, clean.text, confirmed);

        let payload = clean.text;
        const frontend: any = tab.frontend;
        if (frontend?.supportsBracketedPaste?.()) {
            payload = `\x1b[200~${clean.text}\x1b[201~`;
        }
        // 写入前重新读取全局权限，获准的回车由插件追加到粘贴边界外。
        const autoEnterAllowed = this.autoEnterAllowed;
        const submitted = submitOnApproval && autoEnterAllowed;
        if (submitted) payload += '\r';
        const observe = wantsWait && submitted && this.readTerminalEnabled;
        if (observe && !this.xtermOf(tab)) {
            throw new ToolError('tab_not_ready', '无法等待终端输出，未写入命令');
        }

        this.registry.recordInput(tab, Buffer.from(payload, 'utf-8'), 'ai');

        this.registry.markReadAnchor(tab);
        const startedAt = Date.now();
        const abort = observe ? new AbortController() : undefined;
        const signal = toolCallCtx.getStore()?.signal;
        // 先订阅再送入命令，避免本地短命令同步写完输出。发送失败立即释放等待。
        const cancel = () => abort.abort();
        if (observe) signal?.addEventListener('abort', cancel, { once: true });
        const waiting = observe
            ? this.waitForOutput(tab, args.tab_id, options, abort.signal).finally(() =>
                  signal?.removeEventListener('abort', cancel),
              )
            : undefined;
        try {
            this.registry.runAiWrite(tab, () => this.zone.run(() => tab.sendInput(payload)));
        } catch (error) {
            abort?.abort();
            await waiting?.catch(() => undefined);
            throw error;
        }

        this.registry.markTyped(tab, submitted);

        this.writeAudit({
            tool: 'write_terminal',
            tabId: args.tab_id,
            tabTitle,
            text: clean.text,
            explanation,
            whitelisted: check.allowed,
            matchedRule: check.matchedRule,
            confirmed,
            submitted,
            result: 'ok',
        });

        const written = {
            ok: true,
            written: clean.text,
            sanitized: clean.modified,
            removed: clean.removed,
            whitelisted: check.allowed,
            matched_rule: check.matchedRule,
            needed_confirmation: neededConfirmation,
            auto_enter_allowed: autoEnterAllowed,
            submitted,
            hint: submitted
                ? '命令已写入终端并已发送回车。'
                : '命令已写入终端但未执行,请用户在 Tabby 里按回车。',
            next_step: submitted
                ? this.readTerminalEnabled
                    ? '需要查看执行结果时直接调用 read_terminal(tab_id)。'
                    : '用户已关闭终端读取，需要输出时请用户提供。'
                : this.waitForEnterEnabled
                  ? '告诉用户去 Tabby 按回车之后,在同一轮里立刻调用 await_enter(tab_id)' +
                    '(需要屏幕内容就带 include_output: true)。不要结束回复等用户回消息。'
                  : undefined,
        };
        if (!wantsWait) return written;
        if (!submitted) return { ...written, status: 'awaiting_enter' };
        if (!waiting) return { ...written, status: 'read_disabled', read_disabled: true };
        toolCallCtx.getStore()?.observing?.(args.tab_id, 'await_output');
        try {
            const result = await waiting;
            this.checkRead(signal);
            this.writeAudit({ tool: 'await_output', tabId: args.tab_id, tabTitle, result: 'ok' });
            return {
                ...written,
                ...result,
                elapsed_ms: Date.now() - startedAt,
                next_step: result.timed_out
                    ? '命令已提交，超时后可继续调用 await_output，不要重复写入。'
                    : undefined,
            };
        } catch (error) {
            // 等待被中断也要保留已经提交的事实，防止客户端重试导致重复执行。
            const code = error instanceof ToolError ? error.code : 'wait_failed';
            this.writeAudit({
                tool: 'await_output',
                tabId: args.tab_id,
                tabTitle,
                result: 'error',
                error: code,
            });
            return {
                ...written,
                status: code,
                completed: null,
                exit_code: null,
                elapsed_ms: Date.now() - startedAt,
                next_step: '命令已提交，等待中断。请核对终端状态，不要重复写入。',
            };
        }
    }

    private async awaitEnter(args: any): Promise<any> {
        const tab = this.requireTab(args.tab_id);
        if (!this.xtermOf(tab)) {
            throw new ToolError('tab_not_ready', '该标签页的终端前端尚未就绪');
        }

        if (!this.waitForEnterEnabled) {
            this.writeAudit({
                tool: 'await_enter',
                tabId: args.tab_id,
                tabTitle: tab.customTitle || tab.title,
                result: 'ok',
            });
            return {
                submitted: false,
                timed_out: false,
                wait_disabled: true,
                wait_disabled_reason: WAIT_DISABLED_REASON,
            };
        }

        const wait = await this.waitForEnter(tab, args.tab_id);
        if (!wait.enterDetected) {
            this.writeAudit({
                tool: 'await_enter',
                tabId: args.tab_id,
                tabTitle: tab.customTitle || tab.title,
                result: 'ok',
            });
            return {
                submitted: false,
                timed_out: true,
                hint:
                    '用户还没按回车(或命令还没跑完)。告诉用户命令已经打好了,' +
                    '然后再调用 await_enter 接着等,不要重新 write_terminal。',
            };
        }

        const result: any = {
            submitted: true,
            timed_out: wait.timedOut,
            hint: wait.timedOut
                ? '已检测到回车,但到截止时间输出还没停,命令可能还在跑。'
                : '已检测到回车,输出已稳定。',
        };

        if (args.include_output === true) {
            if (!this.readTerminalEnabled) {
                result.read_disabled = true;
                result.hint +=
                    ' 用户关闭了"允许读取终端内容",看不到屏幕 —— 别猜输出,请用户把内容贴给你。';
            } else {
                result.output = this.snapshot(tab, this.readLimit(args.lines), true);
                this.writeAudit({
                    tool: 'read_terminal',
                    tabId: args.tab_id,
                    tabTitle: tab.customTitle || tab.title,
                    result: 'ok',
                });
            }
        }

        this.writeAudit({
            tool: 'await_enter',
            tabId: args.tab_id,
            tabTitle: tab.customTitle || tab.title,
            result: 'ok',
        });
        return result;
    }

    private refusePendingLine(
        tab: BaseTerminalTabComponent<any>,
        tabId: string,
        tabTitle: string,
        text: string,
        confirmed?: boolean,
    ): void {
        const reason = this.registry.judgeLine(tab);
        if (!reason) {
            return;
        }
        this.writeAudit({
            tool: 'write_terminal',
            tabId,
            tabTitle,
            text,
            confirmed,
            result: 'denied',
            error: `pending_input:${reason}`,
        });
        throw new ToolError('pending_input', describePending(tabId, reason, confirmed === true));
    }

    private writeAudit(entry: AuditEntry): void {
        const caller = toolCallCtx.getStore()?.caller;
        this.audit.write(caller ? { ...entry, caller } : entry);
    }

    private requireTab(id: string): BaseTerminalTabComponent<any> {
        if (!id) {
            throw new ToolError('invalid_args', '缺少 tab_id');
        }
        const tab = this.registry.get(id);
        if (!tab) {
            throw new ToolError('unknown_tab', `找不到标签页 ${id},请重新调用 list_tabs`);
        }
        return tab;
    }

    private notWritable(
        tabId: string,
        tab: BaseTerminalTabComponent<any>,
        session: BaseTerminalTabComponent<any>['session'],
    ): ToolError | null {
        if (this.registry.get(tabId) !== tab) {
            return new ToolError(
                'tab_closed',
                `标签页 ${tabId} 已经关闭,命令没有写入。请重新调用 list_tabs`,
            );
        }
        if (!tab.session || tab.session.open === false) {
            return new ToolError(
                'session_closed',
                `标签页 ${tabId} 的会话已经结束(进程退出或连接断开),命令没有写入`,
            );
        }
        if (tab.session !== session) {
            return new ToolError(
                'session_changed',
                '目标标签页已切换会话，命令没有写入。请重新确认目标。',
            );
        }
        return null;
    }

    private xtermOf(tab: BaseTerminalTabComponent<any>): any | null {
        if (!tab.frontendIsReady) {
            return null;
        }
        return (tab.frontend as any)?.xterm ?? null;
    }

    private describeDecline(outcome: ConfirmOutcome): string {
        if (outcome.timedOut) {
            return (
                `确认框在这个 Tabby 窗口处于前台时累计 ${CONFIRM_TIMEOUT_SEC} 秒没人点,` +
                '已自动拒绝(不是批准),命令没有写入。窗口在后台的时间没有计入。' +
                '请告诉用户确认框超时自动拒绝了,问要不要重新发起;得到同意后再调用,别自己马上重试。'
            );
        }
        if (outcome.feedback) {
            return (
                `用户拒绝了这条命令,并给出理由:"${outcome.feedback}"。` +
                '请按这个理由调整后再提出,不要原样重试。'
            );
        }
        return '用户拒绝了这条命令,没有说明理由。不要原样重试,先问问用户想怎么做。';
    }

    private confirm(
        tabTitle: string,
        tabType: string,
        command: string,
        explanation: string,
        check: ApprovalDetails,
        submit: boolean,
        signal?: AbortSignal,
    ): Promise<ConfirmOutcome> {
        return this.zone.run(() =>
            this.openConfirm(tabTitle, tabType, command, explanation, check, submit, signal),
        );
    }

    /** 只控制审批所在窗口的任务栏闪烁，保留用户当前的窗口和键盘焦点。 */
    private setApprovalFlash(modal: NgbModalRef, enabled: boolean): void {
        const wasFlashing = this.flashingApprovals.size > 0;
        if (enabled) this.flashingApprovals.add(modal);
        else this.flashingApprovals.delete(modal);
        const shouldFlash = this.flashingApprovals.size > 0;
        if (wasFlashing === shouldFlash) return;

        // 旧版 SDK 未声明桌面窗口接口。Tabby 的无参 flashFrame 只能启动闪烁，
        // 优先使用 Electron 的布尔参数，以便请求在后台取消时也能立即停止。
        const host = this.hostWindow as HostWindowService & {
            getWindow?(): { flashFrame?(flag: boolean): void; isFocused?(): boolean };
            flashFrame?(): void;
        };
        try {
            const win = host?.getWindow?.();
            if (win?.flashFrame) {
                if (!shouldFlash || !win.isFocused?.()) win.flashFrame(shouldFlash);
            } else if (shouldFlash) {
                host?.flashFrame?.();
            }
        } catch {
            // 窗口关闭或宿主不支持闪烁时，仍按原流程处理审批。
        }
    }

    /** 展示命令审批，窗口回到前台后停止提醒并继续累计确认时间。 */
    private openConfirm(
        tabTitle: string,
        tabType: string,
        command: string,
        explanation: string,
        check: ApprovalDetails,
        submit: boolean,
        signal?: AbortSignal,
    ): Promise<ConfirmOutcome> {
        const previousFocus = document.activeElement as HTMLElement | null;
        const modal = this.ngbModal.open(
            ConfirmModalComponent,
            mcpModalOptions('warning', 'mcp-command-confirm-title'),
        );
        const inst = modal.componentInstance as ConfirmModalComponent;
        const clock = new FocusCountdown(CONFIRM_TIMEOUT_SEC * 1000);
        inst.action = check.action;
        inst.command = command;
        inst.submit = submit;
        inst.explanation = explanation;
        inst.tabTitle = tabTitle;
        inst.tabType = tabType;
        inst.reason = check.reason;
        inst.detail = check.detail;
        inst.totalMs = clock.totalMs;

        let settled = false;
        let timer: ReturnType<typeof setTimeout> | undefined;
        let paintTimer: ReturnType<typeof setInterval> | undefined;
        let cancelSub: { unsubscribe: () => void } | undefined;
        let onAbort: (() => void) | undefined;
        let onFocus: () => void = () => undefined;
        let onBlur: () => void = () => undefined;

        const dismiss = () => {
            try {
                modal.dismiss();
            } catch {}
        };
        const stop = () => {
            this.setApprovalFlash(modal, false);
            window.removeEventListener('focus', onFocus);
            window.removeEventListener('blur', onBlur);
            if (timer) {
                clearTimeout(timer);
                timer = undefined;
            }
            if (paintTimer) {
                clearInterval(paintTimer);
                paintTimer = undefined;
            }
            try {
                cancelSub?.unsubscribe();
            } catch {}
            cancelSub = undefined;
            if (onAbort) {
                signal?.removeEventListener('abort', onAbort);
            }
        };

        const outcome = new Promise<ConfirmOutcome>(resolve => {
            const settle = (result: ConfirmOutcome) => {
                if (settled) {
                    return;
                }
                settled = true;
                stop();
                resolve(result);
            };
            const paint = () => {
                inst.remainingMs = clock.remainingAt(Date.now());
                inst.running = clock.running;
            };
            const arm = () => {
                if (timer) {
                    clearTimeout(timer);
                    timer = undefined;
                }
                if (!clock.running || settled) {
                    return;
                }
                const ms = clock.remainingAt(Date.now());
                if (ms <= 0) {
                    clock.blur(Date.now());
                    paint();
                    dismiss();
                    settle({ confirmed: false, timedOut: true });
                    return;
                }
                timer = setTimeout(() => {
                    this.zone.run(() => arm());
                }, ms);
            };
            onFocus = () => {
                this.zone.run(() => {
                    this.setApprovalFlash(modal, false);
                    clock.focus(Date.now());
                    paint();
                    arm();
                });
            };
            onBlur = () => {
                this.zone.run(() => {
                    clock.blur(Date.now());
                    paint();
                    arm();
                });
            };
            window.addEventListener('focus', onFocus);
            window.addEventListener('blur', onBlur);
            paintTimer = setInterval(() => this.zone.run(paint), 250);

            modal.result.then(
                r => {
                    settle(
                        r === true
                            ? { confirmed: true }
                            : { confirmed: false, feedback: r?.feedback || undefined },
                    );
                },
                () => {
                    settle({ confirmed: false });
                },
            );

            cancelSub = this.control.cancelWaits$.subscribe(() => {
                dismiss();
                settle({ confirmed: false, paused: true });
            });

            onAbort = () => {
                dismiss();
                settle({ confirmed: false, clientGone: true });
            };
            if (signal?.aborted) {
                onAbort();
            } else {
                signal?.addEventListener('abort', onAbort, { once: true });
            }

            if (settled) return;
            if (document.hasFocus()) {
                onFocus();
            } else {
                paint();
                this.setApprovalFlash(modal, true);
            }
        });

        return outcome.finally(() => {
            stop();
            this.restoreFocus(previousFocus);
        });
    }

    /** 仅在用户仍停留于本窗口时恢复弹窗前的输入焦点。 */
    private restoreFocus(el: HTMLElement | null): void {
        if (!el || el === document.body) {
            return;
        }
        setTimeout(() => {
            if (el.isConnected && document.hasFocus()) {
                el.focus();
            }
        }, 200);
    }
}
