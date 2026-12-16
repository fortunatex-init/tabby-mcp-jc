/** MCP 工具可直接返回给调用方的错误代码和提示。 */
export class ToolError extends Error {
    /** 供 MCP 客户端区分权限、参数、连接状态和取消等处理分支。 */
    readonly code: string;

    constructor(code: string, message: string) {
        super(message);
        this.code = code;
    }
}
