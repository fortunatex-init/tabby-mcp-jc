import { PRODUCT_NAME } from '../core/product-name';

export const MESSAGES: Record<string, { zh: string; en: string }> = {
    'activity.operating': {
        zh: '{clients} 正在操作此标签页',
        en: 'Active on this tab · {clients}',
    },
    'activity.recent': { zh: '{clients} 刚刚操作过此标签页', en: 'Recently active · {clients}' },
    'activity.writing': { zh: '{clients} 正在请求写入', en: 'Write in progress · {clients}' },
    'activity.wrote': { zh: '{clients} 刚刚请求过写入', en: 'Recent write request · {clients}' },
    'settings.portChip': {
        zh: '端口',
        en: 'Port',
    },
    'settings.windowId': {
        zh: '窗口 ID',
        en: 'Window ID',
    },
    'settings.restart': {
        zh: '重启 MCP',
        en: 'Restart MCP',
    },
    'settings.navigation': { zh: 'MCP 设置页面', en: 'MCP settings pages' },
    'settings.starHint': {
        zh: `在浏览器中打开 GitHub 仓库，为 ${PRODUCT_NAME} 点 Star`,
        en: `Open the ${PRODUCT_NAME} repository in your browser to star it on GitHub`,
    },
    'settings.openRepoFailed': {
        zh: '无法打开 GitHub 仓库，请检查默认浏览器设置。',
        en: 'Could not open the GitHub repository. Check your default browser settings.',
    },
    'settings.config': {
        zh: '配置',
        en: 'Settings',
    },
    'settings.clients': {
        zh: '客户端',
        en: 'Clients',
    },
    'settings.whitelist': {
        zh: '白名单',
        en: 'Whitelist',
    },
    'settings.audit': {
        zh: '日志',
        en: 'Logs',
    },
    'settings.running': {
        zh: '运行中',
        en: 'Running',
    },
    'settings.stopped': {
        zh: '已停止',
        en: 'Stopped',
    },
    'settings.startFailed': {
        zh: '启动失败',
        en: 'Failed to start',
    },
    'settings.httpRunning': {
        zh: '运行中',
        en: 'Running',
    },
    'settings.httpIdle': {
        zh: '未启动',
        en: 'Not started',
    },
    'settings.httpStarting': {
        zh: '启动中',
        en: 'Starting',
    },
    'settings.httpError': {
        zh: '出错',
        en: 'Error',
    },
    'settings.hostedElsewhere': {
        zh: '由其他 Tabby 窗口托管',
        en: 'Hosted by another Tabby window',
    },
    'settings.portFallback': {
        zh: '端口 {old} 被占用，已使用 {new}',
        en: 'Port {old} is in use; using {new}',
    },
    'settings.lanePipe': {
        zh: '本地管道',
        en: 'Local pipe',
    },
    'settings.laneHttp': {
        zh: 'HTTP 入口',
        en: 'HTTP endpoint',
    },
    'settings.lanChip': {
        zh: '监听局域网',
        en: 'LAN listener',
    },
    'settings.pauseBadge': {
        zh: '已暂停',
        en: 'Paused',
    },
    'settings.pauseBarBody': {
        zh: 'MCP 请求已暂停。恢复后，客户端需重新连接。',
        en: 'MCP requests are paused. Clients must reconnect after resuming.',
    },
    'settings.resumeService': {
        zh: '恢复服务',
        en: 'Resume service',
    },
    'settings.pauseService': { zh: '暂停服务', en: 'Pause service' },
    'clients.editPort': { zh: '编辑 HTTP 监听端口', en: 'Edit HTTP listening port' },
    'clients.portLabel': { zh: 'HTTP 监听端口', en: 'HTTP listening port' },
    'clients.portApply': { zh: '应用', en: 'Apply' },
    'clients.portApplying': { zh: '应用中…', en: 'Applying…' },
    'clients.portReset': {
        zh: '恢复默认端口，点击应用后生效',
        en: 'Restore the default port, then click Apply',
    },
    'clients.portHelp': {
        zh: '默认 {port}。更改后需重新连接 HTTP 客户端。',
        en: 'Default {port}. Reconnect HTTP clients after changing the port.',
    },
    'clients.portOverride': {
        zh: '端口由环境变量 TABBY_MCP_HTTP_PORT 指定。',
        en: 'TABBY_MCP_HTTP_PORT controls the port.',
    },
    'clients.portInvalid': {
        zh: '请输入 1 到 65535 之间的整数。',
        en: 'Enter a whole number from 1 to 65535.',
    },
    'clients.portBusy': {
        zh: 'HTTP 入口正在切换，请稍后重试。',
        en: 'The HTTP listener is changing. Try again shortly.',
    },
    'clients.portUnavailable': {
        zh: '端口 {port} 被占用或无法启用，请检查端口后重试。',
        en: 'Port {port} is in use or unavailable. Check the port and try again.',
    },
    'clients.portSaved': { zh: 'HTTP 端口已设为 {port}', en: 'HTTP port set to {port}' },
    'clients.portSyncTitle': { zh: '同步客户端端口？', en: 'Update client ports?' },
    'clients.portSyncBody': {
        zh: 'HTTP 已切换到端口 {port}。是否备份并更新 {names} 中使用端口 {previous} 的本机地址？仅更新凭证匹配的配置。其他客户端请手动更新。',
        en: 'HTTP now uses port {port}. Back up and update local URLs using port {previous} in {names}? Only entries with matching tokens will change. Update other clients manually.',
    },
    'clients.portSync': { zh: '备份并同步', en: 'Back up and update' },
    'clients.portManual': {
        zh: 'HTTP 已切换到 {port}，请更新客户端地址并重新连接。',
        en: 'HTTP switched to {port}. Update client URLs and reconnect.',
    },
    'clients.portSynced': {
        zh: '已同步端口 {port}，请刷新客户端连接。',
        en: 'Updated clients to port {port}. Reconnect to apply.',
    },
    'clients.portSyncFailed': {
        zh: 'HTTP 已切换到 {port}，{names} 未同步，请手动检查配置。',
        en: 'HTTP switched to {port}. Check the configuration for {names} manually.',
    },
    'clients.otherPill': {
        zh: '其他',
        en: 'Other',
    },
    'clients.pageTitle': {
        zh: '客户端接入',
        en: 'Client setup',
    },
    'clients.otherName': {
        zh: '其他客户端',
        en: 'Other clients',
    },
    'clients.otherSub': {
        zh: '选择目标客户端可访问的地址。复制接入信息后，粘贴给该客户端中的 AI 助手配置并验证。',
        en: 'Choose a URL the target client can reach. Copy the instructions and paste them into that client’s AI assistant for setup and verification.',
    },
    'clients.otherAvailable': {
        zh: 'HTTP 入口运行中',
        en: 'HTTP listener running',
    },
    'clients.otherUnavailable': {
        zh: 'HTTP 入口未就绪',
        en: 'HTTP listener not ready',
    },
    'clients.otherPaused': {
        zh: 'HTTP 入口已暂停',
        en: 'HTTP listener paused',
    },
    'clients.copyPrompt': {
        zh: '复制接入信息（含 Token）',
        en: 'Copy setup instructions with Token',
    },
    'clients.previewPrompt': {
        zh: '预览接入说明（不含 Token）',
        en: 'Preview instructions without token',
    },

    'clients.promptAddress': {
        zh: '接入地址',
        en: 'Setup address',
    },
    'clients.credentials': {
        zh: '访问凭证',
        en: 'Credentials',
    },
    'clients.manageCredentials': {
        zh: '凭证维护',
        en: 'Credential maintenance',
    },
    'clients.httpError': {
        zh: 'HTTP 入口异常',
        en: 'HTTP listener error',
    },
    'clients.httpErrorDetail': {
        zh: 'HTTP 入口异常：{detail}',
        en: 'HTTP listener error: {detail}',
    },

    'settings.tokenFileWriteFailed': {
        zh: '无法写入 token 文件: {err}',
        en: 'Could not write the token file: {err}',
    },
    'config.modelCanDo': {
        zh: '模型权限',
        en: 'Model permissions',
    },
    'config.modelPermissionsScope': {
        zh: '对所有 Tabby 终端生效',
        en: 'Applies to all Tabby terminals',
    },
    'config.terminalOperations': { zh: '终端操作', en: 'Terminal operations' },
    'config.fileTransfer': { zh: '文件传输', en: 'File transfers' },
    'config.fileTransferScope': { zh: '仅 SSH 会话', en: 'SSH sessions only' },
    'config.sftpTransfer': { zh: 'SFTP 文件传输', en: 'SFTP transfers' },
    'config.sftpTransferHelp': {
        zh: '分别允许模型上传本机文件、下载远端文件。',
        en: 'Allow local uploads and remote downloads independently.',
    },
    'config.allowUpload': { zh: '上传文件', en: 'Upload files' },
    'config.allowUploadHelp': {
        zh: '允许模型使用 Tabby 原生 SFTP 上传本机文件。',
        en: "Allow the model to upload local files using Tabby's native SFTP.",
    },
    'config.allowDownload': { zh: '下载文件', en: 'Download files' },
    'config.allowDownloadHelp': {
        zh: '允许模型使用 Tabby 原生 SFTP 下载远端文件。',
        en: "Allow the model to download remote files using Tabby's native SFTP.",
    },
    'config.connections': { zh: '终端连接', en: 'Connections' },
    'config.sharedSkills': { zh: '共享技能', en: 'Shared skills' },
    'config.permissionChangeFailed': {
        zh: '权限保存失败，该权限已关闭。{error}',
        en: 'Could not save this permission. It has been turned off. {error}',
    },
    'config.allowWriteTerminal': { zh: '写入终端', en: 'Write to terminals' },
    'config.allowWriteTerminalHelp': {
        zh: '开启后，模型可以填入命令，默认由你按回车执行。',
        en: 'Allow the model to type commands. By default, you press Enter to run them.',
    },
    'config.autoEnterShort': { zh: '自动回车', en: 'Auto Enter' },
    'config.enterMode': { zh: '回车方式', en: 'Enter mode' },
    'config.waitModeHelp': {
        zh: '模型填入命令，等你按回车执行。',
        en: 'The model types a command and waits for you to press Enter.',
    },
    'config.autoModeSaved': { zh: '已开启自动回车', en: 'Auto Enter enabled' },
    'config.waitModeSaved': { zh: '已切换为等待回车', en: 'Switched to Wait for Enter' },
    'config.restoreAutoEnter': {
        zh: '重新开启写入时，将恢复之前启用的自动回车。白名单规则仍然适用。',
        en: 'Turning writing back on will restore automatic Enter. Whitelist rules still apply.',
    },
    'config.allowSendKeys': { zh: '发送特殊按键', en: 'Send terminal keys' },
    'config.allowSendKeysHelp': {
        zh: '每次确认后发送一个按键，可能中断任务、清空输入或退出会话。',
        en: 'Approve each key separately. A key can interrupt a task, clear input or end a session.',
    },
    'config.allowListProfiles': { zh: '查看连接配置', en: 'List saved profiles' },
    'config.allowListProfilesHelp': {
        zh: '列出保存的本地和 SSH 配置摘要，不含凭据。',
        en: 'List saved local and SSH profile summaries without credentials.',
    },
    'config.allowConnectTab': { zh: '打开或重连终端', en: 'Open or reconnect terminals' },
    'config.allowConnectTabHelp': {
        zh: '使用已有配置 ID 或标签 ID 建立连接，认证由 Tabby 处理。',
        en: 'Connect using a known profile or tab ID. Tabby handles authentication.',
    },
    'config.allowCloseTab': { zh: '关闭临时终端', en: 'Close temporary terminals' },
    'config.allowCloseTabHelp': {
        zh: '仅允许申请关闭 MCP 新建的终端，每次需要确认。',
        en: 'Request closure of MCP-created terminals only. Each closure needs approval.',
    },
    'config.allowListFiles': { zh: '浏览远端目录', en: 'Browse remote directories' },
    'config.allowListFilesHelp': {
        zh: '列出 SFTP 目录中的名称、类型、大小和修改时间。上传和下载单独授权。',
        en: 'List SFTP names, types, sizes and modification times. Upload and download permissions are separate.',
    },
    'config.allowReadSkills': { zh: '读取共享技能', en: 'Read shared skills' },
    'config.allowReadSkillsHelp': {
        zh: '允许列出和读取共享技能。关闭后仍可读取插件自带的使用指南。',
        en: 'List and read shared skills. The bundled guide remains accessible when this is off.',
    },
    'config.allowSaveSkill': { zh: '保存共享技能', en: 'Save shared skills' },
    'config.allowSaveSkillHelp': {
        zh: '允许提出新建或更新请求，每次查看差异并确认后才保存。',
        en: 'Allow proposals to create or update skills. Review and approve each change before saving.',
    },
    'config.bindNotApplied': {
        zh: '未能确认 HTTP 入口已监听 {host}，请检查持有监听的 Tabby 窗口。',
        en: 'Could not confirm that HTTP is listening on {host}. Check the Tabby window hosting the listener.',
    },
    'config.allowRead': {
        zh: '读取终端输出',
        en: 'Read terminal output',
    },
    'config.allowReadHelp': {
        zh: '允许读取输出和选区、搜索终端历史及等待输出。终端可能含密钥，默认关闭。',
        en: 'Allows reading output and selections, searching scrollback and waiting for output. Off by default because terminals may contain secrets.',
    },
    'config.maxLines': {
        zh: '单次最多',
        en: 'Max per read',
    },
    'config.maxLinesUnit': {
        zh: '行',
        en: 'lines',
    },
    'config.maxLinesHelp': {
        zh: '可设为 1 至 5000 行。',
        en: 'Set between 1 and 5,000 lines.',
    },
    'config.allowWait': {
        zh: '等待回车',
        en: 'Wait for Enter',
    },
    'config.allowAutoEnter': {
        zh: '允许模型自动按回车',
        en: 'Allow the model to press Enter',
    },
    'config.allowAutoEnterHelp': {
        zh: '模型可直接执行命令，白名单规则仍然适用。',
        en: 'The model can run commands immediately. Whitelist rules still apply.',
    },
    'config.confirmAutoEnterTitle': {
        zh: '允许模型自动按回车？',
        en: 'Allow the model to press Enter?',
    },
    'config.confirmAutoEnterBody': {
        zh: '开启后，模型可以在所有 Tabby 终端中按回车，立即提交它输入的命令。白名单内的命令无需逐条确认。如果已开启“白名单外需确认”，白名单外的命令仍需你确认。',
        en: 'The model will be able to press Enter in all Tabby terminals and immediately submit commands it types. Whitelisted commands need no individual approval. If “Confirm outside the whitelist” is on, other commands still require your approval.',
    },
    'config.confirmAutoEnterEnable': {
        zh: '确认开启',
        en: 'Enable automatic Enter',
    },
    'config.autoEnterChangeFailed': {
        zh: '无法更改自动回车设置：{error}',
        en: 'Could not change the automatic Enter setting: {error}',
    },
    'config.allowWaitHelp': {
        zh: '写入后最多等待约 30 秒，由你按回车提交。',
        en: 'Waits up to about 30 seconds after writing for you to press Enter.',
    },
    'config.confirmOutside': {
        zh: '白名单外需确认',
        en: 'Confirm outside the whitelist',
    },
    'config.confirmHelp': {
        zh: '对所有终端生效。未命中的命令在填入或自动回车前都需确认，确认框在前台累计 30 秒后自动拒绝。',
        en: 'Applies to all terminals. Unmatched commands need approval before typing or automatic Enter. Requests expire after 30 seconds in the foreground.',
    },
    'config.audit': {
        zh: '审计日志',
        en: 'Audit log',
    },
    'config.auditHelp': {
        zh: '按自然日计算，今天算第 1 天。保存新的保留天数后，系统会立即删除过期日志。',
        en: 'Today counts as day one. Saving a new retention period immediately deletes expired logs.',
    },
    'audit.retention': { zh: '日志保留天数', en: 'Log retention (days)' },
    'audit.invalidDays': {
        zh: '请输入至少为 1 的整数。',
        en: 'Enter a whole number of at least 1.',
    },
    'audit.logPath': { zh: '今日日志文件', en: 'Today’s log file' },
    'whitelist.help': {
        zh: '批量编辑时每行一条规则。<code>git status</code> 按完整词匹配命令前缀，<code>/^kubectl (get|describe) /</code> 按正则匹配。<br />引号外的 <code>;</code>、<code>|</code> 和 <code>&amp;&amp;</code> 会分隔命令。所有片段都命中时，整行才命中白名单。<code>2&gt;/dev/null</code>、<code>2&gt;&amp;1</code> 和 <code>&gt;$null</code> 等重定向不参与匹配。<br />命令替换、子表达式、脚本块和文件重定向会使整行无法命中。开启「白名单外需确认」时，未命中的命令会弹窗。',
        en: 'In bulk edit, enter one rule per line. <code>git status</code> matches a command prefix at a word boundary. <code>/^kubectl (get|describe) /</code> matches a regular expression.<br />Outside quotes, <code>;</code>, <code>|</code> and <code>&amp;&amp;</code> separate commands. Every segment must match for the full line to match. Redirects such as <code>2&gt;/dev/null</code>, <code>2&gt;&amp;1</code> and <code>&gt;$null</code> are ignored during matching.<br />Command substitutions, subexpressions, script blocks and file redirections prevent a match for the whole line. Unmatched commands prompt when “Confirm outside the whitelist” is on.',
    },
    'whitelist.testCommand': { zh: '命令测试', en: 'Test command' },
    'whitelist.rulesTitle': { zh: '白名单规则', en: 'Whitelist rules' },
    'whitelist.addRule': { zh: '添加规则', en: 'Add rule' },
    'whitelist.groupHint': {
        zh: '分组仅用于浏览，匹配时仍按原顺序逐条检查规则。',
        en: 'Groups are for browsing. Rules match in their original order.',
    },
    'whitelist.simpleGroup': { zh: '单命令', en: 'Commands' },
    'whitelist.regexGroup': { zh: '正则表达式', en: 'Regular expressions' },
    'whitelist.syntax': { zh: '匹配规则说明', en: 'How rules match' },
    'whitelist.editRule': { zh: '编辑规则', en: 'Edit rule' },
    'whitelist.bulk': { zh: '批量编辑', en: 'Bulk edit' },
    'whitelist.ruleText': { zh: '规则原文', en: 'Rule text' },
    'whitelist.onePerLine': { zh: '每行一条规则', en: 'One rule per line' },
    'whitelist.deleteRule': { zh: '删除', en: 'Delete' },
    'whitelist.saveRule': { zh: '保存', en: 'Save' },
    'whitelist.singleLine': {
        zh: '请输入一条完整的单行规则。',
        en: 'Enter one rule on a single line.',
    },
    'whitelist.editConflict': {
        zh: '白名单已在其他窗口更改。请重新打开最新规则再编辑。',
        en: 'The whitelist changed in another window. Reopen the latest rules to edit them.',
    },
    'whitelist.saveFailed': {
        zh: '白名单保存失败：{error}',
        en: 'Could not save the whitelist: {error}',
    },
    'whitelist.confirmationSaveFailed': {
        zh: '无法更改白名单确认设置：{error}',
        en: 'Could not change the whitelist confirmation setting: {error}',
    },
    'whitelist.testInput': { zh: '命令', en: 'Command' },
    'whitelist.testConfirmationOn': {
        zh: '白名单外需确认：已开启',
        en: 'Confirmation outside the whitelist is on',
    },
    'whitelist.testConfirmationOff': {
        zh: '白名单外需确认：已关闭',
        en: 'Confirmation outside the whitelist is off',
    },
    'whitelist.testHint': {
        zh: '输入命令，预览当前规则的匹配结果',
        en: 'Enter a command to preview how the current rules match',
    },
    'whitelist.testMatch': { zh: '检查匹配', en: 'Check match' },
    'whitelist.testCleaned': { zh: '清理后的命令', en: 'Command after input cleanup' },
    'whitelist.testBlank': { zh: '（空）', en: '(empty)' },
    'whitelist.testEmpty': {
        zh: '没有可测试的命令，请输入命令文本。',
        en: 'Enter some command text to check its rules.',
    },
    'whitelist.testAllowed': {
        zh: '命中白名单，可跳过确认。',
        en: 'Whitelist match. No whitelist confirmation is needed.',
    },
    'whitelist.testConfirm': {
        zh: '未命中白名单，写入前会请求确认。',
        en: 'No whitelist match. Writing this command would require confirmation.',
    },
    'whitelist.testNoConfirm': {
        zh: '未命中白名单。「白名单外需确认」已关闭，写入时不会因白名单弹窗。',
        en: 'No whitelist match. “Confirm outside the whitelist” is off, so writing this command would skip the whitelist prompt.',
    },
    'whitelist.testNoSegments': {
        zh: '没有可匹配的命令片段。',
        en: 'There are no command segments to match.',
    },
    'whitelist.testSegment': { zh: '命令片段', en: 'Command segment' },
    'whitelist.testRule': { zh: '匹配规则', en: 'Matching rule' },
    'whitelist.testMiss': { zh: '未命中', en: 'No match' },
    'whitelist.testAddRule': { zh: '添加到白名单', en: 'Add to whitelist' },
    'whitelist.testReason.substitution': {
        zh: '整行包含命令替换，无法通过白名单匹配。',
        en: 'Command substitution prevents a whitelist match for the whole line.',
    },
    'whitelist.testReason.subshell': {
        zh: '整行包含子表达式或子 Shell，无法通过白名单匹配。',
        en: 'A subexpression or subshell prevents a whitelist match for the whole line.',
    },
    'whitelist.testReason.group': {
        zh: '整行包含脚本块或命令组，无法通过白名单匹配。',
        en: 'A script block or command group prevents a whitelist match for the whole line.',
    },
    'whitelist.testReason.redirect': {
        zh: '整行包含白名单不接受的重定向。',
        en: 'The line contains a redirection that the whitelist does not accept.',
    },
    'whitelist.testReason.unclosed-quote': {
        zh: '引号未闭合，无法确定命令片段。',
        en: 'An unclosed quote makes the command boundaries ambiguous.',
    },
    'whitelist.restore': {
        zh: '恢复默认',
        en: 'Restore defaults',
    },
    'whitelist.countPill': {
        zh: '{n} 条规则',
        en: '{n} rules',
    },
    'whitelist.restoreTitle': {
        zh: '恢复默认白名单',
        en: 'Restore the default whitelist',
    },
    'whitelist.restoreBody': {
        zh: '将用默认的 {after} 条替换现有的 {before} 条。此操作无法撤销。',
        en: 'Replace the current {before} rules with the {after} defaults. This cannot be undone.',
    },
    'whitelist.savedCount': {
        zh: '{before} 条 → {after} 条,已保存',
        en: '{before} → {after}, saved',
    },
    'whitelist.restored': {
        zh: '已恢复默认白名单',
        en: 'Default whitelist restored',
    },
    'audit.refresh': {
        zh: '刷新',
        en: 'Refresh',
    },
    'audit.settings': { zh: '设置', en: 'Log settings' },
    'audit.clear': {
        zh: '清空',
        en: 'Clear all logs',
    },
    'audit.pageSize': { zh: '每页条数', en: 'Entries per page' },
    'audit.pageCount': {
        zh: '第 {page} / {pages} 页，共 {total} 条',
        en: 'Page {page} of {pages} · {total} entries',
    },
    'audit.previousPage': { zh: '上一页', en: 'Previous' },
    'audit.nextPage': { zh: '下一页', en: 'Next' },
    'audit.searchPlaceholder': {
        zh: '搜索命令 / 说明…',
        en: 'Search command / note…',
    },
    'audit.allCallers': {
        zh: '全部调用方',
        en: 'All callers',
    },
    'audit.allResults': {
        zh: '全部结果',
        en: 'All results',
    },
    'audit.emptyHint': {
        zh: '模型调用工具后，日志会出现在这里。',
        en: 'Logs appear here after the model calls a tool.',
    },
    'audit.emptyDisabled': {
        zh: '审计日志已关闭。点击本页的「设置」可开启记录。',
        en: 'Audit logging is off. Enable it in Log settings to record new calls.',
    },
    'audit.filterEmpty': {
        zh: '没有匹配的日志',
        en: 'No matching logs',
    },
    'audit.filterEmptyHint': {
        zh: '试试清空筛选条件。',
        en: 'Try clearing the filters.',
    },
    'audit.loadingHint': {
        zh: '正在读取日志…',
        en: 'Reading logs…',
    },
    'audit.empty': {
        zh: '暂无日志',
        en: 'No logs yet',
    },
    'audit.time': {
        zh: '执行时间',
        en: 'Execution time',
    },
    'audit.caller': {
        zh: '来源',
        en: 'Source',
    },
    'audit.tool': {
        zh: '工具',
        en: 'Tool',
    },
    'audit.toolCommand': { zh: '工具 / 命令', en: 'Tool / command' },
    'audit.tab': {
        zh: '标签页',
        en: 'Tab',
    },
    'audit.command': {
        zh: '命令',
        en: 'Command',
    },
    'audit.note': {
        zh: '说明',
        en: 'Note',
    },
    'audit.result': {
        zh: '结果',
        en: 'Result',
    },
    'audit.testWhitelist': { zh: '测试白名单', en: 'Test whitelist' },
    'audit.reason': {
        zh: '原因：{reason}',
        en: 'Reason: {reason}',
    },
    'audit.timeout': {
        zh: '窗口在前台累计 30 秒,已自动拒绝',
        en: 'The window stayed in front for 30 seconds, so this was refused',
    },
    'audit.disconnected': {
        zh: '调用方已断开,确认框已关闭',
        en: 'The caller disconnected and the dialog was closed',
    },
    'audit.refreshed': {
        zh: '日志已刷新，共 {n} 条匹配记录',
        en: 'Logs refreshed. {n} matching entries.',
    },
    'audit.clearTitle': {
        zh: '清空全部日志？',
        en: 'Clear all logs?',
    },
    'audit.clearBody': {
        zh: '将永久删除保留期内的全部日志（共 {n} 条），包括其他页和被筛选隐藏的记录。',
        en: 'This permanently deletes all {n} retained log entries, including other pages and entries hidden by filters.',
    },
    'audit.clearStillThere': {
        zh: '清空后仍读到 {n} 条,日志文件可能删不掉(权限或被占用)',
        en: 'Still read {n} entries after clearing. The files may be locked or not writable.',
    },
    'audit.clearFailed': {
        zh: '清空失败',
        en: 'Clear failed',
    },
    'audit.cleared': {
        zh: '日志已清空',
        en: 'Logs cleared',
    },
    'confirm.send_keys.title': { zh: '发送终端按键？', en: 'Send a terminal key?' },
    'confirm.send_keys.warning': {
        zh: '按键会立即生效，可能中断任务、清除输入或退出当前会话。',
        en: 'This key takes effect immediately and may interrupt a task, clear input or end the session.',
    },
    'confirm.send_keys.approve': { zh: '发送按键', en: 'Send key' },
    'confirm.close_tab.title': {
        zh: '关闭 MCP 创建的终端？',
        en: 'Close this MCP-created terminal?',
    },
    'confirm.close_tab.warning': {
        zh: '关闭可能中断未检测到的任务并丢失未保存的内容。请确认目标终端已用完。',
        en: 'Closing may interrupt undetected tasks and discard unsaved work. Check that you are done with this terminal.',
    },
    'confirm.close_tab.approve': { zh: '关闭终端', en: 'Close terminal' },
    'confirm.title': {
        zh: '写入终端？',
        en: 'Write to the terminal?',
    },
    'confirm.submitTitle': {
        zh: '写入命令并按回车？',
        en: 'Type this command and press Enter?',
    },
    'confirm.submitPromise': {
        zh: '确认后，模型会在目标终端写入这条命令并立即按回车。',
        en: 'If you approve, the model will type this command in the target terminal and immediately press Enter.',
    },
    'confirm.submitWrite': {
        zh: '写入并按回车',
        en: 'Type and press Enter',
    },
    'confirm.target': {
        zh: '目标',
        en: 'Target',
    },
    'confirm.localTerminal': { zh: '本地', en: 'Local' },
    'confirm.modelNote': {
        zh: '模型的说明(仅供参考,请以命令本身为准)',
        en: 'The model’s note (a hint only — judge the command itself)',
    },
    'confirm.promise': {
        zh: '只会把文本写到光标处，回车仍由你来按。',
        en: 'Only types text at the cursor; you still press Enter.',
    },
    'confirm.reasonLabel': {
        zh: '拒绝理由(可选,会告诉模型)',
        en: 'Reason for refusing (optional, sent to the model)',
    },
    'confirm.reasonPlaceholder': {
        zh: '例如:别用 rm,改用 trash;或者先 cd 到项目目录',
        en: 'For example: don’t use rm, use trash; or cd into the project first',
    },
    'confirm.countdown': {
        zh: '{n} 秒后自动拒绝',
        en: 'Refuses automatically in {n}s',
    },
    'confirm.paused': {
        zh: '等你回到这个窗口，回来后还有 {n} 秒',
        en: 'Waiting until this window is in front. {n}s left after that.',
    },
    'confirm.refuse': {
        zh: '拒绝',
        en: 'Refuse',
    },
    'confirm.write': {
        zh: '写入',
        en: 'Write',
    },
    'confirm.metachar': {
        zh: '命令里含有 {detail},可以把一条只读命令变成任意命令,因此强制确认。',
        en: 'The command contains {detail}, which can turn a read-only command into an arbitrary one, so it always asks.',
    },
    'confirm.segment': {
        zh: '这一段不在白名单里:{detail}',
        en: 'This segment is not on the whitelist: {detail}',
    },
    'confirm.notOnList': {
        zh: '这条命令不在白名单里。',
        en: 'This command is not on the whitelist.',
    },
    'confirm.notWhitelisted': {
        zh: '这条命令不在白名单里。',
        en: 'This command is not on the whitelist.',
    },
    'confirm.ambiguous': {
        zh: '白名单匹配不唯一：{detail}',
        en: 'Ambiguous whitelist match: {detail}',
    },
    'common.loading': {
        zh: '加载中…',
        en: 'Loading…',
    },
    'common.cancel': {
        zh: '取消',
        en: 'Cancel',
    },
    'common.close': { zh: '关闭', en: 'Close' },
    'common.confirm': {
        zh: '确认',
        en: 'Confirm',
    },
    'common.ok': {
        zh: '确定',
        en: 'OK',
    },
    'common.withoutToken': {
        zh: '不含 token',
        en: 'Without token',
    },
    'common.copyWithToken': {
        zh: '复制（含 Token）',
        en: 'Copy (includes Token)',
    },
    'toolbar.paused': {
        zh: `${PRODUCT_NAME}（已暂停）`,
        en: `${PRODUCT_NAME} (paused)`,
    },
    'toolbar.resume': {
        zh: '恢复服务',
        en: 'Resume',
    },
    'toolbar.pauseAll': {
        zh: '全部断开并暂停',
        en: 'Disconnect all and pause',
    },
    'toolbar.resumed': {
        zh: '已恢复',
        en: 'Resumed',
    },
    'toolbar.pausedToast': {
        zh: '已暂停。重启 Tabby 后会自动恢复。',
        en: 'Paused. Restarting Tabby turns it back on.',
    },
    'toolbar.hotkey': {
        zh: 'MCP：全部断开并暂停 / 恢复服务',
        en: 'MCP: disconnect all and pause / resume',
    },
    'card.configPath': {
        zh: '配置文件 <code>{path}</code>',
        en: 'Config file <code>{path}</code>',
    },
    'card.configPathLab': {
        zh: '配置',
        en: 'Config',
    },
    'card.recorded': {
        zh: '配置里记录的:',
        en: 'Recorded in the config:',
    },
    'card.expected': {
        zh: '当前应该是:',
        en: 'It should be:',
    },
    'card.parseSuffix': {
        zh: ' —— 为避免破坏你的配置,接入按钮已禁用。',
        en: ' — the connect button is disabled so your config is left alone.',
    },
    'card.parsePrefix': {
        zh: '解析错误:',
        en: 'Parse error: ',
    },
    'card.rewrite': {
        zh: '写入',
        en: 'Write',
    },
    'card.connect': {
        zh: '接入',
        en: 'Connect',
    },
    'card.updateConfig': {
        zh: '更新配置',
        en: 'Update configuration',
    },
    'card.remove': {
        zh: '移除',
        en: 'Remove',
    },
    'card.refresh': {
        zh: '刷新',
        en: 'Refresh',
    },
    'clients.claudeName': {
        zh: 'Claude',
        en: 'Claude',
    },
    'clients.codexName': {
        zh: 'Codex',
        en: 'Codex',
    },
    'clients.cursorName': {
        zh: 'Grok Build',
        en: 'Grok Build',
    },
    'clients.claudeSub': {
        zh: 'stdio · 本地',
        en: 'stdio · local',
    },
    'clients.codexSub': {
        zh: 'Streamable HTTP',
        en: 'Streamable HTTP',
    },
    'clients.cursorSub': {
        zh: 'Streamable HTTP',
        en: 'Streamable HTTP',
    },
    'clients.claudeTitle': {
        zh: '接入 Claude',
        en: 'Connect Claude',
    },
    'clients.codexTitle': {
        zh: '接入 Codex',
        en: 'Connect Codex',
    },
    'clients.cursorTitle': {
        zh: '接入 Grok Build',
        en: 'Connect Grok Build',
    },
    'clients.parseError': {
        zh: '配置文件无法解析',
        en: 'The config file could not be parsed',
    },
    'clients.unhandled': {
        zh: '配置文件无法处理',
        en: 'The config file could not be handled',
    },
    'clients.nameTaken': {
        zh: '"{name}" 这个名字已被其它条目占用',
        en: 'The name "{name}" is already used by another entry',
    },
    'clients.sectionTaken': {
        zh: '[mcp_servers.{name}] 已被其它条目占用',
        en: '[mcp_servers.{name}] is already used by another entry',
    },
    'clients.conflictEntry': {
        zh: '配置里已有一个叫 {name} 的其它条目，点击覆盖并确认后可替换。',
        en: 'Another entry named {name} exists. Click Overwrite and confirm to replace it.',
    },
    'clients.conflictSection': {
        zh: '配置里已有其它 [mcp_servers.{name}] 段，点击覆盖并确认后可替换。',
        en: 'Another [mcp_servers.{name}] section exists. Click Overwrite and confirm to replace it.',
    },
    'clients.conflictMcp': {
        zh: '配置里已有其它 mcpServers.{name} 条目，点击覆盖并确认后可替换。',
        en: 'Another mcpServers.{name} entry exists. Click Overwrite and confirm to replace it.',
    },
    'clients.stale': {
        zh: '配置端点已过期',
        en: 'Saved endpoint is out of date',
    },
    'clients.connected': {
        zh: '已配置',
        en: 'Configured',
    },
    'clients.notConnectedYet': {
        zh: '未配置（接入时会创建配置文件）',
        en: 'Not configured (setup creates the config file)',
    },
    'clients.notConnected': {
        zh: '未配置',
        en: 'Not configured',
    },
    'clients.cancelled': {
        zh: '已取消,配置文件没有改动',
        en: 'Cancelled. The config file was not changed.',
    },
    'clients.claude.rewriteTitle': {
        zh: '重新写入 Claude 配置',
        en: 'Write the Claude config again',
    },
    'clients.claude.installBody': {
        zh: '会先备份 {path}，然后在 mcpServers 里{verb} "{name}"，其他服务不变。\n\nClaude 将启动以下本地程序，通过 Tabby 的 HTTP 入口连接，无需安装 Node.js。\n{shim}',
        en: 'This will back up {path} and {verb} "{name}" in mcpServers. Other servers are unchanged.\n\nClaude will launch the following local program to connect to Tabby over HTTP. No Node.js installation is needed.\n{shim}',
    },
    'install.claudeShimFailed': {
        zh: '无法部署 Claude 本地程序，尚未修改配置。{err}',
        en: 'Failed to install the Claude bridge. The configuration is unchanged. {err}',
    },
    'common.update': {
        zh: '更新',
        en: 'update',
    },
    'common.overwrite': {
        zh: '覆盖',
        en: 'Overwrite',
    },
    'clients.overwriteWarning': {
        zh: '配置中已存在 "{name}"，继续将覆盖该同名配置。是否继续？',
        en: 'The config already contains "{name}". Continuing will overwrite that entry. Continue?',
    },
    'install.overwriteRequired': {
        zh: '配置中已存在 "{name}"，请确认覆盖后再写入。',
        en: 'The config already contains "{name}". Confirm overwrite before writing.',
    },
    'common.add': {
        zh: '添加',
        en: 'add',
    },
    'common.connect': {
        zh: '接入',
        en: 'Connect',
    },
    'clients.claude.connected': {
        zh: '已接入 Claude',
        en: 'Connected to Claude',
    },
    'clients.claude.failed': {
        zh: '接入 Claude 失败',
        en: 'Could not connect Claude',
    },
    'clients.claude.removeTitle': {
        zh: '从 Claude 移除',
        en: 'Remove from Claude',
    },
    'clients.claude.removeBody': {
        zh: '会从 {path} 的 mcpServers 里删除 "{name}" 条目。\n原文件会先备份,其它 MCP server 不受影响。',
        en: 'This will delete the "{name}" entry from mcpServers in {path}.\nThe original file is backed up first. Other MCP servers are left alone.',
    },
    'common.remove': {
        zh: '移除',
        en: 'Remove',
    },
    'clients.claude.removed': {
        zh: '已从 Claude 移除',
        en: 'Removed from Claude',
    },
    'clients.removeFailed': {
        zh: '移除失败',
        en: 'Could not remove it',
    },
    'clients.codex.rewriteTitle': {
        zh: '重新写入 Codex 配置',
        en: 'Write the Codex config again',
    },
    'clients.codex.installBody': {
        zh: '会修改 {path}\n{verb} [mcp_servers.{name}] 为 Streamable HTTP:\nurl = {url}\nhttp_headers.Authorization = Bearer <token>\n\n原文件会先备份。只动这一段 —— 你的注释、格式和其它 MCP server 都不受影响。',
        en: 'This will edit {path}\nIt will {verb} [mcp_servers.{name}] as Streamable HTTP:\nurl = {url}\nhttp_headers.Authorization = Bearer <token>\n\nThe original file is backed up first. Only that section changes — your comments, formatting, and other MCP servers stay as they are.',
    },
    'clients.codex.connected': {
        zh: '已接入 Codex',
        en: 'Connected to Codex',
    },
    'clients.codex.failed': {
        zh: '接入 Codex 失败',
        en: 'Could not connect Codex',
    },
    'clients.codex.removeTitle': {
        zh: '从 Codex 移除',
        en: 'Remove from Codex',
    },
    'clients.codex.removeBody': {
        zh: '会从 {path} 里删除 [mcp_servers.{name}] 这一段。\n原文件会先备份,其它内容不受影响。',
        en: 'This will delete the [mcp_servers.{name}] section from {path}.\nThe original file is backed up first. The rest of the file is left alone.',
    },
    'clients.codex.removeOrphanBody': {
        zh: '会从 {path} 清理残留的 [mcp_servers.{name}.*] 子表（主段已不在）。\n原文件会先备份,其它内容不受影响。',
        en: 'This will clean leftover [mcp_servers.{name}.*] sub-tables from {path} (the main section is already gone).\nThe original file is backed up first. The rest of the file is left alone.',
    },
    'clients.codex.removed': {
        zh: '已从 Codex 移除',
        en: 'Removed from Codex',
    },
    'clients.cursor.rewriteTitle': {
        zh: '重新写入 Grok Build 配置',
        en: 'Write the Grok Build config again',
    },
    'clients.cursor.installBody': {
        zh: '会修改 {path}\n在 mcpServers 里{verb} "{name}" 为 Streamable HTTP:\nurl = {url}\nheaders.Authorization = Bearer <token>\n\n原文件会先备份。只动这一条 —— 其它 MCP server 不受影响。项目级 .cursor/mcp.json 不会改。',
        en: 'This will edit {path}\nIt will {verb} "{name}" under mcpServers as Streamable HTTP:\nurl = {url}\nheaders.Authorization = Bearer <token>\n\nThe original file is backed up first. Only that entry changes. A project .cursor/mcp.json is not touched.',
    },
    'clients.cursor.connected': {
        zh: '已接入 Grok Build',
        en: 'Connected to Grok Build',
    },
    'clients.cursor.failed': {
        zh: '接入 Grok Build 失败',
        en: 'Could not connect Grok Build',
    },
    'clients.cursor.removeTitle': {
        zh: '从 Grok Build 移除',
        en: 'Remove from Grok Build',
    },
    'clients.cursor.removed': {
        zh: '已从 Grok Build 移除',
        en: 'Removed from Grok Build',
    },
    'clients.tokenHeading': {
        zh: 'Token',
        en: 'Token',
    },
    'clients.tokenHelp': {
        zh: '重置后旧 Token 立即失效。已接入本服务的 Codex / Grok Build 会自动改写；Claude 通过 Token 文件生效，需重启 Claude；远程客户端需手动更新。',
        en: 'After a reset the old Token stops working immediately. Connected Codex / Grok Build configs that already point at this service are rewritten; Claude picks up the Token file (restart Claude); update remote clients by hand.',
    },
    'common.hide': {
        zh: '隐藏',
        en: 'Hide',
    },
    'common.show': {
        zh: '显示',
        en: 'Show',
    },
    'common.copy': {
        zh: '复制',
        en: 'Copy',
    },
    'clients.resetting': {
        zh: '重置中…',
        en: 'Resetting…',
    },
    'clients.resetToken': {
        zh: '重置 Token',
        en: 'Reset token',
    },
    'clients.lastReset': {
        zh: '上次重置：{when}',
        en: 'Last reset: {when}',
    },
    'clients.resetResult': {
        zh: '重置结果',
        en: 'Reset result',
    },
    'clients.resetDetails': {
        zh: '详情',
        en: 'Details',
    },
    'clients.fingerprint': {
        zh: '（指纹 {fp}）',
        en: '(fingerprint {fp})',
    },
    'clients.codexStatus': {
        zh: 'Codex：{status} — {message}',
        en: 'Codex: {status} — {message}',
    },
    'clients.cursorStatus': {
        zh: 'Grok Build：{status} — {message}',
        en: 'Grok Build: {status} — {message}',
    },
    'clients.claudeStatus': {
        zh: 'Claude：{status} — {message}',
        en: 'Claude: {status} — {message}',
    },
    'clients.remoteStatus': {
        zh: '远程：{status} — {message}',
        en: 'Remote: {status} — {message}',
    },
    'clients.httpIntro': {
        zh: '管道与 HTTP 入口始终启用。暂停/恢复在工具栏（会话内有效，重启 Tabby 自动恢复）。 HTTP 状态：{status} · 端口 <code>{port}</code>',
        en: 'The pipe and the HTTP listener are always on. Pause and resume live on the toolbar (this session only; restarting Tabby turns it back on). HTTP status: {status} · port <code>{port}</code>',
    },
    'clients.networkCredentials': {
        zh: '网络与访问凭证',
        en: 'Network and credentials',
    },
    'clients.sharedAccess': {
        zh: '所有客户端共用',
        en: 'Shared by all clients',
    },
    'clients.bindAddress': {
        zh: 'HTTP 监听范围',
        en: 'HTTP listener scope',
    },
    'clients.bindLoopback': {
        zh: '仅本机',
        en: 'Local only',
    },
    'clients.bindLan': {
        zh: '局域网',
        en: 'LAN',
    },
    'clients.bindHelp': {
        zh: '更改后会重启 HTTP 入口',
        en: 'Changing this restarts the HTTP listener.',
    },
    'clients.loopbackNote': {
        zh: '仅本机客户端可通过 127.0.0.1 接入。',
        en: 'Only clients on this computer can connect via 127.0.0.1.',
    },
    'clients.lanWarning': {
        zh: '局域网内的设备可访问终端服务。请保管好 Token，并限制可访问的网段。',
        en: 'Devices on the LAN can reach the terminal service. Keep the token private and restrict network access.',
    },
    'clients.bindEnvOverride': {
        zh: '环境变量 TABBY_MCP_HTTP_HOST 已将监听地址设为 {host}。',
        en: 'TABBY_MCP_HTTP_HOST overrides this setting with {host}.',
    },
    'clients.awaitingBind': {
        zh: '正在等待确认 HTTP 入口的实际监听范围。',
        en: 'Waiting for the HTTP listener to confirm its scope.',
    },
    'clients.prompt': {
        zh: '提示词',
        en: 'Prompt',
    },
    'clients.publicWarning': {
        zh: '请从接入端验证公网或隧道地址，并保管好 Token。',
        en: 'Verify the public or tunnel address from the connecting client and keep the Token private.',
    },
    'common.address': {
        zh: '地址',
        en: 'Address',
    },
    'clients.addrLoopback': {
        zh: '本机（{url}）',
        en: 'This machine ({url})',
    },
    'clients.addrLan': {
        zh: '局域网（{url}）',
        en: 'LAN ({url})',
    },
    'clients.addrPublic': {
        zh: '公网 / 隧道',
        en: 'Public / tunnel',
    },
    'clients.publicUrlLabel': {
        zh: '公网 / 隧道地址',
        en: 'Public / tunnel address',
    },
    'common.save': {
        zh: '保存',
        en: 'Save',
    },
    'clients.noTokenYet': {
        zh: '(尚未生成)',
        en: '(not created yet)',
    },
    'clients.pausedWarning': {
        zh: '服务已暂停。请在顶部恢复服务后继续。',
        en: 'The service is paused. Resume it at the top to continue.',
    },
    'clients.httpDown': {
        zh: 'HTTP 未运行。确认插件已加载后再试。',
        en: 'HTTP is not running. Confirm the plugin is loaded, then try again.',
    },

    'clients.rebindHttp': {
        zh: '正在应用 HTTP 监听设置…',
        en: 'Applying HTTP listener settings…',
    },
    'clients.publicSavedToast': {
        zh: '已保存公网地址',
        en: 'Public address saved',
    },
    'clients.publicCleared': {
        zh: '已清空公网地址',
        en: 'Public address cleared',
    },
    'clients.noToken': {
        zh: '还没有 token',
        en: 'There is no token yet',
    },
    'clients.tokenCopied': {
        zh: '已复制 Token',
        en: 'Token copied',
    },
    'common.copyFailed': {
        zh: '复制失败',
        en: 'Could not copy',
    },
    'clients.oldTokenDies': {
        zh: '旧 token 会立刻失效。',
        en: 'The old token stops working immediately.',
    },
    'clients.rotateCodex': {
        zh: 'Codex：{label} — {detail}',
        en: 'Codex: {label} — {detail}',
    },
    'clients.rotateCursor': {
        zh: 'Grok Build：{label} — {detail}',
        en: 'Grok Build: {label} — {detail}',
    },
    'clients.rotateClaude': {
        zh: 'Claude：{label} — {detail}',
        en: 'Claude: {label} — {detail}',
    },
    'clients.rotateRemote': {
        zh: '远程：{detail}',
        en: 'Remote: {detail}',
    },
    'common.continue': {
        zh: '继续？',
        en: 'Continue?',
    },
    'clients.confirmReset': {
        zh: '重置',
        en: 'Reset',
    },
    'clients.tokenReset': {
        zh: 'Token 已重置',
        en: 'Token reset',
    },
    'clients.fingerprintToast': {
        zh: '指纹 {fp}',
        en: 'Fingerprint {fp}',
    },
    'clients.resetFailed': {
        zh: '重置失败',
        en: 'Reset failed',
    },
    'clients.needAddress': {
        zh: '请先选择或填写地址',
        en: 'Choose or type an address first',
    },
    'clients.copiedWithToken': {
        zh: '已复制（含 Token）',
        en: 'Copied (with Token)',
    },
    'clients.remoteNote': {
        zh: '远程接入说明',
        en: 'Remote setup note',
    },
    'common.copyFailedManual': {
        zh: '复制失败,请手动选取',
        en: 'Could not copy. Select the text yourself.',
    },
    'rotate.willUpdateBearer': {
        zh: '将更新配置中的 Bearer（仅当 token 仍是本服务的）',
        en: 'Will update the Bearer in the config (only if the token is still this service’s)',
    },
    'rotate.wontEdit': {
        zh: '不会修改配置文件',
        en: 'Will not edit the config file',
    },
    'rotate.willUpdateCursor': {
        zh: '将更新 ~/.cursor/mcp.json 中的 Bearer（仅当 token 仍是本服务的）',
        en: 'Will update the Bearer in ~/.cursor/mcp.json (only if the token is still this service’s)',
    },
    'rotate.claudeFile': {
        zh: 'token 文件自动生效（需重启 Claude）；不改 claude_desktop_config.json',
        en: 'The token file takes effect on its own (restart Claude). claude_desktop_config.json is not edited.',
    },
    'common.remote': {
        zh: '远程',
        en: 'Remote',
    },
    'rotate.updateBearer': {
        zh: '需手动更新 Bearer',
        en: 'Update the Bearer yourself',
    },
    'rotate.inProgress': {
        zh: '重置进行中',
        en: 'A reset is already running',
    },
    'rotate.claudeAuto': {
        zh: '自动生效(需重启 Claude);未改 claude_desktop_config.json',
        en: 'Takes effect on its own (restart Claude). claude_desktop_config.json was not edited.',
    },
    'rotate.notConnected': {
        zh: '未接入,不会修改配置文件',
        en: 'Not connected, so the config file was not edited',
    },
    'rotate.manualRemote': {
        zh: '需手动更新(远程客户端 / 隧道侧 Bearer)',
        en: 'Update it yourself (remote client / Bearer on the tunnel)',
    },
    'rotate.manual': {
        zh: '需手动更新',
        en: 'Update it yourself',
    },
    'install.noToken': {
        zh: '还没有 token —— 请先启动 Tabby 并启用本插件,再一键接入。',
        en: 'There is no token yet. Start Tabby with this plugin enabled, then connect.',
    },
    'install.readFailed': {
        zh: '读不了配置文件,已中止:{err}',
        en: 'Could not read the config file, aborted: {err}',
    },
    'install.codexDuplicate': {
        zh: '配置里有多个 [mcp_servers.{name}] 段,TOML 不允许重复定义,为避免越改越乱没有改动。请先手动清理。',
        en: 'There is more than one [mcp_servers.{name}] section. TOML cannot define it twice, so nothing was changed. Clean it up by hand first.',
    },
    'install.codexForeign': {
        zh: '配置里已经有一个 [mcp_servers.{name}] 段,但不是本插件写的,为避免覆盖你的配置没有改动。请手动处理后再试。',
        en: 'There is already a [mcp_servers.{name}] section, and this plugin did not write it. Nothing was changed. Fix it by hand and try again.',
    },
    'install.unrecognized': {
        zh: '无法完成操作。请重试，或反馈问题。',
        en: 'Could not finish. Try again, or report the issue.',
    },
    'install.noFile': {
        zh: '配置文件不存在,无需移除。',
        en: 'The config file does not exist. Nothing to remove.',
    },
    'install.notPresent': {
        zh: '配置里本来就没有本插件的条目。',
        en: 'This plugin was not in the config.',
    },
    'install.codexNotOurs': {
        zh: '[mcp_servers.{name}] 这一段不是本插件写的,没有删除。请手动处理。',
        en: 'The [mcp_servers.{name}] section was not written by this plugin, so it was not deleted. Handle it yourself.',
    },
    'install.codexOrphanSubtables': {
        zh: '配置里残留了 [mcp_servers.{name}.*] 子表，但缺少主段。Codex 会因此无法启动，请点移除清理。',
        en: 'Orphan [mcp_servers.{name}.*] sub-tables remain without the main section. Codex cannot start; click Remove to clean them up.',
    },
    'install.stillThere': {
        zh: '无法完成操作。请重试，或反馈问题。',
        en: 'Could not finish. Try again, or report the issue.',
    },
    'install.codexWrote': {
        zh: '已写入 {path}(Streamable HTTP)。{backup}请确保本机已启动: node "{server}"。需要重开 Codex 会话才会生效。',
        en: 'Wrote {path} (Streamable HTTP). {backup}Make sure this is running locally: node "{server}". Reopen the Codex session for it to take effect.',
    },
    'install.codexRemoved': {
        zh: '已从 {path} 移除。{backup}需要重开 Codex 会话才会生效。',
        en: 'Removed from {path}. {backup}Reopen the Codex session for it to take effect.',
    },
    'install.backedUp': {
        zh: '原文件备份在 {path}。',
        en: 'The original file was backed up at {path}.',
    },
    'install.claudeWrote': {
        zh: '已写入 {path}。{backup}需要重启 Claude 才会生效。',
        en: 'Wrote {path}. {backup}Restart Claude for it to take effect.',
    },
    'install.claudeRemoved': {
        zh: '已从 {path} 移除。{backup}需要重启 Claude 才会生效。',
        en: 'Removed from {path}. {backup}Restart Claude for it to take effect.',
    },
    'install.badJson': {
        zh: '配置文件不是合法 JSON,已中止,没有改动任何内容:{err}',
        en: 'The config file is not valid JSON. Nothing was changed: {err}',
    },
    'install.notObject': {
        zh: '配置文件的顶层不是一个 JSON 对象',
        en: 'The top level of the config file is not a JSON object.',
    },
    'install.notObjectAbort': {
        zh: '配置文件的顶层不是一个 JSON 对象,已中止',
        en: 'The top level of the config file is not a JSON object. Aborted.',
    },
    'install.mcpNotObject': {
        zh: 'mcpServers 字段不是一个对象',
        en: 'The mcpServers field is not an object.',
    },
    'install.mcpNotObjectAbort': {
        zh: 'mcpServers 字段不是一个对象,已中止',
        en: 'The mcpServers field is not an object. Aborted.',
    },
    'install.mcpForeign': {
        zh: 'mcpServers 里已经有一个叫 "{name}" 的条目,但不是本插件写的,为避免覆盖你的配置没有改动。请手动处理后再试。',
        en: 'mcpServers already has an entry named "{name}", and this plugin did not write it. Nothing was changed. Fix it by hand and try again.',
    },
    'install.badJsonAbort': {
        zh: '配置文件不是合法 JSON,已中止:{err}',
        en: 'The config file is not valid JSON. Aborted: {err}',
    },
    'install.entryNotOurs': {
        zh: '"{name}" 这个条目不是本插件写的,没有删除。请手动处理。',
        en: 'The "{name}" entry was not written by this plugin, so it was not deleted. Handle it yourself.',
    },
    'install.writeFailed': {
        zh: '写入失败:{err}',
        en: 'Write failed: {err}',
    },
    'install.cursorWrote': {
        zh: '已写入 {path}(Streamable HTTP)。{backup}请保持 Tabby 打开。在 Grok Build 的 MCP 设置里刷新该服务器,或重载窗口后生效。',
        en: 'Wrote {path} (Streamable HTTP). {backup}Keep Tabby open. Refresh the server in Grok Build’s MCP settings, or reload the window.',
    },
    'install.cursorRemoved': {
        zh: '已从 {path} 移除。{backup}在 Grok Build 的 MCP 设置里刷新,或重载窗口后生效。',
        en: 'Removed from {path}. {backup}Refresh it in Grok Build’s MCP settings, or reload the window.',
    },
    'install.backupFailed': {
        zh: '备份失败,已中止:{err}',
        en: 'Backup failed, aborted: {err}',
    },
    'install.mkdirFailed': {
        zh: '无法创建配置目录:{err}',
        en: 'Could not create the config directory: {err}',
    },
    'install.backupHint': {
        zh: '(原文件已备份到 {path})',
        en: '(the original file was backed up at {path})',
    },
    'bearer.empty': {
        zh: '配置文件为空,无 tabby-mcp-jc 段',
        en: 'The config file is empty and has no tabby-mcp-jc section',
    },
    'bearer.noSection': {
        zh: '未接入：无 [mcp_servers.tabby-mcp-jc] 段,不会修改',
        en: 'Not connected: there is no [mcp_servers.tabby-mcp-jc] section, so nothing was changed',
    },
    'bearer.ambiguous': {
        zh: '配置里有多个 [mcp_servers.tabby-mcp-jc] 段,已跳过',
        en: 'There is more than one [mcp_servers.tabby-mcp-jc] section, so this was skipped',
    },
    'bearer.wrongUrl': {
        zh: '未接入：tabby-mcp-jc 段未指向本服务 URL,不会修改',
        en: 'Not connected: the tabby-mcp-jc section does not point at this service’s URL, so nothing was changed',
    },
    'bearer.noBearer': {
        zh: 'tabby-mcp-jc 段无 Authorization Bearer,未改',
        en: 'The tabby-mcp-jc section has no Authorization Bearer, so nothing was changed',
    },
    'bearer.foreign': {
        zh: '已跳过：配置中的 token 不是本服务的',
        en: 'Skipped: the token in the config is not this service’s',
    },
    'bearer.replaceFailed': {
        zh: 'tabby-mcp-jc 段找到但未能替换 Bearer,未改',
        en: 'Found the tabby-mcp-jc section but could not replace the Bearer, so nothing was changed',
    },
    'bearer.updatedN': {
        zh: '已更新 {n} 处 Authorization Bearer',
        en: 'Updated {n} Authorization Bearer value(s)',
    },
    'bearer.codexMissing': {
        zh: '未接入：Codex 配置文件不存在,不会修改',
        en: 'Not connected: the Codex config file does not exist, so nothing was changed',
    },
    'bearer.codexReadFailed': {
        zh: '读取 Codex 配置失败: {err}',
        en: 'Could not read the Codex config: {err}',
    },
    'bearer.codexWriteFailed': {
        zh: '写入 Codex 配置失败: {err}',
        en: 'Could not write the Codex config: {err}',
    },
    'bearer.badJson': {
        zh: '配置不是合法 JSON,未改:{err}',
        en: 'The config is not valid JSON, so nothing was changed: {err}',
    },
    'bearer.notChanged': {
        zh: '{err},未改',
        en: '{err}, nothing was changed',
    },
    'bearer.aborted': {
        zh: '{err},已中止',
        en: '{err}, aborted',
    },
    'bearer.noCursorEntry': {
        zh: '未接入：无 tabby-mcp-jc 条目,不会修改',
        en: 'Not connected: there is no tabby-mcp-jc entry, so nothing was changed',
    },
    'bearer.cursorWrongUrl': {
        zh: '未接入：tabby-mcp-jc 条目未指向本服务 URL,不会修改',
        en: 'Not connected: the tabby-mcp-jc entry does not point at this service’s URL, so nothing was changed',
    },
    'bearer.cursorNoBearer': {
        zh: 'tabby-mcp-jc 条目无 Authorization Bearer,未改',
        en: 'The tabby-mcp-jc entry has no Authorization Bearer, so nothing was changed',
    },
    'bearer.updated': {
        zh: '已更新 Authorization Bearer',
        en: 'Updated the Authorization Bearer',
    },
    'bearer.cursorMissing': {
        zh: '未接入：Grok Build 配置文件不存在,不会修改',
        en: 'Not connected: the Grok Build config file does not exist, so nothing was changed',
    },
    'bearer.cursorReadFailed': {
        zh: '读取 Grok Build 配置失败: {err}',
        en: 'Could not read the Grok Build config: {err}',
    },
    'bearer.cursorWriteFailed': {
        zh: '写入 Grok Build 配置失败: {err}',
        en: 'Could not write the Grok Build config: {err}',
    },
    'clients.remotePrompt.endpoint': { zh: '连接方式', en: 'Connection' },
    'clients.remotePrompt.steps': { zh: '配置与验证', en: 'Setup and verification' },
    'clients.remotePrompt.troubleshooting': {
        zh: '排查与反馈',
        en: 'Troubleshooting and reporting',
    },
    'clients.remotePrompt.intro': {
        zh: `请将 ${PRODUCT_NAME} 接入你当前使用的客户端，并实际验证连接。Tabby 已提供终端、SFTP 和共享技能服务，无需安装或启动新的服务端。`,
        en: `Connect ${PRODUCT_NAME} to your current client and verify the connection. Tabby already hosts the terminal, SFTP and shared skill tools. No server installation is needed.`,
    },
    'clients.remotePrompt.transport': {
        zh: '传输方式: Streamable HTTP（使用下方完整 URL，无需启动本地命令）',
        en: 'Transport: Streamable HTTP (use the full URL below without a launch command)',
    },
    'clients.remotePrompt.loopback': {
        zh: '本机接入。127.0.0.1 指向运行 MCP 客户端的环境。若客户端在云端、容器或另一台机器且无法访问该地址，请向我索取可达地址，不要自行开放端口。',
        en: 'Local connection. Loopback refers to the MCP client’s environment. If the client runs in the cloud, a container or another machine and cannot reach this endpoint, ask me for a reachable URL. Do not expose a port.',
    },
    'clients.remotePrompt.lan': {
        zh: '局域网接入。请确认客户端能访问所选内网 IP 和端口，Tabby 的 HTTP 监听范围为“局域网”。',
        en: 'LAN connection. Check that the client can reach the selected private IP and port and that Tabby is listening on the LAN.',
    },
    'clients.remotePrompt.public': {
        zh: '公网接入。使用下方完整地址，保留隧道或反向代理路径。连接失败时检查代理是否转发 Authorization 和 Mcp-Session-Id。',
        en: 'Public endpoint. Preserve the full tunnel or reverse proxy path. If connecting fails, check whether the proxy forwards Authorization and Mcp-Session-Id.',
    },
    'clients.remotePrompt.name': {
        zh: '名称: {name}',
        en: 'Name: {name}',
    },
    'clients.remotePrompt.jsonHeading': {
        zh: '连接参数（通用 JSON，请按客户端实际格式转换）',
        en: 'Connection settings (generic JSON, adapt to your client’s schema)',
    },
    'clients.remotePrompt.configure': {
        zh: '1. **合并配置**　 确认当前客户端支持 Streamable HTTP 和 Bearer 鉴权。将上面的条目合并到它实际使用的 MCP 配置，保留其他服务器和已有设置。相同条目直接复用，同名但不同则先说明差异并确认覆盖。',
        en: '1. **Merge settings.** Check that the client supports Streamable HTTP with Bearer authentication. Merge the entry above into its active MCP configuration, preserving other servers and settings. Reuse an identical entry. If the same name has different settings, explain the differences and confirm before replacing it.',
    },
    'clients.remotePrompt.credentials': {
        zh: '2. **设置鉴权**　 自定义请求头使用 JSON 中的完整 `Authorization` 值。若客户端有独立的 Bearer Token 输入框，只填 Bearer 后面的令牌，两种方式选一种。不要在回复中回显完整 Token，也不要写入日志或提交到版本库。',
        en: '2. **Set authentication.** For a custom `Authorization` header, use the full value in the JSON. For a dedicated Bearer token field, use only the token after the space. Choose one method. Keep the token out of replies, logs and version control.',
    },
    'clients.remotePrompt.verify': {
        zh: '3. **重连并验证**　 保存后刷新或重连 MCP。通过当前客户端获取工具列表（`tools/list`），在 tabby-mcp-jc 下直接调用 `list_tabs({})`。返回 `tabs` 数组和 `permissions` 即验证通过，返回空标签列表也表示调用成功。仅做只读验证，不执行终端命令，不修改权限。',
        en: '3. **Reconnect and verify.** Reload or reconnect MCP. In this client, list the tools (`tools/list`) on tabby-mcp-jc, then call `list_tabs({})`. A `tabs` array and `permissions` confirm success, even if tabs is empty. Use read-only checks. Do not run terminal commands or change permissions.',
    },
    'clients.remotePrompt.diagnose': {
        zh: '若连接失败，401 检查令牌和 Bearer 前缀，403 检查 Origin，404 检查 /mcp 路径或重新建立失效会话，503 检查服务是否暂停。浏览器 GET 返回 405 时，请改用 MCP 客户端握手。',
        en: `If setup fails, check the token and Bearer prefix for 401, Origin for 403, the /mcp path or an expired session for 404, and whether ${PRODUCT_NAME} is paused for 503. A browser GET may return 405. Use an MCP client handshake.`,
    },
    'clients.remotePrompt.footer': {
        zh: '请分别报告配置、重连、list_tabs 验证结果。未验证时说明阻塞点和下一步。若你无法修改自身配置，请把对应片段和配置文件位置告诉用户，用 `<YOUR_TOKEN>` 代替令牌。位置不确定时先询问客户端名称和运行环境。',
        en: 'Report configuration, reconnection and list_tabs verification separately. If unverified, explain the blocker and next step. If you cannot edit your own configuration, give the user a client-specific snippet with `<YOUR_TOKEN>` and the settings location. Ask which client and environment they use if needed.',
    },
    'toast.info': {
        zh: '提示',
        en: 'Info',
    },
    'toast.success': {
        zh: '成功',
        en: 'Success',
    },
    'toast.warning': {
        zh: '注意',
        en: 'Warning',
    },
    'toast.danger': {
        zh: '错误',
        en: 'Error',
    },
    'settings.pluginTitle': { zh: PRODUCT_NAME, en: PRODUCT_NAME },
    'settings.restarting': {
        zh: '重启中…',
        en: 'Restarting…',
    },
    'settings.restartTitle': {
        zh: '解除暂停，并重启管道和 HTTP',
        en: 'Clears pause and restarts pipe and HTTP',
    },
    'settings.restartedToast': {
        zh: 'MCP 服务已重启',
        en: 'MCP service restarted',
    },
    'settings.httpChipIdleTitle': {
        zh: 'HTTP 入口未在运行，地址暂不可用。可点「重启 MCP」启动。',
        en: 'HTTP is stopped. Select Restart MCP to bring it up.',
    },
    'clients.httpHeading': {
        zh: 'Streamable HTTP',
        en: 'Streamable HTTP',
    },

    'clients.lanLoopbackOnly': {
        zh: 'HTTP 入口当前仅监听本机。使用局域网地址前，请在上方切换监听范围。',
        en: 'The HTTP listener is limited to this machine. Check its settings before using a LAN address.',
    },

    'clients.cursor.removeBody': {
        zh: '会从 {path} 的 mcpServers 里删除 "{name}" 条目。\n原文件会先备份,其它 MCP server 不受影响。',
        en: 'This will delete the "{name}" entry from mcpServers in {path}.\nThe original file is backed up first. Other MCP servers are left alone.',
    },
    'clients.pillConflict': {
        zh: '名称冲突',
        en: 'Name conflict',
    },
    'audit.resultOk': {
        zh: '成功',
        en: 'OK',
    },
    'audit.resultDenied': {
        zh: '已拒绝',
        en: 'Denied',
    },
    'audit.resultError': {
        zh: '错误',
        en: 'Error',
    },
    'config.maxLinesInvalid': {
        zh: '读取行数需在 1–5000 之间，已纠正为 {n}。',
        en: 'Max lines must be between 1 and 5000; corrected to {n}.',
    },
    'whitelist.emptyTitle': {
        zh: '暂无规则',
        en: 'No rules yet',
    },
    'whitelist.emptyWarning': {
        zh: '添加规则后，命令片段就可以匹配白名单。',
        en: 'Add a rule to start matching command segments.',
    },
    'whitelist.invalidRegex': {
        zh: '第 {lines} 行未识别为正则，将按命令前缀匹配。',
        en: 'Line(s) {lines} will match as command prefixes because they are not valid regular expressions.',
    },
    'skills.metadata': { zh: '技能信息', en: 'Skill details' },
    'skills.metadataHint': {
        zh: '选填，帮助模型按需查找',
        en: 'Optional, helps models find this skill',
    },
    'skills.purpose': { zh: '用途', en: 'Description' },
    'skills.purposeHint': {
        zh: '适合在哪些任务中使用？',
        en: 'When should a model use this skill?',
    },
    'skills.keywords': { zh: '关键词', en: 'Keywords' },
    'skills.keywordsHint': { zh: '多个关键词用逗号分隔', en: 'Separate keywords with commas' },
    'skills.metadataSourceOnly': {
        zh: '为保留原始格式，请直接在 Markdown 中编辑文件头。',
        en: 'Edit the front matter directly in Markdown to preserve its format.',
    },
    'skills.title': { zh: '技能', en: 'Skill management' },
    'skills.pendingCount': { zh: '{n} 个待确认', en: '{n} pending review' },
    'skills.fileMissing': {
        zh: '文件不存在，请刷新目录。',
        en: 'File no longer exists. Refresh the tree.',
    },
    'skills.saveArgsRequired': {
        zh: 'path、content 和非空 description 必填。',
        en: 'path, content and a nonempty description are required.',
    },
    'skills.callCancelled': {
        zh: '调用已取消，未保存技能。',
        en: 'Skill request cancelled without saving.',
    },
    'skills.conflict': {
        zh: '文件已变化，请重新读取后再保存。',
        en: 'The file changed. Read it again before saving.',
    },
    'skills.unknownModel': { zh: '未知智能体', en: 'Unknown agent' },
    'skills.saveDenied': { zh: '用户拒绝保存技能。', en: 'Skill save declined by the user.' },
    'skills.upgradeSource': { zh: '插件升级', en: 'Plugin update' },
    'skills.upgradeDescription': {
        zh: '基础技能模板已更新，你的文件也有修改。请比较内容，选择保留当前或使用新版。',
        en: 'The bundled base skill changed and your file has local changes. Compare them and keep the current file or use the new template.',
    },
    'skills.files': { zh: '技能文件', en: 'Skill files' },
    'skills.create': { zh: '新建', en: 'Create' },
    'skills.parentDirectory': { zh: '父目录：', en: 'Parent directory:' },
    'skills.createKind': { zh: '创建类型', en: 'Create type' },
    'skills.markdownFile': { zh: 'Markdown 文件', en: 'Markdown file' },
    'skills.folder': { zh: '文件夹', en: 'Folder' },
    'skills.name': { zh: '名称', en: 'Name' },
    'skills.originalName': { zh: '原名称：', en: 'Current name:' },
    'skills.resizeTree': { zh: '调整文件树宽度', en: 'Resize file tree' },
    'skills.dragSort': { zh: '拖动调整同级顺序', en: 'Drag to reorder siblings' },
    'skills.nodeKind': { zh: '类型：', en: 'Type:' },
    'skills.invalidParentDirectory': {
        zh: '请选择有效的上级文件夹。',
        en: 'Select a valid parent folder.',
    },
    'skills.delete': { zh: '删除', en: 'Delete' },
    'skills.refresh': { zh: '刷新文件树', en: 'Refresh files' },
    'skills.search': { zh: '搜索文件或路径', en: 'Search files or paths' },
    'skills.expandFolder': { zh: '展开文件夹', en: 'Expand folder' },
    'skills.collapseFolder': { zh: '折叠文件夹', en: 'Collapse folder' },
    'skills.empty': { zh: '目录中暂无文件。', en: 'This directory is empty.' },
    'skills.noMatches': { zh: '没有匹配的文件或文件夹。', en: 'No matching files or folders.' },
    'skills.loading': { zh: '正在读取技能目录…', en: 'Loading skill directory…' },
    'skills.preview': { zh: '预览', en: 'Preview' },
    'skills.edit': { zh: '编辑', en: 'Edit' },
    'skills.save': { zh: '保存', en: 'Save' },
    'skills.saved': { zh: '技能文件已保存。', en: 'Skill file saved.' },
    'skills.cancel': { zh: '取消', en: 'Cancel' },
    'skills.reload': { zh: '重新载入文件', en: 'Reload file' },
    'skills.restoreGuide': { zh: '恢复默认', en: 'Restore default' },
    'skills.restoreGuideTitle': { zh: '恢复默认指南', en: 'Restore default guide' },
    'skills.restoreGuideBody': {
        zh: '使用插件自带的默认内容替换当前指南？',
        en: 'Replace the current guide with the default content bundled with the plugin?',
    },
    'skills.restoreGuideDraftBody': {
        zh: '恢复后将丢弃未保存的修改，并用插件自带的默认内容替换当前指南。是否继续？',
        en: 'Restoring will discard your unsaved edits and replace the current guide with the default content bundled with the plugin. Continue?',
    },
    'skills.guideRestored': { zh: '已恢复默认指南。', en: 'Default guide restored.' },
    'skills.editor': { zh: 'Markdown 内容', en: 'Markdown content' },
    'skills.selectFile': {
        zh: '从左侧选择 Markdown 文件以预览或编辑。',
        en: 'Select a Markdown file to preview or edit.',
    },
    'skills.rootDirectory': { zh: '技能根目录：', en: 'Skill root directory:' },
    'skills.invalidName': {
        zh: '请输入单个文件或文件夹名称，不要包含路径分隔符。',
        en: 'Enter a single file or folder name without path separators.',
    },
    'skills.unsaved': { zh: '有未保存的修改', en: 'Unsaved changes' },
    'skills.discardBody': {
        zh: '此操作会丢弃当前文件的未保存修改，是否继续？',
        en: 'This will discard unsaved changes to the current file. Continue?',
    },
    'skills.discard': { zh: '丢弃修改', en: 'Discard changes' },
    'skills.deleteFileTitle': { zh: '删除技能文件', en: 'Delete skill file' },
    'skills.deleteFolderTitle': { zh: '删除技能文件夹', en: 'Delete skill folder' },
    'skills.deleteFileBody': {
        zh: '确定删除文件“{path}”吗？',
        en: 'Delete the file “{path}”?',
    },
    'skills.deleteFolderBody': {
        zh: '确定删除文件夹“{path}”及其中的全部内容吗？',
        en: 'Delete the folder “{path}” and all its contents?',
    },
    'skills.changedAgain': {
        zh: '文件在保存后再次发生变化。草稿已保留，请重新载入文件后检查。',
        en: 'The file changed again after saving. Your draft is preserved; reload the file to review it.',
    },
    'skills.dismissError': { zh: '关闭错误提示', en: 'Dismiss error' },
    'skills.confirmTitle': { zh: '确认保存技能文件', en: 'Confirm skill file changes' },
    'skills.upgradeTitle': { zh: '基础技能有可用更新', en: 'Base skill update available' },
    'skills.source': { zh: '来源', en: 'Source' },
    'skills.relativePath': { zh: '相对路径', en: 'Relative path' },
    'skills.description': { zh: '修改说明', en: 'Description' },
    'skills.currentContent': { zh: '当前内容（红色为移除）', en: 'Current content (red: removed)' },
    'skills.proposedContent': { zh: '新内容（绿色为新增）', en: 'New content (green: added)' },
    'skills.reviewHint': {
        zh: '请检查两侧差异。确认后将按右侧内容保存。',
        en: 'Review both sides. Confirming saves the content shown on the right.',
    },
    'skills.keepCurrent': { zh: '保留当前', en: 'Keep current' },
    'skills.useUpdated': { zh: '使用新版', en: 'Use update' },
    'skills.reject': { zh: '拒绝', en: 'Reject' },
    'skills.confirmSave': { zh: '确认保存', en: 'Confirm save' },
};
