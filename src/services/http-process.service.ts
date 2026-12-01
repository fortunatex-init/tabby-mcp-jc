import * as fs from 'fs';
import * as http from 'http';
import * as path from 'path';
import { Injectable } from '@angular/core';
import { ConfigService } from 'tabby-core';
import { Observable, Subject } from 'rxjs';
import { ToastService } from './toast.service';

import { getStateDir } from '../core/paths';
import {
    getHttpPidPath,
    getLocalMcpUrl,
    preferredHttpPort,
    readHttpPort,
    resolveHttpBindHost,
    writeHttpPort,
} from '../core/http-endpoint';
import { probeMcpHttpPort } from '../core/http-probe';
import { t } from '../i18n/t';
import { clearHttpSessions, createStreamableHttpServer, tryListen } from '../core/streamable-http';

export type HttpProcessStatus = 'stopped' | 'running' | 'starting' | 'error';

export function getHttpServerScriptPath(): string {
    return path.join(__dirname, 'http-server.js');
}

function isPidAlive(pid: number): boolean {
    if (!Number.isInteger(pid) || pid <= 0) {
        return false;
    }
    try {
        process.kill(pid, 0);
        return true;
    } catch {
        return false;
    }
}

function readPidFile(): number | null {
    try {
        const raw = fs.readFileSync(getHttpPidPath(), 'utf8').trim();
        const n = Number(raw);
        return Number.isInteger(n) && n > 0 ? n : null;
    } catch {
        return null;
    }
}

function writePidFile(pid: number): void {
    fs.mkdirSync(getStateDir(), { recursive: true });
    fs.writeFileSync(getHttpPidPath(), String(pid), 'utf8');
}

function clearPidFile(): void {
    try {
        fs.unlinkSync(getHttpPidPath());
    } catch {}
}

function logHttp(msg: string): void {
    try {
        // eslint-disable-next-line no-console
        console.log(`tabby-mcp-jc http: ${msg}`);
    } catch {}
}

@Injectable({ providedIn: 'root' })
export class HttpProcessService {
    status: HttpProcessStatus = 'stopped';
    statusMessage = '';

    private readonly changed = new Subject<void>();
    readonly changed$: Observable<void> = this.changed.asObservable();

    private owning = false;
    private server: http.Server | null = null;
    private boundPort: number | null = null;
    private starting: Promise<void> | null = null;
    private takeoverTimer: ReturnType<typeof setInterval> | null = null;
    private closed = false;
    /** 连续重启或关闭窗口时，只有最新的一次重启可以重新开放监听。 */
    private lifecycle = 0;

    constructor(
        private config: ConfigService,
        private toast: ToastService,
    ) {
        this.startTakeoverWatch();
    }

    get scriptPath(): string {
        return getHttpServerScriptPath();
    }

    get mcpUrl(): string {
        return getLocalMcpUrl(this.boundPort ?? readHttpPort());
    }

    get livePort(): number | null {
        return this.boundPort;
    }

    get recordedPid(): number | null {
        const pid = readPidFile();
        return pid && isPidAlive(pid) ? pid : null;
    }

    get isOwner(): boolean {
        return this.owning;
    }

    private notify(): void {
        this.changed.next();
    }

    private setStatus(status: HttpProcessStatus, message = ''): void {
        if (this.status === status && this.statusMessage === message) return;
        this.status = status;
        this.statusMessage = message;
        this.notify();
    }

    async ensureRunning(): Promise<void> {
        if (this.closed) {
            return;
        }
        if (this.server?.listening) {
            this.setStatus('running', '');
            return;
        }
        if (this.starting) {
            return this.starting;
        }

        this.starting = this.startOwner().finally(() => {
            this.starting = null;
        });
        return this.starting;
    }

    /** 重启仅回收本窗口持有的监听，共享端口仍由其所属窗口管理。 */
    async restartServing(): Promise<void> {
        const stopping = this.stop();
        const lifecycle = this.lifecycle;
        await stopping;
        if (lifecycle !== this.lifecycle) return;
        this.closed = false;
        this.startTakeoverWatch();
        await this.ensureRunning();
    }

    /** 等待在途的绑定结束，避免关闭后误留下仍在监听的服务。 */
    async stop(): Promise<void> {
        this.lifecycle++;
        this.closed = true;
        this.stopTakeoverWatch();
        this.setStatus('stopped', '');
        await Promise.all([this.closeOwnedServer(), this.starting]);
    }

    /** 只检查当前配置对客户端公布的端口。 */
    isServing(): Promise<boolean> {
        return probeMcpHttpPort(readHttpPort());
    }

    private async startOwner(): Promise<void> {
        try {
            const serving = await this.isServing();
            if (this.closed) return;
            if (serving) {
                this.setStatus('running', t('settings.hostedElsewhere'));
                return;
            }

            this.setStatus('starting', '');
            this.reapStalePid();
            const bindHost = resolveHttpBindHost(
                process.env.TABBY_MCP_HTTP_HOST,
                this.config.store?.tabbyMcp?.httpBindHost,
            );
            const preferred = preferredHttpPort();
            const server = createStreamableHttpServer(logHttp);
            const port = await tryListen(
                server,
                preferred,
                bindHost,
                20,
                logHttp,
                probeMcpHttpPort,
            );
            if (this.closed) {
                if (server.listening)
                    await new Promise<void>(resolve => server.close(() => resolve()));
                return;
            }
            if (!server.listening) {
                // 调整过端口或旧记录失效时，客户端地址也要指向刚验证的共享服务。
                if (readHttpPort() !== port) writeHttpPort(port);
                this.setStatus('running', t('settings.hostedElsewhere'));
                return;
            }

            this.server = server;
            this.boundPort = port;
            this.owning = true;
            server.once('close', () => {
                if (this.server === server) {
                    this.server = null;
                    this.owning = false;
                    this.boundPort = null;
                    this.notify();
                }
            });

            try {
                writeHttpPort(port);
                writePidFile(process.pid);
            } catch (e) {
                await this.closeOwnedServer();
                throw e;
            }
            logHttp(`listening in-process on ${bindHost}:${port} (pid ${process.pid})`);
            if (port !== preferred) {
                this.toast.notice(t('settings.portFallback', { old: preferred, new: port }));
            }
            this.setStatus('running', '');
        } catch (e: any) {
            if (this.closed) return;
            this.setStatus('error', e?.message ?? String(e));
            logHttp(`启动失败: ${this.statusMessage}`);
        }
    }

    private async closeOwnedServer(): Promise<void> {
        const server = this.server;
        if (!server) return;
        clearHttpSessions();
        this.server = null;
        this.owning = false;
        this.boundPort = null;
        this.notify();
        const pid = readPidFile();
        if (pid === process.pid) {
            clearPidFile();
        }
        await new Promise<void>(resolve => {
            let done = false;
            const finish = () => {
                if (done) {
                    return;
                }
                done = true;
                resolve();
            };
            try {
                server.close(() => finish());
                setTimeout(() => {
                    try {
                        (server as any).closeAllConnections?.();
                    } catch {}
                    finish();
                }, 1500);
            } catch {
                finish();
            }
        });
    }

    private startTakeoverWatch(): void {
        if (this.takeoverTimer) {
            return;
        }
        this.takeoverTimer = setInterval(() => {
            if (this.closed || this.owning || this.starting) {
                return;
            }
            void this.ensureRunning();
        }, 2000);
        try {
            (this.takeoverTimer as any).unref?.();
        } catch {}
    }

    private stopTakeoverWatch(): void {
        if (this.takeoverTimer) {
            clearInterval(this.takeoverTimer);
            this.takeoverTimer = null;
        }
    }

    private reapStalePid(): void {
        const pid = readPidFile();
        if (pid !== null && !isPidAlive(pid)) {
            clearPidFile();
        }
    }
}
