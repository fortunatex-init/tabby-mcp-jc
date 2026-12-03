import { handleMcpMessage, McpHandlerContext } from './core/mcp-handlers';
import { syncPauseState, watchPauseState } from './core/pause-flag';
import { onLines } from './core/stream-lines';

let session: McpHandlerContext = {};
let pending = new Map<string | number, AbortController>();
let closed = false;

/** 每次撤销都换一份请求表，旧调用的 finally 不会删除重新握手后的同号请求。 */
function revokeSession(): void {
    const previous = pending;
    session = {};
    pending = new Map();
    for (const controller of previous.values()) controller.abort();
}

const stopWatching = watchPauseState((_state, revoked) => {
    if (revoked) revokeSession();
});

/** 每行是一个独立请求；等待确认期间仍能接收取消、ping 和其他请求。 */
async function handle(line: string): Promise<void> {
    if (closed) return;
    let message: any;
    try {
        message = JSON.parse(line);
    } catch {
        return;
    }
    if (syncPauseState().paused) {
        if (message?.id !== undefined) {
            const error = { code: -32000, message: 'MCP paused by user' };
            process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: message.id, error }) + '\n');
        }
        return;
    }
    const current = session;
    const response = await handleMcpMessage(message, current, pending);
    // 在途响应也要复核代次，覆盖其它窗口快速暂停、恢复且轮询尚未触发的情形。
    if (response && !closed && !syncPauseState().paused && session === current) {
        process.stdout.write(JSON.stringify(response) + '\n');
    }
}

function log(message: string): void {
    process.stderr.write(`tabby-mcp-jc shim: ${message}\n`);
}

onLines(
    process.stdin,
    line => {
        void handle(line).catch(error => log(String(error)));
    },
    () => log('stdin 单行超过上限,已丢弃'),
);

/** 先发出管道取消通知，再退出以关闭连接。 */
function closeStdio(exitCode: number): void {
    if (closed) return;
    closed = true;
    stopWatching();
    revokeSession();
    setImmediate(() => process.exit(exitCode));
}

process.stdin.on('end', () => closeStdio(0));
process.stdin.on('error', error => {
    log('stdin 出错: ' + error.message);
    closeStdio(1);
});
