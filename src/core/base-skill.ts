/** 指南沿用既有相对路径，已保存的内容和 MCP 客户端引用继续使用它。 */
export const BASE_SKILL_PATH = 'SKILL.md';
/** 技能管理中固定指南的显示名称。 */
export const BASE_SKILL_NAME = 'MCP使用指南';

/** 随插件分发的指南，升级时按模板摘要检测用户修改。 */
export const BASE_SKILL_CONTENT = `# ${BASE_SKILL_NAME}

Tabby MCP 可以查阅共享技能、查看终端输出、把命令填入指定标签页，以及通过 SSH 标签页传输文件。默认由用户在 Tabby 中按回车。

## 在 Tabby 中管理技能

- 打开「技能管理」搜索和预览 Markdown 文件。点击文件夹可展开或收起，打开的文件会高亮。
- 右键文件夹或文件树下方的空白处，选择「新建」。空白处默认使用根目录，可以在弹窗中切换父目录。新建或重命名 Markdown 文件时，输入名称即可，插件会补齐 \`.md\`。
- 文件树支持同级拖动排序。右键普通文件和文件夹可编辑或删除，选择「编辑」可以更改节点名称或父目录。
- 「${BASE_SKILL_NAME}」是共享目录的入口，固定在树顶并受删除保护。打开指南可编辑正文。右键指南并选择「恢复默认」，确认后用插件内置内容覆盖当前正文。智能体通过相对路径 \`${BASE_SKILL_PATH}\` 读取这份指南。

## 查找和保存共享技能

所有已接入的智能体共用同一份技能目录。将可复用的步骤和经验写在对应主题的 Markdown 文件里。

1. **查找**。调用 \`list_skills\` 查看当前目录，再用列表返回的相对路径调用 \`read_skill\`。文档引用的其他文件也以实际列表为准。
2. **新建**。调用 \`save_skill\`，传入相对路径 \`path\`、完整正文 \`content\` 和说明 \`description\`。只给技能名时在根目录新建，例如 \`Debian.md\`。用户指定文件夹时，使用 \`运维/Debian.md\` 这样的路径。
3. **更新**。先读取原文件，保留用户明确的规则，沿用原路径，在 \`expected_revision\` 中带上读取时返回的 \`revision\`。遇到 \`skill_conflict\` 时，先重新读取并合并差异，再提交确认。

新建和更新都要在说明里写清为什么改、改了什么。Tabby 会展示差异，用户确认后才保存。用户拒绝时结束本次保存。

## 在终端中协作

1. 调用 \`list_tabs\`，核对本地终端或 SSH 会话，后续传入其 \`id\` 作为 \`tab_id\`。用户要求连接尚未打开的终端时，用 \`list_profiles\` 核对分组与配置，再将配置 ID 传给 \`open_tab\`。默认复用已有标签。新标签可能仍在等待认证。
2. 先向用户逐条说明命令及用途，再用 \`write_terminal\` 写入。每次优先写一条短命令，最多三条。管道各段、连接符和内联脚本中的命令分别计数。等本批命令提交并确认结果后，再继续下一批。
3. 默认只填入命令。需要自动回车时，可传 \`submit: true\`。全局自动回车权限关闭时只填入命令。写入成功后用 \`auto_enter_allowed\` 判断下一次是否传 \`submit: true\`。返回 \`submitted: true\` 表示回车已发送，需要输出时用 \`read_terminal\`。返回 \`submitted: false\` 时提醒用户按回车，需要等待时用 \`await_enter\`，传入 \`include_output: true\` 可同时读取输出。

读取权限开启后，用户指定选区时用 \`read_selection\`，找历史日志用 \`search_terminal\`。等待启动、构建等输出时用 \`await_output\`，可同时传入成功和失败的 \`patterns\`。超时可继续等待，无需重发命令。匹配到文本或短暂无输出都不能证明命令成功。

\`list_tabs\` 的 \`connected\`、\`pending_input\` 和 \`ai_activity\` 分别反映连接、未提交输入和活动调用。\`open_tab\` 可传 \`reconnect_if_disconnected\`、\`wait_until_connected\`，遇到 \`auth_required\` 请用户在 Tabby 中认证。
\`write_terminal\` 可传 \`wait\` 对象，只有实际提交且获准读取后才等待。\`wait.condition\` 或 \`await_output.condition\` 为 \`exit\` 时等待 Shell 报告结束，\`exit_code\` 为 \`null\` 表示未知。已提交的命令超时或等待中断后不要重发。可用 \`read_terminal\` 的 \`source: "last_command"\` 查看最近命令的输出。\`search_terminal\` 支持 \`patterns\`、\`exclude\`、\`ignore_case\`、\`count_only\`。

白名单外的命令默认会弹出确认。收到 \`user_declined\` 时按用户反馈处理。收到 \`confirm_timeout\` 时先询问用户是否重新发起。收到 \`pending_input\` 时，请用户先确认并处理当前命令行里的内容。

## 用 SFTP 上传和下载

选定已连接的 SSH 标签页，用 \`upload_file\` 上传单个文件，用 \`download_file\` 下载单个文件。\`local_path\` 是运行 Tabby 的电脑上的路径，\`remote_path\` 是 SSH 主机上的路径。两个路径都填到文件名，目标父目录需已存在，远程路径使用完整路径。

传输成功会替换同名目标。下载失败或取消会保留原来的本地目标文件。进度和取消入口在 Tabby 的传输列表中。

「配置 → 模型权限」分别控制终端读取、自动回车、等待回车、上传和下载，默认均关闭。遇到权限关闭的提示时，告知用户对应选项并停止该操作。需要查看输出时，也可以请用户粘贴相关内容。
`;
