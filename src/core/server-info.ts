import {
    BASE_SKILL_NAME,
    BASE_SKILL_PATH,
    COMMAND_RULES,
    EXIT_RULES,
    SUBMISSION_RULES,
} from './base-skill';

export const VERSION = '0.7.2';

function sparkIcon(stroke: string): string {
    const svg =
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="2 2 20 20" fill="none"' +
        ` stroke="${stroke}" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">` +
        '<path d="M12 3 14.5 9.5 21 12 14.5 14.5 12 21 9.5 14.5 3 12 9.5 9.5Z"/>' +
        '</svg>';
    return 'data:image/svg+xml,' + encodeURIComponent(svg);
}

export const SERVER_INFO = {
    name: 'tabby-mcp-jc',
    version: VERSION,
    icons: [
        { src: sparkIcon('#1f2328'), mimeType: 'image/svg+xml', sizes: ['any'], theme: 'light' },
        { src: sparkIcon('#e6edf3'), mimeType: 'image/svg+xml', sizes: ['any'], theme: 'dark' },
    ],
};

/** 初始化时提供选工具和处理返回值的最短路径，参数示例与完整流程见内置指南。 */
export const SERVER_INSTRUCTIONS = `
通过 Tabby 操作用户指定的终端。开始相关操作前，调用 read_skill(path: "${BASE_SKILL_PATH}") 阅读「${BASE_SKILL_NAME}」，再用 list_skills 查找并读取相关技能。以当前客户端暴露的工具和参数为准。

定位会话
- list_tabs 核对窗口、分组、标题和类型。原样使用 id 作为 tab_id。核对 ready、connected 和 pending_input，避免同时向同一标签写入。ai_activity 只表示智能体活动，不能据此判断命令是否结束。
- 按用户要求连接未打开的终端时，用 list_profiles 的 id 作为 open_tab 的 profile_id，默认复用。需要等待连接可传 wait_until_connected: true。auth_required 请用户在 Tabby 认证，超时先复查原标签。已断线的标签用 reconnect_tab。
- tabby_not_running 时请用户打开 Tabby 并确认插件已启用。

先选择读取范围
- 选区用 read_selection，已有日志用 search_terminal，最近命令用 read_terminal 的 source: "last_command"。跟踪新增内容用最新 cursor，cursor_invalid 表示快照可能重复。alt_screen 为 true 时先查看全屏程序画面，避免发送 Shell 命令。

写入与等待
- ${COMMAND_RULES}
- ${SUBMISSION_RULES}白名单外默认需确认。pending_input 时请用户处理原有输入。user_declined 时尊重拒绝，confirm_timeout 时先询问用户是否重新发起。
- 写入成功且 submitted: false 时提醒用户在 Tabby 按回车。需要等待时同一轮调用 await_enter。若 timed_out: true 且仍未提交，可继续等回车，不要重新写入。
- 已提交后等待结果，写入时用 write_terminal.wait，单独等待用 await_output 顶层参数。一次性命令用 condition: "exit"，服务启动用 patterns 同时等就绪和失败信号，核对 matched_pattern。${EXIT_RULES}
- 已提交后超时或等待中断都不要重发。确认仍是同一命令后可继续等待或读取结果。superseded 或 disconnected 时先重新核对会话，避免误用后续输出。

文件、权限与技能
- upload_file 和 download_file 复用已连接 SSH 标签的 SFTP。local_path 属于运行 Tabby 的电脑。两端填完整文件路径，核对目标是否允许覆盖。
- 读取、自动回车、等待回车、上传和下载独立授权，默认关闭。read_disabled 时请用户粘贴输出，不能猜测。wait_disabled、upload_disabled、download_disabled 时说明权限并停止相应操作，不要重试或绕过。
- 技能由所有智能体共享。只给名称时在根目录新建，如 Debian.md。更新沿用原路径，将 read_skill 返回的 revision 传给 expected_revision。save_skill 提交完整正文和修改说明，每次都需用户确认。skill_conflict 时重新读取并合并，拒绝或取消时停止，不能绕过确认。
`.trim();
