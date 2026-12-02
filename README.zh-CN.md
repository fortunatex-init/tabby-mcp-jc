# tabby-mcp-jc

[![version](https://img.shields.io/badge/version-0.4.1-blue)](https://www.npmjs.com/package/tabby-mcp-jc)
[![npm downloads](https://img.shields.io/npm/dm/tabby-mcp-jc.svg)](https://www.npmjs.com/package/tabby-mcp-jc)
[![Tabby](https://img.shields.io/badge/Tabby-plugin-4a90d9)](https://tabby.sh/)
[![MCP](https://img.shields.io/badge/MCP-stdio%20%2B%20Streamable%20HTTP-8a63d2)](https://modelcontextprotocol.io/)
[![license](https://img.shields.io/badge/license-CC%20BY--NC%204.0-green)](https://creativecommons.org/licenses/by-nc/4.0/)

[English](README.md) | [简体中文](README.zh-CN.md)

将 Claude、Codex 或 Grok Build 接入 Tabby 后，智能体可以查找标签页、读取终端输出，并把命令填入终端供你核对。**按下回车才会执行，回车由你来按。** 多个客户端还可以共用 Markdown 技能文件，通过已连接的 SSH 标签上传和下载文件。

![MCP Server 总览，显示本地管道、HTTP 入口和网络设置](https://raw.githubusercontent.com/fortunatex-init/tabby-mcp-jc/master/docs/screenshots/v0.4.0/zh/overview.png)

## 安装与接入

1. 在 [Tabby](https://tabby.sh/) 的 **设置 → 插件** 搜索并安装 `tabby-mcp-jc`。安装或升级后重启 Tabby。
2. 打开 **设置 → MCP Server → 客户端**，选择 **Claude**、**Codex** 或 **Grok Build**，点击 **接入**。插件会在写入前备份配置文件，替换已有的 `tabby-mcp-jc` 同名配置时会请你确认。
3. 重启 Claude 桌面客户端，或在 Codex、Grok Build 中刷新 MCP。让智能体列出 Tabby 标签页即可验证连接。

实心圆表示本机客户端已配置，空心圆表示尚未接入。「其他」旁的菱形表示 HTTP 入口的可用状态。上方计数显示三个本机客户端中已有几个完成配置。

![客户端页选中 Codex，显示一个本机客户端已接入，HTTP 入口可用](https://raw.githubusercontent.com/fortunatex-init/tabby-mcp-jc/master/docs/screenshots/v0.4.0/zh/clients.png)

| 客户端 | 连接方式 |
| --- | --- |
| Claude 桌面客户端 | 通过 `node` 和 `dist/shim.js` 使用 stdio 连接。shim 从本地文件读取 Token。 |
| Codex | 使用 Streamable HTTP。「接入」会把地址和 Bearer 请求头写入 Codex 的 TOML 配置。 |
| Grok Build（原 Cursor） | 使用 Streamable HTTP。「接入」会把地址和 Bearer 请求头写入 `~/.cursor/mcp.json`，[官方 MCP 文档](https://docs.grok.com/build/agents-window/mcp)仍沿用这个全局配置路径。 |
| 其他客户端 | 在 **客户端 → 其他** 选择本机、局域网或已有的 HTTPS 隧道地址，再点 **复制接入提示词**。复制的内容包含 Token，只发给需要接入的客户端。 |

HTTP 服务在 Tabby 进程内运行，默认监听 `127.0.0.1`，通常使用 `http://127.0.0.1:18765/mcp`。端口被占用时，请使用设置页显示的实际地址。同一配置的多个窗口共用监听。页面上的 **重启** 会重启当前窗口的 MCP 管道并刷新 HTTP 服务。升级插件后需重启 Tabby 才能加载新版。

## MCP 工具

| 工具 | 用途 |
| --- | --- |
| `list_tabs` | 列出本地与 SSH 终端标签页及其 ID。 |
| `read_terminal` | 读取纯文本输出。传入上一次的 `cursor` 可增量读取，写入命令后从写入行开始读取。 |
| `write_terminal` | 将命令填入终端供你核对，保护行上已有的待提交输入。 |
| `await_enter` | 单次等待回车约 30 秒，返回 `submitted` 或 `timed_out`，可同时返回终端输出。 |
| `upload_file` | 通过所选 SSH 标签的 SFTP 连接上传单个文件，支持校验后续传。 |
| `download_file` | 将远端文件下载到运行 Tabby 的电脑。 |
| `list_skills` | 列出共享 Markdown 文件和目录。 |
| `read_skill` | 读取技能正文及当前修订标识。 |
| `save_skill` | 提交完整 Markdown 正文和修改说明，由你在 Tabby 中确认保存。 |

### 终端与文件权限

在 **配置 → 模型权限** 中按需开启读取终端、等待回车、上传文件或下载文件。四项默认均关闭。单次读取行数默认上限为 200。插件设置保存在 Tabby 的 `config.yaml` 中，节点为 `tabbyMcp`。

![模型权限，包括读取终端、等待回车、上传文件和下载文件](https://raw.githubusercontent.com/fortunatex-init/tabby-mcp-jc/master/docs/screenshots/v0.4.0/zh/permissions.png)

智能体写入命令后会调用 `await_enter`，等待你核对并按回车。智能体指引要求优先写一条短命令，每次最多三条。管道的每一段、内联脚本里的每一条命令都单独计数。

文件传输使用 `tab_id`、`local_path` 和 `remote_path`，两端路径均需包含文件名，父目录须已存在。成功后替换目标文件，下载失败或取消时保留原有本地文件。Tabby 原生传输列表可查看速度、进度和取消传输。续传时用相同路径再次调用 `upload_file` 并设置 `resume: true`。插件先核对远端已写入的内容，再追加剩余部分。`bytes_transferred` 只统计本次上传的字节。

### 共享技能

打开 **技能管理** 可以浏览、搜索、预览和编辑 Markdown。文件树直接显示 `skills` 内的文件和文件夹。右键文件夹或树下方的空白处，选择 **新建**。空白处默认选中根目录，弹窗中可以切换父目录。新建 Markdown 文件时输入 `Debian`，会生成 `Debian.md`。让智能体保存名为 `Debian` 的技能时，默认保存到根目录的 `Debian.md`。需要放进子目录时，可明确指定 `Linux/Debian.md`。

![技能管理页选中 Debian.md，左侧为文件树，右侧为 Markdown 预览](https://raw.githubusercontent.com/fortunatex-init/tabby-mcp-jc/master/docs/screenshots/v0.4.0/zh/skills.png)

Windows 上的技能目录为 `%APPDATA%\tabby\tabby-mcp-jc\skills\`，所有已接入的智能体共用。**MCP使用指南** 固定在文件树顶部，受删除保护。智能体通过 `SKILL.md` 读取这份指南。打开指南可编辑正文。在树上右键指南并选择 **恢复默认**，即可还原插件自带的内容。

拖动其他节点的手柄可以调整同级顺序，顺序自动保存，新节点排在已保存顺序之后。通过 **编辑** 可以修改名称和上级文件夹，节点类型和 Markdown 文件后缀固定。也可以删除这些节点，拖动左右面板的分隔线可以调整树的宽度。

智能体每次请求保存时，Tabby 都会展示调用方、相对路径、修改说明和内容差异，确认后才写入。拒绝、取消或修订冲突都会保留原文件。升级时，未自行修改的基础指南会自动更新。如果本地内容和内置模板都有更新，你可以保留当前内容或采用新版模板。

### 命令确认与审计

默认情况下，写入白名单外的命令会弹出确认框。30 秒倒计时只在该 Tabby 窗口位于前台时累计。超时或客户端断开后，确认框关闭，命令不会写入。`write_terminal` 会剥掉换行，遇到行上已有待提交文本时返回 `pending_input`。

![命令白名单编辑器，显示规则内容和行号](https://raw.githubusercontent.com/fortunatex-init/tabby-mcp-jc/master/docs/screenshots/v0.4.0/zh/whitelist.png)

点击工具栏按钮可打开 MCP 设置，通过子菜单或默认快捷键 `Ctrl-Shift-M` 可以暂停或恢复服务。「最近调用」可查看审计记录。HTTP 请求需要通过 Bearer 和 Origin 校验。重置 Token 后旧凭证立即失效，插件会更新匹配的 Codex 和 Grok Build 配置。Claude 桌面客户端需要重启，远程客户端需要更新凭证。

## 开发

本地构建使用 Node.js 24，以及 `package.json` 锁定的 pnpm 版本。Claude 桌面客户端的 stdio shim 也需要本机 Node.js。Codex 和 Grok Build 通过 Tabby 内置的 HTTP 服务连接。

```sh
pnpm install
pnpm typecheck
pnpm test
pnpm build
```

设置 `TABBY_PLUGINS` 指向本仓库后启动 Tabby，即可加载本地构建。界面使用 Tabby 和 Bootstrap 提供的 CSS 变量，`src/styles/tabby-theme-vars.css` 供编辑器参考。

[CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/deed.zh)
