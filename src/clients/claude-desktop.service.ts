import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Injectable } from '@angular/core';

import { ActionResult, ClientStatus, isOurPath, samePath, writeConfigFile } from './client-config';
import { t } from '../i18n/t';
import { bundledClaudeShim, claudeShimPath, deployClaudeShim } from '../core/claude-shim';

export const MCP_SERVER_KEY = 'tabby-mcp-jc';

export type ClaudeDesktopStatus = ClientStatus;

@Injectable({ providedIn: 'root' })
export class ClaudeDesktopService {
    get configPath(): string {
        if (process.platform === 'win32') {
            const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
            return path.join(appData, 'Claude', 'claude_desktop_config.json');
        }
        if (process.platform === 'darwin') {
            return path.join(
                os.homedir(),
                'Library',
                'Application Support',
                'Claude',
                'claude_desktop_config.json',
            );
        }
        const xdg = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
        return path.join(xdg, 'Claude', 'claude_desktop_config.json');
    }

    /** Claude 配置始终指向状态目录，插件升级时不用改写用户配置。 */
    get shimPath(): string {
        return claudeShimPath();
    }

    /** 随当前插件发布的本机程序，仅在用户已接入或明确确认接入后部署。 */
    get bundledShimPath(): string {
        return bundledClaudeShim();
    }

    /** 启动时同步已接入的原生程序，不自动迁移旧版 node 配置。 */
    syncInstalledShim(): void {
        const status = this.status();
        if (status.installed && samePath(status.recordedShimPath, this.shimPath)) {
            deployClaudeShim(this.bundledShimPath, this.shimPath);
        }
    }

    /** 旧版 JS 入口标记为待更新，继续使用原有的覆盖确认和备份流程。 */
    status(): ClaudeDesktopStatus {
        const configPath = this.configPath;
        const s: ClaudeDesktopStatus = {
            configPath,
            configExists: fs.existsSync(configPath),
            installed: false,
            stale: false,
            conflict: false,
        };
        if (!s.configExists) {
            return s;
        }

        let json: any;
        try {
            json = this.readJson(configPath);
        } catch (e: any) {
            s.parseError = e.message;
            return s;
        }

        s.entryExists = Object.prototype.hasOwnProperty.call(
            json?.mcpServers ?? {},
            MCP_SERVER_KEY,
        );
        const entry = json?.mcpServers?.[MCP_SERVER_KEY];
        if (!s.entryExists) {
            return s;
        }
        if (!this.isOurs(entry)) {
            s.conflict = true;
            return s;
        }

        s.installed = true;
        s.recordedShimPath = this.legacyShim(entry) ?? entry.command;
        s.stale = !samePath(s.recordedShimPath, this.shimPath) || !fs.existsSync(this.shimPath);
        return s;
    }

    /** 写入固定名称配置，只有用户确认后才允许替换已有条目。 */
    install(overwrite = false): ActionResult {
        const configPath = this.configPath;

        let json: any = {};
        if (fs.existsSync(configPath)) {
            try {
                json = this.readJson(configPath);
            } catch (e: any) {
                return {
                    ok: false,
                    message: t('install.badJson', {
                        err: e.message,
                    }),
                };
            }
        }

        if (typeof json !== 'object' || json === null || Array.isArray(json)) {
            return { ok: false, message: t('install.notObjectAbort') };
        }
        if (
            json.mcpServers &&
            (typeof json.mcpServers !== 'object' || Array.isArray(json.mcpServers))
        ) {
            return { ok: false, message: t('install.mcpNotObjectAbort') };
        }
        json.mcpServers = json.mcpServers ?? {};

        const exists = Object.prototype.hasOwnProperty.call(json.mcpServers, MCP_SERVER_KEY);
        if (exists && !overwrite) {
            return {
                ok: false,
                message: t('install.overwriteRequired', { name: MCP_SERVER_KEY }),
            };
        }

        try {
            deployClaudeShim(this.bundledShimPath, this.shimPath);
        } catch (error: any) {
            return { ok: false, message: t('install.claudeShimFailed', { err: error.message }) };
        }
        json.mcpServers[MCP_SERVER_KEY] = { command: this.shimPath, args: [] };

        const written = this.commitJson(configPath, json);
        if (!written.ok) return written;

        return {
            ok: true,
            message: t('install.claudeWrote', {
                path: configPath,
                backup: this.backupNote(written.backupPath),
            }),
        };
    }

    uninstall(): ActionResult {
        const configPath = this.configPath;
        if (!fs.existsSync(configPath)) {
            return { ok: true, message: t('install.noFile') };
        }

        let json: any;
        try {
            json = this.readJson(configPath);
        } catch (e: any) {
            return {
                ok: false,
                message: t('install.badJsonAbort', { err: e.message }),
            };
        }

        const entry = json?.mcpServers?.[MCP_SERVER_KEY];
        if (!entry) {
            return { ok: true, message: t('install.notPresent') };
        }
        if (!this.isOurs(entry)) {
            return {
                ok: false,
                message: t('install.entryNotOurs', {
                    name: MCP_SERVER_KEY,
                }),
            };
        }

        delete json.mcpServers[MCP_SERVER_KEY];

        const written = this.commitJson(configPath, json);
        if (!written.ok) return written;

        return {
            ok: true,
            message: t('install.claudeRemoved', {
                path: configPath,
                backup: this.backupNote(written.backupPath),
            }),
        };
    }

    private readJson(p: string): any {
        const raw = fs.readFileSync(p, 'utf8');
        return raw.trim() ? JSON.parse(raw) : {};
    }

    /** 只识别本插件及旧名称下的 shim.js，防止普通参数包含插件名时误删其他服务。 */
    private legacyShim(entry: any): string | undefined {
        if (!Array.isArray(entry?.args) || !/(^|[\\/])node(?:\.exe)?$/i.test(entry.command)) return;
        return entry.args.find((arg: unknown) => isOurPath(arg) && /[\\/]shim\.js$/i.test(arg));
    }

    /** 原生入口按完整路径判断归属，不以同名服务或可执行文件名为准。 */
    private isOurs(entry: any): boolean {
        return (
            (typeof entry?.command === 'string' && samePath(entry.command, this.shimPath)) ||
            !!this.legacyShim(entry)
        );
    }

    private commitJson(p: string, json: any): ActionResult & { backupPath: string | null } {
        let text: string;
        try {
            text = JSON.stringify(json, null, 2);
            JSON.parse(text);
        } catch (e: any) {
            return {
                ok: false,
                message: t('install.writeFailed', { err: e.message }),
                backupPath: null,
            };
        }
        return writeConfigFile(p, text);
    }

    private backupNote(backupPath: string | null): string {
        return backupPath ? t('install.backedUp', { path: backupPath }) : '';
    }
}
