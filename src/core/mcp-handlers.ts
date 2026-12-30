import { negotiateProtocolVersion } from './protocol';
import { dispatchToolCall, toolErrorBody } from './pipe-client';
import { callerLabel, type ClientInfoLike } from './caller';
import { checkMcpRequest, McpSessionContext } from './mcp-interceptors';
import { SERVER_INFO, SERVER_INSTRUCTIONS } from './server-info';
import { toolsForProtocol } from './tool-definitions';

export interface McpHandlerContext extends McpSessionContext {
    /** 转发时保留名称与版本的边界，避免对显示标签二次归一。 */
    clientInfo?: ClientInfoLike;
    /** HTTP 会话跨请求保存首次握手协商出的工具元数据版本。 */
    protocolVersion?: string;
    onInitialize?: (caller: string, clientInfo: ClientInfoLike, protocolVersion: string) => void;
    /** 管道终点执行本窗口工具；外部入口默认通过管道转发。 */
    dispatchTool?: typeof dispatchToolCall;
}

export type JsonRpcResponse = {
    jsonrpc: '2.0';
    id: any;
    result?: any;
    error?: { code: number; message: string };
};

/** 同一 stdio 连接或 HTTP 会话独占请求编号；取消及断开均使用管道调用本身的信号。 */
export async function handleMcpMessage(
    msg: any,
    ctx: McpHandlerContext,
    pending?: Map<string | number, AbortController>,
    disconnected?: AbortSignal,
): Promise<JsonRpcResponse | null> {
    const error = checkMcpRequest(msg, ctx);
    if (error) {
        if (error.code !== -32600 && msg.id === undefined) return null;
        return { jsonrpc: '2.0', id: msg?.id ?? null, error };
    }

    const id = msg.id ?? null;
    const reply = (result: any): JsonRpcResponse => ({ jsonrpc: '2.0', id, result });
    const fail = (code: number, message: string): JsonRpcResponse => ({
        jsonrpc: '2.0',
        id,
        error: { code, message },
    });

    if (msg.method === 'initialize') {
        const info = msg.params?.clientInfo;
        const label = callerLabel(info);
        if (!label) return fail(-32602, 'clientInfo.name must be a non-empty string');
        ctx.caller = label;
        ctx.clientInfo = {
            name: info.name,
            version: typeof info.version === 'string' ? info.version : undefined,
        };
        ctx.protocolVersion = negotiateProtocolVersion(msg.params?.protocolVersion);
        ctx.onInitialize?.(label, ctx.clientInfo, ctx.protocolVersion);
        return reply({
            protocolVersion: ctx.protocolVersion,
            serverInfo: SERVER_INFO,
            capabilities: { tools: {} },
            instructions: SERVER_INSTRUCTIONS,
        });
    }

    if (msg.method === 'ping') {
        return msg.id === undefined ? null : reply({});
    }

    if (msg.method === 'notifications/cancelled') {
        pending?.get(msg.params?.requestId)?.abort();
        return null;
    }

    if (msg.id === undefined || msg.method.startsWith('notifications/')) {
        return null;
    }

    if (msg.method === 'tools/list') {
        return reply({ tools: toolsForProtocol(ctx.protocolVersion) });
    }

    if (msg.method === 'tools/call') {
        if (pending?.has(id)) return fail(-32600, 'request id already in use');
        const controller = new AbortController();
        const abort = () => controller.abort();
        pending?.set(id, controller);
        disconnected?.addEventListener('abort', abort, { once: true });
        if (disconnected?.aborted) abort();
        try {
            const result = await (ctx.dispatchTool ?? dispatchToolCall)(
                msg.params?.name,
                msg.params?.arguments ?? {},
                ctx.caller,
                controller.signal,
                ctx.clientInfo,
            );
            return controller.signal.aborted ? null : reply(result);
        } catch (error: any) {
            return controller.signal.aborted
                ? null
                : reply(toolErrorBody('internal', error?.message ?? String(error)));
        } finally {
            disconnected?.removeEventListener('abort', abort);
            pending?.delete(id);
        }
    }

    return fail(-32601, `unknown method: ${msg.method}`);
}
