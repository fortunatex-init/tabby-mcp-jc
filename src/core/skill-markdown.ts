import { marked } from 'marked';

/** 索引和编辑器共用的元数据。没有声明的字段不写入 Markdown。 */
export interface SkillMetadata {
    name?: string;
    description?: string;
    keywords?: string[];
}

/** 仅定位允许编辑的行，保留其余 YAML、注释和正文原始字节。 */
interface FrontMatter {
    prefix: string;
    rows: string[];
    closing: string;
    body: string;
    values: SkillMetadata;
    fields: Map<keyof SkillMetadata, number[]>;
}

/** 保留换行符，拼回局部原文时不会污染代码缩进或 CRLF。 */
function lines(text: string): string[] {
    return text.match(/[^\r\n]*(?:\r\n|[\n\r])|[^\r\n]+$/g) ?? [];
}

/** 输入错误沿用 MCP 错误码，编辑器也可以阻止不安全的表单写回。 */
function fail(message: string, code = 'invalid_args'): never {
    throw Object.assign(new Error(message), { code });
}

/** 限定为普通字符串及 YAML 单引号、JSON 双引号，拒绝标签、锚点和别名。 */
function scalar(value: string): string {
    const text = value.trim();
    if (text.startsWith('"')) return JSON.parse(text);
    if (/^'(?:[^']|'')*'$/.test(text)) return text.slice(1, -1).replace(/''/g, "'");
    if (/^[\[\]{}'&*!|>%@]|:\s/.test(text)) fail('不支持的元数据格式');
    return text;
}

/** 行内数组允许引号包裹的逗号，忽略引号内的井号。 */
function splitField(raw: string): { value: string; comment: string } {
    const tokens = /"(?:\\.|[^"\\])*"|'(?:''|[^'])*'|(?:^|[ \t])#/g;
    for (const match of raw.matchAll(tokens)) {
        if (match[0].endsWith('#')) {
            return {
                value: raw.slice(0, match.index).trim(),
                comment: raw.slice(match.index).trim(),
            };
        }
    }
    return { value: raw.trim(), comment: '' };
}

/** 关键词支持 YAML 分行列表、行内列表或简写的逗号分隔文本。 */
function keywords(value: string, rest: string[]): string[] {
    if (rest.length) {
        if (value) fail('关键词列表格式不完整');
        return rest.map(row => {
            const item = /^\s*-\s+(.+)$/.exec(splitField(row).value);
            if (!item) fail('关键词需要列表项');
            return scalar(item[1]);
        });
    }
    if (value.startsWith('[')) {
        if (!value.endsWith(']')) fail('关键词列表未结束');
        value = value.slice(1, -1);
    }
    const items: string[] = [];
    let start = 0;
    for (const token of (value + ',').matchAll(/"(?:\\.|[^"\\])*"|'(?:''|[^'])*'|,/g)) {
        if (token[0] !== ',') continue;
        const part = value.slice(start, token.index).trim();
        if (part) items.push(scalar(part));
        start = token.index + 1;
    }
    return items;
}

/** 解析常见的多行描述，用于索引摘要。未改动的块仍按原格式保存。 */
function blockText(marker: string, rest: string[]): string {
    if (!/^[|>][-+]?$/.test(marker)) fail('不支持的多行元数据');
    const indent = rest.find(row => row.trim())?.match(/^ +/)?.[0];
    if (!indent || rest.some(row => row.trim() && !row.startsWith(indent)))
        fail('多行元数据缩进不一致');
    const text = rest
        .map(row => row.slice(indent.length).trimEnd())
        .join('\n')
        .trimEnd();
    return marker[0] === '>'
        ? text.replace(/\n+/g, span => (span.length > 1 ? span.slice(1) : ' '))
        : text;
}

/** 只解析文件起始的元数据块。遇到无法确定编辑范围的语法时，保留手动编辑能力。 */
function frontMatter(raw: string): FrontMatter | null {
    const prefix = /^\uFEFF?---[ \t]*\r?\n/.exec(raw)?.[0] ?? '';
    const result: FrontMatter = {
        prefix,
        rows: [],
        closing: '',
        body: raw,
        values: {},
        fields: new Map(),
    };
    if (!prefix) return result;
    const end = /^(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/gm;
    end.lastIndex = prefix.length;
    const closing = end.exec(raw);
    if (!closing) return null;
    result.body = raw.slice(end.lastIndex);
    result.closing = closing[0];
    const rows = lines(raw.slice(prefix.length, closing.index));
    result.rows = rows;
    try {
        for (let i = 0; i < rows.length; i++) {
            if (!rows[i].trim() || rows[i].trimStart().startsWith('#')) continue;
            const pair = /^([^\s:"']+):(?:[ \t]+(.*))?$/.exec(rows[i].trimEnd());
            if (!pair) return null;
            const key = pair[1];
            const { value } = splitField(pair[2] ?? '');
            const block = /^[|>]/.test(value);
            const ids = [i];
            while (i + 1 < rows.length && /^(?:[ \t]|#|-[ \t]|\r?\n)/.test(rows[i + 1])) {
                i++;
                // 块字符串中的缩进井号是正文的一部分，不能当作 YAML 注释丢弃。
                if (
                    block
                        ? !rows[i].startsWith('#')
                        : rows[i].trim() && !rows[i].trimStart().startsWith('#')
                )
                    ids.push(i);
            }
            if (key !== 'name' && key !== 'description' && key !== 'keywords') continue;
            if (result.fields.has(key)) return null;
            result.fields.set(key, ids);
            const rest = ids.slice(1).map(row => rows[row]);
            if (key === 'keywords') result.values.keywords = keywords(value, rest);
            else result.values[key] = rest.length ? blockText(value, rest) : scalar(value);
        }
        return result;
    } catch {
        return null;
    }
}

/** 表单不回填标题推断值。null 表示只宜用 Markdown 源码编辑。 */
export function parseExplicitSkillMetadata(raw: string): SkillMetadata | null {
    return frontMatter(raw)?.values ?? null;
}

/** 预览跳过完整元数据，格式不明时保留原文。 */
export function skillBody(raw: string): string {
    return frontMatter(raw)?.body ?? raw;
}

/** 只改 patch 指定的字段，空值删除该字段。引号转义保证新增文本不会变成 YAML 结构。 */
export function updateSkillMetadata(raw: string, patch: SkillMetadata): string {
    const meta = frontMatter(raw);
    if (!meta) fail('元数据格式不支持表单编辑，请编辑 Markdown 原文');
    const eol = raw.match(/\r?\n/)?.[0] ?? '\n';
    const bom = raw.startsWith('\uFEFF') ? '\uFEFF' : '';
    let changed = false;
    for (const key of ['name', 'description', 'keywords'] as const) {
        const value = patch[key];
        const ids = meta.fields.get(key) ?? [];
        if (
            value === undefined ||
            (!value.length && !ids.length) ||
            JSON.stringify(meta.values[key]) === JSON.stringify(value)
        )
            continue;
        changed = true;
        const text = value.length ? key + ': ' + JSON.stringify(value) : '';
        if (!ids.length) meta.rows.push(text + eol);
        for (const row of ids) {
            const comment =
                row === ids[0] || key === 'keywords' ? splitField(meta.rows[row]).comment : '';
            const line = row === ids[0] ? text : '';
            meta.rows[row] = line || comment ? [line, comment].filter(Boolean).join(' ') + eol : '';
        }
    }
    if (!changed) return raw;
    const header = meta.rows.join('');
    if (!header.trim()) return bom + meta.body;
    if (meta.prefix) return meta.prefix + header + meta.closing + meta.body;
    return bom + '---' + eol + header + '---' + eol + raw.slice(bom.length);
}

/** 按 Markdown 的顶层块识别标题，避免把围栏、引用或代码里的 # 当作章节。 */
function* headings(body: string) {
    const normalized = body.replace(/\r\n?/g, '\n').replace(/^\uFEFF/, '');
    let cursor = 0;
    let line = 0;
    for (const token of marked.lexer(normalized)) {
        // 链接引用定义可能不生成 token，按原始块校准行号。
        const start = normalized.indexOf(token.raw, cursor);
        if (start < 0) continue;
        line += normalized.slice(cursor, start).split('\n').length - 1;
        if (token.type === 'heading') yield { title: token.text.trim(), depth: token.depth, line };
        cursor = start + token.raw.length;
        line += token.raw.split('\n').length - 1;
    }
}

/** 名称和正文首个标题可分别命中。两者相同时只保留一份，旧文档以标题代替名称。 */
export function parseSkillMetadata(content: string): SkillMetadata & { title?: string } {
    const meta = frontMatter(content);
    if (!meta) return {};
    const first = headings(meta.body).next().value;
    const title = first ? first.title : undefined;
    if (!meta.values.name?.trim()) {
        if (title) meta.values.name = title;
        else delete meta.values.name;
    } else if (title && title !== meta.values.name) return { ...meta.values, title };
    return meta.values;
}

/** 分页以选中章节为范围，offset 为零基行号。 */
export interface SkillSliceOptions {
    section?: string;
    offset?: number;
    limit?: number;
}

/** partial 标识返回的正文不完整，避免调用方误将其作为全文覆盖。 */
export interface SkillSlice {
    content: string;
    partial: boolean;
    offset: number;
    total_lines: number;
    has_more: boolean;
    section?: string;
}

/** 章节包含自身标题和子章节，在下一个同级或更高层级的标题处结束。 */
export function readSkillSlice(
    content: string,
    options: SkillSliceOptions = {},
    aliases?: Readonly<Record<string, string>>,
): SkillSlice {
    const { section, offset = 0, limit } = options;
    if (!Number.isSafeInteger(offset) || offset < 0) fail('offset 必须为非负整数');
    if (limit !== undefined && (!Number.isInteger(limit) || limit < 1 || limit > 500))
        fail('limit 必须为 1 到 500 之间的整数');
    let rows: string[];
    let title: string | undefined;
    if (section !== undefined) {
        if (typeof section !== 'string' || !section.trim()) fail('section 必须为非空标题');
        const body = skillBody(content);
        const list = [...headings(body)];
        const query = section.trim().toLowerCase();
        let names = list.filter(h => h.title.toLowerCase() === query);
        // 用户自定义标题优先。只允许指南显式声明的别名，避免读取原型上的属性。
        if (!names.length && aliases) {
            const alias = Object.entries(aliases).find(([key]) => key.toLowerCase() === query);
            if (alias) names = list.filter(h => h.title.toLowerCase() === alias[1].toLowerCase());
        }
        if (!list.length)
            fail('文档没有章节标题，请使用 offset 和 limit 按行读取。', 'section_not_found');
        if (!names.length)
            fail(
                '未找到章节。可用标题：' +
                    list
                        .slice(0, 20)
                        .map(h => h.title.slice(0, 80))
                        .join('、'),
                'section_not_found',
            );
        if (names.length > 1) {
            const prefix = lines(content.slice(0, content.length - body.length)).length;
            const offsets = names.slice(0, 10).map(h => prefix + h.line);
            fail(
                '同名章节有多处，请省略 section，使用全文 offset（' +
                    offsets.join('、') +
                    '）和 limit 按行读取。',
                'section_ambiguous',
            );
        }
        const heading = names[0];
        title = heading.title;
        const end = list.find(h => h.line > heading.line && h.depth <= heading.depth);
        rows = lines(body).slice(heading.line, end?.line);
    } else rows = lines(content);
    const size = limit ?? (options.offset === undefined ? rows.length : 100);
    const more = offset + size < rows.length;
    return {
        content: rows.slice(offset, offset + size).join(''),
        partial: section !== undefined || offset > 0 || more,
        offset,
        total_lines: rows.length,
        has_more: more,
        ...(title ? { section: title } : {}),
    };
}
