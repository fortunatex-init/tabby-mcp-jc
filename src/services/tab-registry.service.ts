import { Injectable, NgZone } from '@angular/core';
import { randomUUID } from 'crypto';
import { Observable, Subject } from 'rxjs';
import { AppService, BaseTabComponent, ProfilesService, SplitTabComponent } from 'tabby-core';
import { BaseTerminalTabComponent } from 'tabby-terminal';

import {
    classifyInput,
    LineOrigin,
    LineSignature,
    LineTracker,
    PendingReason,
    readLineSignature,
} from '../core/line-state';
import { ReadCursorFrame } from '../core/read-slice';
import { ToolError } from '../core/tool-error';
import { ShellCommand } from '../core/shell-command';

/** xterm 在行滚动、移除及终端重置时维护标记位置，失效时 line 为 -1。 */
interface LineMarker {
    readonly line: number;
    dispose(): void;
}

const RECENT_ENTER_MS = 60_000;

export interface RegisteredTab {
    id: string;
    tab: BaseTerminalTabComponent<any>;
    active: boolean;
}

@Injectable({ providedIn: 'root' })
export class TabRegistryService {
    private ids = new WeakMap<BaseTerminalTabComponent<any>, string>();
    private byId = new Map<string, BaseTerminalTabComponent<any>>();
    private seq = 0;
    /** 仅记录由 connect_tab 实际创建的宿主对象，复用用户标签不改变来源。 */
    private readonly createdTabs = new WeakSet<BaseTerminalTabComponent<any>>();

    /** 单独记录用户是否提交了待确认的 MCP 输入，避免新命令读取旧的退出码。 */
    private enterAt = new WeakMap<
        BaseTerminalTabComponent<any>,
        { at: number; afterWrite: boolean }
    >();
    private awaitingSubmit = new WeakSet<BaseTerminalTabComponent<any>>();
    private readAnchors = new WeakMap<BaseTerminalTabComponent<any>, LineMarker>();
    private readFrames = new WeakMap<
        BaseTerminalTabComponent<any>,
        ReadCursorFrame & { marker: LineMarker; originalLine: number }
    >();
    private enterSubject = new Subject<BaseTerminalTabComponent<any>>();
    /** 每个标签只跟踪当前会话的最近命令。 */
    private commands = new WeakMap<BaseTerminalTabComponent<any>, ShellCommand>();

    private lines = new WeakMap<BaseTerminalTabComponent<any>, LineTracker>();
    /** 单独累计有效按键，清行或提交也会使已弹出的操作确认失效。 */
    private readonly inputVersions = new WeakMap<BaseTerminalTabComponent<any>, number>();
    private aiWriting: BaseTerminalTabComponent<any> | null = null;

    /** 同一窗口内同时请求复用一个配置时，只向 Tabby 提交一次开启请求。 */
    private readonly opening = new Map<string, Promise<string>>();

    constructor(
        private app: AppService,
        private profiles: ProfilesService,
        private zone: NgZone,
    ) {}

    /** 仅接受宿主提供的终端配置。模板不能直接打开，配置选项及认证数据不传给客户端。 */
    private async terminalProfiles() {
        const all = await this.profiles.getProfiles();
        return all.filter(p => p.id && !p.isTemplate && (p.type === 'ssh' || p.type === 'local'));
    }

    /** 标签和配置查询统一返回宿主解析的分组名称。 */
    groupName(group?: string): string {
        return group ? this.profiles.resolveProfileGroupName(group) : '';
    }

    /** 展示用户能识别的分组名称，按配置 ID 判断打开状态，避免同名连接混淆。 */
    async listProfiles() {
        const profiles = await this.terminalProfiles();
        const tabs = this.list();
        const opened = new Set(tabs.map(({ tab }) => tab.profile?.id));
        const connected = new Set(
            tabs.filter(({ tab }) => tab.session?.open).map(({ tab }) => tab.profile?.id),
        );
        return {
            profiles: profiles.map(p => ({
                id: p.id,
                name: p.name,
                group: this.groupName(p.group),
                type: p.type,
                opened: opened.has(p.id),
                connected: connected.has(p.id),
            })),
        };
    }

    /** 复用已打开的终端或委托 Tabby 原生流程创建，打开标签和会话连接成功分别报告。 */
    async openTab(args: Record<string, unknown>, check: () => void) {
        const { profile_id: id, reuse_existing: reuse = true } = args;
        if (typeof id !== 'string' || !id.trim() || typeof reuse !== 'boolean') {
            throw new ToolError(
                'invalid_args',
                '需要 profile_id 字符串，reuse_existing 必须为布尔值',
            );
        }
        const profile = (await this.terminalProfiles()).find(p => p.id === id);
        check();
        if (!profile)
            throw new ToolError('unknown_profile', '找不到终端配置，请重新调用 list_profiles');
        const existing = reuse ? this.list().filter(t => t.tab.profile?.id === id) : [];
        const preferred = existing.find(t => t.tab.session?.open) ?? existing[0];
        const pending = reuse ? this.opening.get(id) : undefined;
        const create = async () => {
            const tab = await this.zone.run(() => this.profiles.openNewTabForProfile(profile));
            if (!(tab instanceof BaseTerminalTabComponent)) {
                throw new ToolError('open_failed', 'Tabby 未能打开该终端，请检查连接配置');
            }
            this.createdTabs.add(tab);
            return this.register(tab);
        };
        let tabId = preferred?.id;
        if (!tabId) {
            const request = pending ?? create();
            if (reuse && !pending) this.opening.set(id, request);
            try {
                tabId = await request;
            } finally {
                if (this.opening.get(id) === request) this.opening.delete(id);
            }
        }
        check();
        const tab = this.get(tabId);
        if (!tab) throw new ToolError('tab_closed', '标签页已关闭，请重新调用 list_tabs');
        return {
            tab_id: tabId,
            reused: !!preferred || !!pending,
            ready: tab.frontendIsReady === true,
            connected: tab.session?.open === true,
        };
    }

    /** 标签来源只在当前窗口生命周期内有效，避免按配置或标题推断。 */
    createdByMcp(tab: BaseTerminalTabComponent<any>): boolean {
        return this.createdTabs.has(tab);
    }

    /** 审批期间输入发生改变时，旧审批不能用于新输入。 */
    inputVersion(tab: BaseTerminalTabComponent<any>): number {
        return this.inputVersions.get(tab) ?? 0;
    }

    /** 先执行原生关闭检查。分屏中的终端通过自身销毁事件退出，不能关闭整个父标签。 */
    async closeTerminal(tab: BaseTerminalTabComponent<any>, check: () => void): Promise<void> {
        if (!(await this.zone.run(() => tab.canClose()))) {
            throw new ToolError('user_declined', 'Tabby 取消了关闭操作');
        }
        check();
        await this.zone.run(() => tab.destroy());
    }

    get enter$(): Observable<BaseTerminalTabComponent<any>> {
        return this.enterSubject.asObservable();
    }

    markEnter(tab: BaseTerminalTabComponent<any>): void {
        // 手动提交 AI 已填入的命令时，保留该次写入的起点与等待者。
        const afterWrite = this.awaitingSubmit.delete(tab);
        if (!afterWrite && !this.commands.get(tab)?.running) {
            this.newCommand(tab);
            this.readAnchors.get(tab)?.dispose();
            this.readAnchors.delete(tab);
        }
        this.enterAt.set(tab, { at: Date.now(), afterWrite });
        this.enterSubject.next(tab);
    }

    /** 允许在 Shell 报告开始前订阅退出事件。 */
    command(tab: BaseTerminalTabComponent<any>): ShellCommand {
        return this.commands.get(tab) ?? this.newCommand(tab);
    }

    /** 新写入与上一次已经完成的命令使用不同的观察对象。 */
    private newCommand(tab: BaseTerminalTabComponent<any>): ShellCommand {
        this.commands.get(tab)?.dispose();
        const command = new ShellCommand();
        this.commands.set(tab, command);
        return command;
    }

    /** xterm 已负责拼合分块序列。只解析命令边界，不读取 OSC 中的命令正文。 */
    recordShellMarker(tab: BaseTerminalTabComponent<any>, protocol: number, data: string): void {
        if (!tab.session?.open || !/^[CDA](?:;|$)/.test(data)) return;
        const [kind, ...args] = data.split(';');
        const at = () => ({
            marker: this.registerReadMarker(tab),
            column: (tab.frontend as any)?.xterm?.buffer.active.cursorX ?? 0,
        });
        const id = args.find(arg => arg.startsWith('aid='));
        let current = this.command(tab);
        if (kind === 'C') {
            if (current.result || current.running) current = this.newCommand(tab);
            current.begin(protocol, id, at());
            this.awaitingSubmit.delete(tab);
        } else if (kind === 'D') {
            current.finish(protocol, id, args[0], at);
        } else if (current.running && !args.some(arg => /^k=[src]$/.test(arg))) {
            // 新提示符出现时仍未收到 D，不能将后续取消输入的 D 当成上次的退出码。
            this.newCommand(tab);
        }
    }

    /** 新的 AI 输入使之前未消费的回车失效，避免同毫秒时间戳混淆先后顺序。 */
    markTyped(tab: BaseTerminalTabComponent<any>, submitted = false): void {
        this.enterAt.delete(tab);
        if (submitted) this.awaitingSubmit.delete(tab);
        else this.awaitingSubmit.add(tab);
    }

    markReadAnchor(tab: BaseTerminalTabComponent<any>): void {
        this.newCommand(tab);
        this.readAnchors.get(tab)?.dispose();
        this.readAnchors.delete(tab);
        const marker = this.registerReadMarker(tab);
        if (marker) this.readAnchors.set(tab, marker);
    }

    getReadAnchor(tab: BaseTerminalTabComponent<any>): number | undefined {
        return this.readAnchors.get(tab)?.line;
    }

    /** 每个标签只保留一个读标记；回收旧缓冲后无法测量位移时，开启新的游标历史。 */
    readCursorFrame(tab: BaseTerminalTabComponent<any>): ReadCursorFrame | undefined {
        const marker = this.registerReadMarker(tab);
        if (!marker) return undefined;
        const prior = this.readFrames.get(tab);
        const continuous =
            prior && prior.marker.line >= 0 && prior.marker.line <= prior.originalLine;
        const frame = {
            history: continuous ? prior.history : randomUUID(),
            offset: continuous ? prior.offset + prior.originalLine - prior.marker.line : 0,
            originalLine: marker.line,
            marker,
        };
        prior?.marker.dispose();
        this.readFrames.set(tab, frame);
        return frame;
    }

    /** 行标记只用于定位历史，宿主前端不能提供它时仍可写入和读取末尾内容。 */
    private registerReadMarker(tab: BaseTerminalTabComponent<any>): LineMarker | undefined {
        const xterm = (tab.frontend as any)?.xterm;
        if (xterm?.buffer?.active?.type !== 'normal') return undefined;
        try {
            return xterm.registerMarker?.(0);
        } catch {
            return undefined;
        }
    }

    /** 换会话后，旧命令、回车和滚动位置均不属于新的会话。 */
    resetSession(tab: BaseTerminalTabComponent<any>): void {
        this.commands.get(tab)?.dispose();
        this.commands.delete(tab);
        this.resetLine(tab);
        this.enterAt.delete(tab);
        this.awaitingSubmit.delete(tab);
        this.readAnchors.get(tab)?.dispose();
        this.readAnchors.delete(tab);
        this.readFrames.get(tab)?.marker.dispose();
        this.readFrames.delete(tab);
    }

    /** 原子消费一次回车，供提前到达和实时到达的事件共用。 */
    takePendingEnter(tab: BaseTerminalTabComponent<any>): boolean {
        const enter = this.enterAt.get(tab);
        if (enter === undefined) {
            return false;
        }

        this.enterAt.delete(tab);
        return enter.afterWrite || Date.now() - enter.at <= RECENT_ENTER_MS;
    }

    recordInput(tab: BaseTerminalTabComponent<any>, data: Buffer, origin: LineOrigin): void {
        const effect = classifyInput(data.toString('latin1'));
        if (effect.dirtyTail || effect.reset) {
            this.inputVersions.set(tab, this.inputVersion(tab) + 1);
        }
        if (data.length === 1 && data[0] === 3) this.awaitingSubmit.delete(tab);
        this.lineOf(tab).recordInput(effect, origin, () => this.signatureOf(tab));
    }

    /** 解析完输出后采样输入行，避免把回显之前的空白画面当成用户清空。 */
    recordOutput(tab: BaseTerminalTabComponent<any>): void {
        this.lineOf(tab).recordOutput(this.signatureOf(tab));
    }

    resetLine(tab: BaseTerminalTabComponent<any>): void {
        this.lineOf(tab).reset();
    }

    setComposing(tab: BaseTerminalTabComponent<any>, composing: boolean): void {
        this.lineOf(tab).composing = composing;
    }

    runAiWrite(tab: BaseTerminalTabComponent<any>, write: () => void): void {
        this.aiWriting = tab;
        try {
            write();
        } finally {
            this.aiWriting = null;
        }
    }

    isAiWriting(tab: BaseTerminalTabComponent<any>): boolean {
        return this.aiWriting === tab;
    }

    judgeLine(tab: BaseTerminalTabComponent<any>): PendingReason | null {
        return this.lineOf(tab).judge(this.signatureOf(tab));
    }

    private lineOf(tab: BaseTerminalTabComponent<any>): LineTracker {
        let line = this.lines.get(tab);
        if (!line) {
            line = new LineTracker();
            this.lines.set(tab, line);
        }
        return line;
    }

    private signatureOf(tab: BaseTerminalTabComponent<any>): LineSignature | null {
        if (!tab.frontendIsReady) {
            return null;
        }
        const buf = (tab.frontend as any)?.xterm?.buffer?.active;
        return buf ? readLineSignature(buf) : null;
    }

    register(tab: BaseTerminalTabComponent<any>): string {
        const existing = this.ids.get(tab);
        if (existing) {
            return existing;
        }
        const id = `tab-${++this.seq}`;
        this.ids.set(tab, id);
        this.byId.set(id, tab);
        return id;
    }

    unregister(tab: BaseTerminalTabComponent<any>): void {
        this.resetSession(tab);
        const id = this.ids.get(tab);
        if (id) {
            this.byId.delete(id);
            this.ids.delete(tab);
        }
    }

    get(id: string): BaseTerminalTabComponent<any> | null {
        return this.byId.get(id) ?? null;
    }

    list(): RegisteredTab[] {
        const active = this.activeTerminal();
        return this.flatten(this.app.tabs)
            .filter(
                (t): t is BaseTerminalTabComponent<any> => t instanceof BaseTerminalTabComponent,
            )
            .map(tab => ({ id: this.register(tab), tab, active: tab === active }));
    }

    private flatten(tabs: BaseTabComponent[], depth = 0): BaseTabComponent[] {
        if (depth > 8) {
            return [];
        }
        const out: BaseTabComponent[] = [];
        for (const t of tabs) {
            if (t instanceof SplitTabComponent) {
                out.push(...this.flatten(t.getAllTabs(), depth + 1));
            } else {
                out.push(t);
            }
        }
        return out;
    }

    private activeTerminal(): BaseTabComponent | null {
        const t = this.app.activeTab;
        if (t instanceof SplitTabComponent) {
            return t.getFocusedTab();
        }
        return t;
    }
}
