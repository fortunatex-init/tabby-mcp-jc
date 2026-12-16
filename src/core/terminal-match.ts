import { createContext, Script } from 'vm';
import { ToolError } from './tool-error';

/** 搜索和等待共用逐行匹配器，偏移用于长行截断时保留命中片段。 */
export interface LineMatch {
    pattern: string;
    offset: number;
}

/** 用户表达式仅作为数据传入。按批次限制正则回溯时间，避免每行创建一次虚拟机。 */
const testLines = new Script(
    'lines.map(line => { for (let i=0; i<expressions.length; i++) { const offset=line.search(expressions[i]); if (offset >= 0) return [i, offset]; } })',
);

/** 编译一次并保留原始模式。字面模式不解释反斜线、括号等特殊字符。 */
export function createMatcher(patterns: unknown, regex: unknown, ignoreCase: unknown = false) {
    if (
        !Array.isArray(patterns) ||
        !patterns.length ||
        !patterns.every(p => typeof p === 'string' && p.length) ||
        typeof regex !== 'boolean' ||
        typeof ignoreCase !== 'boolean'
    ) {
        throw new ToolError(
            'invalid_args',
            '需要非空字符串数组，regex 和 ignore_case 必须为布尔值',
        );
    }
    if (!regex && !ignoreCase)
        return (lines: string[]): (LineMatch | undefined)[] =>
            lines.map(line => {
                for (const pattern of patterns) {
                    const offset = line.indexOf(pattern);
                    if (offset !== -1) return { pattern, offset };
                }
                return undefined;
            });
    let expressions: RegExp[];
    try {
        expressions = patterns.map(
            pattern =>
                new RegExp(
                    regex ? pattern : pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
                    ignoreCase ? 'i' : '',
                ),
        );
    } catch {
        throw new ToolError('invalid_args', '包含无效正则表达式');
    }
    const context = createContext({ expressions });
    return (lines: string[]): (LineMatch | undefined)[] => {
        if (!lines.length) return [];
        try {
            context.lines = lines;
            const hits = testLines.runInContext(context, { timeout: 100 });
            return lines.map(
                (_, i) => hits[i] && { pattern: patterns[hits[i][0]], offset: hits[i][1] },
            );
        } catch {
            throw new ToolError('pattern_error', '匹配超时或失败，请简化表达式或使用字面匹配');
        } finally {
            context.lines = undefined;
        }
    };
}
