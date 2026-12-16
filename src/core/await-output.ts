import { createContext, Script } from 'vm';
import { fromEvent, merge, NEVER, Observable, of, timer, firstValueFrom } from 'rxjs';
import { filter, ignoreElements, map, pairwise, startWith, switchMap, tap } from 'rxjs/operators';
import type { ConfigService } from 'tabby-core';
import type { BaseTerminalTabComponent } from 'tabby-terminal';
import { ToolError } from './tool-error';

/** 等待只观察本次调用对应的标签和会话。订阅的生命周期由 firstValueFrom 统一管理。 */
export interface OutputWatch {
    tab: BaseTerminalTabComponent<any>;
    signal?: AbortSignal;
    cancel$: Observable<void>;
    config: ConfigService;
    /** 在读取缓冲区前及返回结果前重新检查授权。 */
    check: () => void;
    /** 仅返回本次变动的文本，首次可包含写入锚点之后已经到达的输出。 */
    capture: (useAnchor: boolean) => string[];
}

/** 固定脚本只对数据做正则测试，参数不拼进代码。限制单批回溯时间，避免卡住 Tabby 窗口。 */
const testLines = new Script(
    '(() => { for (const line of lines) { const i = expressions.findIndex(re => re.test(line)); if (i >= 0) return i; } })()',
);

/** 逐行按传入顺序匹配，字面模式不解释正则元字符。 */
function createMatcher(patterns: string[], regex: boolean) {
    if (!regex)
        return (lines: string[]) => {
            for (const line of lines) {
                const hit = patterns.find(p => line.includes(p));
                if (hit !== undefined) return hit;
            }
            return undefined;
        };
    let expressions: RegExp[];
    try {
        expressions = patterns.map(pattern => new RegExp(pattern));
    } catch {
        throw new ToolError('invalid_args', 'patterns 中包含无效正则表达式');
    }
    const context = createContext({ expressions });
    return (lines: string[]): string | undefined => {
        if (!lines.length) return undefined;
        try {
            context.lines = lines;
            return patterns[testLines.runInContext(context, { timeout: 100 })];
        } catch {
            throw new ToolError(
                'pattern_error',
                '正则匹配超时或失败，请简化表达式或使用 regex: false',
            );
        } finally {
            context.lines = undefined;
        }
    };
}

/** 优先监听 xterm 完成解析的事件，避免在新内容写入缓冲区之前读取。 */
function parsedOutput(tab: BaseTerminalTabComponent<any>): Observable<void> {
    const xterm = (tab.frontend as any).xterm;
    if (!xterm.onWriteParsed) return tab.frontend.contentUpdated$;
    return new Observable(subscriber => {
        const handle = xterm.onWriteParsed(() => subscriber.next());
        return () => handle.dispose();
    });
}

/** 按条件选择事件源。回车、终端静默及命令退出互不等价。 */
function conditionEvents(watch: OutputWatch, args: Record<string, unknown>) {
    const {
        patterns,
        condition = patterns === undefined ? 'new_output' : 'match',
        regex = true,
        idle_ms = 1000,
    } = args;
    if (
        typeof regex !== 'boolean' ||
        typeof idle_ms !== 'number' ||
        !Number.isInteger(idle_ms) ||
        idle_ms < 1 ||
        idle_ms > 2147483647
    ) {
        throw new ToolError('invalid_args', 'regex 必须为布尔值，idle_ms 必须为有效的正整数毫秒数');
    }
    if (condition !== 'match' && patterns !== undefined) {
        throw new ToolError('invalid_args', 'patterns 只用于 match 条件');
    }
    const { tab } = watch;
    switch (condition) {
        case 'match':
        case 'new_output': {
            let match: (lines: string[]) => string | undefined;
            if (condition === 'match') {
                if (
                    !Array.isArray(patterns) ||
                    !patterns.length ||
                    !patterns.every(p => typeof p === 'string' && p.length)
                ) {
                    throw new ToolError('invalid_args', 'match 条件需要非空字符串数组 patterns');
                }
                match = createMatcher(patterns, regex);
            }
            return parsedOutput(tab).pipe(
                startWith(undefined),
                map(() => {
                    watch.check();
                    const lines = watch.capture(!!match);
                    if (!match) return lines.length ? { status: 'new_output' } : undefined;
                    const pattern = match(lines);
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
export async function awaitOutput(watch: OutputWatch, args: Record<string, unknown>) {
    const { timeout = 30, include_output = false } = args;
    if (
        typeof timeout !== 'number' ||
        !(timeout > 0 && timeout * 1000 <= 2147483647) ||
        typeof include_output !== 'boolean'
    ) {
        throw new ToolError(
            'invalid_args',
            'timeout 必须为有效的正数秒数，include_output 必须为布尔值',
        );
    }
    const { tab, signal, cancel$, config, check } = watch;
    const session = tab.session;
    const condition = conditionEvents(watch, args);
    const stop = (code: string, message: string) =>
        map((): never => {
            throw new ToolError(code, message);
        });
    const disconnected = { status: 'disconnected' };
    const result = await firstValueFrom(
        merge(
            signal
                ? fromEvent(signal, 'abort').pipe(stop('client_cancelled', '调用方已断开'))
                : NEVER,
            cancel$.pipe(stop('paused', '等待输出时服务已暂停')),
            tab.destroyed$.pipe(stop('tab_closed', '等待输出时标签页已关闭')),
            (config.changed$ ?? NEVER).pipe(tap(check), ignoreElements()),
            (tab.sessionChanged$ ?? NEVER).pipe(
                filter(next => next !== session),
                map(() => disconnected),
            ),
            (session?.closed$ ?? NEVER).pipe(map(() => disconnected)),
            !session || session.open === false ? of(disconnected) : NEVER,
            timer(Math.ceil(timeout * 1000)).pipe(map(() => ({ status: 'timed_out' }))),
            condition,
        ),
    );
    check();
    return { ...result, timed_out: result.status === 'timed_out' };
}
