import { BASE_SKILL_NAME, BASE_SKILL_PATH } from './base-skill';

export interface McpToolDefinition {
    name: string;
    description: string;
    inputSchema: any;
}

export const TOOL_DEFINITIONS: McpToolDefinition[] = [
    {
        name: 'list_tabs',
        description:
            '列出 Tabby 里所有终端标签页，含本地终端和 SSH 会话。返回的 id 用于终端及文件传输工具。',
        inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    },
    {
        name: 'list_profiles',
        description:
            '列出 Tabby 已有的 SSH 和本地终端配置，返回 id、名称、分组、类型及是否已打开，不返回连接参数或凭据。用 id 调用 open_tab。',
        inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    },
    {
        name: 'open_tab',
        description:
            '按 list_profiles 返回的配置 ID 在 Tabby 中打开终端。默认复用同配置标签，身份验证由 Tabby 处理。' +
            '返回 tab_id、reused、ready 和 connected。创建标签后连接可能仍在建立，不能据此认定已登录。已断开的旧标签可用 reconnect_tab。',
        inputSchema: {
            type: 'object',
            properties: {
                profile_id: {
                    type: 'string',
                    minLength: 1,
                    description: 'list_profiles 返回的 id，不能传地址、命令或配置对象',
                },
                reuse_existing: {
                    type: 'boolean',
                    default: true,
                    description: '优先复用已有标签，传 false 强制新开',
                },
            },
            required: ['profile_id'],
            additionalProperties: false,
        },
    },
    {
        name: 'reconnect_tab',
        description:
            '使用 Tabby 原生重连功能恢复指定已断开的终端标签页，例如 SSH 标签页。保留原标签页和 tab_id。' +
            '返回 reconnected 表示连接已恢复，already_connected 表示当前会话仍在线。' +
            '身份验证和连接提示由 Tabby 处理。返回 reconnect_failed 时请查看 Tabby 中的连接提示。',
        inputSchema: {
            type: 'object',
            properties: { tab_id: { type: 'string', description: 'list_tabs 返回的标签页 id' } },
            required: ['tab_id'],
            additionalProperties: false,
        },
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
        name: 'read_selection',
        description:
            '只读取指定标签页当前的鼠标选区，保留空白，不访问剪贴板。未选中时返回 has_selection: false。' +
            '超出单次读取行数时保留开头并标记 truncated。终端读取关闭时返回 read_disabled。',
        inputSchema: {
            type: 'object',
            properties: { tab_id: { type: 'string', description: 'list_tabs 返回的标签页 id' } },
            required: ['tab_id'],
            additionalProperties: false,
        },
    },
    {
        name: 'search_terminal',
        description:
            '在指定标签页保留的终端缓冲区中按字面关键词搜索，区分大小写。全屏程序只查当前画面。' +
            '返回 matches，含从 1 开始的缓冲行号、命中内容和上下文。所有结果合计受单次读取行数限制。' +
            '终端读取关闭时返回 read_disabled。',
        inputSchema: {
            type: 'object',
            properties: {
                tab_id: { type: 'string', description: 'list_tabs 返回的标签页 id' },
                keyword: { type: 'string', minLength: 1, description: '在行内查找的非空文本' },
                before: {
                    type: 'integer',
                    minimum: 0,
                    default: 0,
                    description: '命中前的上下文行数',
                },
                after: {
                    type: 'integer',
                    minimum: 0,
                    default: 0,
                    description: '命中后的上下文行数',
                },
                limit: {
                    type: 'integer',
                    minimum: 1,
                    default: 5,
                    description: '最多返回多少条命中',
                },
                direction: {
                    type: 'string',
                    enum: ['backward', 'forward'],
                    default: 'backward',
                    description: 'backward 从最新行向前查，forward 从最早行向后查',
                },
            },
            required: ['tab_id', 'keyword'],
            additionalProperties: false,
        },
    },
    {
        name: 'await_output',
        description:
            '等待指定标签页的输出。传 patterns 时先查最近一次写入行之后的输出，再等新内容；没有写入锚点时只等新内容。' +
            '命中返回 status: matched 和 matched_pattern，超时返回 timed_out: true。命中或静默均不能证明命令成功。' +
            '需要终端读取权限，关闭时返回 read_disabled。等待用户按回车请用 await_enter。',
        inputSchema: {
            type: 'object',
            properties: {
                tab_id: { type: 'string', description: 'list_tabs 返回的标签页 id' },
                patterns: {
                    type: 'array',
                    items: { type: 'string', minLength: 1 },
                    minItems: 1,
                    description:
                        '逐行匹配，任意一项命中即返回。例如 ["Started .*Application", "BUILD FAILURE"]',
                },
                regex: {
                    type: 'boolean',
                    default: true,
                    description: 'patterns 默认用正则表达式，false 按字面文本匹配',
                },
                condition: {
                    type: 'string',
                    enum: ['match', 'new_output', 'idle', 'disconnected', 'alt_screen_exit'],
                    description:
                        '有 patterns 默认 match，否则默认 new_output 等新输出。也可等静默 idle、断线 disconnected 或退出全屏 alt_screen_exit',
                },
                idle_ms: {
                    type: 'integer',
                    minimum: 1,
                    default: 1000,
                    description: 'idle 条件下需要持续无输出的毫秒数',
                },
                timeout: {
                    type: 'number',
                    exclusiveMinimum: 0,
                    default: 30,
                    description: '最长等待秒数，可用小数',
                },
                include_output: {
                    type: 'boolean',
                    default: false,
                    description: '命中或超时时附带受读取行数限制的 output 快照',
                },
            },
            required: ['tab_id'],
            additionalProperties: false,
        },
    },
    {
        name: 'write_terminal',
        description:
            '将单行文本填入目标终端，移除文本中的换行。默认由用户按回车。' +
            '需要在同一次写入中按回车时，显式传 submit: true。全局自动回车权限默认关闭，关闭时只填入命令。' +
            '写入成功后返回 auto_enter_allowed，表示写入时的全局自动回车权限，可用于决定下一次是否传 submit: true。' +
            ' 每次写入最多 3 条命令，优先写 1 条短命令。同一目的下，管道每段、分号、&&、|| 连接的命令，以及 sh -c 等内联脚本、循环体、命令替换中的命令，都逐条计数。' +
            '调用前必须先逐条向用户解释要做什么、为什么做，不能只填写 explanation 参数。' +
            '一行难以读懂时，即使未满 3 条也要拆开。等本批命令提交并确认结果后，再解释和写入下一批。' +
            ' submitted: false 时请用户按回车，需要等待时同一轮调用 await_enter。submitted: true 时已提交，可按需用 read_terminal 查看输出。' +
            ' 白名单外的命令默认会先弹确认框：用户点拒绝则不写入,返回 user_declined;' +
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
                        '单行命令文本，最多 3 条命令，管道各段及内联脚本中的命令分别计数，优先只写 1 条',
                },
                submit: {
                    type: 'boolean',
                    default: false,
                    description:
                        '显式请求在本次写入后按一次回车。全局自动回车权限关闭时只填入命令。',
                },
                explanation: {
                    type: 'string',
                    description:
                        '简述本批每条命令的目的及原因(例如"查看 8080 端口被哪个进程占用")；调用前还必须先向用户解释，不能用此参数代替。' +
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
            '挂起等待用户在指定标签页按下回车,并在输出稳定后返回;单次最多约 30 秒。' +
            ' 典型用法:write_terminal 返回 submitted: false 后调用本工具,同一轮拿到 submitted / timed_out。' +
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
    {
        name: 'list_skills',
        description: `列出 Tabby 共享技能目录中的 Markdown 文件和文件夹，不需要 tab_id。先读取「${BASE_SKILL_NAME}」（${BASE_SKILL_PATH}）了解目录用途与使用规则，再按任务选择具体技能。`,
        inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    },
    {
        name: 'read_skill',
        description:
            '读取共享技能目录中指定 Markdown 文件，返回正文及 revision。path 使用 list_skills 返回的相对路径。读取技能不执行其中命令；终端写入仍遵循用户回车与权限规则。',
        inputSchema: {
            type: 'object',
            properties: {
                path: {
                    type: 'string',
                    description: `技能目录下的相对 Markdown 文件路径，例如「${BASE_SKILL_NAME}」的 ${BASE_SKILL_PATH} 或用户技能 Debian.md`,
                },
            },
            required: ['path'],
            additionalProperties: false,
        },
    },
    {
        name: 'save_skill',
        description:
            '请求新增或修改共享技能目录中的 Markdown 文件。新技能默认直接按名称保存到根目录；用户指定子目录时，确认后按指定路径创建缺失的父目录。每次都在 Tabby 展示路径、修改说明与前后差异，只有用户确认后才写入；拒绝或调用取消时不保存。不记录修改历史。description 必须说明为什么修改及修改了什么；content 为完整文件正文。可传 read_skill 返回的 expected_revision 防止覆盖其他修改。',
        inputSchema: {
            type: 'object',
            properties: {
                path: {
                    type: 'string',
                    description:
                        '只给技能名称时直接用作根目录文件名，例如“创建 Debian”传 Debian.md（也可传 Debian）。用户指定子目录时传相对路径，例如 运维/Debian.md。更新时使用已有文件的原路径。',
                },
                content: { type: 'string', description: '确认后保存的完整 Markdown 正文' },
                description: {
                    type: 'string',
                    description: '向用户说明为什么修改、修改了什么，使用用户的语言',
                },
                expected_revision: {
                    type: 'string',
                    description:
                        '可选，read_skill 返回的 revision；当前文件变化时拒绝覆盖并要求重新读取',
                },
            },
            required: ['path', 'content', 'description'],
            additionalProperties: false,
        },
    },
];
