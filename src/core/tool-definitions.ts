import {
    BASE_SKILL_NAME,
    BASE_SKILL_PATH,
    COMMAND_RULES,
    EXIT_RULES,
    GUIDE_SECTIONS,
    SUBMISSION_RULES,
} from './base-skill';

export interface McpToolDefinition {
    name: string;
    description: string;
    inputSchema: any;
}

/** 终端操作使用同一标签标识，配置 ID 只用于打开标签。 */
const TAB_ID_DESCRIPTION = '原样传入 list_tabs 的 id 或 connect_tab 的 tab_id';

/** 独立等待与提交后等待使用相同参数，省略等待时维持旧版写入行为。 */
function waitProperties(writing: boolean) {
    return {
        patterns: {
            type: 'array',
            items: { type: 'string', minLength: 1 },
            minItems: 1,
            description:
                '仅用于 match，逐行匹配，任一模式命中即返回。可同时列出就绪和失败信号，按 matched_pattern 判断命中项',
        },
        regex: {
            type: 'boolean',
            default: true,
            description: '等待默认使用正则表达式。匹配包含特殊符号的原文时传 false',
        },
        condition: {
            type: 'string',
            enum: [
                'match',
                'new_output',
                'idle',
                'disconnected',
                'alt_screen_exit',
                'exit',
                ...(writing ? ['none'] : []),
            ],
            description:
                (writing
                    ? '有 patterns 默认 match，否则默认 none。'
                    : '有 patterns 默认 match，否则默认 new_output。') +
                'exit 等 Shell 退出标记，exit_code 为 null 表示未知。match 等指定文本，new_output 等新内容，idle 仅等静默，disconnected 等断线，alt_screen_exit 等退出全屏。',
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
            description: '本次等待的最长秒数，可用小数。超时不会终止或重新执行命令',
        },
        include_output: {
            type: 'boolean',
            default: false,
            description: '需要同时查看终端快照时开启，正文在 output.text，受读取行数上限约束',
        },
        lines: {
            type: 'integer',
            minimum: 1,
            description: '附带快照的最大行数，受用户设置上限约束',
        },
    };
}

/** 仅允许单个已知按键。提交命令仍由 write_terminal 的回车权限控制。 */
export const TERMINAL_KEYS = {
    'Ctrl+C': '\x03',
    'Ctrl+D': '\x04',
    'Ctrl+U': '\x15',
    Esc: '\x1b',
    q: 'q',
} as const;

/** 影响当前会话的操作在确认窗口显示目标和原因。 */
const actionFields = {
    tab_id: { type: 'string', description: TAB_ID_DESCRIPTION },
    explanation: { type: 'string', minLength: 1, description: '向用户说明本次操作的目的和原因' },
};

/** 转发和宿主均校验目标，避免客户端忽略 JSON Schema 后误开新标签。 */
export function validConnectTarget(args: { profile_id?: unknown; tab_id?: unknown }): boolean {
    if ((args?.profile_id === undefined) === (args?.tab_id === undefined)) return false;
    const id = args.profile_id === undefined ? args.tab_id : args.profile_id;
    return typeof id === 'string' && !!id.trim();
}

export const TOOL_DEFINITIONS: McpToolDefinition[] = [
    {
        name: 'list_tabs',
        description:
            '返回全局权限快照 permissions 和终端列表 tabs。created_by_mcp 标识由 MCP 新建的终端。按窗口、分组、标题和类型核对目标，将 id 原样传作 tab_id。' +
            'ready 表示界面就绪，connected 表示会话已连接。写入前检查 pending_input 和 alt_screen，避免干扰已有输入或全屏程序。ai_activity 只反映智能体读写活动，空值不能证明命令已结束。',
        inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    },
    {
        name: 'list_profiles',
        description:
            '用户要求连接未打开的终端时，按名称、分组和类型查找已保存的 SSH 或本地配置。' +
            '返回是否已打开和在线，配置 id 仅用作 connect_tab 的 profile_id。查找已有终端用 list_tabs。不会返回连接参数或凭据。',
        inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    },
    {
        name: 'connect_tab',
        description:
            'profile_id 和 tab_id 必须且只能传一个。按 profile_id 打开并默认复用，按 tab_id 仅重连原标签，在线时保留连接。检查返回的 tab_id、reused、ready 和 connected，界面就绪不代表登录成功。' +
            '需要等待连接时传 wait_until_connected: true。auth_required 请用户在 Tabby 认证，超时后用 list_tabs 核对原标签，避免重复新开。',
        inputSchema: {
            type: 'object',
            properties: {
                profile_id: {
                    type: 'string',
                    minLength: 1,
                    description: '原样传入 list_profiles 的配置 id，不传 tab_id、主机地址或命令',
                },
                tab_id: {
                    type: 'string',
                    minLength: 1,
                    description: '原样传入已有标签的 id，不能同时传 profile_id',
                },
                reuse_existing: {
                    type: 'boolean',
                    default: true,
                    description:
                        '仅用于 profile_id。默认复用同配置标签，需要单独的新会话时传 false',
                },
                reconnect_if_disconnected: {
                    type: 'boolean',
                    default: false,
                    description:
                        '仅用于 profile_id。复用已断线标签时请求原生重连，不干预正在建立的连接',
                },
                wait_until_connected: {
                    type: 'boolean',
                    default: false,
                    description: '等到界面就绪且会话连接，或返回认证、断线等状态。超时保留标签',
                },
                timeout: {
                    type: 'number',
                    exclusiveMinimum: 0,
                    default: 30,
                    description: '打开标签后等待连接或重连的最长秒数',
                },
            },
            oneOf: [{ required: ['profile_id'] }, { required: ['tab_id'] }],
            additionalProperties: false,
        },
    },
    {
        name: 'close_tab',
        description:
            '清理本次任务通过 connect_tab 新建的临时终端。不要关闭复用的标签。用户确认后只关闭指定终端，遇到待提交输入、全屏程序或运行中命令时停止。',
        inputSchema: {
            type: 'object',
            properties: actionFields,
            required: ['tab_id', 'explanation'],
            additionalProperties: false,
        },
    },
    {
        name: 'read_terminal',
        description:
            '读取终端纯文本。source: "selection" 只读取选区并保留缩进，不访问剪贴板。has_selection: false 表示未选中，truncated 表示仅保留开头。默认从最近一次 write_terminal 写入行读取，无法定位时取末尾 N 行，始终受单次读取上限约束。' +
            '只看最近命令用 source: "last_command"，检查 completed 和 exit_code。跟踪新增内容用最新 cursor，cursor_invalid 表示已回退到可能重复的快照。' +
            'alt_screen 为 true 时看到的是全屏程序画面。等用户回车用 await_enter，等结果用 await_output。读取默认关闭，read_disabled 时请用户粘贴输出。',
        inputSchema: {
            type: 'object',
            properties: {
                tab_id: { type: 'string', description: TAB_ID_DESCRIPTION },
                source: {
                    type: 'string',
                    enum: [
                        'auto',
                        'screen',
                        'scrollback',
                        'selection',
                        'last_command',
                        'incremental',
                    ],
                    default: 'auto',
                    description:
                        'auto 从写入行或历史尾部读取，screen 读可见区，scrollback 读历史尾部，selection 读选区，incremental 需 cursor。last_command 优先按 Shell 标记定位，缺标记时从写入回显后读取，无法定位返回 command_unavailable。',
                },
                lines: {
                    type: 'number',
                    description: '最多读取的行数，默认受「单次读取行数」限制。只需末尾摘要时可调小',
                },
                include_scrollback: {
                    type: 'boolean',
                    description: '仅用于 auto。默认包含回滚历史，false 只读当前可见区',
                },
                cursor: {
                    type: 'string',
                    description:
                        '原样传入同一标签最新的 cursor，用于 incremental 或包含历史的 auto。cursor_invalid 时使用新快照，避免重复拼接。选区和最近命令不返回游标',
                },
            },
            required: ['tab_id'],
            additionalProperties: false,
        },
    },
    {
        name: 'search_terminal',
        description:
            '在已有输出中定位日志，等后续信号用 await_output。keyword 和 patterns 二选一，默认按字面区分大小写。' +
            '只要总数用 count_only，查本次命令用 scope: "last_command"。matches 含从 1 开始的缓冲行号、命中内容和去重上下文。' +
            'truncated 表示结果不完整。全屏下只能查当前画面，读取关闭时返回 read_disabled。',
        inputSchema: {
            type: 'object',
            properties: {
                tab_id: { type: 'string', description: TAB_ID_DESCRIPTION },
                keyword: {
                    type: 'string',
                    minLength: 1,
                    description: '查一个模式时用 keyword，多模式改用 patterns',
                },
                patterns: {
                    type: 'array',
                    minItems: 1,
                    items: { type: 'string', minLength: 1 },
                    description: '在同一范围搜索多个模式，任一命中即可，与 keyword 互斥',
                },
                regex: {
                    type: 'boolean',
                    default: false,
                    description: '搜索默认按字面匹配，true 为查找和排除模式启用正则表达式',
                },
                ignore_case: { type: 'boolean', default: false, description: '忽略大小写' },
                exclude: {
                    type: 'array',
                    minItems: 1,
                    items: { type: 'string', minLength: 1 },
                    description: '排除包含任意指定模式的行',
                },
                scope: {
                    type: 'string',
                    enum: ['scrollback', 'screen', 'last_command'],
                    default: 'scrollback',
                    description:
                        'scrollback 查保留历史，screen 查可见区，last_command 限定最近命令，避免旧日志干扰',
                },
                count_only: {
                    type: 'boolean',
                    default: false,
                    description: '仅返回全部命中逻辑行数 count，不返回原文，不受 limit 限制',
                },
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
                    description: '最多返回的命中条数，含上下文的总行数仍受设置上限约束',
                },
                direction: {
                    type: 'string',
                    enum: ['backward', 'forward'],
                    default: 'backward',
                    description: 'backward 从最新行向前查，forward 从最早行向后查',
                },
            },
            required: ['tab_id'],
            additionalProperties: false,
        },
    },
    {
        name: 'await_output',
        description:
            '在命令已提交后等待结果，条件参数放在顶层。等用户回车用 await_enter，查历史用 search_terminal。' +
            'match 先查最近写入行之后的输出，再等新内容。无写入位置时只等新内容。检查 matched_pattern 区分成功和失败信号。' +
            EXIT_RULES +
            '超时可继续等同一命令，不要重发。superseded 或 disconnected 时重新核对会话。读取关闭时返回 read_disabled。',
        inputSchema: {
            type: 'object',
            properties: {
                tab_id: { type: 'string', description: TAB_ID_DESCRIPTION },
                ...waitProperties(false),
            },
            required: ['tab_id'],
            additionalProperties: false,
        },
    },
    {
        name: 'write_terminal',
        description:
            COMMAND_RULES +
            SUBMISSION_RULES +
            '写入成功且 submitted: false 时提醒用户按回车，allow_wait_enter 为 true 时可同一轮调用 await_enter。已提交可用 read_terminal 查结果。' +
            '可传 wait 等退出或输出。已提交后超时或等待中断都不要重发，核对原命令后用 await_output 继续等。' +
            '白名单外默认需确认。user_declined 时尊重拒绝理由。确认框在前台累计约 30 秒后自动拒绝，confirm_timeout 时先询问用户是否重新发起。' +
            'pending_input 表示已有输入，本次未写入，别重试。请用户执行或清空原输入，等用户确认处理完再继续。',
        inputSchema: {
            type: 'object',
            properties: {
                tab_id: { type: 'string', description: TAB_ID_DESCRIPTION },
                text: {
                    type: 'string',
                    description:
                        '只传单行命令，换行会被移除。优先 1 条，最多 3 条，管道各段及内联脚本中的命令分别计数',
                },
                submit: {
                    type: 'boolean',
                    default: false,
                    description:
                        '请求写入后按一次回车。默认 false，是否实际发出回车看返回的 submitted',
                },
                wait: {
                    type: 'object',
                    properties: waitProperties(true),
                    additionalProperties: false,
                    description:
                        '仅实际提交且获准读取才等待。需要退出码时用 {"condition":"exit"}，持续输出可用 {"patterns":["ready","failed"]}。等待结果与 submitted 一同返回。',
                },
                explanation: {
                    type: 'string',
                    description:
                        '用用户的语言概括已在对话中逐条说明的目的和原因。内容显示在确认框并记入审计日志，避免只复述命令。',
                },
            },
            required: ['tab_id', 'text', 'explanation'],
            additionalProperties: false,
        },
    },
    {
        name: 'send_keys',
        description:
            '向已连接的终端发送一个按键，需用户确认。Ctrl+C 中断，Ctrl+D 发送 EOF，Ctrl+U 清行，Esc 退出编辑模式，q 退出分页器。先核对前台程序，发送成功后仍需核对结果。不能发送回车或命令文本。',
        inputSchema: {
            type: 'object',
            properties: {
                ...actionFields,
                key: {
                    type: 'string',
                    enum: Object.keys(TERMINAL_KEYS),
                    description: '一次发送一个按键',
                },
            },
            required: ['tab_id', 'key', 'explanation'],
            additionalProperties: false,
        },
    },
    {
        name: 'await_enter',
        description:
            'write_terminal 写入成功且 submitted: false 时，提醒用户按回车并在同一轮调用。等待回车和输出稳定，单次约 30 秒。' +
            '先看 submitted。为 false 且 timed_out: true 可继续等回车，不要重新写入。为 true 表示已检测到回车，即使超时也转用 await_output 等结果。' +
            '仅在开启写入并选择等待回车时可用，自动回车模式下不可用。wait_disabled 时不会挂起，请用户告知执行进度。',
        inputSchema: {
            type: 'object',
            properties: {
                tab_id: { type: 'string', description: TAB_ID_DESCRIPTION },
                lines: { type: 'integer', minimum: 1, description: '附带的终端快照最多返回多少行' },
                include_output: {
                    type: 'boolean',
                    description:
                        '检测到回车后附带与 read_terminal 默认范围相同的 output 快照。读取关闭时仍会报告 submitted，但带 read_disabled 且无快照。',
                },
            },
            required: ['tab_id'],
            additionalProperties: false,
        },
    },
    {
        name: 'list_files',
        description:
            '通过已连接 SSH 标签的 SFTP 列出远端目录，返回名称、类型、字节数和修改时间。目录浏览独立授权，list_files_disabled 时停止。',
        inputSchema: {
            type: 'object',
            properties: {
                tab_id: { type: 'string', description: TAB_ID_DESCRIPTION },
                remote_path: {
                    type: 'string',
                    minLength: 1,
                    description: '远端目录路径，不展开 ~',
                },
            },
            required: ['tab_id', 'remote_path'],
            additionalProperties: false,
        },
    },
    {
        name: 'upload_file',
        description:
            '复用已连接 SSH 标签的 SFTP，把运行 Tabby 的电脑上的单个文件上传到远端，无需回车。核对路径和覆盖意图，普通上传可替换同名文件。' +
            '仅在需要断点上传时传 resume: true，bytes_transferred 只计本次传输量。可在 Tabby 查看进度或取消。' +
            '上传权限独立且默认关闭，upload_disabled 时停止，不要改用终端命令绕过。',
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
                    description: '远端目标文件的完整路径，包含文件名，父目录需已存在，不展开 ~',
                },
                resume: {
                    type: 'boolean',
                    description:
                        '默认 false。true 直接写入目标，中断后保留部分文件。续传时保持源文件和路径不变，校验远端前缀后追加。前缀不符时停止上传并核对文件，文件已完整时可返回 0 字节',
                },
            },
            required: ['tab_id', 'local_path', 'remote_path'],
            additionalProperties: false,
        },
    },
    {
        name: 'download_file',
        description:
            '复用已连接 SSH 标签的 SFTP，将远端单个文件下载到运行 Tabby 的电脑，无需回车。成功后替换同名本地文件，失败或取消保留原文件。' +
            '可在 Tabby 查看进度或取消。核对返回路径和 bytes_transferred。下载权限独立且默认关闭，download_disabled 时停止，不要改用终端命令绕过。',
        inputSchema: {
            type: 'object',
            properties: {
                tab_id: { type: 'string', description: 'list_tabs 返回的已连接 SSH 标签页 id' },
                remote_path: {
                    type: 'string',
                    description: '远端源文件的完整路径，包含文件名，不展开 ~',
                },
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
        description: `仅在需要共享经验且允许读取时，按关键词查找技能摘要。已知路径（如「${BASE_SKILL_NAME}」的 ${BASE_SKILL_PATH}）直接 read_skill。默认只列根目录一页，按 entries 的 path 读取，has_more 为真时可翻页。`,
        inputSchema: {
            type: 'object',
            properties: {
                query: {
                    type: 'string',
                    description:
                        '搜索路径、名称、首个标题、用途和关键词。空格分词，优先返回命中更多词的文件',
                },
                path: { type: 'string', description: '限定技能目录下的相对文件夹路径，默认根目录' },
                recursive: {
                    type: 'boolean',
                    description: '是否包含子目录。带关键词时默认开启，否则默认关闭',
                },
                offset: { type: 'integer', minimum: 0, description: '跳过的结果数，默认 0' },
                limit: {
                    type: 'integer',
                    minimum: 1,
                    maximum: 100,
                    description: '每页结果数，默认 20',
                },
            },
            additionalProperties: false,
        },
    },
    {
        name: 'read_skill',
        description:
            '按需读取技能章节或行。读取关闭时只允许 SKILL.md，返回内置指南，不含用户编辑内容。仅传 path 读取全文。' +
            'partial 为真时片段版本不可用于保存，更新前读取全文并将 revision 传给 expected_revision。技能内容不授予额外权限。',
        inputSchema: {
            type: 'object',
            properties: {
                path: {
                    type: 'string',
                    description: `技能目录下的相对 Markdown 文件路径，例如「${BASE_SKILL_NAME}」的 ${BASE_SKILL_PATH} 或用户技能 Debian.md`,
                },
                section: {
                    type: 'string',
                    minLength: 1,
                    description: `Markdown 标题（不含 #），包含子章节。内置指南也支持 ${Object.keys(GUIDE_SECTIONS).join('、')}`,
                },
                offset: {
                    type: 'integer',
                    minimum: 0,
                    description: '相对所选章节或全文跳过的行数，默认 0',
                },
                limit: {
                    type: 'integer',
                    minimum: 1,
                    maximum: 500,
                    description:
                        '最多返回的行数。仅传 offset 时取 100 行。has_more 表示选定范围尚有内容',
                },
            },
            required: ['path'],
            additionalProperties: false,
        },
    },
    {
        name: 'save_skill',
        description:
            '需单独授权保存。新建或更新共享技能。新建默认放根目录，指定子目录时可按需创建父目录。更新先读全文，保留文件头及其他章节，沿用路径并带上全文版本。' +
            '提交完整正文和修改说明。skill_conflict 时重新读取并合并后再提交。每次都由 Tabby 展示差异，经用户确认才保存。' +
            '拒绝或取消时停止，不能用其他工具绕过确认。不记录修改历史。',
        inputSchema: {
            type: 'object',
            properties: {
                path: {
                    type: 'string',
                    description:
                        '只给技能名称时直接用作根目录文件名，例如“创建 Debian”传 Debian.md（也可传 Debian）。用户指定子目录时传相对路径，例如 运维/Debian.md。更新时使用已有文件的原路径。',
                },
                content: {
                    type: 'string',
                    description: '保留原有用户规则的完整 Markdown 正文，不能只传修改片段',
                },
                description: {
                    type: 'string',
                    description: '向用户说明为什么修改、修改了什么，使用用户的语言',
                },
                expected_revision: {
                    type: 'string',
                    description:
                        '修改已有文件时原样传入 read_skill 返回的 revision，可检测并发修改。skill_conflict 时重新读取并合并',
                },
            },
            required: ['path', 'content', 'description'],
            additionalProperties: false,
        },
    },
];
