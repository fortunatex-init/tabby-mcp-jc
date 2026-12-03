/** 握手来源由传输层保存在当前连接或会话上。 */
export interface McpSessionContext {
    caller?: string;
}

export interface McpRequestError {
    code: number;
    message: string;
}

type McpInterceptor = (msg: any, session: McpSessionContext) => McpRequestError | undefined;

/** 后续拦截器可以直接读取已验证的 JSON-RPC 方法和请求编号。 */
const validateRequest: McpInterceptor = msg => {
    if (
        !msg ||
        msg.jsonrpc !== '2.0' ||
        typeof msg.method !== 'string' ||
        (msg.id !== undefined && typeof msg.id !== 'number' && typeof msg.id !== 'string') ||
        (msg.method === 'initialize' && msg.id === undefined)
    ) {
        return { code: -32600, message: 'invalid request' };
    }
};

/** 握手与健康探测是可在建立会话前独立发送的协议方法。 */
export function permitsBeforeInitialize(method: unknown): boolean {
    return method === 'initialize' || method === 'ping';
}

/** 握手绑定来源。后续调用沿用已登记的来源。 */
const requireSession: McpInterceptor = (msg, session) => {
    if (session.caller && msg.method === 'initialize') {
        return { code: -32600, message: 'session already initialized' };
    }
    if (!session.caller && !permitsBeforeInitialize(msg.method)) {
        return { code: -32002, message: 'initialize a client session first' };
    }
};

const interceptors: readonly McpInterceptor[] = [validateRequest, requireSession];

/** 所有 MCP 方法在分派前按顺序经过全局拦截器，首个拒绝会终止请求。 */
export function checkMcpRequest(msg: any, session: McpSessionContext): McpRequestError | undefined {
    for (const intercept of interceptors) {
        const error = intercept(msg, session);
        if (error) return error;
    }
}
