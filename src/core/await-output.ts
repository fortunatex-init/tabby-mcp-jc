import { createMatcher } from './terminal-match';
import type { ShellCommand } from './shell-command';
import { fromEvent, merge, NEVER, Observable, of, timer, firstValueFrom } from 'rxjs';
import { filter, ignoreElements, map, pairwise, startWith, switchMap, tap } from 'rxjs/operators';
import type { ConfigService } from 'tabby-core';
import type { BaseTerminalTabComponent } from 'tabby-terminal';
import { ToolError } from './tool-error';

/** 等待只观察本次调用对应的标签和会话。订阅的生命周期由 firstValueFrom 统一管理。 */
export interface TerminalWatch {
    tab: BaseTerminalTabComponent<any>;
    signal?: AbortSignal;
    cancel$: Observable<void>;
}

/** 限制计时器范围，避免溢出后被运行时改为立即超时。 */
export function timeoutMs(seconds: unknown = 30): number {
    if (typeof seconds !== 'number' || !(seconds > 0 && seconds * 1000 <= 2147483647))
        throw new ToolError('invalid_args', 'timeout 必须为有效的正数秒数');
    return Math.ceil(seconds * 1000);
}

/** 回车、输出和连接等待共用取消、超时及销毁处理，首个结果会释放全部监听器。 */
export async function waitTerminal<T extends { status: string }>(
    { tab, signal, cancel$ }: TerminalWatch,
    milliseconds: number,
    events: Observable<T>,
): Promise<T | { status: 'timed_out' }> {
    const stop = (code: string, message: string) =>
        map((): never => {
            throw new ToolError(code, message);
        });
    if (signal?.aborted) throw new ToolError('client_cancelled', '调用方已断开');
    const result = await firstValueFrom(
        merge(
            signal
                ? fromEvent(signal, 'abort').pipe(stop('client_cancelled', '调用方已断开'))
                : NEVER,
            (cancel$ ?? NEVER).pipe(stop('paused', '服务已暂停')),
            (tab.destroyed$ ?? NEVER).pipe(stop('tab_closed', '等待时标签页已关闭')),
            timer(milliseconds).pipe(map(() => ({ status: 'timed_out' as const }))),
            events,
        ),
    );
    if (signal?.aborted) throw new ToolError('client_cancelled', '调用方已断开');
    return result;
}

/** 等待输出额外检查读取授权和会话身份。 */
export interface OutputWatch extends TerminalWatch {
    command: ShellCommand;
    config: ConfigService;
    /** 在读取缓冲区前及返回结果前重新检查授权。 */
    check: () => void;
    /** 仅返回本次变动的文本，首次可包含写入锚点之后已经到达的输出。 */
    capture: (useAnchor: boolean) => string[];
}

/** 优先监听 xterm 完成解析的事件，避免在新内容写入缓冲区之前读取。 */
function parsedOutput(tab: BaseTerminalTabComponent<any>): Observable<void> {
    const xterm = (tab.frontend as any).xterm;
    if (!xterm.onWriteParsed) return tab.frontend.contentUpdated$ ?? NEVER;
    return new Observable(subscriber => {
        const handle = xterm.onWriteParsed(() => subscriber.next());
        return () => handle.dispose();
    });
}

/** 在写入之前完成类型检查和正则编译，参数错误不会产生终端输入。 */
export function prepareOutputWait(args: Record<string, unknown>, writing = false) {
    if (!args || typeof args !== 'object' || Array.isArray(args)) {
        throw new ToolError('invalid_args', 'wait 必须是对象');
    }
    const {
        patterns,
        condition = patterns !== undefined ? 'match' : writing ? 'none' : 'new_output',
        regex = true,
        idle_ms = 1000,
        include_output = false,
        lines,
    } = args;
    const milliseconds = timeoutMs(args.timeout);
    if (
        typeof regex !== 'boolean' ||
        typeof include_output !== 'boolean' ||
        typeof idle_ms !== 'number' ||
        !Number.isInteger(idle_ms) ||
        idle_ms < 1 ||
        idle_ms > 2147483647 ||
        (lines !== undefined &&
            (typeof lines !== 'number' || !Number.isSafeInteger(lines) || lines < 1))
    ) {
        throw new ToolError(
            'invalid_args',
            'regex 和 include_output 必须为布尔值，idle_ms 和 lines 必须为正整数',
        );
    }
    if (
        typeof condition !== 'string' ||
        (!['match', 'new_output', 'idle', 'disconnected', 'alt_screen_exit', 'exit'].includes(
            condition,
        ) &&
            !(writing && condition === 'none'))
    ) {
        throw new ToolError('invalid_args', '未知的等待条件');
    }
    if (condition !== 'match' && patterns !== undefined)
        throw new ToolError('invalid_args', 'patterns 只用于 match 条件');
    const match = condition === 'match' ? createMatcher(patterns, regex) : undefined;
    return { milliseconds, condition, match, idle_ms, include_output, lines, writing };
}

/** 按条件选择事件源。回车、终端静默及命令退出互不等价。 */
function conditionEvents(
    watch: OutputWatch,
    options: ReturnType<typeof prepareOutputWait>,
): Observable<{ status: string }> {
    const { condition, match, idle_ms } = options;
    const { tab } = watch;
    switch (condition) {
        case 'exit':
            return watch.command.exit$;
        case 'match':
        case 'new_output': {
            return parsedOutput(tab).pipe(
                startWith(undefined),
                map((_, index) => {
                    watch.check();
                    // 合并写入时第一次采样在发送前，仅建立基线。后续也排除刚输入的回显。
                    const lines = watch.capture(options.writing ? index !== 0 : !!match);
                    if (!match) return lines.length ? { status: 'new_output' } : undefined;
                    const pattern = match(lines).find(Boolean)?.pattern;
                    return pattern === undefined
                        ? undefined
                        : { status: 'matched', matched_pattern: pattern };
                }),
                filter(Boolean),
            );
        }
        case 'idle':
            return parsedOutput(tab).pipe(
                startWith(undefined),
                switchMap(() => timer(idle_ms)),
                map(() => ({ status: 'idle' })),
            );
        case 'alt_screen_exit':
            return tab.frontend.alternateScreenActive$.pipe(
                startWith((tab.frontend as any).xterm.buffer.active.type === 'alternate'),
                pairwise(),
                filter(([was, now]) => was && !now),
                map(() => ({ status: 'alt_screen_exit' })),
            );
        case 'disconnected':
            return NEVER;
        default:
            throw new ToolError('invalid_args', '未知的 await_output 等待条件');
    }
}

/** 超时或断线正常返回，暂停、撤权、关闭标签和客户端取消则终止读取。 */
export async function awaitOutput(
    watch: OutputWatch,
    options: ReturnType<typeof prepareOutputWait>,
) {
    const { tab, config, check } = watch;
    const session = tab.session;
    const disconnected = { status: 'disconnected' };
    const result = await waitTerminal(
        watch,
        options.milliseconds,
        merge(
            (config.changed$ ?? NEVER).pipe(tap(check), ignoreElements()),
            (tab.sessionChanged$ ?? NEVER).pipe(
                filter(next => next !== session),
                map(() => disconnected),
            ),
            (session?.closed$ ?? NEVER).pipe(map(() => disconnected)),
            !session || session.open === false ? of(disconnected) : NEVER,
            options.condition === 'exit'
                ? NEVER
                : watch.command.exit$.pipe(filter(event => event.status === 'superseded')),
            conditionEvents(watch, options),
        ),
    );
    check();
    const unknown = options.condition === 'exit' && result.status !== 'exited';
    return {
        ...result,
        timed_out: result.status === 'timed_out',
        ...(unknown ? { completed: null, exit_code: null } : {}),
    };
}
