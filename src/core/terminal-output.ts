import type { ReadCursorFrame } from './read-slice';
import { ToolError } from './tool-error';

/** 仅依赖 xterm 的公开缓冲区接口，不移动用户的视口、光标或选区。 */
export interface TerminalBuffer {
    type: 'normal' | 'alternate';
    length: number;
    baseY: number;
    getLine(
        index: number,
    ): { isWrapped?: boolean; translateToString(trim: boolean): string } | undefined;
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
) {
    const { keyword, before = 0, after = 0, direction = 'backward', limit = 5 } = args;
    if (typeof keyword !== 'string' || !keyword.length) {
        throw new ToolError('invalid_args', 'keyword 必须是非空字符串');
    }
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
    for (const { start, end } of bufferLines(buf, direction === 'backward')) {
        const text = logicalLine(buf, start, end);
        if (!text.includes(keyword)) continue;
        if (hits.length >= limit || !remaining) {
            truncated = true;
            break;
        }
        // 超长逻辑行也按实际占用的缓冲行计费，保留尽可能多的命中区域。
        if (end - start > remaining) {
            let first = start;
            let at = text.indexOf(keyword);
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
            break;
        }
        hits.push({ start, end, text });
        remaining -= end - start;
    }

    // 优先保留命中行，再分配上下文。每次最多读取剩余预算，避免大参数创建巨型数组。
    const context = (start: number, end: number) => {
        const lines: string[] = [];
        for (let i = start; i < end; i++) lines.push(buf.getLine(i)?.translateToString(true) ?? '');
        return lines;
    };
    const matches = hits.map(({ start, end, text }) => {
        const left = Math.min(before, start);
        const right = Math.min(after, buf.length - end);
        const takeLeft = Math.min(left, remaining);
        const takeRight = Math.min(right, remaining - takeLeft);
        if (takeLeft < left || takeRight < right) truncated = true;
        remaining -= takeLeft + takeRight;
        return {
            line: start + 1,
            text,
            before: context(start - takeLeft, start),
            after: context(end, end + takeRight),
        };
    });
    return {
        matches,
        lines_returned: maxLines - remaining,
        truncated,
        alt_screen: buf.type === 'alternate',
    };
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
