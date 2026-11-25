import { Injectable } from '@angular/core';

import { ConfigProvider } from 'tabby-core';

import { DEFAULT_WHITELIST } from '../core/whitelist';
import { DEFAULT_CONFIRM_NON_WHITELISTED } from '../core/confirm-non-whitelisted';

export {
    isConfirmNonWhitelisted,
    DEFAULT_CONFIRM_NON_WHITELISTED,
} from '../core/confirm-non-whitelisted';

export interface ClaudeMcpConfig {
    enabled: boolean;

    whitelist: string[];

    confirmNonWhitelisted: boolean;

    auditLog: boolean;

    allowReadTerminal: boolean;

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
export class ClaudeMcpConfigProvider extends ConfigProvider {
    defaults = {
        hotkeys: {
            'mcp-jc-toggle-pause': ['Ctrl-Shift-M'],
        },

        // 配置只读取新节点；旧 claudeMcp 节点不迁移、不作为回退来源。
        tabbyMcp: {
            enabled: true,

            whitelist: DEFAULT_WHITELIST,

            confirmNonWhitelisted: DEFAULT_CONFIRM_NON_WHITELISTED,

            auditLog: true,

            allowReadTerminal: false,

            allowUploadFile: false,
            allowDownloadFile: false,

            maxReadLines: 200,

            waitForEnter: false,

            httpBindHost: '127.0.0.1',
            publicMcpUrl: '',
        } as ClaudeMcpConfig,
    };
}
