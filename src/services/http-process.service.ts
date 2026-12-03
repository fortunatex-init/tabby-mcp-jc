import * as fs from 'fs';
import { Injectable } from '@angular/core';
import { ConfigService } from 'tabby-core';
import { Observable, Subject, Subscription } from 'rxjs';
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
import { createStreamableHttpServer, tryListen } from '../core/streamable-http';

export type HttpProcessStatus = 'stopped' | 'running' | 'starting' | 'error';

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
    private server: ReturnType<typeof createStreamableHttpServer> | null = null;
    private boundPort: number | null = null;
    /** 重绑时沿用本窗口验证过的端口，以便现有客户端继续使用已配置的地址。 */
    private confirmedPort?: { port: number; preferred: number };
    /** 当前监听套接字的地址。共享窗口通过已验证的本机探测更新它。 */
    private boundHost: string | null = null;
    private starting: Promise<void> | null = null;
    private takeoverTimer: ReturnType<typeof setInterval> | null = null;
    private configChanges?: Subscription;
    private closed = false;
    /** 连续重启或关闭窗口时，只有最新的一次重启可以重新开放监听。 */
    private lifecycle = 0;

    constructor(
        private config: ConfigService,
        private toast: ToastService,
    ) {
        this.startTakeoverWatch();
    }

    get mcpUrl(): string {
        return getLocalMcpUrl(this.boundPort ?? readHttpPort());
    }

    get livePort(): number | null {
        return this.boundPort;
    }

    get liveBindHost(): string | null {
        return this.boundHost;
    }

    /** 环境变量优先级与独立 HTTP 入口相同。 */
    get configuredBindHost(): string {
        return resolveHttpBindHost(
            process.env.TABBY_MCP_HTTP_HOST,
            this.config.store?.tabbyMcp?.httpBindHost,
        );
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
        this.boundHost = null;
        this.setStatus('stopped', '');
        await Promise.all([this.closeOwnedServer(), this.starting]);
    }

    /** 只检查当前配置对客户端公布的端口。 */
    isServing(): Promise<boolean> {
        return this.probeSharedPort(readHttpPort());
    }

    /** 只有通过本配置的身份验证，才能用远端返回的实际监听地址更新界面。 */
    private probeSharedPort(port: number): Promise<boolean> {
        return probeMcpHttpPort(port, host => {
            if (this.closed || this.owning) return;
            this.confirmedPort = { port, preferred: preferredHttpPort() };
            if (this.boundHost !== host) {
                this.boundHost = host;
                this.notify();
            }
        });
    }

    /** 调用方等到真实绑定生效后才结束设置操作，旧版窗口或监听失败也会得到明确结果。 */
    async waitForConfiguredBinding(): Promise<void> {
        const deadline = Date.now() + 6000;
        while (Date.now() < deadline) {
            if ((await this.isServing()) && this.liveBindHost === this.configuredBindHost) return;
            if (this.status === 'error') throw new Error(this.statusMessage);
            await new Promise(resolve => setTimeout(resolve, 150));
        }
        throw new Error(t('config.bindNotApplied', { host: this.configuredBindHost }));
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
            const bindHost = this.configuredBindHost;
            const preferred = preferredHttpPort();
            const previous =
                this.confirmedPort?.preferred === preferred &&
                this.confirmedPort.port === readHttpPort()
                    ? this.confirmedPort.port
                    : undefined;
            const server = createStreamableHttpServer(logHttp);
            const port = await tryListen(
                server,
                preferred,
                bindHost,
                20,
                logHttp,
                candidate => this.probeSharedPort(candidate),
                previous,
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
            this.confirmedPort = { port, preferred };
            this.boundHost = bindHost;
            this.owning = true;
            server.once('close', () => {
                if (this.server === server) {
                    this.server = null;
                    this.owning = false;
                    this.boundPort = null;
                    this.boundHost = null;
                    this.notify();
                }
            });

            await this.recordOwnership(port);
            logHttp(`listening in-process on ${bindHost}:${port} (pid ${process.pid})`);
            if (port !== preferred && port !== previous) {
                this.toast.notice(t('settings.portFallback', { old: preferred, new: port }));
            }
            this.setStatus('running', '');
        } catch (e: any) {
            if (this.closed) return;
            this.setStatus('error', e?.message ?? String(e));
            logHttp(`启动失败: ${this.statusMessage}`);
        }
    }

    /** 地址或进程记录写入失败时，释放刚启动的监听器。 */
    private async recordOwnership(port: number): Promise<void> {
        try {
            writeHttpPort(port);
            writePidFile(process.pid);
        } catch (error) {
            await this.closeOwnedServer();
            throw error;
        }
    }

    private async closeOwnedServer(): Promise<void> {
        const server = this.server;
        if (!server) return;
        server.clearSessions();
        this.server = null;
        this.owning = false;
        this.boundPort = null;
        this.boundHost = null;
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
        // Tabby 重新载入其它窗口保存的配置后也会发送 changed$，由实际监听者重绑。
        this.configChanges = this.config.changed$.subscribe(() => this.refreshOwnedBinding());
        this.takeoverTimer = setInterval(() => {
            if (this.closed || this.starting) return;
            if (this.owning) this.refreshOwnedBinding();
            else void this.ensureRunning();
        }, 2000);
        try {
            (this.takeoverTimer as any).unref?.();
        } catch {}
    }

    /** 比对真实监听地址，普通配置修改不会打断正在使用的 HTTP 服务。 */
    private refreshOwnedBinding(): void {
        if (this.owning && this.boundHost !== this.configuredBindHost) {
            void this.restartServing();
        }
    }

    private stopTakeoverWatch(): void {
        this.configChanges?.unsubscribe();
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
