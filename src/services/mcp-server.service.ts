import * as fs from 'fs';
import * as net from 'net';
import { randomBytes } from 'crypto';
import { Injectable } from '@angular/core';
import { Observable, Subject } from 'rxjs';

import { handleMcpMessage, type McpHandlerContext } from '../core/mcp-handlers';
import { toolResultBody, toolErrorBody } from '../core/pipe-client';
import { ToolError, ToolsService } from './tools.service';
import { McpControlService } from './mcp-control.service';
import { getSocketPath, getStateDir, getTokenPath } from '../core/paths';
import { HttpProcessService } from './http-process.service';
import { t } from '../i18n/t';
import { onLines } from '../core/stream-lines';
import { syncPauseState, watchPauseState } from '../core/pause-flag';

const CLOSE_TIMEOUT_MS = 2000;

/** 连接独占握手与请求编号，取消不会影响其他调用方。 */
type PipeCalls = Map<string | number, AbortController>;

export type ServerStatus = 'stopped' | 'starting' | 'running' | 'error';

function writeJson(sock: net.Socket, obj: any): void {
    try {
        sock.write(JSON.stringify(obj) + '\n');
    } catch {}
}

@Injectable({ providedIn: 'root' })
export class McpServerService {
    status: ServerStatus = 'stopped';
    statusMessage = '';
    readonly socketPath = getSocketPath();

    readonly windowId = process.pid;

    private server: net.Server | null = null;
    /** 同一窗口顺序完成管道绑定和关闭，后到的停止可撤销尚未完成的启动。 */
    private transition = Promise.resolve();
    private lifecycle = 0;
    private token = '';
    /** 共享 Token 文件变更时撤销本窗口的旧连接，包括尚在确认中的调用。 */
    private readonly onTokenChanged = () => this.syncTokenFromDisk();
    private unwatchPause?: () => void;
    private sockets = new Map<net.Socket, PipeCalls>();
    private changed = new Subject<void>();

    readonly changed$: Observable<void> = this.changed.asObservable();

    constructor(
        private tools: ToolsService,
        private httpProcess: HttpProcessService,
        private control: McpControlService,
    ) {
        this.control.initOnStartup();
    }

    start(): Promise<void> {
        const lifecycle = this.lifecycle;
        return this.enqueue(() => this.startPipe(lifecycle));
    }

    private async startPipe(lifecycle: number): Promise<void> {
        if (lifecycle !== this.lifecycle) return;
        if (this.server) {
            return;
        }

        try {
            this.issueToken();
        } catch (e: any) {
            this.setStatus('error', t('settings.tokenFileWriteFailed', { err: e.message }));
            return;
        }

        if (process.platform !== 'win32' && fs.existsSync(this.socketPath)) {
            try {
                fs.unlinkSync(this.socketPath);
            } catch {}
        }

        const srv = net.createServer(sock => {
            if (lifecycle === this.lifecycle) this.onConnection(sock);
            else sock.destroy();
        });
        srv.on('error', (e: any) => {
            if (lifecycle !== this.lifecycle) return;
            this.setStatus('error', e.message);
            if (this.server === srv && !srv.listening) this.server = null;
        });

        await new Promise<void>(resolve => {
            srv.once('listening', () => {
                this.server = srv;
                if (lifecycle !== this.lifecycle) {
                    resolve(); // 排队的 stop 将关闭刚刚完成绑定的监听。
                    return;
                }
                fs.watchFile(
                    getTokenPath(),
                    { interval: 250, persistent: false },
                    this.onTokenChanged,
                );
                this.unwatchPause = watchPauseState((_state, revoked) => {
                    if (revoked) this.disconnectSockets();
                });
                this.setStatus('running', '');
                void this.httpProcess.ensureRunning().then(() => this.changed.next());
                resolve();
            });
            srv.once('error', () => resolve());
            // 从请求绑定到 listening 回调之间，面板也应呈现启动动效。
            this.setStatus('starting', '');
            try {
                srv.listen(this.socketPath);
            } catch (error) {
                this.setStatus('error', error instanceof Error ? error.message : String(error));
                throw error;
            }
        });
    }

    stop(): Promise<void> {
        this.lifecycle++;
        return this.enqueue(() => this.stopPipe());
    }

    private stopPipe(): Promise<void> {
        this.unwatchPause?.();
        this.unwatchPause = undefined;
        fs.unwatchFile(getTokenPath(), this.onTokenChanged);
        const owned = this.server;
        this.server = null;

        const closed: Array<Promise<void>> = [];

        if (owned) {
            closed.push(new Promise<void>(resolve => owned.close(() => resolve())));
        }
        for (const sock of this.sockets.keys()) {
            this.abortSocket(sock);
            closed.push(new Promise<void>(resolve => sock.once('close', () => resolve())));
            sock.destroy();
        }
        this.sockets.clear();

        if (owned && process.platform !== 'win32') {
            try {
                fs.unlinkSync(this.socketPath);
            } catch {}
        }

        this.setStatus('stopped', '');
        closed.push(this.httpProcess.stop());
        return Promise.race([
            Promise.all(closed).then(() => undefined),
            new Promise<void>(resolve => {
                setTimeout(resolve, CLOSE_TIMEOUT_MS).unref?.();
            }),
        ]);
    }

    async restart(): Promise<void> {
        const stopping = this.stop();
        const lifecycle = this.lifecycle;
        await stopping;
        if (lifecycle !== this.lifecycle) return;
        if (this.control.paused) this.control.resume();
        await this.start();
        if (lifecycle === this.lifecycle) await this.httpProcess.restartServing();
    }

    /** 保留每个调用的错误，同时允许后续停止或重试继续执行。 */
    private enqueue(operation: () => Promise<void>): Promise<void> {
        const next = this.transition.then(operation);
        this.transition = next.catch(() => {});
        return next;
    }

    private setStatus(s: ServerStatus, msg: string): void {
        this.status = s;
        this.statusMessage = msg;
        this.changed.next();
    }

    private issueToken(): void {
        fs.mkdirSync(getStateDir(), { recursive: true });
        const p = getTokenPath();

        try {
            const existing = fs.readFileSync(p, 'utf8').trim();
            if (existing.length >= 32) {
                this.token = existing;
                return;
            }
        } catch {}

        this.token = randomBytes(32).toString('hex');
        fs.writeFileSync(p, this.token, { encoding: 'utf8', mode: 0o600 });
        if (process.platform !== 'win32') {
            fs.chmodSync(p, 0o600);
        }
    }

    /** 更新认证值并撤销旧会话，不能让已认证的管道绕过 Token 重置。 */
    applyRotatedToken(token: string): void {
        if (this.token === token) {
            return;
        }
        this.token = token;
        this.disconnectSockets();
    }

    /** 暂停和凭据轮换都先取消在途操作，再关闭原连接。 */
    private disconnectSockets(): void {
        for (const sock of this.sockets.keys()) {
            this.abortSocket(sock);
            sock.destroy();
        }
    }

    /** 每次处理消息前同步共享文件；文件不可读时拒绝继续使用旧凭据。 */
    private syncTokenFromDisk(): void {
        let token = '';
        try {
            token = fs.readFileSync(getTokenPath(), 'utf8').trim();
        } catch {
            // 删除或替换 Token 文件期间也必须撤销旧认证。
        }
        this.applyRotatedToken(token);
    }

    getTokenPlain(): string {
        return this.token || '';
    }

    /** 管道认证和后续消息均以共享 Token 为准，轮换后要求重新连接。 */
    private onConnection(sock: net.Socket): void {
        if (syncPauseState().paused) {
            sock.destroy();
            return;
        }
        this.syncTokenFromDisk();
        const calls: PipeCalls = new Map();
        this.sockets.set(sock, calls);
        sock.on('close', () => this.abortSocket(sock));
        sock.on('error', () => {});

        let authed = false;
        const session: McpHandlerContext = { dispatchTool: this.callLocalTool };
        onLines(
            sock,
            line => {
                // 在文件通知到达前收到旧连接的下一帧，也必须撤销其握手状态。
                if (syncPauseState().paused) {
                    sock.destroy();
                    return;
                }
                this.syncTokenFromDisk();
                if (sock.destroyed) {
                    return;
                }
                if (!authed) {
                    let ok: boolean;
                    try {
                        const msg = JSON.parse(line);
                        ok =
                            !!this.token &&
                            typeof msg?.auth === 'string' &&
                            msg.auth === this.token;
                    } catch {
                        ok = false;
                    }
                    if (!ok) {
                        sock.destroy();
                        return;
                    }
                    authed = true;
                    return;
                }
                void this.handle(sock, line, calls, session);
            },
            () => sock.destroy(),
        );
    }

    /** 终点使用本窗口工具，避免把已转发的业务调用再次发回管道。 */
    private readonly callLocalTool: NonNullable<McpHandlerContext['dispatchTool']> = async (
        name,
        args,
        caller,
        signal,
    ) => {
        try {
            return toolResultBody(await this.tools.call(name, args, { caller, signal }));
        } catch (e) {
            if (e instanceof ToolError) return toolErrorBody(e.code, e.message);
            throw e;
        }
    };

    private async handle(
        sock: net.Socket,
        line: string,
        calls: PipeCalls,
        session: McpHandlerContext,
    ): Promise<void> {
        let msg: any;
        try {
            msg = JSON.parse(line);
        } catch {
            return;
        }
        const response = await handleMcpMessage(msg, session, calls);
        if (response && !sock.destroyed) writeJson(sock, response);
    }

    /** 断开或轮换凭据时撤销该连接的在途调用。 */
    private abortSocket(sock: net.Socket): void {
        const calls = this.sockets.get(sock);
        if (!calls) return;
        this.sockets.delete(sock);
        for (const controller of calls.values()) controller.abort();
        calls.clear();
    }
}
