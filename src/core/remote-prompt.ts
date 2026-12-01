import { normalizeUrl } from './config-io';
import { t } from '../i18n/t';

/** 接入提示词所需地址及凭证；预览可传入掩码，实际复制传入真实 Token。 */
export interface RemotePromptInput {
    mcpUrl: string;
    token: string;
    includeToken: boolean;
}

const TOKEN_PLACEHOLDER = '<YOUR_TOKEN>';
const MCP_SUFFIX = '/mcp';

export function normalizeMcpHttpUrl(raw: string): string {
    const u = normalizeUrl(raw);
    if (!u) return u;
    if (u.endsWith(MCP_SUFFIX)) return u;
    return u + MCP_SUFFIX;
}

/** 通用接入片段与一键写入使用相同的服务名称。 */
export function buildGenericMcpServersJson(mcpUrl: string, token: string): string {
    const url = normalizeMcpHttpUrl(mcpUrl);
    const obj = {
        mcpServers: {
            'tabby-mcp-jc': {
                type: 'http',
                url,
                headers: {
                    Authorization: `Bearer ${token}`,
                },
            },
        },
    };
    return JSON.stringify(obj, null, 2);
}

/** 生成可交给不同客户端执行的接入说明，包含配置合并、重连和只读验证。 */
export function buildRemotePrompt(input: RemotePromptInput): string {
    const token = input.includeToken && input.token ? input.token : TOKEN_PLACEHOLDER;
    const url = normalizeMcpHttpUrl(input.mcpUrl);
    const json = buildGenericMcpServersJson(url, token);

    return [
        t('clients.remotePrompt.intro'),
        '',
        t('clients.remotePrompt.name', { name: 'tabby-mcp-jc' }),
        t('clients.remotePrompt.transport'),
        `URL: ${url}`,
        `Header: Authorization: Bearer ${token}`,
        '',
        t('clients.remotePrompt.configure'),
        t('clients.remotePrompt.verify'),
        t('clients.remotePrompt.credentials'),
        '',
        t('clients.remotePrompt.jsonHeading'),
        '```json',
        json,
        '```',
        '',
        t('clients.remotePrompt.footer'),
    ].join('\n');
}
