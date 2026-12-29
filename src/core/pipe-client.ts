import * as fs from 'fs';
import * as net from 'net';

import { getSocketPath, getTokenPath, listSocketPaths } from './paths';
import { TOOL_DEFINITIONS, validConnectTarget } from './tool-definitions';
import { onLines } from './stream-lines';
import { PREFERRED_PROTOCOL_VERSION } from './protocol';
import type { ClientInfoLike } from './caller';

export { onLines } from './stream-lines';

export const NOT_RUNNING =
    'Tabby 没在运行,或者 tabby-mcp-jc 插件没启用 —— 请用户先打开 Tabby,打开后直接重试即可';

export class PipeError extends Error {
    constructor(
        public code: string,
        message: string,
        /** false 仅表示本地确认请求尚未写入管道，可安全选择其它窗口。 */
        public requestSent?: boolean,
    ) {
        super(message);
    }
}

export function logPipe(msg: string): void {
    process.stderr.write(`tabby-mcp-jc: ${msg}\n`);
}

export function toolResultBody(result: any): any {
    return {
        content: [{ type: 'text', text: JSON.stringify(result) }],
        structuredContent: result,
    };
}

export function toolErrorBody(code: string, message: string): any {
    return {
        content: [{ type: 'text', text: JSON.stringify({ error: code, message }) }],
        isError: true,
    };
}

interface Conn {
    sock: net.Socket;
    seq: number;
    pending: Map<number, { resolve: (msg: any) => void; reject: (e: Error) => void }>;
}

function connect(pid: number, signal?: AbortSignal): Promise<Conn | null> {
    let token = '';
    try {
        token = fs.readFileSync(getTokenPath(), 'utf8').trim();
    } catch {}
    if (!token) {
        logPipe(`读不到 token 文件 ${getTokenPath()}`);
        return Promise.resolve(null);
    }

    const socketPath = getSocketPath(pid);
    return new Promise<Conn | null>(resolve => {
        const s = net.createConnection(socketPath);
        const abortConnect = () => s.destroy();
        signal?.addEventListener('abort', abortConnect, { once: true });
        if (signal?.aborted) abortConnect();
        const conn: Conn = { sock: s, seq: 0, pending: new Map() };
        let gotData = false;
        let settled = false;

        s.on('connect', () => {
            signal?.removeEventListener('abort', abortConnect);
            s.write(JSON.stringify({ auth: token }) + '\n');
            settled = true;
            resolve(conn);
        });

        s.on('error', (e: any) => {
            if (settled) {
                return;
            }
            logPipe(`连不上 ${socketPath}: ${e.message}`);
            if (process.platform !== 'win32' && e.code === 'ECONNREFUSED') {
                try {
                    fs.unlinkSync(socketPath);
                } catch {}
            }
        });

        s.on('close', () => {
            signal?.removeEventListener('abort', abortConnect);
            if (!settled) {
                settled = true;
                resolve(null);
            }
            const err = gotData
                ? new PipeError(
                      'tabby_disconnected',
                      'Tabby 窗口在处理请求时断开了连接(可能被关掉了),请重新调用 list_tabs',
                  )
                : new PipeError(
                      'tabby_disconnected',
                      '连接被 Tabby 关闭且没有任何响应 —— 可能是窗口刚好被关掉了,请重新调用 list_tabs;' +
                          '如果窗口明明开着却反复出现,可能是 token 校验失败' +
                          '(token 文件被手动改过或重新生成过),请重启 MCP 客户端',
                  );
            for (const r of conn.pending.values()) {
                r.reject(err);
            }
            conn.pending.clear();
        });

        onLines(
            s,
            line => {
                gotData = true;
                let msg: any;
                try {
                    msg = JSON.parse(line);
                } catch {
                    return;
                }
                const r = conn.pending.get(msg?.id);
                if (r) {
                    conn.pending.delete(msg.id);
                    r.resolve(msg);
                }
            },
            () => s.destroy(),
        );
    });
}

/** 每次路由使用专属连接，握手成功后才转交业务，连接不会按客户端名称长期驻留。 */
async function openSession(
    pid: number,
    caller?: string | ClientInfoLike,
    signal?: AbortSignal,
): Promise<Conn | null> {
    const clientInfo = typeof caller === 'string' ? { name: caller } : caller;
    if (typeof clientInfo?.name !== 'string' || !clientInfo.name.trim())
        throw new PipeError('client_not_initialized', '缺少已握手的客户端来源', false);
    const conn = await connect(pid, signal);
    if (signal?.aborted) {
        conn?.sock.destroy();
        throw new PipeError('client_cancelled', '调用方已经断开', false);
    }
    if (!conn) return null;
    try {
        await callRequest(
            conn,
            'initialize',
            {
                protocolVersion: PREFERRED_PROTOCOL_VERSION,
                capabilities: {},
                clientInfo,
            },
            LIST_TABS_TIMEOUT_MS,
            signal,
        );
        conn.sock.write(
            JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n',
        );
        return conn;
    } catch (error) {
        conn.sock.destroy();
        throw error;
    }
}

/** 等已排队的取消通知写完再释放管道。 */
function closeSession(conn?: Conn | null): void {
    if (conn && !conn.sock.destroyed) conn.sock.end(() => conn.sock.destroy());
}

function callTool(
    conn: Conn,
    name: string,
    args: any,
    timeoutMs?: number,
    signal?: AbortSignal,
): Promise<any> {
    return callRequest(conn, 'tools/call', { name, arguments: args }, timeoutMs, signal);
}

/** 复用认证管道发送协议请求；取消通知使用实际管道请求 ID。 */
function callRequest(
    conn: Conn,
    method: string,
    params: any,
    timeoutMs?: number,
    signal?: AbortSignal,
): Promise<any> {
    return new Promise((resolve, reject) => {
        if (signal?.aborted) {
            reject(new PipeError('client_cancelled', '调用方已经断开'));
            return;
        }
        if (conn.sock.destroyed) {
            reject(
                new PipeError(
                    'tabby_disconnected',
                    'Tabby 窗口已经断开,请重新调用 list_tabs',
                    false,
                ),
            );
            return;
        }
        const id = ++conn.seq;
        let settled = false;
        let timer: NodeJS.Timeout | undefined;
        let onAbort: (() => void) | undefined;
        const finish = (fn: () => void) => {
            if (settled) {
                return;
            }
            settled = true;
            if (timer) {
                clearTimeout(timer);
            }
            if (onAbort) {
                signal?.removeEventListener('abort', onAbort);
            }
            conn.pending.delete(id);
            fn();
        };
        onAbort = () => {
            try {
                if (!conn.sock.destroyed) {
                    conn.sock.write(
                        JSON.stringify({
                            jsonrpc: '2.0',
                            method: 'notifications/cancelled',
                            params: { requestId: id, reason: 'client disconnected' },
                        }) + '\n',
                    );
                }
            } catch {}
            finish(() => reject(new PipeError('client_cancelled', '调用方已经断开')));
        };
        if (timeoutMs !== undefined) {
            timer = setTimeout(() => {
                finish(() =>
                    reject(new PipeError('window_timeout', `Tabby 窗口 ${timeoutMs}ms 内没有响应`)),
                );
            }, timeoutMs);
        }
        conn.pending.set(id, {
            resolve: msg => {
                finish(() => {
                    if (msg?.error) {
                        reject(new PipeError('internal', msg.error.message ?? 'unknown error'));
                    } else {
                        resolve(msg?.result);
                    }
                });
            },
            reject: e => finish(() => reject(e)),
        });
        signal?.addEventListener('abort', onAbort, { once: true });
        if (settled) {
            return;
        }
        try {
            conn.sock.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
        } catch (e: any) {
            finish(() =>
                reject(
                    new PipeError('tabby_disconnected', e?.message || '请求未能写入管道', false),
                ),
            );
        }
    });
}

const TAB_ID_RE = /^(\d+):(.+)$/;
const LIST_TABS_TIMEOUT_MS = 5000;

export async function listTabsMerged(
    caller?: string | ClientInfoLike,
    signal?: AbortSignal,
): Promise<any> {
    return listAcrossWindows('list_tabs', caller, signal);
}

/** 同一配置可存在于多个窗口。优先记录已打开它的窗口，后续只向一个窗口发出开启请求。 */
async function listAcrossWindows(
    name: 'list_tabs' | 'list_profiles',
    caller?: string | ClientInfoLike,
    signal?: AbortSignal,
): Promise<any> {
    const key = name === 'list_tabs' ? 'tabs' : 'profiles';
    const perWindow = (
        await Promise.all(
            listSocketPaths().map(async ({ pid }) => {
                let conn: Conn | null;
                try {
                    conn = await openSession(pid, caller, signal);
                    if (!conn) return null;
                    const r = await callTool(conn, name, {}, LIST_TABS_TIMEOUT_MS, signal);
                    if (r?.isError) {
                        if (
                            name === 'list_profiles' &&
                            JSON.parse(r.content[0].text).error === 'profiles_disabled'
                        ) {
                            return { pid, items: null, denied: r };
                        }
                        logPipe(`窗口 ${pid} 的 ${name} 返回错误: ${r?.content?.[0]?.text ?? ''}`);
                        return { pid, items: null };
                    }
                    const body = r?.structuredContent ?? JSON.parse(r?.content?.[0]?.text ?? '{}');
                    return {
                        pid,
                        items: Array.isArray(body[key]) ? body[key] : null,
                        permissions: body.permissions,
                    };
                } catch (e: any) {
                    logPipe(`窗口 ${pid} 的 ${name} 失败: ${e.message}`);
                    return { pid, items: null };
                } finally {
                    closeSession(conn);
                }
            }),
        )
    ).filter(
        (w): w is { pid: number; items: any[] | null; permissions?: any; denied?: any } =>
            w !== null,
    );

    if (signal?.aborted) return toolErrorBody('client_cancelled', '调用方已经断开');
    // 禁止把权限拒绝误报成窗口故障，或借另一窗口返回被拒绝的配置。
    const denied = perWindow.find(w => w.denied);
    if (denied) return denied.denied;
    const answered = perWindow.filter(w => w.items !== null);
    const unavailable = perWindow.filter(w => w.items === null).map(w => w.pid);
    if (!perWindow.length) {
        return toolErrorBody('tabby_not_running', NOT_RUNNING);
    }
    if (!answered.length) {
        return toolErrorBody(
            'windows_unavailable',
            `找到 ${unavailable.length} 个 Tabby 窗口(${unavailable.join(', ')}),但都没有响应 ——` +
                ' 可能是 Tabby 卡住了或正在关闭,请用户检查 Tabby,必要时重启它;' +
                '如果窗口明明运行正常,可能是 token 校验失败(token 文件被手动改过或重新生成过),请重启 MCP 客户端',
        );
    }
    const items = answered.flatMap(({ pid, items }) =>
        items.map(item => ({
            ...item,
            id: key === 'tabs' ? `${pid}:${item.id}` : item.id,
            window: pid,
        })),
    );
    const profiles = new Map<string, any>();
    if (key === 'profiles') {
        for (const profile of items) {
            const previous = profiles.get(profile.id);
            // 同配置在多个窗口打开时，优先使用在线会话，避免误重连另一窗口。
            if (
                !previous ||
                (!previous.opened && profile.opened) ||
                (!previous.connected && profile.connected)
            )
                profiles.set(profile.id, profile);
        }
    }
    // 所有窗口共享设置。旧窗口可能没有权限字段，优先使用已返回快照的窗口。
    const permissions = key === 'tabs' ? answered.find(w => w.permissions)?.permissions : undefined;
    return toolResultBody({
        ...(permissions && { permissions }),
        [key]: key === 'tabs' ? items : [...profiles.values()],
        unavailable_windows: unavailable.length ? unavailable : undefined,
        unavailable_hint: unavailable.length
            ? '这些 Tabby 窗口没有响应，列表可能不完整'
            : undefined,
    });
}

export async function routeByTab(
    name: string,
    args: any,
    caller?: string | ClientInfoLike,
    signal?: AbortSignal,
): Promise<any> {
    if (typeof args?.tab_id !== 'string' || !args.tab_id) {
        return toolErrorBody('invalid_args', '缺少 tab_id');
    }
    const m = TAB_ID_RE.exec(args.tab_id);
    if (!m) {
        return toolErrorBody('unknown_tab', `找不到标签页 ${args.tab_id},请重新调用 list_tabs`);
    }
    let conn: Conn | null;
    try {
        conn = await openSession(Number(m[1]), caller, signal);
        if (!conn) {
            return toolErrorBody(
                'window_closed',
                `标签页 ${args.tab_id} 所在的 Tabby 窗口已经关闭或不可用,请重新调用 list_tabs`,
            );
        }
        const result = await callTool(conn, name, { ...args, tab_id: m[2] }, undefined, signal);
        return withWindowId(name, result, Number(m[1]));
    } catch (e: any) {
        return toolErrorBody(e instanceof PipeError ? e.code : 'internal', e?.message ?? String(e));
    } finally {
        closeSession(conn);
    }
}

/** 新连接和原标签重连对外统一返回带窗口前缀的可路由 ID。 */
function withWindowId(name: string, result: any, pid: number) {
    if (name !== 'connect_tab' || result.isError) return result;
    const tab = result.structuredContent ?? JSON.parse(result.content[0].text);
    return toolResultBody({ ...tab, tab_id: pid + ':' + tab.tab_id, window: pid });
}

/** 技能库属于所有窗口共享的数据目录，不要求终端标签 ID。 */
export function isSharedTool(name: string): boolean {
    return name === 'list_skills' || name === 'read_skill' || name === 'save_skill';
}

/**
 * 优先在当前 HTTP 所在窗口执行共享工具，再选择其它可用窗口。
 * 握手失败或明确尚未发送时可以换窗；确认/写入开始后不得自动重放。
 */
export async function routeSharedTool(
    name: string,
    args: any,
    caller?: string | ClientInfoLike,
    signal?: AbortSignal,
    targetPid?: number,
): Promise<any> {
    if (signal?.aborted) return toolErrorBody('client_cancelled', '调用方已经断开');
    const windows = listSocketPaths().sort((a, b) =>
        a.pid === process.pid ? -1 : b.pid === process.pid ? 1 : 0,
    );
    if (!windows.length) return toolErrorBody('tabby_not_running', NOT_RUNNING);
    for (const { pid } of windows) {
        if (targetPid !== undefined && pid !== targetPid) continue;
        if (signal?.aborted) return toolErrorBody('client_cancelled', '调用方已经断开');
        let conn: Conn | null;
        try {
            conn = await openSession(pid, caller, signal);
            if (!conn) continue;
            const result = await callTool(conn, name, args, undefined, signal);
            return withWindowId(name, result, pid);
        } catch (e: any) {
            if (signal?.aborted || e?.code === 'client_cancelled') {
                return toolErrorBody('client_cancelled', '调用方已经断开');
            }
            if (!conn || (e instanceof PipeError && e.requestSent === false)) continue;
            return toolErrorBody(
                e instanceof PipeError ? e.code : 'internal',
                e?.message || String(e),
            );
        } finally {
            closeSession(conn);
        }
    }
    return toolErrorBody(
        'windows_unavailable',
        '找到 Tabby 窗口，但都无法响应，请检查 Tabby 后再试',
    );
}

export async function dispatchToolCall(
    name: string,
    args: any,
    caller?: string,
    signal?: AbortSignal,
    clientInfo?: ClientInfoLike,
): Promise<any> {
    if (signal?.aborted) {
        return toolErrorBody('client_cancelled', '调用方已经断开');
    }
    if (!TOOL_DEFINITIONS.some(d => d.name === name)) {
        return toolErrorBody('unknown_tool', `unknown tool: ${name}`);
    }
    const source = clientInfo ?? caller;
    if (name === 'list_tabs') {
        return listTabsMerged(source, signal);
    }
    if (name === 'list_profiles') return listAcrossWindows(name, source, signal);
    if (name === 'connect_tab') {
        if (!validConnectTarget(args))
            return toolErrorBody('invalid_args', 'profile_id 和 tab_id 必须且只能传一个非空字符串');
        if (args.tab_id !== undefined) return routeByTab(name, args, source, signal);
        let targetPid: number | undefined;
        // 查找已打开的实例只需要标签列表，连接权限不隐含读取全部配置的权限。
        if (listSocketPaths().length > 1 && args.reuse_existing !== false) {
            const listed = await listTabsMerged(source, signal);
            if (listed.isError) return listed;
            const matches = listed.structuredContent.tabs.filter(
                t => t.profile_id === args.profile_id,
            );
            targetPid = (matches.find(t => t.connected) ?? matches[0])?.window;
        }
        return routeSharedTool(name, args, source, signal, targetPid);
    }
    if (isSharedTool(name)) {
        return routeSharedTool(name, args, source, signal);
    }
    return routeByTab(name, args, source, signal);
}
