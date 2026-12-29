import * as fs from 'fs';

import * as path from 'path';

import { getStateDir, getTokenPath } from './paths';
import { writeAtomic } from './config-io';

export { DEFAULT_HTTP_BIND_HOST, LAN_HTTP_BIND_HOST, resolveHttpBindHost } from './http-bind';

export const DEFAULT_HTTP_PORT = 18765;

export const MCP_HTTP_PATH = '/mcp';

export function getHttpPortPath(): string {
    return path.join(getStateDir(), 'http-port');
}

export function getHttpPidPath(): string {
    return path.join(getStateDir(), 'http.pid');
}

export function getLocalMcpUrl(port: number = DEFAULT_HTTP_PORT): string {
    return `http://127.0.0.1:${port}${MCP_HTTP_PATH}`;
}

/** 保留既有环境变量的优先级，界面可据此明确提示端口由外部指定。 */
export function environmentHttpPort(): number | null {
    const port = Number(process.env.TABBY_MCP_HTTP_PORT);
    return Number.isInteger(port) && port > 0 && port <= 65535 ? port : null;
}

/** 未指定端口时保留默认入口及启动时的避让策略。 */
export function preferredHttpPort(saved?: number): number {
    return (
        environmentHttpPort() ??
        (Number.isInteger(saved) && saved > 0 && saved <= 65535 ? saved : DEFAULT_HTTP_PORT)
    );
}

export function readHttpPort(): number {
    try {
        const raw = fs.readFileSync(getHttpPortPath(), 'utf8').trim();

        const n = Number(raw);

        if (Number.isInteger(n) && n > 0 && n < 65536) {
            return n;
        }
    } catch {
        /* 尚未启动过 */
    }

    return preferredHttpPort();
}

/** 原子公布实际监听端口，其他窗口和桥接程序读取时不会看到截断的端口号。 */
export function writeHttpPort(port: number): void {
    fs.mkdirSync(getStateDir(), { recursive: true });
    writeAtomic(getHttpPortPath(), String(port));
}

export function readBearerToken(): string {
    try {
        return fs.readFileSync(getTokenPath(), 'utf8').trim();
    } catch {
        return '';
    }
}
