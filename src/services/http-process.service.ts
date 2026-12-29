import * as fs from 'fs';
import { Injectable } from '@angular/core';
import { ConfigService } from 'tabby-core';
import { Observable, Subject, Subscription } from 'rxjs';
import { ToastService } from './toast.service';

import { getStateDir } from '../core/paths';
import {
    DEFAULT_HTTP_PORT,
    environmentHttpPort,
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
    /** 本窗口保存配置期间，不提前根据尚未落盘的值切换监听。 */
    private savingPort = false;
    /** 记录上次失败的目标，避免定时器反复重试占用中的端口。 */
    private failedPort: number | null = null;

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

    /** 区分实际端口与默认端口被占用时的首选值。 */
    get configuredPort(): number {
        return preferredHttpPort(this.config.store?.tabbyMcp?.httpPort);
    }

    get portOverridden(): boolean {
        return environmentHttpPort() !== null;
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
            const changed = this.confirmedPort?.port !== port;
            this.confirmedPort = { port, preferred: this.configuredPort };
            if (this.boundHost !== host || changed) {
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

    /** 只在确实监听新端口后返回。共享窗口通过同一配置的签名探测确认切换。 */
    async changePort(port: number): Promise<void> {
        if (!Number.isInteger(port) || port < 1 || port > 65535)
            throw new Error(t('clients.portInvalid'));
        if (this.portOverridden) throw new Error(t('clients.portOverride'));
        if (this.savingPort || this.closed) throw new Error(t('clients.portBusy'));
        const settings = this.config.store.tabbyMcp;
        const previous = settings.httpPort;
        const next = port === DEFAULT_HTTP_PORT ? 0 : port;
        this.savingPort = true;
        this.failedPort = null;
        let saved = false;
        try {
            settings.httpPort = next;
            await this.config.save();
            saved = true;
            const deadline = Date.now() + 6000;
            while (!this.closed && this.configuredPort === port && Date.now() < deadline) {
                if (this.owning && !this.starting && this.boundPort !== port) {
                    await this.beginPortSwitch(port);
                }
                if (this.failedPort === port) break;
                if (readHttpPort() === port && (await this.isServing()) && readHttpPort() === port)
                    return;
                if (!this.owning && !this.starting && this.status !== 'running')
                    await this.ensureRunning();
                await new Promise(resolve => setTimeout(resolve, 120));
            }
            throw new Error(t('clients.portUnavailable', { port }));
        } catch (error) {
            // 只回滚本次修改，不覆盖其他窗口随后保存的端口。
            if (this.config.store.tabbyMcp.httpPort === next) {
                this.config.store.tabbyMcp.httpPort = previous;
                if (saved) await this.config.save();
            }
            throw error;
        } finally {
            this.savingPort = false;
            this.refreshOwnedBinding();
            this.notify();
        }
    }

    /** 与启动和停止共用在途任务，避免关窗后留下新监听。 */
    private beginPortSwitch(port: number): Promise<void> {
        this.starting = this.switchOwnedPort(port).finally(() => {
            this.starting = null;
        });
        return this.starting;
    }

    /** 先绑定、验证并公布新入口，再回收旧入口。失败时旧服务及其会话保持可用。 */
    private async switchOwnedPort(port: number): Promise<void> {
        const previous = this.server;
        const host = this.boundHost;
        if (!previous || !host) return;
        const candidate = createStreamableHttpServer(logHttp);
        try {
            await tryListen(candidate, port, host, 1, logHttp);
            if (!(await probeMcpHttpPort(port))) throw new Error('HTTP probe failed');
            if (this.closed || this.server !== previous || this.configuredPort !== port) return;
            writeHttpPort(port);
            this.trackListener(candidate, port, port, host);
            this.failedPort = null;
            this.notify();
            await this.retireListener(previous);
        } catch (error) {
            this.failedPort = port;
            logHttp(`端口 ${port} 切换失败: ${error}`);
        } finally {
            if (candidate.listening && candidate !== this.server)
                await this.retireListener(candidate);
        }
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
            const preferred = this.configuredPort;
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
                !this.portOverridden && this.config.store?.tabbyMcp?.httpPort === preferred
                    ? 1
                    : 20,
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

            this.trackListener(server, port, preferred, bindHost);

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

    /** 只允许当前入口的关闭事件清空状态，旧端口退出不能覆盖新绑定。 */
    private trackListener(
        server: ReturnType<typeof createStreamableHttpServer>,
        port: number,
        preferred: number,
        host: string,
    ): void {
        this.server = server;
        this.boundPort = port;
        this.confirmedPort = { port, preferred };
        this.boundHost = host;
        this.owning = true;
        server.once('close', () => {
            if (this.server !== server) return;
            this.server = null;
            this.owning = false;
            this.boundPort = null;
            this.boundHost = null;
            this.notify();
        });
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
        this.server = null;
        this.owning = false;
        this.boundPort = null;
        this.boundHost = null;
        this.notify();
        const pid = readPidFile();
        if (pid === process.pid) {
            clearPidFile();
        }
        await this.retireListener(server);
    }

    /** 释放指定的 HTTP 监听及会话，不删除已由新端口沿用的进程记录。 */
    private async retireListener(
        server: ReturnType<typeof createStreamableHttpServer>,
    ): Promise<void> {
        server.clearSessions();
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
        if (this.closed || this.savingPort || this.starting || !this.owning) return;
        const port = this.configuredPort;
        if (this.failedPort !== port) this.failedPort = null;
        if (this.boundHost !== this.configuredBindHost) {
            void this.restartServing();
        } else if (this.confirmedPort?.preferred !== port && this.failedPort !== port) {
            if (this.boundPort === port) this.confirmedPort = { preferred: port, port };
            else void this.beginPortSwitch(port);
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
