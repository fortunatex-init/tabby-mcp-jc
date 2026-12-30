import * as http from 'http';
import { watchFile, unwatchFile } from 'fs';
import { randomUUID } from 'crypto';

import { isAllowedOrigin, isAuthorized } from './http-auth';
import { syncPauseState, watchPauseState } from './pause-flag';
import { getTokenPath } from './paths';
import { MCP_HTTP_PATH, readBearerToken } from './http-endpoint';
import { httpProbeProof, PROBE_BIND_HOST, PROBE_CHALLENGE, PROBE_PROOF } from './http-probe';
import { handleMcpMessage, McpHandlerContext } from './mcp-handlers';
import { permitsBeforeInitialize } from './mcp-interceptors';

interface HttpSession {
    caller: string;
    protocolVersion: string;
    clientInfo: McpHandlerContext['clientInfo'];
    pending: Map<string | number, AbortController>;
}

function headerSessionId(req: http.IncomingMessage): string | undefined {
    const raw = req.headers['mcp-session-id'];
    return typeof raw === 'string' && raw.trim() ? raw.trim() : undefined;
}

/** 会话只属于签发它的 HTTP 监听器，注销时一并取消其在途工具调用。 */
class HttpSessions {
    private readonly active = new Map<string, HttpSession>();

    get(id: string): HttpSession | undefined {
        return this.active.get(id);
    }

    create(caller: string, clientInfo: HttpSession['clientInfo'], protocolVersion: string): string {
        const id = randomUUID();
        this.active.set(id, { caller, clientInfo, protocolVersion, pending: new Map() });
        return id;
    }

    end(id: string): void {
        const session = this.active.get(id);
        if (!session) return;
        this.active.delete(id);
        for (const controller of session.pending.values()) controller.abort();
    }

    clear(): void {
        for (const id of this.active.keys()) this.end(id);
    }
}

function sendJson(
    res: http.ServerResponse,
    status: number,
    body: any,
    extraHeaders?: Record<string, string>,
): void {
    const text = JSON.stringify(body);
    res.writeHead(status, {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(text),
        ...extraHeaders,
    });
    res.end(text);
}

function sendText(
    res: http.ServerResponse,
    status: number,
    text: string,
    contentType = 'text/plain; charset=utf-8',
): void {
    res.writeHead(status, {
        'Content-Type': contentType,
        'Content-Length': Buffer.byteLength(text),
    });
    res.end(text);
}

function readBody(req: http.IncomingMessage): Promise<string> {
    return new Promise((resolve, reject) => {
        const chunks: Buffer[] = [];
        let size = 0;
        const MAX = 4 * 1024 * 1024;
        req.on('data', (c: Buffer) => {
            size += c.length;
            if (size > MAX) {
                reject(new Error('body too large'));
                req.destroy();
                return;
            }
            chunks.push(c);
        });
        req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
        req.on('error', reject);
    });
}

function normalizePath(urlPath: string): string {
    try {
        const u = new URL(urlPath, 'http://127.0.0.1');
        return u.pathname.replace(/\/+$/, '') || '/';
    } catch {
        return urlPath;
    }
}

export type StreamableHttpLog = (msg: string) => void;

/** MCP HTTP 传输用不同状态码指示首次握手、或对失效会话重新握手。 */
function rejectSession(
    res: http.ServerResponse,
    sid: string | undefined,
    id: unknown = null,
): void {
    sendJson(res, sid ? 404 : 400, {
        jsonrpc: '2.0',
        id,
        error: { code: -32002, message: sid ? 'session not found' : 'Mcp-Session-Id required' },
    });
}

async function handleStreamableHttpRequest(
    req: http.IncomingMessage,
    res: http.ServerResponse,
    token: string,
    signal: AbortSignal,
    sessions: HttpSessions,
    paused: boolean,
    bindHost?: string,
): Promise<void> {
    const origin = req.headers.origin;
    const hostHdr = req.headers.host;
    if (
        !isAllowedOrigin(
            typeof origin === 'string' ? origin : undefined,
            typeof hostHdr === 'string' ? hostHdr : undefined,
        )
    ) {
        sendText(res, 403, 'Forbidden: invalid Origin');
        return;
    }

    const pathname = normalizePath(req.url || '/');

    if (
        pathname === '/.well-known/oauth-protected-resource' ||
        pathname.startsWith('/.well-known/oauth-authorization-server') ||
        pathname === '/.well-known/openid-configuration'
    ) {
        sendText(res, 404, 'Not Found');
        return;
    }

    if (pathname !== MCP_HTTP_PATH) {
        sendText(res, 404, 'Not Found');
        return;
    }

    if (!isAuthorized(req.headers.authorization, token)) {
        // 本机窗口只能取得本次挑战的证明，MCP 请求仍需独立通过 Bearer 鉴权。
        const challenge = req.headers[PROBE_CHALLENGE];
        if (
            req.method === 'HEAD' &&
            req.socket.remoteAddress === '127.0.0.1' &&
            token &&
            typeof challenge === 'string' &&
            /^[0-9a-f]{32}$/.test(challenge)
        ) {
            res.setHeader(PROBE_PROOF, httpProbeProof(token, challenge));
            if (bindHost) res.setHeader(PROBE_BIND_HOST, bindHost);
        }
        res.writeHead(401, {
            'Content-Type': 'text/plain; charset=utf-8',
            'WWW-Authenticate': 'Bearer',
        });
        res.end('Unauthorized');
        return;
    }

    if (paused) {
        sendText(res, 503, 'Service Unavailable: MCP paused by user');
        return;
    }

    if (req.method === 'GET') {
        res.writeHead(405, { Allow: 'POST', 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Method Not Allowed: use POST');
        return;
    }

    let sid = headerSessionId(req);
    if (req.method === 'DELETE') {
        if (!sessions.get(sid)) return rejectSession(res, sid);
        sessions.end(sid);
        sendText(res, 200, 'ok');
        return;
    }

    if (req.method !== 'POST') {
        res.writeHead(405, { Allow: 'POST', 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Method Not Allowed');
        return;
    }

    let raw: string;
    try {
        raw = await readBody(req);
    } catch (e: any) {
        sendJson(res, 400, {
            jsonrpc: '2.0',
            id: null,
            error: { code: -32700, message: e?.message ?? 'bad body' },
        });
        return;
    }

    let msg: any;
    try {
        msg = raw.trim() ? JSON.parse(raw) : null;
    } catch {
        sendJson(res, 400, {
            jsonrpc: '2.0',
            id: null,
            error: { code: -32700, message: 'parse error' },
        });
        return;
    }

    const responses = [];
    const batch = Array.isArray(msg);
    const items = batch ? msg : [msg];
    // 首次握手必须单独完成；后续请求须回传已签发的 ID，包括批量请求。
    if (!items.length) {
        sendJson(res, 400, {
            jsonrpc: '2.0',
            id: null,
            error: { code: -32600, message: 'empty batch' },
        });
        return;
    }
    if (!sid && !(items.length === 1 && permitsBeforeInitialize(items[0]?.method))) {
        return rejectSession(res, sid, batch ? null : (msg?.id ?? null));
    }
    for (const item of items) {
        if (signal.aborted) return;
        // 接收正文或等待上一条批请求期间可能发生轮换，派发前复核认证。
        if (token !== readBearerToken()) {
            res.destroy();
            return;
        }
        const pause = syncPauseState();
        if (signal.aborted) return;
        if (pause.paused) {
            sendText(res, 503, 'Service Unavailable: MCP paused by user');
            return;
        }
        // 读取正文或等待上一条调用期间，会话可能已注销。
        const session = sessions.get(sid);
        if (sid && !session) return rejectSession(res, sid, item?.id ?? null);
        const ctx: McpHandlerContext = session ?? {
            onInitialize: (caller, clientInfo, protocolVersion) => {
                sid = sessions.create(caller, clientInfo, protocolVersion);
            },
        };
        const response = await handleMcpMessage(item, ctx, session?.pending, signal);
        if (response) responses.push(response);
    }
    if (signal.aborted || res.writableEnded) return;
    if (!responses.length) {
        res.writeHead(202).end();
        return;
    }
    const headers = sid && sessions.get(sid) ? { 'Mcp-Session-Id': sid } : {};
    sendJson(res, 200, batch ? responses : responses[0], headers);
}

export function createStreamableHttpServer(log: StreamableHttpLog = () => undefined) {
    const sessions = new HttpSessions();
    let token = readBearerToken();
    const pending = new Map<http.ServerResponse, AbortController>();
    const disconnect = () => {
        sessions.clear();
        for (const [response, controller] of pending) {
            controller.abort();
            response.destroy();
        }
        pending.clear();
    };
    // 共享 Token 在任一窗口轮换时，终止原凭证下的请求，无需重新分配监听端口。
    const refreshToken = () => {
        const current = readBearerToken();
        if (current === token) return;
        token = current;
        disconnect();
    };
    const server = http.createServer((req, res) => {
        // 先撤销旧请求再登记当前请求，让暂停期间的新连接能正常获得 503。
        const { paused } = syncPauseState();
        refreshToken();
        const controller = new AbortController();
        pending.set(res, controller);
        res.once('close', () => {
            if (!res.writableFinished) controller.abort();
            pending.delete(res);
        });
        const address = server.address();
        const bindHost = address && typeof address !== 'string' ? address.address : undefined;
        handleStreamableHttpRequest(
            req,
            res,
            token,
            controller.signal,
            sessions,
            paused,
            bindHost,
        ).catch(e => {
            log(`请求处理失败: ${e?.message ?? e}`);
            if (!res.headersSent && !res.destroyed) {
                sendText(res, 500, 'Internal Server Error');
            }
        });
    });
    server.once('listening', () => {
        const unwatchPause = watchPauseState((_state, revoked) => {
            if (revoked) disconnect();
        });
        const tokenPath = getTokenPath();
        watchFile(tokenPath, { interval: 250, persistent: false }, refreshToken);
        server.once('close', () => {
            unwatchPause();
            unwatchFile(tokenPath, refreshToken);
        });
    });
    server.once('close', () => sessions.clear());
    return Object.assign(server, { clearSessions: () => sessions.clear() });
}

/** 优先绑定端口；并发启动时允许调用方识别并复用已经开始监听的同配置服务。 */
export async function tryListen(
    server: http.Server,
    port: number,
    host: string,
    maxAttempts: number,
    log: StreamableHttpLog = () => undefined,
    canReuse?: (port: number) => Promise<boolean>,
    previousPort?: number,
): Promise<number> {
    const candidates = Array.from(
        { length: Math.max(1, Math.min(maxAttempts, 65536 - port)) },
        (_, offset) => port + offset,
    );
    // 仅在原候选范围内优先恢复已公布的端口；若它被占用，仍会尝试其余地址。
    const previousIndex = candidates.indexOf(previousPort);
    if (previousIndex > 0) candidates.unshift(...candidates.splice(previousIndex, 1));
    for (const [index, candidate] of candidates.entries()) {
        try {
            await new Promise<void>((resolve, reject) => {
                const onError = (err: Error) => {
                    server.off('listening', onListening);
                    reject(err);
                };
                const onListening = () => {
                    server.off('error', onError);
                    resolve();
                };
                server.once('error', onError);
                server.once('listening', onListening);
                server.listen(candidate, host);
            });
            return candidate;
        } catch (e: any) {
            // Windows 的保留端口或独占绑定也可能返回 EACCES，其它地址仍可正常监听。
            const unavailable =
                e?.code === 'EADDRINUSE' || (process.platform === 'win32' && e?.code === 'EACCES');
            if (!unavailable) throw e;
            if (canReuse && (await canReuse(candidate))) return candidate;
            const next = candidates[index + 1];
            if (next === undefined) throw e;
            log(`端口 ${candidate} 占用,尝试 ${next}`);
        }
    }
}
