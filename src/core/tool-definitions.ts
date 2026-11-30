export interface McpToolDefinition {
    name: string;
    description: string;
    inputSchema: any;
}

export const TOOL_DEFINITIONS: McpToolDefinition[] = [
    {
        name: 'list_tabs',
        description:
            '列出 Tabby 里所有终端标签页,含本地终端和 SSH 会话。返回的 id 用于终端工具以及 upload_file、download_file。',
        inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    },
    {
        name: 'read_terminal',
        description:
            '读取某个标签页的终端内容(纯文本,不含 ANSI 转义)。若该标签刚被 write_terminal 写过,从写入时的缓冲行读到现在;否则(或锚点失效)读末尾 N 行(N 默认取设置「单次读取行数」,也可由 lines 再收窄);超过 N 只留最后 N 行。含回滚历史。' +
            ' 可选 cursor:传入上次返回的 cursor 做增量读,只返回该位置之后新增的内容(仍受 N 硬上限);每次调用都会返回新的 cursor。' +
            ' 若 scrollback 被裁掉或 cursor 无效,返回 cursor_invalid: true 及 reason,并回退到默认行为(锚点或末尾 N 行)。' +
            ' 如果 alt_screen 为 true,说明当前是 vim/top 这类全屏程序的画面,不是命令历史。' +
            ' 注意:用户可以在设置里关闭终端读取(默认就是关的),那样这个工具会返回' +
            ' read_disabled —— 那是用户的选择,不是故障,别重试,按提示请用户把内容贴给你。' +
            ' 若要等用户按回车后再读结果,请用 await_enter(可选 include_output),不要在本工具里挂起。',
        inputSchema: {
            type: 'object',
            properties: {
                tab_id: { type: 'string', description: 'list_tabs 返回的标签页 id' },
                lines: {
                    type: 'number',
                    description: '最多返回多少行(不超过设置上限),默认取设置「单次读取行数」',
                },
                include_scrollback: {
                    type: 'boolean',
                    description: 'true(默认)读回滚历史;false 只读当前可视区域',
                },
                cursor: {
                    type: 'string',
                    description:
                        '上次 read_terminal 返回的 cursor;传入后只读该位置之后的新增内容。无效时返回 cursor_invalid 并回退默认行为',
                },
            },
            required: ['tab_id'],
            additionalProperties: false,
        },
    },
    {
        name: 'write_terminal',
        description:
            '把一段文本输入到终端标签页里。**不会按回车,命令不会执行** —— 文本写入后光标停在行尾,' +
            '必须由用户自己按回车。所有换行符会被强制剥离。' +
            ' 每次写入最多涉及三个目的，优先只做一个目的，不要凑满三个。' +
            '调用前必须先向用户解释本次要做什么、为什么做；多个目的逐项说明，不能只填写 explanation 参数。' +
            '不要一次拼接很多命令，或把整套排查/操作流程包装成一条长脚本；' +
            '同一目的所需的简短管道可以保留，但不要靠分号、&&、|| 或脚本包装塞入大量操作。' +
            '超过三个目的时分批处理，当前批次由用户按回车执行并确认结果后，再解释下一批并写入。' +
            ' 调用成功后应当告诉用户:命令已经打好了,去 Tabby 里按回车执行。' +
            ' 需要等用户按回车并拿结果时,在同一轮里立刻调用 await_enter。' +
            ' 白名单外的命令会先弹确认框:用户点拒绝则不写入,返回 user_declined;' +
            '倒计时只在确认框所在的 Tabby 窗口处于前台时累计,约 30 秒没人点就自动拒绝并返回 confirm_timeout(不是批准;窗口在后台时停表)。' +
            '调用方断开时确认框会关掉。超时后先告诉用户,问要不要重发,得到同意再调用,别自己马上重试;' +
            '用户拒绝时可能附带理由,message 里会原样给出,请按理由调整后再提,不要原样重试。' +
            ' 如果目标命令行上已经有没提交的内容(用户正打到一半、你上一次写入的命令用户还没执行、' +
            '或者用户正在用输入法打字),不会写入,返回 pending_input —— 这是在防止两段文本拼成一条错命令,' +
            '不是故障:别重试,照实告诉用户先按回车执行或清空这一行,等用户说好了再调用。',
        inputSchema: {
            type: 'object',
            properties: {
                tab_id: { type: 'string', description: 'list_tabs 返回的标签页 id' },
                text: {
                    type: 'string',
                    description:
                        '简短、便于阅读的命令文本，最多涉及三个目的，不要拼接大量命令，不要带换行',
                },
                explanation: {
                    type: 'string',
                    description:
                        '概括本次最多三个目的及原因(例如"查看 8080 端口被哪个进程占用")；调用前还必须先向用户解释，不能用此参数代替。' +
                        '会显示在确认框里给用户看,并记进审计日志。用用户的语言写,别复述命令本身。',
                },
            },
            required: ['tab_id', 'text', 'explanation'],
            additionalProperties: false,
        },
    },
    {
        name: 'await_enter',
        description:
            '挂起等待用户在指定标签页按下回车(插件永远不会代按),并在输出稳定后返回;单次最多约 30 秒。' +
            ' 典型用法:write_terminal 成功后立刻调用本工具,同一轮拿到 submitted / timed_out。' +
            ' submitted: true 表示已检测到回车;timed_out: true 表示约 30 秒内仍未按回车 —— 这不是错误,可再调一次继续等。' +
            ' 与白名单确认框无关:确认框超时是自动拒绝写入,本工具超时只是还没等到回车。' +
            ' 可选 include_output: true 时附带当前终端快照(需用户开启"允许读取终端内容")。' +
            ' 用户可在设置里关闭"允许等待响应"(默认关);关着时返回 wait_disabled,不会挂起。',
        inputSchema: {
            type: 'object',
            properties: {
                tab_id: { type: 'string', description: 'list_tabs 返回的标签页 id' },
                include_output: {
                    type: 'boolean',
                    description:
                        'true 则在 submitted 时附带 output 终端快照(与 read_terminal 同一套锚点/末尾 N 行逻辑)。' +
                        ' 读取关着时仍会报告 submitted,但带 read_disabled,不附内容。',
                },
            },
            required: ['tab_id'],
            additionalProperties: false,
        },
    },
    {
        name: 'upload_file',
        description:
            '使用 Tabby 原生 SFTP 功能，复用目标 SSH 标签已认证的连接，将运行 Tabby 的电脑上的单个文件上传到远端指定文件路径。传输在 Tabby 原生列表中显示进度和速度，可在列表中取消。目标文件存在时会替换它。local_path 不属于云端 MCP 客户端的文件系统；remote_path 是完整文件路径，不自动展开 ~。上传权限默认关闭，返回 upload_disabled 时不要重试，等待用户开启模型权限中的“上传文件”。',
        inputSchema: {
            type: 'object',
            properties: {
                tab_id: { type: 'string', description: 'list_tabs 返回的已连接 SSH 标签页 id' },
                local_path: {
                    type: 'string',
                    description: '运行 Tabby 的电脑上的源文件路径，建议使用绝对路径',
                },
                remote_path: {
                    type: 'string',
                    description: '远端目标文件的完整路径，包含文件名，父目录需已存在',
                },
                resume: {
                    type: 'boolean',
                    description:
                        '设为 true 开启断点上传：直接写入目标路径，中断后保留部分文件。重试时使用相同路径，核对远端前缀后追加剩余字节。默认 false，成功后替换目标。',
                },
            },
            required: ['tab_id', 'local_path', 'remote_path'],
            additionalProperties: false,
        },
    },
    {
        name: 'download_file',
        description:
            '使用 Tabby 原生 SFTP 功能，复用目标 SSH 标签已认证的连接，将远端单个文件下载到运行 Tabby 的电脑。传输在 Tabby 原生列表中显示进度和速度，可在列表中取消。成功后替换本地目标文件；失败或取消时保留已有目标文件。local_path 不属于云端 MCP 客户端的文件系统；remote_path 不自动展开 ~。下载权限默认关闭，返回 download_disabled 时不要重试，等待用户开启模型权限中的“下载文件”。',
        inputSchema: {
            type: 'object',
            properties: {
                tab_id: { type: 'string', description: 'list_tabs 返回的已连接 SSH 标签页 id' },
                remote_path: { type: 'string', description: '远端源文件的完整路径' },
                local_path: {
                    type: 'string',
                    description: '运行 Tabby 的电脑上的目标文件路径，包含文件名，父目录需已存在',
                },
            },
            required: ['tab_id', 'remote_path', 'local_path'],
            additionalProperties: false,
        },
    },
];
