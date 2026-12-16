# tabby-mcp-jc

[![version](https://img.shields.io/badge/version-0.7.2-blue)](https://www.npmjs.com/package/tabby-mcp-jc)
[![npm downloads](https://img.shields.io/npm/dm/tabby-mcp-jc.svg)](https://www.npmjs.com/package/tabby-mcp-jc)
[![Tabby](https://img.shields.io/badge/Tabby-plugin-4a90d9)](https://tabby.sh/)
[![MCP](https://img.shields.io/badge/MCP-stdio%20%2B%20Streamable%20HTTP-8a63d2)](https://modelcontextprotocol.io/)
[![license](https://img.shields.io/badge/license-CC%20BY--NC%204.0-green)](https://creativecommons.org/licenses/by-nc/4.0/)

[English](README.md) | [简体中文](README.zh-CN.md)

将 Claude、Codex 或 Grok Build 接入 Tabby 后，智能体可以查找标签页、读取终端输出，并把命令填入终端供你核对。**默认由你按回车**，也可以在模型权限中允许智能体自动按回车。多个客户端还可以共用 Markdown 技能文件，通过已连接的 SSH 标签上传和下载文件。

![MCP Server 0.5.0 总览，显示本地管道和 HTTP 入口的状态、端口、地址与服务操作](https://raw.githubusercontent.com/fortunatex-init/tabby-mcp-jc/master/docs/screenshots/v0.5.0/zh/overview.png)

## 安装与接入

1. 在 [Tabby](https://tabby.sh/) 的 **设置 → 插件** 搜索并安装 `tabby-mcp-jc`。安装或升级后重启 Tabby。
2. 打开 **设置 → MCP Server → 客户端**，选择 **Claude**、**Codex** 或 **Grok Build**，点击 **接入**。插件会在写入前备份配置文件，替换已有的
   `tabby-mcp-jc` 同名配置时会请你确认。
3. 重启 Claude 桌面客户端，或在 Codex、Grok Build 中刷新 MCP。让智能体列出 Tabby 标签页即可验证连接。

实心圆表示本机客户端已配置，空心圆表示尚未接入。「其他」旁的菱形表示 HTTP 入口的可用状态。上方计数显示三个本机客户端中已有几个完成配置。

![客户端页选中 Codex，显示一个本机客户端已接入](https://raw.githubusercontent.com/fortunatex-init/tabby-mcp-jc/master/docs/screenshots/v0.5.0/zh/clients.png)

| 客户端                  | 连接方式                                                                                                                                  |
|----------------------|---------------------------------------------------------------------------------------------------------------------------------------|
| Claude 桌面客户端         | Claude 通过 stdio 启动随插件提供的 Rust 程序。它从本机读取端口和 Token，连接 Tabby 的 HTTP 入口。无需另装 Node.js 或 Rust。 |
| Codex                | 使用 Streamable HTTP。「接入」会把地址和 Bearer 请求头写入 Codex 的 TOML 配置。                                                                            |
| Grok Build（原 Cursor） | 使用 Streamable HTTP。「接入」会把地址和 Bearer 请求头写入 `~/.cursor/mcp.json`，[官方 MCP 文档](https://docs.grok.com/build/agents-window/mcp)仍沿用这个全局配置路径。 |
| 其他客户端                | 在 **客户端 → 其他** 选择本机、局域网或已有的 HTTPS 隧道地址，再点 **复制接入提示词**。复制的内容包含 Token，只发给需要接入的客户端。                                                      |

**从旧版 Claude 配置迁移**时，打开 **客户端 → Claude → 更新配置**，确认备份并切换到原生程序，然后重启 Claude。
更新前，原来的 `node dist/shim.js` 配置仍可用。新版将启动程序放在插件数据目录的 `bin` 下，后续重启 Tabby 时自动更新程序，无需再次改写 Claude 配置。
先启动 Tabby 并确认 HTTP 入口运行正常，再连接 Claude。服务重启或工具列表变化后，可在 Claude 重新连接 MCP。

HTTP 服务在 Tabby 进程内运行，默认监听 `127.0.0.1`，通常使用 `http://127.0.0.1:18765/mcp`。端口被占用时，请使用状态面板显示的实际地址。同一配置的多个窗口共用监听。在 **客户端 → 网络与访问凭证** 中可以切换「仅本机」和「局域网」，也可以查看、复制或重置共用的 Bearer Token。切换监听范围会重启 HTTP 入口，本机客户端仍使用 `127.0.0.1`。**重启 MCP** 会重启当前窗口的管道并刷新 HTTP 服务。升级插件后需重启 Tabby 才能加载新版。

## MCP 工具

| 工具               | 用途                                                                |
|------------------|-------------------------------------------------------------------|
| `list_tabs`      | 列出本地与 SSH 终端标签页及其 ID。                                             |
| `list_profiles`  | 列出本地和 SSH 连接配置的 ID、名称、分组、类型及打开状态。 |
| `open_tab`       | 按配置 ID 打开标签，默认复用已有标签。 |
| `reconnect_tab`  | 通过 Tabby 原生重连功能恢复断开的标签页，保留原 ID。                                  |
| `read_terminal`  | 读取纯文本输出。传入上一次的 `cursor` 可增量读取，写入命令后从写入行开始读取。                      |
| `read_selection` | 读取指定标签的选区，保留缩进，不访问剪贴板。 |
| `search_terminal` | 按关键词搜索缓冲区，返回命中行及上下文。 |
| `await_output`   | 等待指定输出、新内容、静默、断线或退出全屏，可附带终端快照。 |
| `write_terminal` | 默认将命令填入终端供你核对。开启自动回车权限后，可传 `submit: true` 请求立即提交。行上已有的待提交输入会受到保护。 |
| `await_enter`    | 单次等待回车约 30 秒，返回 `submitted` 或 `timed_out`，可同时返回终端输出。              |
| `upload_file`    | 通过所选 SSH 标签的 SFTP 连接上传单个文件，支持校验后续传。                               |
| `download_file`  | 将远端文件下载到运行 Tabby 的电脑。                                             |
| `list_skills`    | 列出共享 Markdown 文件和目录。                                              |
| `read_skill`     | 读取技能正文及当前修订标识。                                                    |
| `save_skill`     | 提交完整 Markdown 正文和修改说明，由你在 Tabby 中确认保存。                            |

### 打开终端与查看 AI 操作

在 `list_profiles` 中按分组和名称核对配置，将其 `id` 作为 `profile_id` 传给 `open_tab`。多窗口中优先复用已有标签，传 `reuse_existing: false` 可新开一个。客户端只收到配置摘要，认证由 Tabby 原生界面处理。返回的 `tab_id` 可以直接用于后续操作。`ready` 表示前端就绪，`connected` 表示会话已打开。新标签可能仍在连接，已断开的旧标签可调用 `reconnect_tab`。

AI 操作期间，标签标题右侧的青绿色「星光终端」图标会缓慢明暗交替。即使多个客户端同时读写，也只显示一个图标。悬停可查看客户端名称和操作类型。最后一次调用结束后，图标在 3 秒内淡出。启用系统的减少动态效果选项后，图标保持静态。图标表示 MCP 调用状态，命令可能仍在终端运行。

### 读取选区、搜索与等待输出

这三项共用 **读取终端输出** 权限，返回内容受单次读取行数限制。调用时使用目标 `tab_id`，无需向终端发送新命令。

- `read_selection` 只返回选中的文本。没有选区时 `has_selection` 为 `false`，超出行数时从开头保留并标记 `truncated`。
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

### 连接状态、读取范围与命令退出码

- `list_tabs` 返回配置 ID、分组、`connected` 和 `pending_input`。`ai_activity` 给出客户端、读写方向和持续时间，其他并发调用列在 `concurrent`，空闲时为 `null`。
- `open_tab` 优先复用在线标签。可传 `reconnect_if_disconnected: true` 重连已断线的旧标签，或传 `wait_until_connected: true` 等待连接。两项默认都关闭。等待连接或重连时 `timeout` 默认 30 秒，超时保留标签。检测到交互认证时返回 `auth_required`，请在 Tabby 中处理。
- `read_terminal.source` 默认 `auto` 保持原有行为。可选 `screen` 读可见区、`scrollback` 读历史尾部、`selection` 读选区、`incremental` 配合 `cursor` 增量读取、`last_command` 读取最近命令的输出。最后一种优先使用 Shell 标记，缺少标记时从最近一次写入行及其折行之后读取，可能包含后续提示符。位置失效时返回 `command_unavailable`。
- `search_terminal` 使用 `keyword` 或 `patterns` 数组，支持 `regex`、`ignore_case` 和排除数组 `exclude`。`scope` 可取 `scrollback`（默认）、`screen` 或 `last_command`。重叠上下文会去重。`count_only: true` 仅返回命中逻辑行总数，不返回正文。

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

如果 Debian 的交互式 SSH 会话使用 Bash 4.4 或以上版本，却没有上报命令结束状态，可以先备份 `~/.bashrc`，再在末尾加入以下片段并重新登录。它仅在 `PS0` 和 `PROMPT_COMMAND` 都为空时启用。若已有其他 Shell 集成，请保留现有钩子。

```bash
if [[ $- == *i* && -n ${SSH_TTY-} && -z ${PS0-} && -z ${PROMPT_COMMAND[*]-} ]]; then
    PS0='\[\e]133;C\a\]'
    PROMPT_COMMAND='printf "\033]133;D;%d\007" "$?"'
fi
```

### 终端与文件权限

在 **配置 → 模型权限** 中按需开启读取终端、等待回车、自动按回车、上传文件或下载文件。这些权限是全局设置，对所有标签页生效，默认均关闭。单次读取行数默认上限为
200。插件设置保存在 Tabby 的 `config.yaml` 中，节点为 `tabbyMcp`。

![模型权限按终端操作和文件传输分组](https://raw.githubusercontent.com/fortunatex-init/tabby-mcp-jc/master/docs/screenshots/v0.5.0/zh/permissions.png)

`write_terminal` 省略 `submit` 或传 `false` 时只填入命令。启用等待回车后，智能体可以用 `await_enter` 等待你核对并按回车。打开
**允许模型自动按回车**（`allowAutoEnter`）并在弹窗中确认后，智能体可以显式传 `submit: true`，在同一次写入中提交命令。实际写入时权限关闭的话，工具只填入命令，由你按回车。
每次写入成功都会返回 `auto_enter_allowed`（写入时的权限状态）和 `submitted`（本次是否已发送回车）。
关闭自动回车时，等待回车开关会显示在自动回车下方。

智能体指引要求优先写一条短命令，每次最多三条。管道的每一段、内联脚本里的每一条命令都单独计数。

文件传输使用 `tab_id`、`local_path` 和 `remote_path`，两端路径均需包含文件名，父目录须已存在。成功后替换目标文件，下载失败或取消时保留原有本地文件。Tabby
原生传输列表可查看速度、进度和取消传输。续传时用相同路径再次调用 `upload_file` 并设置 `resume: true`
。插件先核对远端已写入的内容，再追加剩余部分。`bytes_transferred` 只统计本次上传的字节。

### 共享技能

打开 **技能** 页可以浏览、搜索、预览和编辑 Markdown。文件树直接显示 `skills` 内的文件和文件夹。点击页首的 **新建**
，或在文件夹上右键选择 **新建**，可以在弹窗中指定父目录。新建 Markdown 文件时输入 `Debian`，会生成 `Debian.md`。让智能体保存名为
`Debian` 的技能时，默认保存到根目录的 `Debian.md`。需要放进子目录时，可明确指定 `Linux/Debian.md`。

![技能页选中 Linux/Debian.md，左侧为可调整宽度的文件树，右侧为 Markdown 预览](https://raw.githubusercontent.com/fortunatex-init/tabby-mcp-jc/master/docs/screenshots/v0.5.0/zh/skills.png)

Windows 上的技能目录为 `%APPDATA%\tabby\tabby-mcp-jc\skills\`，所有已接入的智能体共用。**MCP使用指南**
固定在文件树顶部，受删除保护。智能体通过 `SKILL.md` 读取这份指南。打开指南可编辑正文。在树上右键指南并选择 **恢复默认**
，即可还原插件自带的内容。

拖动其他节点的手柄可以调整同级顺序，顺序自动保存，新节点排在已保存顺序之后。通过 **编辑** 可以修改名称和上级文件夹，节点类型和
Markdown 文件后缀固定。也可以删除这些节点，拖动左右面板的分隔线可以调整树的宽度。

智能体每次请求保存时，Tabby
都会展示调用方、相对路径、修改说明和内容差异，确认后才写入。拒绝、取消或修订冲突都会保留原文件。升级时，未自行修改的基础指南会自动更新。如果本地内容和内置模板都有更新，你可以保留当前内容或采用新版模板。

### 命令确认与白名单

**白名单** 页的 **白名单外需确认** 默认开启，填入命令和自动回车都遵循这个开关。自动回车请求触发确认时，按钮会显示 **写入并按回车**。
如果命令确认框在后台打开，Tabby 的任务栏图标会闪烁，当前窗口仍保留焦点。切回 Tabby 后闪烁停止。
30 秒倒计时只在该 Tabby 窗口位于前台时累计。超时或客户端断开后，确认框关闭，命令不会写入。`write_terminal` 会去掉换行，遇到行上已有待提交文本时返回 `pending_input`。

**白名单** 页按命令前缀紧凑分组。正则表达式分组默认折叠，展开后长正则自动换行。保存和匹配普通命令规则时，都会去掉首尾空白，并把参数之间的连续空格和制表符合并为一个空格。引号中的空格照原样保留。

![紧凑排列的白名单命令分组，正则表达式默认折叠](https://raw.githubusercontent.com/fortunatex-init/tabby-mcp-jc/master/docs/screenshots/v0.5.0/zh/whitelist.png)

点击右上角的 **命令测试**，可以查看每个命令片段命中的规则，以及写入时是否需要确认。片段未命中时，可点 **添加到白名单**，核对建议规则后保存。

![命令测试弹窗显示 Git 命令的匹配结果，未命中的片段可以添加到白名单](https://raw.githubusercontent.com/fortunatex-init/tabby-mcp-jc/master/docs/screenshots/v0.5.0/zh/command-test.png)

### 审计日志

**日志** 显示执行时间、来源、工具、命令和结果。时间按本机时区显示，格式为 `yyyy-MM-dd HH:mm:ss`。记录按执行时间从新到旧排列，默认每页 10 条，可切换为 20、50 或 100 条，并按关键词、来源和结果筛选。点击写入命令旁的 **测试白名单**，弹窗会带入原命令并按当前规则匹配。关闭弹窗后可继续查看原来的页码和筛选结果。

点击日志页的 **设置** 可以开关审计记录、查看文件路径和设置日志保留天数。默认保留 30 天，今天计入天数。保存新的保留期后立即清理过期日志。旁边的 **清空** 会弹窗确认，确认后删除全部日志，包括其他页和被筛选隐藏的记录。

![分页日志，显示完整执行时间、来源和结果筛选，以及测试白名单入口](https://raw.githubusercontent.com/fortunatex-init/tabby-mcp-jc/master/docs/screenshots/v0.5.0/zh/logs.png)

点击工具栏按钮可打开 MCP 设置。可在顶部状态面板、工具栏子菜单或用默认快捷键 `Ctrl-Shift-M` 暂停和恢复服务。HTTP 请求需要通过 Bearer 和 Origin 校验。重置 Token 后旧凭证立即失效，插件会更新匹配的 Codex 和 Grok Build 配置。Claude 桌面客户端需要重启，远程客户端需要更新凭证。

客户端须先通过 `initialize` 登记名称，才能列出或调用工具。HTTP 客户端在后续请求中回传 `Mcp-Session-Id`。缺少会话 ID 时返回
HTTP 400，会话已失效时返回 HTTP 404，此时客户端需要重新握手。日志中的来源取自该会话握手时声明的客户端名称。

## 开发

协议级检查统一登记在 `src/core/mcp-interceptors.ts`。HTTP、stdio 和窗口管道在分派方法前依次运行这些检查，首个拒绝会终止请求。

开发使用 Node.js 24、`package.json` 锁定的 pnpm 和稳定版 Rust 工具链。`pnpm test` 与 `pnpm build` 先编译本机的
Claude 程序。Linux 使用对应架构的 musl 目标。构建与测试所需的工具链无需随插件安装。

```sh
pnpm install
pnpm typecheck
pnpm test
pnpm build
```

发布前，`prepublishOnly` 通过 `node scripts/build-shim.mjs --all` 重建 Windows、macOS、Linux 的 x64 和 ARM64 程序。
在 Windows 发布机上，用 `rustup target add` 安装脚本中列出的六个目标，准备 MSVC x64 和 ARM64 构建工具与 Windows SDK。
macOS 交叉编译用 Zig 和 cargo-zigbuild，可以放在 PATH 中，也可以分别用
`python -m pip install --target build/zig-sdk ziglang` 和 `python -m pip install --target build/zig-tools --no-deps cargo-zigbuild`。
可用 `pnpm build:shim linux-arm64` 单独编译一个目标。包内的 `dist/shim.js` 仅保留给尚未迁移的旧配置。

设置 `TABBY_PLUGINS` 指向本仓库后启动 Tabby，即可加载本地构建。界面使用 Tabby 和 Bootstrap 提供的 CSS 变量，
`src/styles/tabby-theme-vars.css` 供编辑器参考。

[CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/deed.zh)
