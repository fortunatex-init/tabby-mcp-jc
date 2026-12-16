import { Injectable } from '@angular/core';

import { ConfigProvider } from 'tabby-core';

import { DEFAULT_WHITELIST } from '../core/whitelist';
import { DEFAULT_CONFIRM_NON_WHITELISTED } from '../core/confirm-non-whitelisted';
import { DEFAULT_AUDIT_RETENTION_DAYS } from '../core/audit-retention';

export {
    isConfirmNonWhitelisted,
    DEFAULT_CONFIRM_NON_WHITELISTED,
} from '../core/confirm-non-whitelisted';

export interface TabbyMcpConfig {
    whitelist: string[];

    confirmNonWhitelisted: boolean;

    auditLog: boolean;

    /** 按本地自然日保留审计日志，今天计入天数。 */
    auditRetentionDays: number;

    allowReadTerminal: boolean;

    /** 允许 write_terminal 在模型显式请求时提交一次回车，缺省只填入文本。 */
    allowAutoEnter: boolean;

    /** 允许模型通过已连接 SSH 会话上传本机文件，缺省关闭。 */
    allowUploadFile: boolean;

    /** 允许模型通过已连接 SSH 会话下载文件到本机，缺省关闭。 */
    allowDownloadFile: boolean;

    maxReadLines: number;

    waitForEnter: boolean;

    httpBindHost: '127.0.0.1' | '0.0.0.0';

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

            allowReadTerminal: false,
            allowAutoEnter: false,

            allowUploadFile: false,
            allowDownloadFile: false,

            maxReadLines: 200,

            waitForEnter: false,

            httpBindHost: '127.0.0.1',
            publicMcpUrl: '',
        } as TabbyMcpConfig,
    };
}
