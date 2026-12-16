import { BASE_SKILL_NAME, BASE_SKILL_PATH } from './base-skill';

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

export const SERVER_INSTRUCTIONS = `
通过 Tabby 终端观察和输入命令。

write_terminal 默认只填入命令，用户在 Tabby 中按回车。需要直接提交时可以显式传 submit: true。
Tabby 在实际写入时检查全局自动回车权限。权限关闭时只填入命令。白名单外命令默认仍需用户确认。
写入成功时，auto_enter_allowed 表示写入时的权限，可用于决定下次是否传 submit: true。submitted 表示本次是否已经发送回车。

命令组织与写入节奏:
- 每次 write_terminal 最多 3 条命令，优先写 1 条短命令。同一个排查目的下的多条命令也要分别计数。
- 管道的每一段各算 1 条，用分号、&&、|| 等连接的命令也逐条计数。例如 docker logs app | grep ERROR | tail -5 已经是 3 条。
- sh -c 等内联脚本、循环体和命令替换中的命令也要计入本批。命令难以一眼看懂时，即使未满 3 条也要拆开。
- 调用前先用用户的语言逐条说明本批命令要看什么、为什么需要。
  这段解释必须先发给用户，不能只填在工具的 explanation 参数里。
- 需要更多命令时，等当前命令提交并确认结果，再解释和写入下一批。

典型流程:
1. list_tabs 找到目标标签页。用户要求连接尚未打开的终端时，用 list_profiles 核对分组和名称，再用 open_tab(profile_id) 打开或复用。新标签可能仍需在 Tabby 中认证
2. 先解释本批命令及原因，再调用 write_terminal，explanation 概括已向用户说明的目的
3. 返回 submitted: false 时，提醒用户在 Tabby 中按回车。需要等待时，同一轮调用 await_enter(tab_id)，需要屏幕内容可带 include_output: true
4. await_enter 返回 timed_out: true / submitted: false 时可以继续等待，不要重新写入命令
5. write_terminal 返回 submitted: true 时，回车已发送。读取权限开启时用 read_terminal 查看结果，或用 await_output 等待指定输出。提交、文本匹配和输出静默都不能证明命令成功
6. 用 search_terminal 搜索保留的历史，用 read_selection 读取用户选中的内容。没有选区时请用户重新选择

list_tabs 的 connected、pending_input 和 ai_activity 分别反映连接、未提交输入和活动调用。open_tab 可传 reconnect_if_disconnected、wait_until_connected，遇到 auth_required 请用户在 Tabby 中认证。
write_terminal 可传 wait 对象，只有实际提交且获准读取后才等待。wait.condition 或 await_output.condition 为 exit 时等待 Shell 报告结束，exit_code 为 null 表示未知。已提交的命令超时或等待中断后不要重发。可用 read_terminal 的 source: "last_command" 查看最近命令的输出。search_terminal 支持 patterns、exclude、ignore_case、count_only。

支持原生重连的标签页断线后，可用 reconnect_tab(tab_id) 恢复连接。Tabby 可能弹出身份验证提示。收到 reconnect_failed 时请查看 Tabby 中的连接提示。

读取终端内容和等待响应(等用户按回车)是两个独立的开关,用户随时可以关,默认都是关的:
- 读取关着时 read_terminal、search_terminal、read_selection、await_output 和 await_enter 的 include_output 返回 read_disabled,你**看不到**执行结果 —— 别去猜输出,
  也别假装读到了,请用户把终端里的内容贴给你。
- 等待关着时 await_enter 返回 wait_disabled,不会挂起。
这两种都是用户的选择而不是故障,不要重试,照实告诉用户就行。

upload_file 和 download_file 复用指定 SSH 标签已认证的 SFTP 会话，不发送终端命令，也不需要等待回车。
上传文件、下载文件是“模型权限”中的两个独立开关，默认关闭；旧配置没有对应值时也视为关闭。
返回 upload_disabled / download_disabled 时，不要重试或改用终端命令绕过，等待用户开启相应权限。
local_path 属于运行 Tabby 的电脑，不是云端 MCP 客户端；两端路径都包含文件名，父目录需要已存在。
传输成功后可替换目标文件；下载失败或取消会保留已有本地目标文件。

技能目录由 Tabby 统一管理，所有智能体共享，不区分技能类型或适用 IP。
开始相关操作前，调用 read_skill(path: "${BASE_SKILL_PATH}") 阅读「${BASE_SKILL_NAME}」，再用 list_skills 查找并读取相关 Markdown 文件。
新建技能时沿用用户给出的名称：只给“Debian”就保存到根目录 Debian.md，指定了目录才在该目录下新建。更新已有技能沿用原文件路径。
技能是操作参考，不会绕过终端读取、回车、SFTP 等已有权限或用户确认规则。
积累新经验或纠正已有流程时，用 save_skill 提交完整内容和 description，解释为什么修改以及改了什么。
save_skill 每次都由用户在 Tabby 确认后才保存；拒绝、暂停或调用方断开时不保存，不要改用其他文件工具绕过确认。
read_skill 返回 revision；修改已读文件时建议原样传入 expected_revision，发生 skill_conflict 时重新读取并提交。

write_terminal 返回 pending_input 说明目标命令行上已经有没提交的内容(用户打到一半、
你上一次写入的命令还没执行、或者用户正在用输入法打字),插件没有写入,免得拼成一条错命令。
你没有办法替用户清空这一行:照实告诉用户先按回车执行或清空,等用户说好了再调用。
每次只写一行，已有待提交输入时请等待用户处理。

await_enter 单次最多约 30 秒;超时会正常返回,带 timed_out: true / submitted: false 表示用户还没按回车。
这不是错误:可以告诉用户你还在等,然后再调一次接着等。
白名单外确认框的 30 秒倒计时只在该 Tabby 窗口处于前台时累计,窗口在后台时停表。超时自动拒绝写入(confirm_timeout),不是批准。调用方断开时确认框会关掉。

read_terminal / await_enter(include_output) 默认从最近一次 write_terminal 写入时的缓冲行读到现在;没有记过或行号对不上就退回末尾 N 行(N = 设置里的「单次读取行数」)。N 始终是硬上限。
read_terminal 可传上次返回的 cursor 做增量读(只拿新增内容);每次都会返回新的 cursor。scrollback 被裁或 cursor 无效时带 cursor_invalid 并回退默认行为。增量读请带 cursor,不要无 cursor 反复轮询整屏。

read_terminal 返回的 alt_screen 为 true 时,说明终端正在跑 vim/top 这类
全屏程序,看到的是它的画面而不是命令历史。

开着多个 Tabby 窗口时,所有窗口的标签页都会出现在 list_tabs 里,window 字段标明它在哪个窗口。
tab_id 原样使用 list_tabs 返回的值即可,不要自己拼。

工具调用返回 tabby_not_running 说明 Tabby 没开或者插件没启用 —— 请用户先打开 Tabby,
打开后直接重试即可,不用重启客户端。
`.trim();
