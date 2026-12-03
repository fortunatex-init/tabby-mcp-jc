import { OWNERSHIP_MARKER, isOurPath, sameUrl } from './config-io';
import { type CodexSection, readCodexSections } from './codex-toml';
import { t } from '../i18n/t';

export const CODEX_SERVER_KEY = 'tabby-mcp-jc';

export interface CodexInspect {
    installed: boolean;
    /** 已存在的主段需要确认后才能覆盖，与归属识别结果无关。 */
    entryExists: boolean;
    orphans: boolean;
    stale: boolean;
    conflict: boolean;
    parseError?: string;
    recordedEndpoint?: string;
}

export interface CodexRewrite {
    ok: boolean;
    text: string;
    message: string;
    removed?: boolean;
}

export function splitToml(raw: string): { lines: string[]; eol: string } {
    return {
        lines: raw.length ? raw.split(/\r?\n/) : [],
        eol: raw.includes('\r\n') ? '\r\n' : '\n',
    };
}

function removeRanges(lines: string[], ranges: CodexSection[]): string[] {
    const kill = new Set<number>();
    for (const r of ranges) {
        for (let i = r.start; i < r.end; i++) {
            kill.add(i);
        }
    }
    return lines.filter((_, i) => !kill.has(i));
}

function quote(v: string): string {
    return `"${v.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

function unquote(s: string): string {
    return s.slice(1, -1).replace(/\\(.)/g, (_, c: string) => {
        if (c === 'n') {
            return '\n';
        }
        if (c === 't') {
            return '\t';
        }
        return c;
    });
}

function extractUrl(body: string): string | undefined {
    const m = /(?:^|\n)[ \t]*url[ \t]*=[ \t]*("(?:[^"\\]|\\.)*")/m.exec(body);
    if (!m) {
        return undefined;
    }
    return unquote(m[1]);
}

function extractShimPath(body: string): string | undefined {
    const strings = body.match(/"(?:[^"\\]|\\.)*"/g) ?? [];
    for (const s of strings) {
        const v = unquote(s);
        if (isOurPath(v) && /shim\.js|http-server\.js/.test(v)) {
            return v;
        }
    }
    return undefined;
}

/** 归属标记只检查段内容，服务名称本身不能作为本插件写入的证明。 */
export function isCodexSectionOurs(body: string): boolean {
    const content = body.split('\n').slice(1).join('\n');
    if (content.includes(OWNERSHIP_MARKER) || content.includes('tabby-claude-mcp')) {
        return true;
    }
    if (extractShimPath(body)) {
        return true;
    }
    const url = extractUrl(body);
    return typeof url === 'string' && /127\.0\.0\.1:\d+\/mcp/.test(url);
}

function renderCodexSection(url: string, token: string): string[] {
    return [
        `[mcp_servers.${CODEX_SERVER_KEY}]`,
        `# ${OWNERSHIP_MARKER}`,
        `url = ${quote(url)}`,
        `http_headers = { Authorization = ${quote('Bearer ' + token)} }`,
    ];
}

export function inspectCodexConfig(raw: string, currentUrl: string): CodexInspect {
    const s: CodexInspect = {
        installed: false,
        entryExists: false,
        orphans: false,
        stale: false,
        conflict: false,
    };
    const { lines } = splitToml(raw);
    const sections = readCodexSections(lines);
    const main = sections.filter(s => s.kind === 'main');
    if (main.length > 1) {
        s.parseError = t('install.codexDuplicate', { name: CODEX_SERVER_KEY });
        return s;
    }
    const section = main[0];
    s.entryExists = !!section;
    if (!section) {
        if (sections.length) {
            s.orphans = true;
            s.parseError = t('install.codexOrphanSubtables', {
                name: CODEX_SERVER_KEY,
            });
        }
        return s;
    }
    const body = lines.slice(section.start, section.end).join('\n');
    if (!isCodexSectionOurs(body)) {
        s.conflict = true;
        return s;
    }
    s.installed = true;
    s.recordedEndpoint = extractUrl(body) ?? extractShimPath(body);
    s.stale = !sameUrl(s.recordedEndpoint, currentUrl);
    return s;
}

/** 生成固定名称的服务配置；已有主段必须得到覆盖确认。 */
export function renderCodexInstall(
    raw: string,
    url: string,
    token: string,
    overwrite = false,
): CodexRewrite {
    if (!token) {
        return { ok: false, text: raw, message: t('install.noToken') };
    }
    const { lines, eol } = splitToml(raw);
    const sections = readCodexSections(lines);
    const main = sections.filter(s => s.kind === 'main');
    if (main.length > 1) {
        return {
            ok: false,
            text: raw,
            message: t('install.codexDuplicate', { name: CODEX_SERVER_KEY }),
        };
    }
    const section = main[0];
    if (section && !overwrite) {
        return {
            ok: false,
            text: raw,
            message: t('install.overwriteRequired', { name: CODEX_SERVER_KEY }),
        };
    }
    const rendered = renderCodexSection(url, token);
    const retained = removeRanges(
        lines,
        sections.filter(s => s.kind === 'headers'),
    );
    const target = readCodexSections(retained).find(s => s.kind === 'main');
    let next: string[];
    if (target) {
        next = [...retained.slice(0, target.start), ...rendered, ...retained.slice(target.end)];
    } else {
        next = [...retained];
        while (next.length && !next[next.length - 1].trim()) {
            next.pop();
        }
        if (next.length) {
            next.push('');
        }
        next.push(...rendered);
    }
    while (next.length && !next[next.length - 1].trim()) {
        next.pop();
    }
    next.push('');
    const text = next.join(eol);
    const check = inspectCodexConfig(text, url);
    if (!check.installed || check.stale) {
        return { ok: false, text: raw, message: t('install.unrecognized') };
    }
    return { ok: true, text, message: '' };
}

export function renderCodexUninstall(raw: string): CodexRewrite {
    const { lines, eol } = splitToml(raw);
    const sections = readCodexSections(lines);
    const section = sections.find(s => s.kind === 'main');
    if (sections.filter(s => s.kind === 'main').length > 1) {
        return {
            ok: false,
            text: raw,
            message: t('install.codexDuplicate', { name: CODEX_SERVER_KEY }),
        };
    }
    if (section && !isCodexSectionOurs(lines.slice(section.start, section.end).join('\n'))) {
        return {
            ok: false,
            text: raw,
            message: t('install.codexNotOurs', { name: CODEX_SERVER_KEY }),
        };
    }
    if (!sections.length) {
        return {
            ok: true,
            text: raw,
            message: t('install.notPresent'),
            removed: false,
        };
    }
    const next = removeRanges(lines, sections);
    while (next.length && !next[next.length - 1].trim()) {
        next.pop();
    }
    const text = next.length ? next.join(eol) + eol : '';
    const after = splitToml(text).lines;
    if (readCodexSections(after).length) {
        return { ok: false, text: raw, message: t('install.stillThere') };
    }
    return {
        ok: true,
        text,
        message: '',
        removed: true,
    };
}
