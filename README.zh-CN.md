# Tabby MCP by JC

[![version](https://img.shields.io/badge/version-0.8.1-blue)](https://www.npmjs.com/package/tabby-mcp-jc)
[![npm downloads](https://img.shields.io/npm/dm/tabby-mcp-jc.svg)](https://www.npmjs.com/package/tabby-mcp-jc)
[![CI](https://github.com/fortunatex-init/tabby-mcp-jc/actions/workflows/ci.yml/badge.svg?branch=master)](https://github.com/fortunatex-init/tabby-mcp-jc/actions/workflows/ci.yml)
[![Tabby](https://img.shields.io/badge/Tabby-plugin-4a90d9)](https://tabby.sh/)
[![MCP](https://img.shields.io/badge/MCP-stdio%20%2B%20Streamable%20HTTP-8a63d2)](https://modelcontextprotocol.io/)
[![license](https://img.shields.io/badge/license-MIT-green)](https://opensource.org/license/mit)
[![在 Glama 查看 Tabby MCP by JC](https://img.shields.io/badge/Glama-MCP%20Server-5468e7)](https://glama.ai/mcp/servers/fortunatex-init/tabby-mcp-jc)

[English](README.md) · **简体中文** · [快速上手](#安装与接入) · [使用示例](#使用示例) · [权限](#终端与文件权限) · [MCP 工具](#mcp-工具) · [开发](#开发)

**AI 助手，听你指挥。终端始终由你掌控。**

用 `tabby-mcp-jc` 把 **Claude Desktop、Codex 或 Grok Build** 接入 [Tabby](https://tabby.sh/) 中已打开的本地终端和 SSH 会话，也可以授权助手通过 SFTP 传输文件。
SSH 认证仍由 Tabby 处理。助手可以在授权后读取输出，也可以填入命令供你核对。**默认由你按回车执行。**

[![Codex 在 staging 的 SSH 标签页里发现端口冲突。用户在 Tabby 核对命令，按回车后查出占用端口的进程。](docs/media/port-3000.gif)](https://youtu.be/LVzqlR21O1w)

[**在 YouTube 观看一分钟演示**](https://youtu.be/LVzqlR21O1w) · 英文旁白 · 中英双语字幕

在这段模拟 SSH 会话中，Codex 从启动日志里找到了应用启动失败的原因。一个 Node.js 进程已经占用了 3000 端口。

## 安装与接入

1. **安装插件。** 在 Tabby 的 **设置 → 插件** 中搜索并安装 `tabby-mcp-jc`。安装或升级后，重启 Tabby。
2. **接入客户端。** 打开 **设置 → Tabby MCP by JC → 客户端**（已发布的 0.8.1 版中入口为 **MCP服务**）。选择 Claude、Codex 或 Grok Build，点击 **接入**。插件会先备份配置文件，替换已有条目前会请你确认。
3. **刷新客户端。** 重启 Claude 桌面客户端，或在 Codex、Grok Build 中刷新 MCP。在 Tabby 打开一个终端标签页，把下面这句话发给助手。

> 列出我在 Tabby 中打开的终端，显示每个标签页的名称和连接状态。不要执行任何命令。

要体验演示中的日志排查，请在 **Tabby MCP by JC → 配置 → 模型权限** 中开启 **读取终端输出**。
读取权限默认关闭，开启后，已接入的客户端可以读取 **所有标签页** 的输出。

## 使用示例

将 `staging` 和 `build` 换成你自己的标签页名称。

| 任务 | 可以这样问助手 |
| --- | --- |
| 排查启动失败 | 读一下 `staging` 里最后一次报错，应用为什么没启动？只分析已有输出。 |
| 核对待执行的命令 | 在 `staging` 里填一条命令，查一下哪个进程在监听 3000 端口，等我自己按回车。 |
| 跟进构建 | 等 `build` 里的构建结束。如果失败，给我看第一条错误和它前后的几行输出。 |
| 解释选中内容 | 解释我在 `staging` 中选中的堆栈信息，保留原始行号。 |
| 传输文件 | 通过 SFTP 把 `staging` 上的 `/tmp/app.log` 下载到本机的 `C:\Temp\app.log`。 |
| 复用操作指南 | 读取共享技能 `Linux/Debian.md`，总结其中建议的检查步骤。 |

## 连接与权限

MCP 服务在 Tabby 内运行。点击工具栏按钮可打开设置。使用默认快捷键 `Ctrl-Shift-M`、顶部状态面板或工具栏子菜单，可以暂停或恢复 MCP 请求。

<details>
<summary>客户端接入方式、连接状态与 Claude 配置迁移</summary>

| 客户端 | 连接方式 |
| --- | --- |
| Claude 桌面客户端 | Claude 通过 stdio 启动随插件提供的 Rust 程序。它从本机读取端口和 Token，连接 Tabby 的 HTTP 入口。无需另装 Node.js 或 Rust。 |
| Codex | 使用 Streamable HTTP。「接入」会把地址和 Bearer 请求头写入 Codex 的 TOML 配置。 |
| Grok Build（原 Cursor） | 使用 Streamable HTTP。「接入」会把地址和 Bearer 请求头写入 `~/.cursor/mcp.json`，[官方 MCP 文档](https://docs.grok.com/build/agents-window/mcp)仍沿用这个全局配置路径。 |
| 其他客户端 | 在 **客户端 → 其他** 顶部检查监听范围，再选择客户端可访问的接入地址。预览不含真实令牌。点击 **复制接入信息（含 Token）**，只粘贴给目标客户端中的可信 AI 助手，让它合并配置、重连并调用 `list_tabs` 验证。 |

实心圆表示本机客户端已配置，空心圆表示尚未接入。「其他」旁的菱形表示 HTTP 入口的可用状态。上方计数显示三个本机客户端中已有几个完成配置。

![Tabby MCP by JC 0.8.0 的客户端页面，Codex 已通过 Streamable HTTP 接入](docs/screenshots/v0.8.0/zh/clients.png)

**从旧版 Claude 配置迁移**时，打开 **客户端 → Claude → 更新配置**，确认备份并切换到原生程序，然后重启 Claude。
更新前，原来的 `node dist/shim.js` 配置仍可用。新版将启动程序放在插件数据目录的 `bin` 下，后续重启 Tabby 时自动更新程序，无需再次改写 Claude 配置。
先启动 Tabby 并确认 HTTP 入口运行正常，再连接 Claude。服务重启或工具列表变化后，可在 Claude 重新连接 MCP。

</details>

<details>
<summary>监听地址、访问凭证与 HTTP 会话</summary>

HTTP 服务在 Tabby 进程内运行，默认监听 `127.0.0.1`，通常使用 `http://127.0.0.1:18765/mcp`。启动时默认端口被占用会自动尝试相邻端口，请以状态面板显示的实际地址为准。同一配置的多个窗口共用监听。

点击顶部 HTTP 端口旁的铅笔，或进入 **客户端 → 其他 → 网络与访问凭证**。输入 1 到 65535 之间的整数，点击「应用」。恢复默认按钮会填入 18765，点击「应用」后生效。新端口不可用时保留原入口。有效的环境变量 `TABBY_MCP_HTTP_PORT` 优先于此设置。

端口切换后，可确认备份并同步地址和凭证匹配的 Codex、Grok Build 配置。其他 HTTP 客户端请手动更新地址并重新连接。Bearer Token 保持不变。

网络与访问凭证中也可以切换「仅本机」和「局域网」，或查看、复制、重置共用的 Bearer Token。切换监听范围会重启 HTTP 入口，本机客户端仍使用 `127.0.0.1`。**重启 MCP** 会重启当前窗口的管道并刷新 HTTP 服务。升级插件后需重启 Tabby 才能加载新版。

HTTP 请求需要通过 Bearer 和 Origin 校验。重置 Token 后旧凭证立即失效，插件会更新匹配的 Codex 和 Grok Build 配置。请重启 Claude 桌面客户端，并更新远程客户端的凭证。

客户端须先通过 `initialize` 登记名称，才能列出或调用工具。HTTP 客户端在后续请求中回传 `Mcp-Session-Id`。缺少会话 ID 时返回
HTTP 400，会话已失效时返回 HTTP 404，此时客户端需要重新握手。日志中的来源取自该会话握手时声明的客户端名称。

</details>

### 终端与文件权限

在 **配置 → 模型权限** 中按需授权。下表八项权限默认关闭。升级保留原有的读取终端、自动回车、上传和下载设置。每个开关都对 **所有标签页** 生效。默认每次最多读取 200 行。Tabby 将这些设置保存在 `config.yaml` 的 `tabbyMcp` 节点下。

| 新增权限 | 工具 | `list_tabs.permissions` 字段 | 关闭时返回 |
| --- | --- | --- | --- |
| 写入终端 | `write_terminal` | `allow_write_terminal` | `write_disabled` |
| 发送特殊按键 | `send_keys` | `allow_send_keys` | `send_keys_disabled` |
| 查看连接配置 | `list_profiles` | `allow_list_profiles` | `profiles_disabled` |
| 打开或重连终端 | `connect_tab` | `allow_connect_tab` | `connect_disabled` |
| 关闭临时终端 | `close_tab` | `allow_close_tab` | `close_disabled` |
| 浏览远端目录 | `list_files` | `allow_list_files` | `list_files_disabled` |
| 读取共享技能 | `list_skills`, `read_skill` | `allow_read_skills` | `skill_read_disabled` |
| 保存共享技能 | `save_skill` | `allow_save_skill` | `skill_save_disabled` |

关闭写入后，即使已启用自动回车或命令命中白名单，也无法写入终端。已知目标 ID 时，连接无需查看全部配置。关闭共享技能读取后，`read_skill` 请求 `SKILL.md` 只返回插件自带指南（`builtin: true`），不返回用户修改内容或版本。`list_tabs` 仍可查看已打开的标签和权限快照。

**接口迁移**  原 `open_tab` 和 `reconnect_tab` 已合并为 `connect_tab`。原 `read_selection` 改用 `read_terminal` 的 `source: "selection"`。请刷新客户端工具列表，并更新引用旧工具名的脚本。

<details>
<summary>填入命令、等待回车与自动回车</summary>

![模型权限中已开启读取终端输出和写入终端，提交方式选择「等待回车」](docs/screenshots/v0.8.0/zh/permissions.png)

`write_terminal` 省略 `submit` 或传 `false` 时只填入命令。启用等待回车后，智能体可以用 `await_enter` 等待你核对并按回车。打开
**自动回车**（`allowAutoEnter`）并在弹窗中确认后，智能体可以显式传 `submit: true`，在同一次写入中提交命令。仅关闭自动回车时，工具只填入命令，由你按回车。
每次写入成功都会返回 `auto_enter_allowed`（写入时的权限状态）和 `submitted`（本次是否已发送回车）。
开启 **读取终端输出** 后，可在同一行设置读取行数。开启 **写入终端** 后，在同一行选择 **等待回车** 或 **自动回车**。旧配置已授权自动回车时保留该模式，其余情况默认等待回车。只有等待回车模式允许调用 `await_enter` 等待。关闭写入会隐藏并停用这两项，保留所选模式。

智能体指引要求优先写一条短命令，每次最多三条。管道的每一段、内联脚本里的每一条命令都单独计数。

`write_terminal` 会去掉换行。当前行已有待提交文本时，工具会返回 `pending_input` 并保留原输入。

</details>

<details>
<summary>SFTP 传输、覆盖与断点续传</summary>

请选择支持 SFTP 的已连接 SSH 标签页。上传和下载可以分别授权。

浏览目录时，向 `list_files` 传入 `tab_id` 和目录 `remote_path`。返回的 `path` 和 `entries` 仅涵盖这一层。每项包含名称 `name`、类型 `type`（file、directory 或 symlink）、字节数 `size` 和修改时间 `modified_at`（UTC）。浏览目录和下载文件分别授权。

文件传输使用 `tab_id`、`local_path` 和 `remote_path`，两端路径均需包含文件名，父目录须已存在。成功后替换目标文件，下载失败或取消时保留原有本地文件。Tabby 原生传输列表可查看速度、进度和取消传输。续传时用相同路径再次调用 `upload_file` 并设置 `resume: true`。插件先核对远端已写入的内容，再追加剩余部分。`bytes_transferred` 只统计本次上传的字节。

</details>

### 命令确认与白名单

**白名单外需确认** 默认开启。即使关闭自动回车，Tabby 也会在填入白名单外的命令前请你确认。
请核对目标标签页和命令。点击 **写入** 后由你按回车执行。只有你已开启自动回车，且客户端请求自动提交时，按钮才会显示 **写入并按回车**。

当 Tabby 在后台时，任务栏图标会闪烁提醒，当前窗口仍保留焦点。切回 Tabby 后闪烁停止。
30 秒倒计时只在 Tabby 窗口位于前台时累计。超时或客户端断开后，确认框关闭，命令不会写入。

<details>
<summary>查看审批弹窗及测试白名单规则</summary>

![Tabby 请求向 staging 的 SSH 标签页填入 lsof 命令，确认后仍由用户按回车执行](docs/screenshots/v0.8.0/zh/approval.png)

**白名单** 页按命令前缀紧凑分组。正则表达式分组默认折叠，展开后长正则自动换行。保存和匹配普通命令规则时，都会去掉首尾空白，并把参数之间的连续空格和制表符合并为一个空格。引号中的空格照原样保留。

点击右上角的 **命令测试**，可以查看每个命令片段命中的规则，以及写入时是否需要确认。片段未命中时，可点 **添加到白名单**，核对建议规则后保存。

</details>

### 共享技能

所有客户端共用 **技能** 页里的 Markdown 文件。每次助手提议保存技能时，Tabby 都会显示调用方、路径、修改说明和内容差异。
你确认后才会写入。拒绝、取消或遇到修订冲突时，原文件保持不变。

<details>
<summary>管理技能文件与恢复默认指南</summary>

![在技能编辑器中填写端口冲突排查技能的名称、用途和关键词](docs/screenshots/v0.8.0/zh/skills.png)

打开 **技能** 页可以浏览、搜索、预览和编辑 Markdown。文件树直接显示 `skills` 内的文件和文件夹。点击页首的 **新建**，或在文件夹上右键选择 **新建**，可以在弹窗中指定父目录。新建 Markdown 文件时输入 `Debian`，会生成 `Debian.md`。让智能体保存名为 `Debian` 的技能时，默认保存到根目录的 `Debian.md`。需要放进子目录时，可明确指定 `Linux/Debian.md`。

Windows 上的技能目录为 `%APPDATA%\tabby\tabby-mcp-jc\skills`，所有已接入的智能体共用。**MCP使用指南** 固定在文件树顶部，受删除保护。智能体通过 `SKILL.md` 读取这份指南。打开指南可编辑正文。在树上右键指南并选择 **恢复默认**，即可还原插件自带的内容。

**按需查阅**。查看终端时直接调用 `list_tabs({})`，无需先读指南或列出技能。需要核对执行流程时，只读 `read_skill({"path":"SKILL.md","section":"execution"})`。指南可用的章节简称有 `overview`、`sessions`、`execution`、`output`、`examples`、`sftp`、`skills` 和 `editor`。

- **查找经验**。允许读取共享技能后，用 `list_skills({"query":"Docker 镜像"})` 搜索路径、名称、标题、用途和关键词，优先返回命中更多词的文件。已知路径可直接读取。编辑普通技能时，可展开 **技能信息** 填写名称、用途和关键词。它们保存在 Markdown 开头的 YAML 中，分别为 `name`、`description` 和 `keywords`。旧文件无需转换。索引只解析每个文件开头的 8 KiB，复用未变更的摘要。
- **浏览目录**。`list_skills({})` 默认只列根目录一页，用 `path` 指定子目录。带关键词时默认递归搜索，可以用 `recursive` 调整。返回扁平的 `entries`、`total`、`offset` 和 `has_more`，每页 `limit` 默认 20，最多 100。
- **读取章节**。例如 `read_skill({"path":"运维/Docker.md","section":"镜像源","limit":30})` 会从该标题开始，包含子章节。按行翻页时，`offset` 从章节或全文的第 0 行起算，`limit` 最多 500，单传偏移时默认取 100 行。返回的 `total_lines` 和 `has_more` 以所选范围为准。更新前仅传 `path` 读取全文，用全文的 `revision` 保存。标有 `partial: true` 的片段版本不能用于覆盖原文。

拖动其他节点的手柄可以调整同级顺序，顺序自动保存，新节点排在已保存顺序之后。通过 **编辑** 可以修改名称和上级文件夹，节点类型和
Markdown 文件后缀固定。也可以删除这些节点，拖动左右面板的分隔线可以调整树的宽度。

升级插件时，未修改过的基础指南会自动更新。如果本地内容和内置模板都有更新，可以选择保留当前内容或采用新版。

</details>

### 审计日志

打开 **日志**，可以查看每次调用的时间、来源、工具、命令和结果，按关键词、来源或结果筛选。
点击 **测试白名单** 可以用当前规则检查历史命令，测试时不会执行命令。

<details>
<summary>分页、保留期限与清空日志</summary>

记录按执行时间从新到旧排列，时间使用本机时区，格式为 `yyyy-MM-dd HH:mm:ss`。默认每页 10 条，可切换为 20、50 或 100 条。关闭白名单测试弹窗后，页码和筛选条件保持不变。

点击日志页的 **设置** 可以开关审计记录、查看文件路径和设置日志保留天数。默认保留 30 天，今天计入天数。保存新的保留期后立即清理过期日志。旁边的 **清空** 会弹窗确认，确认后删除全部日志，包括其他页和被筛选隐藏的记录。

![审计日志记录了 Codex 在 staging 标签页排查 3000 端口冲突并等待用户按回车的过程](docs/screenshots/v0.8.0/zh/audit.png)

</details>

## MCP 工具

先用 `list_tabs` 找到目标标签页，将其 ID 作为 `tab_id` 传给后续工具。要打开保存的连接配置，使用 `list_profiles` 和 `connect_tab`。

| 工具 | 用途 |
| --- | --- |
| `list_tabs` | 列出本地与 SSH 终端、标签来源及全局权限快照。 |
| `list_profiles` | 列出本地和 SSH 连接配置的 ID、名称、分组、类型及打开状态。 |
| `connect_tab` | 传 `profile_id` 打开或复用，或传 `tab_id` 重连原标签。 |
| `close_tab` | 经用户确认，关闭 MCP 新建的临时终端。分屏中只关闭指定终端。 |
| `read_terminal` | 读取纯文本输出。传入上一次的 `cursor` 可增量读取，写入命令后从写入行开始读取。 |
| `search_terminal` | 按关键词或正则表达式搜索终端，返回匹配上下文或命中行数。 |
| `await_output` | 等待指定输出、新内容、静默、断线、退出全屏或命令结束，可附带终端快照。 |
| `write_terminal` | 默认将命令填入终端供你核对。开启自动回车权限后，可传 `submit: true` 请求立即提交。行上已有的待提交输入会受到保护。 |
| `send_keys` | 经用户确认发送一个按键，支持 `Ctrl+C`、`Ctrl+D`、`Ctrl+U`、`Esc` 和 `q`。 |
| `await_enter` | 单次等待回车约 30 秒，返回 `submitted` 或 `timed_out`，可同时返回终端输出。 |
| `list_files` | 复用 SSH 标签的 SFTP 浏览远端目录，需要单独开启目录浏览权限。 |
| `upload_file` | 通过所选 SSH 标签的 SFTP 连接上传单个文件，支持校验后续传。 |
| `download_file` | 将远端文件下载到运行 Tabby 的电脑。 |
| `list_skills` | 按关键词或目录分页查找共享技能摘要。 |
| `read_skill` | 读取技能全文、指定章节或一段行。 |
| `save_skill` | 提交完整 Markdown 正文和修改说明，由你在 Tabby 中确认保存。 |

### 打开终端与查看 AI 操作

在 `list_profiles` 中按分组和名称核对配置，将其 `id` 作为 `profile_id` 传给 `connect_tab`。默认跨窗口复用已有标签，传 `reuse_existing: false` 可新开一个。客户端只收到配置摘要，认证由 Tabby 原生界面处理。返回的 `tab_id` 可以直接用于后续操作。`ready` 表示前端就绪，`connected` 表示会话已打开。新标签可能仍在连接，要恢复原连接，向 `connect_tab` 传 `tab_id`。两种 ID 必须且只能传一个。

AI 操作期间，标签标题右侧的青绿色「星光终端」图标会缓慢明暗交替。即使多个客户端同时读写，也只显示一个图标。悬停可查看客户端名称和操作类型。最后一次调用结束后，图标在 3 秒内淡出。启用系统的减少动态效果选项后，图标保持静态。图标表示 MCP 调用状态，命令可能仍在终端运行。

### 读取选区、搜索与等待输出

这三项共用 **读取终端输出** 权限，返回内容受单次读取行数限制。调用时使用目标 `tab_id`，无需向终端发送新命令。

<details>
<summary>选区限制、搜索选项与等待构建示例</summary>

- `read_terminal` (`source: "selection"`) 只返回选中的文本。没有选区时 `has_selection` 为 `false`，超出行数时从开头保留并标记 `truncated`。
- `search_terminal` 按大小写敏感的字面文本查找 `keyword`，默认从后向前返回最多 5 条命中。用 `direction: "forward"` 从头查，`limit` 调整条数，`before` 和 `after` 指定上下文行数。所有命中和上下文共享行数上限。全屏程序只查当前画面。
- `await_output` 可以同时等待多种结果。例如等待构建成功或失败时可传下面的参数，将 `tab_id` 换成实际值。

```json
{
  "tab_id": "1234:tab-1",
  "patterns": ["BUILD SUCCESS", "BUILD FAILURE"],
  "timeout": 60,
  "include_output": true
}
```

`patterns` 默认逐行匹配正则，传 `regex: false` 可按字面匹配。先检查最近一次写入行之后的输出，写入位置已失效或未写入时只等新内容。命中返回 `matched_pattern`，默认 30 秒超时，超时返回 `timed_out: true`。省略 `patterns` 默认等待新输出，也可以指定 `condition` 为 `idle`（默认静默 1000 毫秒，可传 `idle_ms`）、`disconnected` 或 `alt_screen_exit`。等待回车仍用 `await_enter`。输出匹配或静默均不能证明命令已执行成功。

</details>

### 连接状态、读取范围与命令退出码

<details>
<summary>标签页状态、重连选项与读取范围</summary>

- `list_tabs` 在顶层 `permissions` 返回上表八个开关以及 `allow_read_terminal`、`allow_auto_enter`、`allow_wait_enter`、`allow_upload_file`、`allow_download_file` 和 `max_read_lines`。实际操作时重新检查权限。
- `send_keys` 需要 `tab_id`、`key` 和 `explanation`。例如前台正在跟踪日志时，发送 `Ctrl+C` 可以请求中断。返回 `sent: true` 后用 `await_output` 或 `read_terminal` 核对结果。提交命令仍用 `write_terminal`。
- `close_tab` 需要 `tab_id` 和 `explanation`。只清理本任务新建（`connect_tab` 返回 `reused: false`）且已经用完的终端。`created_by_mcp` 只表示来源。工具会保留用户原有终端、固定标签、待提交输入和已检测到的运行中任务。部分 Shell 缺少命令标记，请在确认前核对前台任务。Tabby 仍可按自身设置要求确认断开连接。
- `list_tabs` 返回配置 ID、分组、`connected` 和 `pending_input`。`ai_activity` 给出客户端、读写方向和持续时间，其他并发调用列在 `concurrent`，空闲时为 `null`。
- `connect_tab` 优先复用在线标签。可传 `reconnect_if_disconnected: true` 重连已断线的旧标签，或传 `wait_until_connected: true` 等待连接。两项默认都关闭。等待连接或重连时 `timeout` 默认 30 秒，超时保留标签。检测到交互认证时返回 `auth_required`，请在 Tabby 中处理。
- `read_terminal.source` 默认 `auto` 保持原有行为。可选 `screen` 读可见区、`scrollback` 读历史尾部、`selection` 读选区、`incremental` 配合 `cursor` 增量读取、`last_command` 读取最近命令的输出。最后一种优先使用 Shell 标记，缺少标记时从最近一次写入行及其折行之后读取，可能包含后续提示符。位置失效时返回 `command_unavailable`。
- `search_terminal` 使用 `keyword` 或 `patterns` 数组，支持 `regex`、`ignore_case` 和排除数组 `exclude`。`scope` 可取 `scrollback`（默认）、`screen` 或 `last_command`。重叠上下文会去重。`count_only: true` 仅返回命中逻辑行总数，不返回正文。

</details>

<details>
<summary>等待命令结束并检查退出码</summary>

`write_terminal` 可传 `wait` 对象，参数与 `await_output` 一致。省略 `wait` 或指定 `condition: "none"` 时立即返回。传入 `patterns` 时默认等待命中。以下请求会在实际提交且允许读取后等待退出。

```json
{
  "tab_id": "1234:tab-1",
  "text": "pnpm build",
  "explanation": "构建项目并检查编译结果",
  "submit": true,
  "wait": {
    "condition": "exit",
    "timeout": 60,
    "include_output": true,
    "lines": 30
  }
}
```

未自动提交时返回 `awaiting_enter`，仍用 `await_enter` 等用户按回车。已提交且禁止读取时返回 `read_disabled`。等待超时或中断后先检查 `submitted`，已提交的命令不要重发，可用 `await_output` 继续等。

`exit` 依赖 [Shell 集成标记](https://code.visualstudio.com/docs/terminal/shell-integration#_supported-escape-sequences) OSC 133 或 633。插件监听同一会话中的 C、D 标记，返回 `completed`、`exit_code` 和 `duration_ms`，不会改写命令或配置 Shell。无标记时等待至超时，缺失退出码时 `exit_code` 为 `null`。终端程序也能发出这类标记，请结合输出核对重要操作的结果。

</details>

<details>
<summary>可选的 SSH 交互式 Bash 集成</summary>

如果 Debian 的交互式 SSH 会话使用 Bash 4.4 或以上版本，却没有上报命令结束状态，可以先备份 `~/.bashrc`，再在末尾加入以下片段并重新登录。它仅在 `PS0` 和 `PROMPT_COMMAND` 都为空时启用。若已有其他 Shell 集成，请保留现有钩子。

```bash
if [[ $- == *i* && -n ${SSH_TTY-} && -z ${PS0-} && -z ${PROMPT_COMMAND[*]-} ]]; then
    PS0='\[\e]133;C\a\]'
    PROMPT_COMMAND='printf "\033]133;D;%d\007" "$?"'
fi
```

</details>

## 开发

开发使用 Node.js 24、`package.json` 锁定的 pnpm 和稳定版 Rust 工具链。`pnpm test` 与 `pnpm build` 先编译本机的
Claude 程序。Linux 使用对应架构的 musl 目标。构建与测试所需的工具链无需随插件安装。

```sh
pnpm install
pnpm typecheck
pnpm test
pnpm build
pnpm check:shim
```

运行时由 Tabby 提供 Angular 和 ng-bootstrap。开发依赖中的 Angular 20 只用于类型检查。
打包进插件的 CDK 需与 Tabby 的 Angular 主版本（15）一致。使用新 API 前需核对宿主是否支持，即使类型检查通过。

### 独立检查 MCP 工具清单（Glama）

使用仓库中的 Dockerfile 或以下命令，通过 stdio 读取使用指南和工具定义。
Tabby 以模块方式加载 `dist/index.js` 获取插件。Glama 在源码目录执行 `pnpm install` 后，
可以直接运行 `tsx dist/index.js`，无需先构建插件。安装包使用编译好的 JavaScript，运行时不需要 `tsx`。

```sh
pnpm install --frozen-lockfile
pnpm build:mcp
pnpm check:shim
node dist/shim.js
```

`pnpm check:shim` 在隔离目录中验证握手和工具定义，不调用任何工具。
在 Glama 中，将前三条命令填入构建步骤，启动命令填 `["mcp-proxy", "--", "node", "dist/shim.js"]`。
实际操作终端需要同一台机器上运行的 Tabby，云端检查器无法访问你的桌面会话。

### 插件开发

设置 `TABBY_PLUGINS` 指向本仓库后启动 Tabby，即可加载本地构建。界面使用 Tabby 和 Bootstrap 提供的 CSS 变量，
`src/styles/tabby-theme-vars.css` 供编辑器参考。

协议级检查统一登记在 `src/core/mcp-interceptors.ts`。HTTP、stdio 和窗口管道在分派方法前依次运行这些检查，首个拒绝会终止请求。

<details>
<summary>跨平台编译与发布</summary>

发布前，`prepublishOnly` 通过 `node scripts/build-shim.mjs --all` 重建 Windows、macOS、Linux 的 x64 和 ARM64 程序。
在 Windows 发布机上，用 `rustup target add` 安装脚本中列出的六个目标，准备 MSVC x64 和 ARM64 构建工具与 Windows SDK。
macOS 交叉编译用 Zig 和 cargo-zigbuild，可以放在 PATH 中，也可以分别用
`python -m pip install --target build/zig-sdk ziglang` 和 `python -m pip install --target build/zig-tools --no-deps cargo-zigbuild`。
可用 `pnpm build:shim linux-arm64` 单独编译一个目标。包内的 `dist/shim.js` 仍支持尚未迁移的旧配置。

在仓库根目录执行 `npm publish --dry-run` 预检，确认后从同一目录执行 `npm publish`。
请勿直接发布本地 `.tgz`，这会绕过构建和检查，还可能将本机路径写入 npm 元数据。
编译时会重映射 Rust 源码路径。`npm pack` 和目录发布都会通过 `prepack` 检查待打包文件，发现本机路径时中止。

</details>

## 许可协议

Copyright (c) 2026 FortunateX

本项目采用 [MIT 许可](https://opensource.org/license/mit)。
