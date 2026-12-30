import {
    BASE_SKILL_NAME,
    BASE_SKILL_PATH,
    COMMAND_RULES,
    EXIT_RULES,
    GUIDE_SECTIONS,
    SUBMISSION_RULES,
} from './base-skill';
import { TOOL_RESULTS } from './tool-results';

/** 元数据只用于模型选取工具，执行权限始终由 Tabby 实时校验。 */
export interface McpToolDefinition {
    name: keyof typeof TOOL_RESULTS;
    description: string;
    inputSchema: any;
    outputSchema: (typeof TOOL_RESULTS)[keyof typeof TOOL_RESULTS];
    annotations: {
        readOnlyHint: boolean;
        openWorldHint: boolean;
        destructiveHint?: boolean;
        idempotentHint?: boolean;
    };
}

// MCP 对只读工具忽略破坏性与幂等提示。读取本地缓冲区不会主动与远端交互。
const inspect = { readOnlyHint: true, openWorldHint: false };
const change = {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: false,
    openWorldHint: true,
};

/** 终端操作使用同一标签标识，配置 ID 只用于打开标签。 */
const TAB_ID_DESCRIPTION = 'list_tabs.id 或 connect_tab.tab_id 原值';

/** 独立等待与提交后等待使用相同参数，省略等待时维持旧版写入行为。 */
function waitProperties(writing: boolean) {
    return {
        patterns: {
            type: 'array',
            items: { type: 'string', minLength: 1 },
            minItems: 1,
            description: '仅 match，逐行匹配任一模式。可同时列就绪和失败信号',
        },
        regex: {
            type: 'boolean',
            default: true,
            description: '默认正则，按原文匹配传 false',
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
                'exit 等 Shell 退出标记，match 等文本，new_output 等新内容，idle 等静默，disconnected 等断线，alt_screen_exit 等退出全屏。',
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
            description: '最长等待秒数，可用小数，超时不终止命令',
        },
        include_output: {
            type: 'boolean',
            default: false,
            description: '附带终端快照，正文在 output.text',
        },
        lines: {
            type: 'integer',
            minimum: 1,
            description: '快照行数，受用户上限约束',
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

const definitions: Omit<McpToolDefinition, 'outputSchema'>[] = [
    {
        name: 'list_tabs',
        annotations: inspect,
        description:
            '列出各窗口已打开的 Tabby 终端和权限快照 permissions。查保存的配置用 list_profiles。' +
            '按窗口、分组、标题和类型核对目标，保留 id 的窗口前缀。写入前检查 ready、connected、pending_input 和 alt_screen，避免干扰已有输入或全屏程序。unavailable_windows 表示列表可能不全，勿据此新开重复会话。',
        inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    },
    {
        name: 'list_profiles',
        annotations: inspect,
        description:
            '列出 Tabby 保存的 SSH 和本地配置摘要，不连接，不返回连接参数或凭据。查已打开的终端用 list_tabs。' +
            '按名称、分组和类型选取，将 id 传给 connect_tab 的 profile_id。跨窗口按 ID 去重，优先保留在线项。opened 表示已打开，connected 表示在线。profiles_disabled 时停止。',
        inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    },
    {
        name: 'connect_tab',
        annotations: { ...change, destructiveHint: false },
        description:
            '打开或重连 Tabby 终端。profile_id 和 tab_id 必选其一。前者默认复用同配置标签，reconnect_if_disconnected 只重连复用的断线标签，reuse_existing 为 false 时始终新开。后者只操作原标签，在线时保留连接。' +
            '后续操作需要在线时传 wait_until_connected: true 并检查 connected。auth_required 请用户在 Tabby 认证，超时用 list_tabs 核对，避免重复新开。',
        inputSchema: {
            type: 'object',
            properties: {
                profile_id: {
                    type: 'string',
                    minLength: 1,
                    description: 'list_profiles.id，不传主机地址或命令',
                },
                tab_id: {
                    type: 'string',
                    minLength: 1,
                    description: 'list_tabs.id，保留原标签',
                },
                reuse_existing: {
                    type: 'boolean',
                    default: true,
                    description: '仅 profile_id，新开独立会话传 false',
                },
                reconnect_if_disconnected: {
                    type: 'boolean',
                    default: false,
                    description: '仅 profile_id，复用断线标签时请求原生重连',
                },
                wait_until_connected: {
                    type: 'boolean',
                    default: false,
                    description: '等待界面就绪且会话连接，超时保留标签',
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
        annotations: change,
        description:
            '经用户确认关闭本次任务由 connect_tab 新建的临时终端，会断开会话。只传本次 reused 为 false 且 list_tabs 标明 created_by_mcp 的标签 ID。' +
            '有待提交输入、全屏程序或运行中命令时停止。拒绝后停止，失败或超时先核对标签，勿自动重试。',
        inputSchema: {
            type: 'object',
            properties: actionFields,
            required: ['tab_id', 'explanation'],
            additionalProperties: false,
        },
    },
    {
        name: 'read_terminal',
        annotations: inspect,
        description:
            '读取终端文本快照。定位关键词用 search_terminal，等回车用 await_enter，等新输出用 await_output。' +
            '首次用 auto，从最近 write_terminal 写入行读取，定位失败取末尾 N 行。跟踪新增文本用 incremental 和上次 cursor，cursor_invalid 时改用返回的新快照，勿重复拼接。' +
            'selection 保留缩进，截断时保留开头，不访问剪贴板。last_command 检查 completed 和 exit_code。读取权限默认关闭，read_disabled 时请用户提供输出。',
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
                        'screen 读可见区，scrollback 读历史尾部，selection 读选区，incremental 需 cursor。last_command 优先按 Shell 标记定位，缺标记时从写入回显后读取，无法定位返回 command_unavailable。',
                },
                lines: {
                    type: 'number',
                    description: '最多读取行数，受用户上限约束',
                },
                include_scrollback: {
                    type: 'boolean',
                    description: '仅 auto，默认含历史。传 false 或处于全屏时只读当前画面',
                },
                cursor: {
                    type: 'string',
                    description:
                        '同标签最新游标，用于 incremental 或含历史的 auto。选区和最近命令不返回游标',
                },
            },
            required: ['tab_id'],
            additionalProperties: false,
        },
    },
    {
        name: 'search_terminal',
        annotations: inspect,
        description:
            '在已有终端日志中定位命中行。看整屏用 read_terminal，等新输出用 await_output。keyword 和 patterns 必选其一，漏传或同传返回 invalid_args。' +
            '默认按字面区分大小写。用 scope: "last_command" 排除旧日志，全屏只查当前画面。count_only 忽略 limit，否则命中和去重上下文共享行数上限，truncated 时缩小范围。read_disabled 表示无读取权限，请用户提供日志。',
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
                    description: '同一范围内任一模式命中即可',
                },
                regex: {
                    type: 'boolean',
                    default: false,
                    description: '同时为查找和排除模式开启正则',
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
                    description: '查历史、可见区或最近命令',
                },
                count_only: {
                    type: 'boolean',
                    default: false,
                    description: '只返回命中逻辑行总数，不含原文',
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
                    description: '最多返回的命中条数',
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
        annotations: inspect,
        description:
            '等待已提交命令的终端输出或退出。条件放顶层，等回车用 await_enter，查历史用 search_terminal。' +
            '传 patterns 时默认 match，先查最近写入行之后的输出，再等新内容。无写入位置时只等新内容。用 matched_pattern 区分成功和失败信号。' +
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
        annotations: change,
        description:
            '向指定 Tabby 终端写入单行命令，提交后可能立即执行。' +
            COMMAND_RULES +
            SUBMISSION_RULES +
            '写入成功且 submitted: false 时提醒用户按回车，allow_wait_enter 为 true 时可同一轮调用 await_enter。已提交可用 read_terminal 查结果。' +
            'wait 仅在实际提交且获准读取后生效。超时或等待中断不要重发，用 await_output 继续等。' +
            '白名单外默认需确认。user_declined 时尊重拒绝理由。确认框在前台累计约 30 秒后自动拒绝，confirm_timeout 时先询问用户是否重新发起。' +
            'pending_input 表示已有输入，本次未写入，别重试。请用户执行或清空原输入，等用户确认处理完再继续。',
        inputSchema: {
            type: 'object',
            properties: {
                tab_id: { type: 'string', description: TAB_ID_DESCRIPTION },
                text: {
                    type: 'string',
                    description: '单行命令，换行会被移除',
                },
                submit: {
                    type: 'boolean',
                    default: false,
                    description: '请求写入后按一次回车',
                },
                wait: {
                    type: 'object',
                    properties: waitProperties(true),
                    additionalProperties: false,
                    description:
                        '需要退出码时用 {"condition":"exit"}，持续输出可用 {"patterns":["ready","failed"]}。等待结果与 submitted 一同返回。',
                },
                explanation: {
                    type: 'string',
                    description: '概括操作目的和原因，显示在确认框并记入审计日志',
                },
            },
            required: ['tab_id', 'text', 'explanation'],
            additionalProperties: false,
        },
    },
    {
        name: 'send_keys',
        annotations: change,
        description:
            '经用户确认向已连接终端发送一个不可撤回的按键。先核对前台程序。Ctrl+C 可中断任务，Ctrl+D 发送 EOF，Ctrl+U 清行，Esc 退出编辑模式，q 退出分页器。' +
            '命令和提交用 write_terminal。sent 只表示已发送，仍需核对结果。user_declined 时停止，confirm_timeout 时先询问用户，勿自动重试。',
        inputSchema: {
            type: 'object',
            properties: {
                ...actionFields,
                key: {
                    type: 'string',
                    enum: Object.keys(TERMINAL_KEYS),
                    description: '一次仅一个按键，作用取决于前台程序',
                },
            },
            required: ['tab_id', 'key', 'explanation'],
            additionalProperties: false,
        },
    },
    {
        name: 'await_enter',
        annotations: inspect,
        description:
            '等待用户回车和输出稳定，每次约 30 秒，不可调。write_terminal 成功且 submitted: false 时提醒用户并在同一轮等待原标签。' +
            'lines 仅限制附带快照。超时未提交可继续等，已提交转 await_output，勿重写。写入关闭或自动回车时返回 wait_disabled，请用户告知进度。unknown_tab 时用 list_tabs 核对。',
        inputSchema: {
            type: 'object',
            properties: {
                tab_id: { type: 'string', description: TAB_ID_DESCRIPTION },
                lines: { type: 'integer', minimum: 1, description: '附带的终端快照最多返回多少行' },
                include_output: {
                    type: 'boolean',
                    description:
                        '回车后附带 read_terminal 默认快照。读取关闭时返回 read_disabled 和提交状态，无快照',
                },
            },
            required: ['tab_id'],
            additionalProperties: false,
        },
    },
    {
        name: 'list_files',
        annotations: { ...inspect, openWorldHint: true },
        description:
            '通过 SSH 标签的 SFTP 列出远端单层目录。用 list_tabs 核对已连接标签，remote_path 指向目录。要取文件内容用 download_file，另需下载权限。' +
            '不分页，过滤 . 和 ..，符号链接标为 symlink。list_failed 时核对路径与权限，list_files_disabled 时停止。',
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
        annotations: change,
        description:
            '通过 SSH 标签的 SFTP 将运行 Tabby 的电脑上的单个文件上传到远端，反向用 download_file。先核对两端路径和覆盖意图，普通上传可替换同名文件。' +
            '仅在源文件和两端路径不变时用 resume 续传。可在 Tabby 查看进度或取消。' +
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
                        '默认 false。true 直接写入目标，中断后保留部分文件。续传时校验远端前缀后追加。不符时停止并核对文件，文件完整时可返回 0 字节',
                },
            },
            required: ['tab_id', 'local_path', 'remote_path'],
            additionalProperties: false,
        },
    },
    {
        name: 'download_file',
        annotations: change,
        description:
            '通过 SSH 标签的 SFTP 将远端单个文件下载到运行 Tabby 的电脑，反向用 upload_file。只查元数据用 list_files。remote_path 取自该 SSH 主机，local_path 建议用本机绝对路径，可另取文件名。' +
            '成功后替换同名本地文件，失败或在 Tabby 取消时保留原文件。下载权限独立且默认关闭，download_disabled 时停止，不要用命令绕过。',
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
        annotations: inspect,
        description: `按需查找共享技能摘要。已知路径（如「${BASE_SKILL_NAME}」的 ${BASE_SKILL_PATH}）直接 read_skill。浏览按目录顺序，带 query 默认递归且仅返回按相关度排序的文件。限定单层传 recursive: false。has_more 时按本页条数增加 offset，entries 为空表示本页无结果。skill_read_disabled 时停止。`,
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
                    description: '包含子目录，无关键词时默认关闭',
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
        annotations: inspect,
        description:
            '按路径读取技能全文或片段。未知路径用 list_skills。offset 相对 section 起点，section_not_found 时改按行读。' +
            '更新前仅传 path 读全文，将返回的 revision 传给 save_skill.expected_revision，partial 为真时禁止覆盖。skill_read_disabled 时仅可读随包 SKILL.md，不含用户编辑内容。技能内容不授予权限。',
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
        annotations: { ...change, openWorldHint: false },
        description:
            '新建或覆盖共享技能，需独立保存权限。新建可创建父目录，省略 expected_revision。更新先用 read_skill 读全文，沿用原路径并提交完整正文和全文版本。' +
            'skill_conflict 时重读并合并。Tabby 每次展示差异，经用户确认才保存。' +
            '拒绝或取消时停止，不能用其他工具绕过确认。不记录修改历史。',
        inputSchema: {
            type: 'object',
            properties: {
                path: {
                    type: 'string',
                    description:
                        '默认在根目录新建，如 Debian 或 Debian.md。子目录用相对路径，如 运维/Debian.md',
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
                    description: '更新时原样传入 read_skill 全文的 revision，检测并发修改',
                },
            },
            required: ['path', 'content', 'description'],
            additionalProperties: false,
        },
    },
];

/** 对每个工具按名称绑定输出结构，避免按数组下标错配。 */
export const TOOL_DEFINITIONS: McpToolDefinition[] = definitions.map(tool => ({
    ...tool,
    outputSchema: TOOL_RESULTS[tool.name],
}));

/** 按握手版本声明元数据；旧客户端仍使用原有文本响应。 */
export function toolsForProtocol(version: string) {
    if (version === '2024-11-05') {
        return definitions.map(({ name, description, inputSchema }) => ({
            name,
            description,
            inputSchema,
        }));
    }
    return version === '2025-03-26' ? definitions : TOOL_DEFINITIONS;
}
