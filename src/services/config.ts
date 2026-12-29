import { Injectable } from '@angular/core';

import { ConfigProvider } from 'tabby-core';

import type { ModelPermissionSettings } from '../core/model-permissions';
import { DEFAULT_WHITELIST } from '../core/whitelist';
import { DEFAULT_CONFIRM_NON_WHITELISTED } from '../core/confirm-non-whitelisted';
import { DEFAULT_AUDIT_RETENTION_DAYS } from '../core/audit-retention';

export {
    isConfirmNonWhitelisted,
    DEFAULT_CONFIRM_NON_WHITELISTED,
} from '../core/confirm-non-whitelisted';

export interface TabbyMcpConfig extends ModelPermissionSettings {
    whitelist: string[];

    confirmNonWhitelisted: boolean;

    auditLog: boolean;

    /** 按本地自然日保留审计日志，今天计入天数。 */
    auditRetentionDays: number;

    allowReadTerminal: boolean;

    /** 开启写入后，true 允许显式提交，false 由用户回车。旧版 waitForEnter 不再单独授权。 */
    allowAutoEnter: boolean;

    /** 允许模型通过已连接 SSH 会话上传本机文件，缺省关闭。 */
    allowUploadFile: boolean;

    /** 允许模型通过已连接 SSH 会话下载文件，缺省关闭。 */
    allowDownloadFile: boolean;

    maxReadLines: number;

    httpBindHost: '127.0.0.1' | '0.0.0.0';

    /** 指定的 HTTP 端口。零表示沿用默认端口及启动时的自动避让。 */
    httpPort: number;

    publicMcpUrl: string;
}

@Injectable()
export class TabbyMcpConfigProvider extends ConfigProvider {
    defaults = {
        hotkeys: {
            'mcp-jc-toggle-pause': ['Ctrl-Shift-M'],
        },

        tabbyMcp: {
            whitelist: DEFAULT_WHITELIST,

            confirmNonWhitelisted: DEFAULT_CONFIRM_NON_WHITELISTED,

            auditLog: true,
            auditRetentionDays: DEFAULT_AUDIT_RETENTION_DAYS,

            allowWriteTerminal: false,
            allowSendKeys: false,
            allowListProfiles: false,
            allowConnectTab: false,
            allowCloseTab: false,
            allowListFiles: false,
            allowReadSkills: false,
            allowSaveSkill: false,
            allowReadTerminal: false,
            allowAutoEnter: false,

            allowUploadFile: false,
            allowDownloadFile: false,

            maxReadLines: 200,

            httpBindHost: '127.0.0.1',
            httpPort: 0,
            publicMcpUrl: '',
        } as TabbyMcpConfig,
    };
}
