import * as fs from 'fs';

import { BACKUP_SUFFIX, normalizeUrl, OWNERSHIP_MARKERS, sameUrl, writeAtomic } from './config-io';
import { type CodexSection, readCodexSections } from './codex-toml';
import { t } from '../i18n/t';

export type CodexBearerStatus =
    | 'updated'
    | 'skipped_no_entry'
    | 'skipped_no_bearer'
    | 'skipped_not_ours'
    | 'skipped_foreign_token'
    | 'error_ambiguous';

export interface CodexBearerUpdate {
    text: string;
    ok: boolean;
    status: CodexBearerStatus;
    replacements: number;
    message: string;
    currentBearer?: string;
}

export interface CodexBearerUpdateOpts {
    newToken: string;
    oldToken?: string;
    expectedUrl?: string;
}

export const CODEX_BACKUP_SUFFIX = BACKUP_SUFFIX;

const URL_LINE = /^[ \t]*url[ \t]*=[ \t]*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')[ \t]*(?:#.*)?$/i;

export function sectionPointsAtUs(sectionLines: string[], expectedUrl: string): boolean {
    for (const line of sectionLines) {
        const m = URL_LINE.exec(line);
        if (!m) continue;
        const raw = m[1];
        const unquoted = raw.slice(1, -1).replace(/\\(.)/g, '$1');
        if (sameUrl(unquoted, expectedUrl)) return true;
        try {
            const a = new URL(unquoted);
            const b = new URL(expectedUrl);
            if (
                a.hostname === b.hostname &&
                a.port === b.port &&
                normalizeUrl(a.pathname) === normalizeUrl(b.pathname)
            ) {
                return true;
            }
        } catch {}
    }
    return false;
}

/** 排除包含服务名称的段标题，避免把同名配置误认为已有归属标记。 */
function sectionHasOwnership(sectionLines: string[]): boolean {
    const body = sectionLines.slice(1).join('\n');
    return OWNERSHIP_MARKERS.some(m => body.includes(m));
}

interface BearerField {
    row: number;
    start: number;
    end: number;
    token: string;
}

/** 找到真实 Authorization 值的字符范围，保留注释及同表内的其他请求头。 */
function bearerFields(lines: string[], section: CodexSection): BearerField[] {
    const fields: BearerField[] = [];
    for (const row of section.assignments) {
        const line = lines[row];
        const prefix =
            section.kind === 'main'
                ? /^\s*(?:http_headers|"http_headers"|'http_headers')\s*(=\s*\{|\.)/.exec(line)
                : null;
        if (section.kind === 'main' && !prefix) continue;
        const pair = /\s*("(?:\\.|[^"\\])*"|'[^']*'|[\w-]+)\s*=\s*("(?:\\.|[^"\\])*"|'[^']*')/y;
        pair.lastIndex = prefix ? prefix[0].length : 0;
        let match: RegExpExecArray | null;
        while ((match = pair.exec(line))) {
            const key = match[1].replace(/^['"]|['"]$/g, '');
            const value = match[2].slice(1, -1);
            const bearer = /^Bearer\s+(\S+)$/i.exec(value);
            if (key.toLowerCase() === 'authorization' && bearer) {
                const end = pair.lastIndex - 1;
                fields.push({ row, start: end - value.length, end, token: bearer[1] });
            }
            const comma = /^\s*,/.exec(line.slice(pair.lastIndex));
            if (!prefix?.[1].startsWith('=') || !comma) break;
            pair.lastIndex += comma[0].length;
        }
    }
    return fields;
}

/** 仅改写唯一、凭证和旧地址均匹配的本机 URL，保留注释、其他字段和请求头。 */
export function moveCodexEndpoint(
    raw: string,
    from: string,
    to: string,
    token: string,
): string | null {
    if (!token) return null;
    const lines = raw.split(/\r?\n/);
    const sections = readCodexSections(lines);
    const main = sections.filter(s => s.kind === 'main');
    if (main.length !== 1) return null;
    const fields = sections.filter(s => s.kind !== 'sub').flatMap(s => bearerFields(lines, s));
    if (fields.length !== 1 || fields[0].token !== token) return null;
    const rows = main[0].assignments.filter(row => URL_LINE.test(lines[row]));
    if (rows.length !== 1) return null;
    const row = rows[0];
    const url = URL_LINE.exec(lines[row])![1].slice(1, -1);
    if (!sameUrl(url, from) || !url.includes(from)) return null;
    lines[row] = lines[row].replace(from, to);
    return lines.join(raw.includes('\r\n') ? '\r\n' : '\n');
}

export function updateCodexBearer(
    raw: string,
    newTokenOrOpts: string | CodexBearerUpdateOpts,
    maybeOpts?: Omit<CodexBearerUpdateOpts, 'newToken'>,
): CodexBearerUpdate {
    const opts: CodexBearerUpdateOpts =
        typeof newTokenOrOpts === 'string'
            ? { newToken: newTokenOrOpts, ...maybeOpts }
            : newTokenOrOpts;
    const { newToken, oldToken, expectedUrl } = opts;

    if (!raw) {
        return {
            text: raw,
            ok: false,
            status: 'skipped_no_entry',
            replacements: 0,
            message: t('bearer.empty'),
        };
    }
    const lines = raw.split(/\r?\n/);
    const sections = readCodexSections(lines);
    const main = sections.filter(s => s.kind === 'main');
    const headers = sections.filter(s => s.kind === 'headers');
    if (!main.length) {
        return {
            text: raw,
            ok: false,
            status: 'skipped_no_entry',
            replacements: 0,
            message: t('bearer.noSection'),
        };
    }

    if (main.length > 1 && (expectedUrl || headers.length)) {
        return {
            text: raw,
            ok: false,
            status: 'error_ambiguous',
            replacements: 0,
            message: t('bearer.ambiguous'),
        };
    }

    let replacements = 0;
    const next = [...lines];
    let currentBearer: string | undefined;
    for (const section of main) {
        const fields = [section, ...headers].flatMap(s => bearerFields(lines, s));
        const bearer = fields[0]?.token;
        if (fields.length > 1) {
            return {
                text: raw,
                ok: false,
                status: 'error_ambiguous',
                replacements: 0,
                message: t('bearer.ambiguous'),
            };
        }

        if (expectedUrl) {
            if (
                !sectionPointsAtUs(
                    section.assignments.map(row => lines[row]),
                    expectedUrl,
                )
            ) {
                return {
                    text: raw,
                    ok: false,
                    status: 'skipped_not_ours',
                    replacements: 0,
                    message: t('bearer.wrongUrl'),
                    currentBearer: bearer,
                };
            }
        }

        currentBearer = bearer;
        if (!bearer) {
            return {
                text: raw,
                ok: false,
                status: 'skipped_no_bearer',
                replacements: 0,
                message: t('bearer.noBearer'),
            };
        }

        if (oldToken !== undefined && oldToken !== '') {
            if (bearer !== oldToken) {
                return {
                    text: raw,
                    ok: false,
                    status: 'skipped_foreign_token',
                    replacements: 0,
                    message: t('bearer.foreign'),
                    currentBearer: bearer,
                };
            }
        } else if (expectedUrl && !sectionHasOwnership(lines.slice(section.start, section.end))) {
            return {
                text: raw,
                ok: false,
                status: 'skipped_foreign_token',
                replacements: 0,
                message: t('bearer.foreign'),
                currentBearer: bearer,
            };
        }

        const field = fields[0];
        if (field.token !== newToken) {
            const line = next[field.row];
            next[field.row] =
                line.slice(0, field.start) + 'Bearer ' + newToken + line.slice(field.end);
            replacements++;
        }
    }

    if (replacements === 0) {
        return {
            text: raw,
            ok: false,
            status: 'skipped_no_bearer',
            replacements: 0,
            message: t('bearer.replaceFailed'),
            currentBearer,
        };
    }

    const nl = raw.includes('\r\n') ? '\r\n' : '\n';
    return {
        text: next.join(nl),
        ok: true,
        status: 'updated',
        replacements,
        message: t('bearer.updatedN', { n: replacements }),
        currentBearer,
    };
}

export interface ApplyCodexBearerResult {
    ok: boolean;
    status: CodexBearerStatus | 'skipped_no_file';
    message: string;
    wrote: boolean;
}

export function applyCodexBearerReset(
    configPath: string,
    opts: CodexBearerUpdateOpts,
): ApplyCodexBearerResult {
    if (!fs.existsSync(configPath)) {
        return {
            ok: false,
            status: 'skipped_no_file',
            message: t('bearer.codexMissing'),
            wrote: false,
        };
    }
    let raw: string;
    try {
        raw = fs.readFileSync(configPath, 'utf8');
    } catch (e: any) {
        return {
            ok: false,
            status: 'skipped_no_entry',
            message: t('bearer.codexReadFailed', { err: e?.message || e }),
            wrote: false,
        };
    }
    const upd = updateCodexBearer(raw, opts);
    if (!upd.ok) {
        return {
            ok: false,
            status: upd.status,
            message: upd.message,
            wrote: false,
        };
    }
    try {
        fs.copyFileSync(configPath, configPath + CODEX_BACKUP_SUFFIX);
    } catch {}
    try {
        writeAtomic(configPath, upd.text);
    } catch (e: any) {
        return {
            ok: false,
            status: 'skipped_no_entry',
            message: t('bearer.codexWriteFailed', { err: e?.message || e }),
            wrote: false,
        };
    }
    return {
        ok: true,
        status: 'updated',
        message: upd.message,
        wrote: true,
    };
}
