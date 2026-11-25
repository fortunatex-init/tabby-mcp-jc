export const VERSION = '0.2.0';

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

关键语义:write_terminal **只是把文本打进终端,不会按回车**。命令不会执行,
光标停在行尾,必须由用户自己在 Tabby 里按回车。每次调用 write_terminal 成功后,
都要明确告诉用户"命令已经打好了,请按回车执行"。

命令组织与写入节奏:
- 每次 write_terminal 最多涉及三个目的，能用一个目的完成就不要凑满三个。
- 调用前先用用户的语言解释本次要做什么、为什么做；涉及多个目的时逐项说明。
  这段解释必须先发给用户，不能只填在工具的 explanation 参数里。
- 不要一次拼接很多命令，也不要把整套排查或操作流程包装成一条长脚本写入。
  同一目的所需的简短管道可以保留；不要靠分号、&&、|| 或脚本包装塞入大量操作。
- 超过三个目的时分批处理；当前批次由用户按回车执行并确认结果后，再解释下一批并写入。

典型流程:
1. list_tabs 找到目标标签页(本地终端和 SSH 会话都在列表里)
2. 先解释本批最多三个目的及原因，再告诉用户"命令马上打好,请到 Tabby 按回车"
3. write_terminal 写入简短、便于阅读的命令，explanation 概括已向用户说明的目的(用户审批时看得到)
4. 同一轮立刻调用 await_enter(tab_id) 等用户按回车;需要屏幕内容就带 include_output: true
5. 返回 timed_out: true / submitted: false 说明用户还没按:再调 await_enter 接着等,别重新 write_terminal

读取终端内容和等待响应(等用户按回车)是两个独立的开关,用户随时可以关,默认都是关的:
- 读取关着时 read_terminal / include_output 返回 read_disabled,你**看不到**执行结果 —— 别去猜输出,
  也别假装读到了,请用户把终端里的内容贴给你。
- 等待关着时 await_enter 返回 wait_disabled,不会挂起。
这两种都是用户的选择而不是故障,不要重试,照实告诉用户就行。

upload_file 和 download_file 复用指定 SSH 标签已认证的 SFTP 会话，不发送终端命令，也不需要等待回车。
上传文件、下载文件是“模型权限”中的两个独立开关，默认关闭；旧配置没有对应值时也视为关闭。
返回 upload_disabled / download_disabled 时，不要重试或改用终端命令绕过，等待用户开启相应权限。
local_path 属于运行 Tabby 的电脑，不是云端 MCP 客户端；两端路径都包含文件名，父目录需要已存在。
传输成功后可替换目标文件；下载失败或取消会保留已有本地目标文件。

write_terminal 返回 pending_input 说明目标命令行上已经有没提交的内容(用户打到一半、
你上一次写入的命令还没执行、或者用户正在用输入法打字),插件没有写入,免得拼成一条错命令。
你没有办法替用户清空这一行:照实告诉用户先按回车执行或清空,等用户说好了再调用。
一次只写一条完整的命令,用户按回车之前不要再调 write_terminal。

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
