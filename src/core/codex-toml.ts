/** 只记录本插件配置的原始行范围，改写时保留其他 TOML 文本。 */
export interface CodexSection {
    kind: 'main' | 'headers' | 'sub';
    start: number;
    end: number;
    /** 表中每个键值声明的起始行，不包括注释、多行字符串或数组的续行。 */
    assignments: number[];
}

/** 识别表路径中的键；引号内的点号、方括号和井号都属于键本身。 */
function sectionKind(line: string): CodexSection['kind'] | undefined {
    const keys: string[] = [];
    for (const [token] of line.matchAll(/"(?:[^"\\]|\\.)*"|'[^']*'|[\w-]+|[\]#]/g)) {
        if (token === ']' || token === '#') break;
        let key = token;
        if (key.startsWith("'")) key = key.slice(1, -1);
        if (token.startsWith('"')) {
            // TOML 基本字符串同时支持四位和八位 Unicode 转义。
            key = token
                .slice(1, -1)
                .replace(
                    /\\(?:u([\da-fA-F]{4})|U([\da-fA-F]{8})|(.))/g,
                    (_, short, long, escaped) => {
                        if (escaped !== undefined) return escaped;
                        const code = parseInt(short || long, 16);
                        return code <= 0x10ffff ? String.fromCodePoint(code) : '\ufffd';
                    },
                );
        }
        keys.push(key);
    }
    if (keys[0] !== 'mcp_servers' || keys[1] !== 'tabby-mcp-jc') return;
    if (keys.length === 2) return line.startsWith('[[') ? undefined : 'main';
    if (keys.length === 3 && keys[2] === 'http_headers' && !line.startsWith('[[')) return 'headers';
    return 'sub';
}

/** 推进字符串和容器状态，确保值中的独立方括号行不会被当作表头。 */
function scanValue(line: string, state: { quote: string; depth: number }): void {
    for (let i = 0; i < line.length; i++) {
        const char = line[i];
        if (state.quote) {
            if (state.quote[0] === '"' && char === '\\') {
                i++;
            } else if (line.startsWith(state.quote, i)) {
                i += state.quote.length - 1;
                // 三引号字符串结束处还可有一到两个作为内容的引号。
                if (state.quote.length === 3) {
                    while (line[i + 1] === char) i++;
                }
                state.quote = '';
            }
        } else if (char === '#') {
            break;
        } else if (char === '"' || char === "'") {
            state.quote = line.startsWith(char.repeat(3), i) ? char.repeat(3) : char;
            i += state.quote.length - 1;
        } else if (char === '[' || char === '{') {
            state.depth++;
        } else if (char === ']' || char === '}') {
            state.depth--;
        }
    }
}

/** 每个顶层表（包括数组表）均结束前一段，只返回需要检查或编辑的 MCP 段。 */
export function readCodexSections(lines: string[]): CodexSection[] {
    const sections: CodexSection[] = [];
    const state = { quote: '', depth: 0 };
    let active: CodexSection | undefined;
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trimStart();
        if (!state.quote && !state.depth) {
            if (line.startsWith('[')) {
                if (active) active.end = i;
                const kind = sectionKind(line);
                active = kind ? { kind, start: i, end: lines.length, assignments: [] } : undefined;
                if (active) sections.push(active);
                continue;
            }
            if (line && !line.startsWith('#')) active?.assignments.push(i);
        }
        scanValue(line, state);
    }
    return sections;
}
