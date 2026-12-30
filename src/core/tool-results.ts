/** 只描述成功时的 structuredContent。错误保留 MCP isError 文本，允许宿主增添可选字段。 */
type Fields = Record<string, object>;

/** 仅将所有成功路径都返回的字段列为必填，兼容窗口管道和跨窗口聚合。 */
function result(properties: Fields, required: string[] = Object.keys(properties)) {
    return { type: 'object', properties, required };
}

/** 有歧义的返回值附带解释，直观字段只标注类型，减少 tools/list 开销。 */
function field(type: string | string[], description?: string) {
    return { type, ...(description && { description }) };
}

/** 保留数组元素的类型，供客户端校验嵌套结果。 */
function array(items: object) {
    return { type: 'array', items };
}

const str = field('string');
const bool = field('boolean');
const int = field('integer');
const strings = array(str);
const success = { type: 'boolean', const: true };
const windowInfo = {
    unavailable_windows: array(int),
    unavailable_hint: str,
};
const session = {
    connected: field('boolean', '会话已连接'),
    ready: field('boolean', '终端界面已就绪'),
};
const profile = {
    id: field('string', '配置 ID，传给 connect_tab.profile_id'),
    name: str,
    group: str,
    type: str,
    opened: bool,
    connected: session.connected,
    window: int,
};
const tab = {
    id: field('string', '原样用作 tab_id'),
    window: int,
    title: str,
    type: str,
    group: str,
    profile_id: field(['string', 'null']),
    profile_name: str,
    ...session,
    active: bool,
    created_by_mcp: bool,
    pending_input: field('boolean', '已有未提交输入'),
    alt_screen: bool,
    cols: int,
    rows: int,
    ai_activity: field(['object', 'null'], '仅表示智能体活动，不能据此判断命令结束'),
};
const exit = {
    completed: field(['boolean', 'null'], 'null 表示结束状态未知'),
    exit_code: field(['integer', 'null'], 'Shell 上报的退出码，未知为 null'),
    duration_ms: int,
};
const snapshot = {
    text: str,
    lines_returned: int,
    total_buffer_lines: int,
    alt_screen: bool,
    term_cursor: result({ x: int, y: int }),
    cursor: field('string', '同一标签下次增量读取的游标'),
    cursor_invalid: bool,
    cursor_invalid_reason: str,
};
const wait = {
    status: field('string', '等待结果，非命令成功标志'),
    timed_out: bool,
    matched_pattern: str,
    ...exit,
    output: result(snapshot, ['text', 'lines_returned']),
};
const transfer = result({
    ok: success,
    transport: { type: 'string', const: 'sftp' },
    local_path: str,
    remote_path: str,
    bytes_transferred: field('integer', '仅本次实际传输字节数'),
});

/** 两种传输入口共用同一输出约定；不强制要求依赖权限、选项或终端状态的字段。 */
export const TOOL_RESULTS = {
    list_tabs: result(
        {
            tabs: array(result(tab, ['id', 'title', 'type', 'connected', 'ready'])),
            permissions: field('object', '全局权限快照，操作时重新鉴权'),
            ...windowInfo,
        },
        ['tabs'],
    ),
    list_profiles: result(
        {
            profiles: array(result(profile, ['id', 'name', 'type', 'opened', 'connected'])),
            ...windowInfo,
        },
        ['profiles'],
    ),
    connect_tab: result(
        {
            tab_id: str,
            reused: field('boolean', '复用已有标签或正在创建的标签'),
            ...session,
            window: int,
            status: str,
            timed_out: bool,
        },
        ['tab_id', 'reused', 'ready', 'connected'],
    ),
    close_tab: result({ ok: success, closed: success }),
    read_terminal: result(
        {
            ...snapshot,
            ...exit,
            has_selection: bool,
            truncated: bool,
        },
        ['text', 'lines_returned'],
    ),
    search_terminal: result(
        {
            count: field('integer', '仅 count_only 时返回命中逻辑行数'),
            matches: array(
                result({
                    line: field('integer', '从 1 开始的缓冲行号'),
                    text: str,
                    before: strings,
                    after: strings,
                }),
            ),
            lines_returned: int,
            alt_screen: bool,
            truncated: bool,
        },
        ['lines_returned', 'alt_screen'],
    ),
    await_output: result(wait, ['status', 'timed_out']),
    write_terminal: result(
        {
            ok: success,
            written: field('string', '实际写入的命令'),
            sanitized: bool,
            removed: strings,
            whitelisted: bool,
            matched_rule: str,
            needed_confirmation: bool,
            auto_enter_allowed: bool,
            submitted: field('boolean', '是否已发送回车'),
            hint: str,
            next_step: str,
            ...wait,
            elapsed_ms: int,
            read_disabled: bool,
        },
        ['ok', 'written', 'submitted', 'auto_enter_allowed'],
    ),
    send_keys: result({ ok: success, sent: success, key: str }),
    await_enter: result(
        {
            submitted: field('boolean', '是否检测到回车'),
            timed_out: bool,
            hint: str,
            wait_disabled: bool,
            wait_disabled_reason: str,
            read_disabled: bool,
            output: wait.output,
        },
        ['submitted', 'timed_out'],
    ),
    list_files: result({
        path: str,
        entries: array(
            result(
                {
                    name: str,
                    type: { type: 'string', enum: ['file', 'directory', 'symlink'] },
                    size: field('integer', '字节'),
                    modified_at: field(['string', 'null'], 'ISO 时间或 null'),
                },
                ['name', 'type', 'modified_at'],
            ),
        ),
    }),
    upload_file: transfer,
    download_file: transfer,
    list_skills: result({
        root: str,
        entrypoint: str,
        entries: array(
            result(
                {
                    path: field('string', '相对技能根目录'),
                    name: str,
                    kind: { type: 'string', enum: ['file', 'directory'] },
                    title: str,
                    description: str,
                    keywords: strings,
                },
                ['path', 'kind', 'name'],
            ),
        ),
        total: int,
        offset: int,
        has_more: bool,
    }),
    read_skill: result(
        {
            path: str,
            content: field('string', '请求范围的 Markdown 正文'),
            builtin: field('boolean', '仅返回随包指南，无用户版本'),
            revision: field('string', '仅全文版本可用于 save_skill.expected_revision'),
            partial: field('boolean', '是否为片段'),
            section: str,
            offset: int,
            total_lines: int,
            has_more: field('boolean', '所选范围内仍有后续行'),
        },
        ['path', 'content'],
    ),
    save_skill: result({ ok: success, path: str, revision: field('string', '保存后的全文版本') }),
};
