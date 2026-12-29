import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Injectable } from '@angular/core';

import { ActionResult, ClientStatus, writeConfigFile } from './client-config';
import { getLocalMcpUrl, readBearerToken, readHttpPort } from '../core/http-endpoint';
import { t } from '../i18n/t';
import {
    CURSOR_SERVER_KEY,
    inspectCursorConfig,
    moveCursorEndpoint,
    renderCursorInstall,
    renderCursorUninstall,
} from '../core/cursor-mcp';

export { CURSOR_SERVER_KEY };

@Injectable({ providedIn: 'root' })
export class CursorService {
    get configPath(): string {
        return path.join(os.homedir(), '.cursor', 'mcp.json');
    }

    get mcpUrl(): string {
        return getLocalMcpUrl(readHttpPort());
    }

    get bearerToken(): string {
        return readBearerToken();
    }

    /** 端口变更仅同步匹配项，沿用接入时的备份和原子写入。 */
    syncPort(previousPort: number, port: number): boolean {
        if (readHttpPort() !== port) return false;
        const path = this.configPath;
        const text = moveCursorEndpoint(
            fs.readFileSync(path, 'utf8'),
            getLocalMcpUrl(previousPort),
            getLocalMcpUrl(port),
            this.bearerToken,
        );
        return text !== null && writeConfigFile(path, text).ok;
    }

    status(): ClientStatus {
        const configPath = this.configPath;
        const s: ClientStatus = {
            configPath,
            configExists: fs.existsSync(configPath),
            installed: false,
            stale: false,
            conflict: false,
        };
        if (!s.configExists) return s;

        let raw: string;
        try {
            raw = fs.readFileSync(configPath, 'utf8');
        } catch (e: any) {
            s.parseError = e.message;
            return s;
        }

        const inspected = inspectCursorConfig(raw, this.mcpUrl);
        s.entryExists = inspected.entryExists;
        if (inspected.kind === 'parse_error' || inspected.kind === 'invalid') {
            s.parseError = inspected.message;
            return s;
        }
        if (inspected.kind === 'conflict') {
            s.conflict = true;
            return s;
        }
        if (inspected.kind === 'installed') {
            s.installed = true;
            s.recordedEndpoint = inspected.recordedEndpoint;
            s.recordedShimPath = inspected.recordedEndpoint;
            s.stale = !!inspected.stale;
        }
        return s;
    }

    /** 将用户的覆盖确认传递给配置生成逻辑，写入前仍按原流程备份。 */
    install(overwrite = false): ActionResult {
        const token = this.bearerToken;
        if (!token) {
            return {
                ok: false,
                message: t('install.noToken'),
            };
        }

        const configPath = this.configPath;
        const exists = fs.existsSync(configPath);
        let raw = '';
        if (exists) {
            try {
                raw = fs.readFileSync(configPath, 'utf8');
            } catch (e: any) {
                return {
                    ok: false,
                    message: t('install.readFailed', { err: e.message }),
                };
            }
        }

        const rendered = renderCursorInstall(raw, this.mcpUrl, token, overwrite);
        if (!rendered.ok) return rendered;

        const check = inspectCursorConfig(rendered.text, this.mcpUrl);
        if (check.kind !== 'installed' || check.stale) {
            return {
                ok: false,
                message: t('install.unrecognized'),
            };
        }

        const written = writeConfigFile(configPath, rendered.text);
        if (!written.ok) return written;

        return {
            ok: true,
            message: t('install.cursorWrote', {
                path: configPath,
                backup: written.backupPath
                    ? t('install.backedUp', { path: written.backupPath })
                    : '',
            }),
        };
    }

    uninstall(): ActionResult {
        const configPath = this.configPath;
        if (!fs.existsSync(configPath)) {
            return { ok: true, message: t('install.noFile') };
        }

        let raw: string;
        try {
            raw = fs.readFileSync(configPath, 'utf8');
        } catch (e: any) {
            return {
                ok: false,
                message: t('install.readFailed', { err: e.message }),
            };
        }

        const rendered = renderCursorUninstall(raw);
        if (!rendered.ok) return rendered;
        if (!rendered.removed) {
            return { ok: true, message: t('install.notPresent') };
        }

        const check = inspectCursorConfig(rendered.text, this.mcpUrl);
        if (check.kind === 'installed' || check.kind === 'conflict') {
            return {
                ok: false,
                message: t('install.stillThere'),
            };
        }

        const written = writeConfigFile(configPath, rendered.text);
        if (!written.ok) return written;

        return {
            ok: true,
            message: t('install.cursorRemoved', {
                path: configPath,
                backup: written.backupPath
                    ? t('install.backedUp', { path: written.backupPath })
                    : '',
            }),
        };
    }
}
