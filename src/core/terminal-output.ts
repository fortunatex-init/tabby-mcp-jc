import type { ReadCursorFrame } from './read-slice';
import { ToolError } from './tool-error';
import { createMatcher } from './terminal-match';
import type { CommandRange } from './shell-command';

/** 仅依赖 xterm 的公开缓冲区接口，不移动用户的视口、光标或选区。 */
export interface TerminalBuffer {
    type: 'normal' | 'alternate';
    length: number;
    baseY: number;
    getLine(
        index: number,
    ):
        | {
              isWrapped?: boolean;
              translateToString(trim: boolean, start?: number, end?: number): string;
          }
        | undefined;
}

/** 在 xterm 原始列坐标中裁剪首尾，避免宽字符与 JS 字符偏移不一致。 */
export function bufferRange(buf: TerminalBuffer, range: CommandRange): TerminalBuffer {
    return {
        type: buf.type,
        baseY: Math.max(0, buf.baseY - range.start),
        length: range.end - range.start,
        getLine(i: number) {
            const row = range.start + i;
            if (row < range.start || row >= range.end) return undefined;
            const line = buf.getLine(row);
            if (!line) return undefined;
            return {
                isWrapped: i > 0 && line.isWrapped,
                translateToString: (trim: boolean) =>
                    line.translateToString(
                        trim,
                        i === 0 ? range.startColumn : 0,
                        row === range.end - 1 ? range.endColumn : undefined,
                    ),
            };
        },
    };
}

/** 选区保留缩进和空行，截断时从用户选中的第一行开始返回。 */
export function selectionResult(selection: string, maxLines: number) {
    const lines = selection ? selection.split(/\r\n?|\n/, maxLines + 1) : [];
    return {
        has_selection: !!selection,
        text: lines.slice(0, maxLines).join('\n'),
        lines_returned: Math.min(maxLines, lines.length),
        truncated: lines.length > maxLines,
    };
}

/** 拼回终端自动折行，保留软换行处的空格。 */
function logicalLine(buf: TerminalBuffer, start: number, end: number): string {
    let text = '';
    for (let i = start; i < end; i++) {
        text += buf.getLine(i)?.translateToString(i === end - 1) ?? '';
    }
    return text;
}

/** 沿请求方向迭代逻辑行的缓冲区范围，反向查找时不必复制整份历史。 */
function* bufferLines(buf: TerminalBuffer, backward: boolean) {
    let at = backward ? buf.length : 0;
    while (backward ? at > 0 : at < buf.length) {
        let start = backward ? at - 1 : at;
        let end = start + 1;
        if (backward) {
            while (start > 0 && buf.getLine(start)?.isWrapped) start--;
        } else {
            while (end < buf.length && buf.getLine(end)?.isWrapped) end++;
        }
        yield { start, end };
        at = backward ? start : end;
    }
}

/** 全部命中与上下文共享行数预算，行号以当前缓冲区第一行为 1。 */
export function searchTerminal(
    buf: TerminalBuffer,
    args: Record<string, unknown>,
    maxLines: number,
    range?: CommandRange,
) {
    const {
        keyword,
        patterns,
        regex = false,
        ignore_case = false,
        exclude,
        count_only = false,
        before = 0,
        after = 0,
        direction = 'backward',
        limit = 5,
    } = args;
    if ((keyword === undefined) === (patterns === undefined) || typeof count_only !== 'boolean') {
        throw new ToolError(
            'invalid_args',
            'keyword 与 patterns 必须且只能提供一项，count_only 必须为布尔值',
        );
    }
    const match = createMatcher(keyword !== undefined ? [keyword] : patterns, regex, ignore_case);
    const skip = exclude === undefined ? undefined : createMatcher(exclude, regex, ignore_case);
    if (range) buf = bufferRange(buf, range);
    if (direction !== 'backward' && direction !== 'forward') {
        throw new ToolError('invalid_args', 'direction 必须为 backward 或 forward');
    }
    if (
        typeof before !== 'number' ||
        !Number.isSafeInteger(before) ||
        before < 0 ||
        typeof after !== 'number' ||
        !Number.isSafeInteger(after) ||
        after < 0 ||
        typeof limit !== 'number' ||
        !Number.isSafeInteger(limit) ||
        limit < 1
    ) {
        throw new ToolError('invalid_args', 'before 和 after 应为非负整数，limit 应为正整数');
    }

    const hits: { start: number; end: number; text: string }[] = [];
    let remaining = maxLines;
    let truncated = false;
    let count = 0;
    // 分批处理避免整份历史的字符串副本。每个逻辑行即使命中多个模式也只计一次。
    const rows = bufferLines(buf, direction === 'backward');
    search: while (true) {
        const batch: { start: number; end: number; text: string }[] = [];
        while (batch.length < 256) {
            const next = rows.next();
            if (next.done === true) break;
            const { start, end } = next.value;
            batch.push({ start, end, text: logicalLine(buf, start, end) });
        }
        if (!batch.length) break;
        const texts = batch.map(item => item.text);
        const found = match(texts);
        const excluded = skip?.(texts);
        for (const [index, hit] of found.entries()) {
            if (!hit || excluded?.[index]) continue;
            count++;
            if (count_only) continue;
            if (hits.length >= limit || !remaining) {
                truncated = true;
                break search;
            }
            const { start, end } = batch[index];
            if (end - start > remaining) {
                // 长行只保留含命中位置的片段，按物理行数计算预算。
                let first = start;
                let at = hit.offset;
                while (first < end - remaining) {
                    const width = buf.getLine(first)?.translateToString(false).length ?? 0;
                    if (at < width) break;
                    at -= width;
                    first++;
                }
                hits.push({
                    start: first,
                    end: first + remaining,
                    text: logicalLine(buf, first, first + remaining),
                });
                remaining = 0;
                truncated = true;
                break search;
            }
            hits.push(batch[index]);
            remaining -= end - start;
        }
    }
    const alt_screen = buf.type === 'alternate';
    if (count_only) return { count, lines_returned: 0, alt_screen };

    // 命中行优先。重叠上下文仅归入第一条相关命中，避免重复返回或重复消耗预算。
    const used = new Set<number>();
    for (const hit of hits) for (let i = hit.start; i < hit.end; i++) used.add(i);
    const context = (start: number, end: number, backwards: boolean) => {
        const lines: string[] = [];
        for (let j = 0; j < end - start; j++) {
            const row = backwards ? end - 1 - j : start + j;
            if (used.has(row)) continue;
            if (lines.length === remaining) {
                truncated = true;
                break;
            }
            used.add(row);
            lines.push(buf.getLine(row)?.translateToString(true) ?? '');
        }
        if (backwards) lines.reverse();
        const excluded = skip?.(lines);
        const kept = excluded ? lines.filter((_, i) => !excluded[i]) : lines;
        remaining -= kept.length;
        return kept;
    };
    const matches = hits.map(({ start, end, text }) => ({
        line: (range?.start ?? 0) + start + 1,
        text,
        before: context(Math.max(0, start - before), start, true),
        after: context(end, Math.min(buf.length, end + after), false),
    }));
    return { matches, lines_returned: maxLines - remaining, truncated, alt_screen };
}

/** 每次等待独立记录屏尾，用稳定行号区分滚动、原地改写和未变化的旧日志。 */
export class OutputChanges {
    private previous?: {
        type: TerminalBuffer['type'];
        history?: string;
        /** 上一次屏尾第一行在滚动历史中的绝对位置。 */
        base: number;
        rows: string[];
    };

    /** 首次只回看有效写入锚点之后的输出，排除命令回显。之后只检查有变化的行。 */
    capture(buf: TerminalBuffer, frame?: ReadCursorFrame, anchor?: number): string[] {
        const previous = this.previous;
        const offset = frame?.offset ?? 0;
        const base = buf.baseY ?? 0;
        const continuous =
            previous && previous.type === buf.type && previous.history === frame?.history;
        const rows: string[] = [];
        const changes: string[] = [];
        const first = continuous ? Math.max(0, Math.min(base, previous.base - offset)) : base;
        const anchored = !previous && anchor >= 0 && anchor < buf.length && buf.type === 'normal';
        let start = anchored ? Math.min(first, anchor + 1) : first;
        while (start > 0 && buf.getLine(start)?.isWrapped) start--;
        let changed = false;
        let line = start;
        for (let i = start; i < buf.length; i++) {
            const text = buf.getLine(i)?.translateToString(true) ?? '';
            if (i >= base) rows.push(text);
            if (previous && i >= first) {
                if (!continuous || text !== previous.rows[i + offset - previous.base])
                    changed = true;
            } else if (anchored && line > anchor) {
                changed = true;
            }
            if (i + 1 < buf.length && buf.getLine(i + 1)?.isWrapped) continue;
            // 回显可能晚于等待开始，匹配时仍应排除原命令行及其自动折行。
            if (changed && !(buf.type === 'normal' && anchor >= 0 && line <= anchor)) {
                const content = line === i ? text : logicalLine(buf, line, i + 1);
                if (content) changes.push(content);
            }
            line = i + 1;
            changed = false;
        }
        this.previous = { type: buf.type, history: frame?.history, base: base + offset, rows };
        return changes;
    }
}
