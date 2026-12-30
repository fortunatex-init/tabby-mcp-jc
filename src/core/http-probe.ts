import { createHmac, randomBytes } from 'crypto';
import { realpathSync } from 'fs';
import * as http from 'http';
import { getLocalMcpUrl, readBearerToken } from './http-endpoint';
import { getStateDir } from './paths';

export const PROBE_CHALLENGE = 'x-tabby-mcp-challenge';
export const PROBE_PROOF = 'x-tabby-mcp-proof';
export const PROBE_BIND_HOST = 'x-tabby-mcp-bind-host';

/** Windows 必须和 Rust 一样展开 8.3 短路径，Electron 的 ASAR 包装可能丢失 native 方法。 */
function canonicalStateDir(): string {
    const root = getStateDir();
    if (process.platform !== 'win32') return realpathSync(root);
    if (typeof realpathSync.native === 'function') return realpathSync.native(root);
    const originalFs = require('original-fs') as typeof import('fs');
    return originalFs.realpathSync.native(root);
}

/** 将一次性挑战绑定到实际配置目录；复制过 Token 的两个目录仍可独立运行。 */
export function httpProbeProof(token: string, challenge: string): string {
    const dir = canonicalStateDir();
    return createHmac('sha256', token)
        .update('tabby-mcp-jc:http-probe\0')
        .update(process.platform === 'win32' ? dir.toLowerCase() : dir)
        .update('\0' + challenge)
        .digest('hex');
}

/** 通过未认证的 HEAD 响应识别当前配置的 MCP 服务，包括已暂停的服务。 */
export function probeMcpHttpPort(
    port: number,
    onVerified?: (bindHost: string | null) => void,
): Promise<boolean> {
    const token = readBearerToken();
    if (!token) return Promise.resolve(false);
    const challenge = randomBytes(16).toString('hex');
    const expected = httpProbeProof(token, challenge);
    return new Promise(resolve => {
        const req = http.request(getLocalMcpUrl(port), {
            method: 'HEAD',
            agent: false,
            headers: { [PROBE_CHALLENGE]: challenge },
        });
        const timer = setTimeout(() => req.destroy(new Error('HTTP probe timeout')), 500);
        req.once('response', res => {
            clearTimeout(timer);
            const verified = res.statusCode === 401 && res.headers[PROBE_PROOF] === expected;
            if (verified) {
                const host = res.headers[PROBE_BIND_HOST];
                onVerified?.(host === '0.0.0.0' || host === '127.0.0.1' ? host : null);
            }
            resolve(verified);
            res.destroy();
        });
        req.once('error', () => {
            clearTimeout(timer);
            resolve(false);
        });
        req.end();
    });
}
