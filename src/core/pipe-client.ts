import * as fs from 'fs';
import * as net from 'net';

import { getSocketPath, getTokenPath, listSocketPaths } from './paths';
import { TOOL_DEFINITIONS } from './tool-definitions';
import { onLines } from './stream-lines';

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

const conns = new Map<number, Promise<Conn | null>>();

export function connect(pid: number): Promise<Conn | null> {
    const existing = conns.get(pid);
    if (existing) {
        return existing;
    }

    let token = '';
    try {
        token = fs.readFileSync(getTokenPath(), 'utf8').trim();
    } catch {}
    if (!token) {
        logPipe(`读不到 token 文件 ${getTokenPath()}`);
        return Promise.resolve(null);
    }

    const socketPath = getSocketPath(pid);
    const p = new Promise<Conn | null>(resolve => {
        const s = net.createConnection(socketPath);
        const conn: Conn = { sock: s, seq: 0, pending: new Map() };
        let gotData = false;
        let settled = false;

        s.on('connect', () => {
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
            if (conns.get(pid) === p) {
                conns.delete(pid);
            }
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
    conns.set(pid, p);
    return p;
}

export function callTool(
    conn: Conn,
    name: string,
    args: any,
    timeoutMs?: number,
    caller?: string,
    signal?: AbortSignal,
): Promise<any> {
    const params: any = { name, arguments: args };
    if (caller) {
        params.caller = caller;
    }
    return callRequest(conn, 'tools/call', params, timeoutMs, signal);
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

export async function listTabsMerged(caller?: string): Promise<any> {
    const perWindow = (
        await Promise.all(
            listSocketPaths().map(async ({ pid }) => {
                const conn = await connect(pid);
                if (!conn) {
                    return null;
                }
                try {
                    const r = await callTool(conn, 'list_tabs', {}, LIST_TABS_TIMEOUT_MS, caller);
                    if (r?.isError) {
                        logPipe(
                            `窗口 ${pid} 的 list_tabs 返回错误: ${r?.content?.[0]?.text ?? ''}`,
                        );
                        return { pid, tabs: null };
                    }
                    const tabs: any[] =
                        r?.structuredContent?.tabs ??
                        JSON.parse(r?.content?.[0]?.text ?? '{}').tabs ??
                        [];
                    return {
                        pid,
                        tabs: tabs.map(t => ({ ...t, id: `${pid}:${t.id}`, window: pid })),
                    };
                } catch (e: any) {
                    logPipe(`窗口 ${pid} 的 list_tabs 失败: ${e.message}`);
                    return { pid, tabs: null };
                }
            }),
        )
    ).filter((w): w is { pid: number; tabs: any[] | null } => w !== null);

    const answered = perWindow.filter(w => w.tabs !== null);
    const unavailable = perWindow.filter(w => w.tabs === null).map(w => w.pid);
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
    return toolResultBody({
        tabs: answered.flatMap(w => w.tabs as any[]),
        unavailable_windows: unavailable.length ? unavailable : undefined,
        unavailable_hint: unavailable.length
            ? '这些 Tabby 窗口没有响应(可能卡住或正在关闭),它们的标签页不在上面的列表里'
            : undefined,
    });
}

export async function routeByTab(
    name: string,
    args: any,
    caller?: string,
    signal?: AbortSignal,
): Promise<any> {
    if (typeof args?.tab_id !== 'string' || !args.tab_id) {
        return toolErrorBody('invalid_args', '缺少 tab_id');
    }
    const m = TAB_ID_RE.exec(args.tab_id);
    if (!m) {
        return toolErrorBody('unknown_tab', `找不到标签页 ${args.tab_id},请重新调用 list_tabs`);
    }
    const conn = await connect(Number(m[1]));
    if (!conn) {
        return toolErrorBody(
            'window_closed',
            `标签页 ${args.tab_id} 所在的 Tabby 窗口已经关闭或不可用,请重新调用 list_tabs`,
        );
    }
    try {
        return await callTool(conn, name, { ...args, tab_id: m[2] }, undefined, caller, signal);
    } catch (e: any) {
        return toolErrorBody(e instanceof PipeError ? e.code : 'internal', e?.message ?? String(e));
    }
}

/** 技能库属于所有窗口共享的数据目录，不要求终端标签 ID。 */
export function isSharedTool(name: string): boolean {
    return name === 'list_skills' || name === 'read_skill' || name === 'save_skill';
}

/**
 * 优先在当前 HTTP 所在窗口执行共享工具，再选择其它可用窗口。
 * 只有只读 ping 探测失败或明确尚未发送时可以换窗；确认/写入开始后不得自动重放。
 */
export async function routeSharedTool(
    name: string,
    args: any,
    caller?: string,
    signal?: AbortSignal,
): Promise<any> {
    if (signal?.aborted) return toolErrorBody('client_cancelled', '调用方已经断开');
    const windows = listSocketPaths().sort((a, b) =>
        a.pid === process.pid ? -1 : b.pid === process.pid ? 1 : 0,
    );
    if (!windows.length) return toolErrorBody('tabby_not_running', NOT_RUNNING);
    for (const { pid } of windows) {
        if (signal?.aborted) return toolErrorBody('client_cancelled', '调用方已经断开');
        let conn: Conn | null;
        try {
            conn = await connect(pid);
            if (!conn) continue;
            // 探测不是业务调用，可有短超时；真正的技能确认没有此时间限制。
            await callRequest(conn, 'ping', {}, LIST_TABS_TIMEOUT_MS, signal);
        } catch (e: any) {
            if (signal?.aborted || e?.code === 'client_cancelled') {
                return toolErrorBody('client_cancelled', '调用方已经断开');
            }
            continue;
        }
        try {
            return await callTool(conn, name, args, undefined, caller, signal);
        } catch (e: any) {
            if (signal?.aborted || e?.code === 'client_cancelled') {
                return toolErrorBody('client_cancelled', '调用方已经断开');
            }
            if (e instanceof PipeError && e.requestSent === false) continue;
            return toolErrorBody(
                e instanceof PipeError ? e.code : 'internal',
                e?.message || String(e),
            );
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
): Promise<any> {
    if (signal?.aborted) {
        return toolErrorBody('client_cancelled', '调用方已经断开');
    }
    if (!TOOL_DEFINITIONS.some(d => d.name === name)) {
        return toolErrorBody('unknown_tool', `unknown tool: ${name}`);
    }
    if (name === 'list_tabs') {
        return listTabsMerged(caller);
    }
    if (isSharedTool(name)) {
        return routeSharedTool(name, args, caller, signal);
    }
    return routeByTab(name, args, caller, signal);
}
