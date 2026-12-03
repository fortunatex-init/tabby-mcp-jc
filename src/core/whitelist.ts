import truncate from 'lodash/truncate';

type Dialect = 'posix' | 'powershell';
const DIALECTS: Dialect[] = ['posix', 'powershell'];

/** 保留原文区间用于预览；白名单仍匹配去掉安全重定向的原有文本。 */
interface ParsedSegment {
    start: number;
    end: number;
    text: string;
    /** 普通规则使用的文本，仅压缩当前方言中明确作为分隔符的空格和制表符。 */
    prefixText: string;
}

export type WhitelistPolicyReason =
    'substitution' | 'subshell' | 'group' | 'redirect' | 'unclosed-quote';
type SplitResult =
    { segments: ParsedSegment[] } | { blocked: string; policyReason: WhitelistPolicyReason };

const NULL_TARGETS = ['/dev/null', '$null', 'nul'];

const isBoundary = (ch: string | undefined): boolean =>
    ch === undefined || /\s/.test(ch) || ch === ';' || ch === '|' || ch === '&';

function matchSafeRedirect(cmd: string, gt: number): number {
    let j = gt + 1;
    const append = cmd[j] === '>';
    if (append) {
        j++;
    }

    if (
        !append &&
        cmd[j] === '&' &&
        (cmd[j + 1] === '1' || cmd[j + 1] === '2') &&
        isBoundary(cmd[j + 2])
    ) {
        return j + 2;
    }

    while (cmd[j] === ' ') {
        j++;
    }
    for (const target of NULL_TARGETS) {
        const text = cmd.slice(j, j + target.length);
        const hit = target === 'nul' ? text.toLowerCase() === target : text === target;
        if (hit && isBoundary(cmd[j + target.length])) {
            return j + target.length;
        }
    }
    return -1;
}

function splitSegments(cmd: string, dialect: Dialect): SplitResult {
    const segments: ParsedSegment[] = [];
    let start = 0;
    let cur = '';
    let quote = '';
    let prefixText = '';
    let pendingSpace = false;
    const append = (literal: string): void => {
        if (pendingSpace && prefixText) prefixText += ' ';
        cur += literal;
        prefixText += literal;
        pendingSpace = false;
    };
    const finish = (end: number, separatorLength: number): void => {
        const text = cur.trim();
        if (text) segments.push({ start, end, text, prefixText });
        start = end + separatorLength;
        cur = '';
        prefixText = '';
        pendingSpace = false;
    };

    for (let i = 0; i < cmd.length;) {
        const c = cmd[i];
        const next = cmd[i + 1];

        if (quote === "'") {
            if (c === "'") {
                quote = '';
            }
            append(c);
            i++;
            continue;
        }

        if (quote === '"') {
            if (c === '`') {
                return { blocked: '` (命令替换)', policyReason: 'substitution' };
            }
            if (c === '$' && next === '(') {
                return { blocked: '$( (命令替换)', policyReason: 'substitution' };
            }
            if (dialect === 'posix' && c === '\\' && next !== undefined && '"\\`$'.includes(next)) {
                append(c + next);
                i += 2;
                continue;
            }
            if (c === '"') {
                quote = '';
            }
            append(c);
            i++;
            continue;
        }

        if (dialect === 'posix' && c === '\\') {
            append(c + (next ?? ''));
            i += 2;
            continue;
        }
        if (c === "'" || c === '"') {
            quote = c;
            append(c);
            i++;
            continue;
        }
        if (c === '`') {
            return { blocked: '` (命令替换)', policyReason: 'substitution' };
        }
        if (c === '$' && next === '(') {
            return { blocked: '$( (命令替换)', policyReason: 'substitution' };
        }
        if (c === '(') {
            return { blocked: '( (子表达式/子 shell)', policyReason: 'subshell' };
        }
        if (c === '{' && cmd[i - 1] !== '$') {
            return { blocked: '{ (脚本块/命令组)', policyReason: 'group' };
        }
        if (c === '<') {
            return { blocked: '< (重定向)', policyReason: 'redirect' };
        }
        if (c === ';') {
            finish(i, 1);
            i++;
            continue;
        }
        if (c === '|') {
            const length = next === '|' || next === '&' ? 2 : 1;
            finish(i, length);
            i += length;
            continue;
        }
        if (c === '&') {
            const length = next === '&' ? 2 : 1;
            finish(i, length);
            i += length;
            continue;
        }
        if (c === '>') {
            const fd = /(^|\s)[12]$/.exec(cur);
            const standalone = fd !== null || cur === '' || /\s$/.test(cur);
            const end = standalone ? matchSafeRedirect(cmd, i) : -1;
            if (end < 0) {
                return { blocked: '> (重定向)', policyReason: 'redirect' };
            }
            if (fd) {
                cur = cur.slice(0, -1);
                prefixText = prefixText.slice(0, -1);
            }
            cur += ' ';
            pendingSpace = true;
            i = end;
            continue;
        }
        if (c === ' ' || c === '\t') {
            cur += c;
            pendingSpace = true;
        } else {
            append(c);
        }
        i++;
    }

    if (quote) {
        return { blocked: '未闭合的引号(看不清命令边界)', policyReason: 'unclosed-quote' };
    }
    finish(cmd.length, 0);
    return { segments };
}

/** 文件参数只接受字面路径；引号可包含空格，首字符不能是选项前缀。 */
const barePath = /[\p{L}\p{N}_./][\p{L}\p{N}_./@+-]*/u.source;
const quotedPath = /[\p{L}\p{N}_./][ \p{L}\p{N}_./@+-]*/u.source;
const literalPath = `(?:${barePath}|'${quotedPath}'|"${quotedPath}")`;

export const DEFAULT_WHITELIST: string[] = [
    'ls',
    'dir',
    'pwd',
    'cd',
    'cat',
    'less',
    'more',
    'tail',
    'head',
    'grep',
    'find',
    'which',
    /^command +-v(?: +[a-zA-Z0-9_][a-zA-Z0-9_.+-]*)+$/.toString(),
    new RegExp(`^diff +-qr +(?:-- +)?${literalPath} +${literalPath}$`, 'u').toString(),
    new RegExp(`^sed +-n +'[1-9][0-9]*(?:,[1-9][0-9]*)?p'(?: +${literalPath})?$`, 'u').toString(),
    'file',
    'stat',
    'tree',
    'wc',
    'ps',
    /^pgrep +(?:-x +-o|-a +-x) +[a-zA-Z0-9_][a-zA-Z0-9_.+-]*$/.toString(),
    /^pgrep +-af +'[a-zA-Z0-9_./(*\[][a-zA-Z0-9_./ ()*?+|\[\]-]*'$/.toString(),
    /^ss +-lntp$/.toString(),
    /^systemctl +status +[a-zA-Z0-9_][a-zA-Z0-9_.@-]* +--no-pager$/.toString(),
    /^systemctl +show +[a-zA-Z0-9_][a-zA-Z0-9_.@-]*(?: +-p +[a-zA-Z][a-zA-Z0-9]*)+$/.toString(),
    'top',
    'htop',
    'df',
    'du',
    'free',
    'uname',
    'hostname',
    'whoami',
    'id',
    'date',
    'uptime',
    'env',
    'printenv',
    'echo',
    '/^journalctl(?!.*\\s--(va|rot|fl|syn|rel|sm|setu|up))(\\s|$)/',
    'clear',
    'git status',
    'git log',
    'git diff',
    'git branch',
    'git show',
    'git remote',
    'git stash list',
    'git tag',
    'docker ps',
    /^docker +compose +ps(?: +[a-zA-Z0-9_][a-zA-Z0-9_.-]*)?$/.toString(),
    'docker images',
    'docker logs',
    '/^kubectl (get|describe|logs|top) /',
    'npm ls',
    'npm view',
    'npm outdated',
    'pip list',
    'pip show',
    'mvn -version',
    'node -v',
    'node --version',
    'Get-ChildItem',
    'Get-Content',
    'Get-Location',
    'Get-Process',
    'Get-Service',
    'Get-Item',
    'Test-Path',
];

export type DenyReason = 'empty' | 'shell-metachar' | 'no-match';

export interface WhitelistCheck {
    allowed: boolean;
    matchedRule?: string;
    reason?: DenyReason;
    detail?: string;
}

const DETAIL_MAX = 80;

/** 编辑器和实际匹配器使用相同的正则字面量语法与支持的标志位。 */
export function parseWhitelistRegex(rule: string): RegExp | null {
    const m = /^\/(.+)\/([gimsuy]*)$/.exec(rule.trim());
    if (!m) {
        return null;
    }
    try {
        return new RegExp(m[1], m[2]);
    } catch {
        return null;
    }
}

/** 两种终端语法均确认是参数分隔符时，才将普通规则保存成统一写法。 */
function normalizePrefixRule(rule: string): string {
    if (!/ {2}|\t/.test(rule)) return rule;
    let normalized: string | undefined = undefined;
    for (const dialect of DIALECTS) {
        const parsed = splitSegments(rule, dialect);
        if ('blocked' in parsed || parsed.segments.length !== 1) return rule;
        const [segment] = parsed.segments;
        if (
            segment.text !== rule ||
            (normalized !== undefined && segment.prefixText !== normalized)
        ) {
            return rule;
        }
        normalized = segment.prefixText;
    }
    return normalized ?? rule;
}

/** 正则和引号中的空格有语义，只把同一普通规则的不同排版合并。 */
export function normalizeWhitelistRules(rules: string[]): string[] {
    const unique = new Set<string>();
    for (const text of rules) {
        const rule = text.trim();
        if (!rule) continue;
        unique.add(
            / {2}|\t/.test(rule) && parseWhitelistRegex(rule) ? rule : normalizePrefixRule(rule),
        );
    }
    return [...unique];
}

function prefixMatches(command: string, prefix: string): boolean {
    return (
        !!prefix &&
        (command === prefix ||
            (command.startsWith(prefix) && /\s/.test(command.charAt(prefix.length))))
    );
}

function matchRule(segment: ParsedSegment, rules: string[]): string | null {
    for (const rule of rules) {
        const re = parseWhitelistRegex(rule);
        if (re) {
            if (re.test(segment.text)) return rule;
            continue;
        }
        const original = rule.trim();
        const prefix = normalizePrefixRule(original);
        if (prefixMatches(segment.prefixText, prefix) || prefixMatches(segment.text, original))
            return prefix;
    }
    return null;
}

export interface WhitelistSegment {
    command: string;
    matchedRule?: string;
    /** 未命中片段移除了安全重定向时，保留实际参与匹配的文本供创建精确规则。 */
    matchText?: string;
}

export interface WhitelistExplanation extends WhitelistCheck {
    segments: WhitelistSegment[];
    /** 无法可靠拆段时，供界面本地化展示整行触发的策略。 */
    policyReason?: WhitelistPolicyReason;
}

/** 两种方言的策略拦截先于规则匹配；执行路径遇到首个漏项即可返回。 */
function evaluateWhitelist(
    command: string,
    rules: string[],
    visit?: (segment: ParsedSegment, rule: string | null) => void,
): WhitelistCheck & { policyReason?: WhitelistPolicyReason } {
    if (!command) {
        return { allowed: false, reason: 'empty' };
    }

    const splits: ParsedSegment[][] = [];
    for (const dialect of DIALECTS) {
        const split = splitSegments(command, dialect);
        if ('blocked' in split) {
            return {
                allowed: false,
                reason: 'shell-metachar',
                detail: split.blocked,
                ...(visit && { policyReason: split.policyReason }),
            };
        }
        splits.push(split.segments);
    }

    const matches = new Map<string, string | null>();
    let firstMiss: WhitelistCheck | undefined;
    for (const segments of splits) {
        for (const segment of segments) {
            const textKey = JSON.stringify([segment.text, segment.prefixText]);
            let rule = matches.get(textKey);
            if (rule === undefined) {
                rule = matchRule(segment, rules);
                matches.set(textKey, rule);
            }
            visit?.(segment, rule);
            if (rule === null && !firstMiss) {
                const detail = truncate(segment.text, { length: DETAIL_MAX + 1, omission: '…' });
                firstMiss = { allowed: false, reason: 'no-match', detail };
                if (!visit) return firstMiss;
            }
        }
    }
    if (!matches.size) return { allowed: false, reason: 'empty' };
    return firstMiss ?? { allowed: true, matchedRule: [...new Set(matches.values())].join(', ') };
}

export function checkWhitelist(
    command: string,
    rules: string[] = DEFAULT_WHITELIST,
): WhitelistCheck {
    return evaluateWhitelist(command.trim(), rules);
}

/** 每处出现的命令分别展示；同一原文区间在两个方言下的相同判定只展示一次。 */
export function explainWhitelist(
    command: string,
    rules: string[] = DEFAULT_WHITELIST,
): WhitelistExplanation {
    const source = command.trim();
    const parts = new Map<string, { start: number; entry: WhitelistSegment }>();
    const check = evaluateWhitelist(source, rules, (segment, rule) => {
        const key = `${segment.start}:${segment.end}:${rule ?? ''}`;
        if (parts.has(key)) return;
        const text = source.slice(segment.start, segment.end).trim();
        const entry: WhitelistSegment = { command: text };
        if (rule !== null) entry.matchedRule = rule;
        else if (segment.text !== text) entry.matchText = segment.text;
        parts.set(key, {
            start: segment.start,
            entry,
        });
    });
    const segments = [...parts.values()].sort((a, b) => a.start - b.start).map(part => part.entry);
    return { ...check, segments };
}
