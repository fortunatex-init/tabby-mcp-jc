import { BASE_SKILL_NAME, BASE_SKILL_PATH, COMMAND_RULES, SUBMISSION_RULES } from './base-skill';
import { PRODUCT_NAME } from './product-name';

export const VERSION = '0.8.1';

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
    title: PRODUCT_NAME,
    version: VERSION,
    icons: [
        { src: sparkIcon('#1f2328'), mimeType: 'image/svg+xml', sizes: ['any'], theme: 'light' },
        { src: sparkIcon('#e6edf3'), mimeType: 'image/svg+xml', sizes: ['any'], theme: 'dark' },
    ],
};

/** 初始化只保留常用决策和安全约束。按任务查阅章节，避免每个会话都加载整篇指南。 */
export const SERVER_INSTRUCTIONS = `
用 list_tabs 核对指定终端、连接和 permissions。普通任务直接操作，无需预读指南或列技能。权限关闭或拒绝时停止。
需共享经验且获准时用 list_skills(query: "关键词")，只读相关项。已知路径直接 read_skill，复用已读内容。按需查「${BASE_SKILL_NAME}」，如 read_skill(path: "${BASE_SKILL_PATH}", section: "execution")。技能不授予权限。
${COMMAND_RULES}
${SUBMISSION_RULES}未提交则提醒用户回车。提交后用 await_output 或 read_terminal 核实，超时不要重发。superseded 时重查会话。核对 matched_pattern，exit_code 为 null 表示未知。
`.trim();
