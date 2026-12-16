import { ReplaySubject } from 'rxjs';
import type { TerminalBuffer } from './terminal-output';
import { ToolError } from './tool-error';

/** xterm 的行标记会随回滚移动，行被裁掉后变为 -1。 */
interface Boundary {
    marker?: { readonly line: number; dispose(): void };
    column: number;
}

/** 仅返回 Shell 明确上报的状态，不缓存命令正文或终端输出。 */
interface ExitResult {
    status: 'exited';
    completed: true;
    exit_code: number | null;
    duration_ms: number;
}

/** 一次提交对应一个观察对象，允许等待者在命令结束后再订阅。 */
export class ShellCommand {
    private start?: Boundary;
    private end?: Boundary;
    private protocol?: number;
    private startedAt?: number;
    private shellId?: string;
    private readonly events = new ReplaySubject<ExitResult | { status: 'superseded' }>(1);
    readonly exit$ = this.events.asObservable();
    result?: ExitResult;

    /** 开始标记不跨协议配对。嵌套 Shell 带有 aid 时也要求标识一致。 */
    begin(protocol: number, shellId: string | undefined, at: Boundary): void {
        this.protocol = protocol;
        this.shellId = shellId;
        this.startedAt = Date.now();
        this.start = at;
    }

    /** 仅识别同一命令的第一个结束标记，缺失或非法的退出码保留为未知。 */
    finish(protocol: number, shellId: string | undefined, value: string, at: () => Boundary): void {
        if (!this.running || this.protocol !== protocol || this.shellId !== shellId) return;
        this.end = at();
        const code = /^-?\d+$/.test(value) ? Number(value) : NaN;
        const valid =
            Number.isSafeInteger(code) && (protocol === 633 || (code >= 0 && code <= 255));
        this.result = {
            status: 'exited',
            completed: true,
            exit_code: valid ? code : null,
            duration_ms: Math.max(0, Date.now() - this.startedAt),
        };
        this.events.next(this.result);
        this.events.complete();
    }

    /** 只有看到 C 且还没有配对的 D 才能判断命令仍在执行。 */
    get running(): boolean {
        return !!this.start && !this.result;
    }

    /** 更换命令或会话时释放行标记，旧等待者不能接收下一条命令的结果。 */
    dispose(): void {
        this.start?.marker?.dispose();
        this.end?.marker?.dispose();
        this.events.next({ status: 'superseded' });
        this.events.complete();
    }

    /** 优先使用 C/D 的行列边界。无集成时从写入行及其折行之后读取，绝不回退到无关历史。 */
    range(buf: TerminalBuffer, anchor?: number): CommandRange {
        if (buf.type !== 'normal')
            throw new ToolError('command_unavailable', '全屏程序无法定位最近命令');
        const line = this.start?.marker?.line;
        const stop = this.end?.marker?.line;
        const exact = line != null && line >= 0 && line < buf.length;
        if (this.end && (stop == null || stop < 0 || stop >= buf.length)) {
            throw new ToolError('command_unavailable', '命令结束位置已失效');
        }
        let start = line;
        if (!exact) {
            if (this.start || !(anchor >= 0 && anchor < buf.length)) {
                throw new ToolError('command_unavailable', '没有有效的命令位置');
            }
            start = anchor + 1;
            while (start < buf.length && buf.getLine(start)?.isWrapped) start++;
        }
        const end = this.end ? stop + (this.end.column > 0 ? 1 : 0) : buf.length;
        if (start > end) throw new ToolError('command_unavailable', '命令范围已失效');
        return {
            start,
            end,
            startColumn: this.start?.column ?? 0,
            endColumn: this.end?.column || undefined,
        };
    }
}

/** 半开区间保留原始行号，首尾列限定用于排除同行的提示符。 */
export interface CommandRange {
    start: number;
    end: number;
    startColumn?: number;
    endColumn?: number;
}
