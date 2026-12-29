import { normalizeUrl } from './config-io';
import { t } from '../i18n/t';

/** 接入说明所需地址及凭证。预览仅输出占位符，复制时才写入实际令牌。 */
export interface RemotePromptInput {
    mcpUrl: string;
    token: string;
    includeToken: boolean;
    /** 使用用户选定的地址来源，避免把自建隧道误判为局域网。 */
    addressKind?: 'loopback' | 'lan' | 'public';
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

/** 生成可直接粘贴给模型的 Markdown，地址和令牌只出现在 JSON 代码块中。 */
export function buildRemotePrompt(input: RemotePromptInput): string {
    const token = input.includeToken && input.token ? input.token : TOKEN_PLACEHOLDER;
    const url = normalizeMcpHttpUrl(input.mcpUrl);
    const json = buildGenericMcpServersJson(url, token);
    const scope = input.addressKind ? [t('clients.remotePrompt.' + input.addressKind)] : [];

    return [
        t('clients.remotePrompt.intro'),
        '',
        '## ' + t('clients.remotePrompt.endpoint'),
        '',
        '- ' + t('clients.remotePrompt.name', { name: 'tabby-mcp-jc' }),
        '- ' + t('clients.remotePrompt.transport'),
        ...scope.map(line => '- ' + line),
        '',
        '## ' + t('clients.remotePrompt.jsonHeading'),
        '',
        '```json',
        json,
        '```',
        '',
        '## ' + t('clients.remotePrompt.steps'),
        '',
        t('clients.remotePrompt.configure'),
        t('clients.remotePrompt.credentials'),
        t('clients.remotePrompt.verify'),
        '',
        '## ' + t('clients.remotePrompt.troubleshooting'),
        '',
        t('clients.remotePrompt.diagnose'),
        '',
        t('clients.remotePrompt.footer'),
    ].join('\n');
}
