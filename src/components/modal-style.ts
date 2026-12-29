export const MCP_MODAL_STYLES = `
    .mcp-modal.mcp-modal-primary { --mcp-modal-accent: var(--bs-primary); }
    .mcp-modal.mcp-modal-danger { --mcp-modal-accent: var(--bs-danger); }
    .mcp-modal.mcp-modal-warning { --mcp-modal-accent: var(--bs-warning); }
    .mcp-modal .modal-content {
        background: var(--bs-body-bg);
        color: var(--bs-body-color);
        border: 1px solid var(--mcp-modal-accent);
        border-radius: 10px;
        box-shadow: 0 8px 24px rgba(0, 0, 0, .35);

        overflow: hidden;
    }
    .mcp-modal .modal-header {
        border-bottom: 1px solid color-mix(in srgb, var(--bs-body-color) 14%, transparent);
        padding: 12px 16px;
    }
    .mcp-modal .modal-title {
        color: var(--bs-body-color);
        font-weight: 600;
        display: flex;
        align-items: center;
        gap: 8px;
    }
    .mcp-modal .mcp-modal-title-icon {
        color: var(--mcp-modal-accent);
        flex: 0 0 auto;
    }
    .mcp-modal .btn-ghost {
        background: transparent;
        border: 1px solid transparent;
        color: var(--bs-body-color);
        opacity: 0.85;
        transition: background 150ms ease, color 150ms ease, opacity 150ms ease;
    }
    .mcp-modal .btn-ghost:hover {
        background: rgba(127, 127, 127, 0.12);
        color: var(--bs-body-color);
        opacity: 1;
    }
    .mcp-modal :focus-visible {
        outline: 2px solid var(--bs-primary);
        outline-offset: 2px;
    }
    .mcp-modal .btn {
        transition: background-color 150ms ease, border-color 150ms ease, color 150ms ease, box-shadow 150ms ease;
    }
    .mcp-modal .modal-body {
        padding: 12px 16px;
        line-height: 1.6;
        overflow-wrap: anywhere;
    }
    .mcp-modal .modal-footer {
        border-top: 1px solid color-mix(in srgb, var(--bs-body-color) 14%, transparent);
        padding: 8px 16px;
    }
    .mcp-modal .modal-footer .btn {
        min-height: 31px;
        border-radius: 6px;
    }
    .mcp-modal-warning .modal-footer .btn-outline-warning {
        color: var(--mcp-modal-accent);
        border-color: var(--mcp-modal-accent);
        background-color: transparent;
    }
    .mcp-modal-warning .modal-footer .btn-outline-warning:hover:not(:disabled) {
        background-color: color-mix(in srgb, var(--mcp-modal-accent) 15%, var(--bs-body-bg));
    }
    .mcp-modal .btn-primary {
        border-color: color-mix(in srgb, var(--bs-primary) 60%, transparent);
        background-color: color-mix(in srgb, var(--bs-primary) 15%, var(--bs-body-bg));
        color: color-mix(in srgb, var(--bs-primary) 70%, var(--bs-body-color));
    }
    .mcp-modal .btn-primary:hover:not(:disabled) {
        background-color: color-mix(in srgb, var(--bs-primary) 24%, var(--bs-body-bg));
    }
`;

export type McpModalAccent = 'primary' | 'danger' | 'warning';

/** 可传入对应弹窗标题的 ID，供读屏软件读取对话框名称。 */
export function mcpModalOptions(
    accent: McpModalAccent,
    ariaLabelledBy?: string,
): {
    backdrop: 'static';
    centered: boolean;
    windowClass: string;
    ariaLabelledBy?: string;
} {
    return {
        backdrop: 'static',
        centered: true,
        windowClass: `mcp-modal mcp-modal-${accent}`,
        ariaLabelledBy,
    };
}
