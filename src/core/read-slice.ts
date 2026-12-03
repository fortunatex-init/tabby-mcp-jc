export interface ReadRange {
    start: number;
    end: number;
    usedAnchor: boolean;
}

export function resolveReadRange(
    anchor: number | null | undefined,
    contentEnd: number,
    want: number,
): ReadRange {
    const end = Math.max(0, Math.floor(contentEnd));
    const cap = Math.max(1, Math.floor(want));

    if (typeof anchor === 'number' && Number.isFinite(anchor)) {
        const a = Math.floor(anchor);
        if (a >= 0 && a < end) {
            const start = Math.max(a, end - cap);
            return { start, end, usedAnchor: true };
        }
    }

    return { start: Math.max(0, end - cap), end, usedAnchor: false };
}

export const CURSOR_PREFIX = 'v1.';

export interface CursorParts {
    end: number;
    sig: string;
    history?: string;
}

/** 同一段滚动历史中已从缓冲区首端移除的行数，以便将物理行号换算为稳定位置。 */
export interface ReadCursorFrame {
    history: string;
    offset: number;
}

export interface ResolveWithCursorResult {
    range: ReadRange;
    nextCursor: string;
    cursor_invalid?: boolean;
    cursor_invalid_reason?: string;
    incremental: boolean;
}

function lineSig(line: string): string {
    let h = 2166136261;
    const s = line || '';
    for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return ('00000000' + (h >>> 0).toString(16)).slice(-8);
}

export function encodeCursor(end: number, lastLine: string, frame?: ReadCursorFrame): string {
    const e = Math.max(0, Math.floor(end));
    if (frame) return `v2.${frame.history}.${frame.offset + e}.${lineSig(lastLine)}`;
    return CURSOR_PREFIX + e + '.' + lineSig(lastLine);
}

export function decodeCursor(raw: unknown): CursorParts | null {
    if (typeof raw !== 'string') return null;
    const match = /^(?:v1|v2\.([\w-]+))\.(\d+)\.([0-9a-f]{8})$/.exec(raw);
    if (!match || !Number.isSafeInteger(Number(match[2]))) return null;
    return { end: Number(match[2]), sig: match[3], ...(match[1] ? { history: match[1] } : {}) };
}

/** 校验增量位置并生成后续游标；没有新增行时也保留当前位置的签名。 */
export function resolveReadWithCursor(
    lineAt: (i: number) => string,
    contentEnd: number,
    want: number,
    writeAnchor: number | null | undefined,
    cursorRaw: unknown,
    frame?: ReadCursorFrame,
): ResolveWithCursorResult {
    const end = Math.max(0, Math.floor(contentEnd));
    const cap = Math.max(1, Math.floor(want));

    const finish = (
        range: ReadRange,
        incremental: boolean,
        invalid?: { reason: string },
    ): ResolveWithCursorResult => {
        // 空增量仍指向缓冲区末行，不能用空文本覆盖该位置的签名。
        const lastLine = range.end > 0 ? lineAt(range.end - 1) : '';
        const nextCursor = encodeCursor(range.end, lastLine, frame);
        const out: ResolveWithCursorResult = { range, nextCursor, incremental };
        if (invalid) {
            out.cursor_invalid = true;
            out.cursor_invalid_reason = invalid.reason;
        }
        return out;
    };

    const decoded =
        cursorRaw === undefined || cursorRaw === null || cursorRaw === ''
            ? null
            : decodeCursor(cursorRaw);

    if (cursorRaw !== undefined && cursorRaw !== null && cursorRaw !== '' && !decoded) {
        const range = resolveReadRange(writeAnchor, end, cap);
        return finish(range, false, { reason: 'cursor_malformed' });
    }

    if (decoded) {
        if (decoded.history !== frame?.history) {
            return finish(resolveReadRange(writeAnchor, end, cap), false, {
                reason: 'scrollback_trimmed_or_changed',
            });
        }
        const previousEnd = decoded.end - (frame?.offset ?? 0);
        if (previousEnd < 0 || (previousEnd === 0 && decoded.end > 0)) {
            return finish(resolveReadRange(writeAnchor, end, cap), false, {
                reason: 'scrollback_trimmed_or_changed',
            });
        }
        if (previousEnd > end) {
            const range = resolveReadRange(writeAnchor, end, cap);
            return finish(range, false, { reason: 'cursor_ahead_of_buffer' });
        }
        if (previousEnd > 0) {
            const prev = lineAt(previousEnd - 1);
            if (lineSig(prev) !== decoded.sig) {
                const range = resolveReadRange(writeAnchor, end, cap);
                return finish(range, false, { reason: 'scrollback_trimmed_or_changed' });
            }
        }
        const start = Math.max(previousEnd, end - cap);
        const range: ReadRange = { start, end, usedAnchor: false };
        return finish(range, true);
    }

    const range = resolveReadRange(writeAnchor, end, cap);
    return finish(range, false);
}
