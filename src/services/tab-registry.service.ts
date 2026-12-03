import { Injectable } from '@angular/core';
import { randomUUID } from 'crypto';
import { Observable, Subject } from 'rxjs';
import { AppService, BaseTabComponent, SplitTabComponent } from 'tabby-core';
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

    private enterAt = new WeakMap<BaseTerminalTabComponent<any>, number>();
    private typedAt = new WeakMap<BaseTerminalTabComponent<any>, number>();
    private readAnchors = new WeakMap<BaseTerminalTabComponent<any>, LineMarker>();
    private readFrames = new WeakMap<
        BaseTerminalTabComponent<any>,
        ReadCursorFrame & { marker: LineMarker; originalLine: number }
    >();
    private enterSubject = new Subject<BaseTerminalTabComponent<any>>();

    private lines = new WeakMap<BaseTerminalTabComponent<any>, LineTracker>();
    private aiWriting: BaseTerminalTabComponent<any> | null = null;

    constructor(private app: AppService) {}

    get enter$(): Observable<BaseTerminalTabComponent<any>> {
        return this.enterSubject.asObservable();
    }

    markEnter(tab: BaseTerminalTabComponent<any>): void {
        this.enterAt.set(tab, Date.now());
        this.enterSubject.next(tab);
    }

    /** 新的 AI 输入使之前未消费的回车失效，避免同毫秒时间戳混淆先后顺序。 */
    markTyped(tab: BaseTerminalTabComponent<any>): void {
        this.enterAt.delete(tab);
        this.typedAt.set(tab, Date.now());
    }

    markReadAnchor(tab: BaseTerminalTabComponent<any>): void {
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
        this.resetLine(tab);
        this.enterAt.delete(tab);
        this.typedAt.delete(tab);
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

        const typed = this.typedAt.get(tab);
        const hit = typed === undefined ? Date.now() - enter <= RECENT_ENTER_MS : enter >= typed;

        if (hit) {
            this.enterAt.delete(tab);
        }
        return hit;
    }

    recordInput(tab: BaseTerminalTabComponent<any>, data: Buffer, origin: LineOrigin): void {
        this.lineOf(tab).recordInput(classifyInput(data.toString('latin1')), origin, () =>
            this.signatureOf(tab),
        );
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
