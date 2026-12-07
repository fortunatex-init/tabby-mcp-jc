export const MCP_UI_STYLES = `
    .mcp-dim {
        opacity: 0.78;
    }
    .mcp-mono {
        font-family: 'Source Code Pro', ui-monospace, monospace;
    }
    .mcp-pointer {
        cursor: pointer;
    }
    .mcp-pre {
        background: rgba(127, 127, 127, 0.15);
        color: var(--bs-body-color);
        white-space: pre-wrap;
        word-break: break-all;
        border: 1px solid var(--bs-border-color, rgba(127, 127, 127, 0.35));
        border-radius: 8px;
        padding: 0.75rem;
        margin: 0;
    }
    .mcp-code-chip {
        background: rgba(127, 127, 127, 0.2);
        color: inherit;
        padding: 1px 5px;
        border-radius: 4px;
        overflow-wrap: anywhere;
    }
    .mcp-section-card {
        background: rgba(127, 127, 127, 0.06);
        border: 1px solid var(--bs-border-color, rgba(127, 127, 127, 0.35));
        border-radius: 8px;
        padding: 14px 16px;
        margin-bottom: 12px;
    }
    .mcp-details-summary {
        cursor: pointer;
        user-select: none;
    }
    .mcp-details-summary:focus-visible {
        outline: 0;
        box-shadow: 0 0 0 0.2rem rgba(13, 110, 253, 0.35);
        border-radius: 4px;
    }
    .mcp-badge-result {
        display: inline-block;
        padding: 2px 8px;
        border-radius: 999px;
        font-size: 12px;
        font-weight: 600;
    }
    .mcp-badge-ok {
        background: color-mix(in srgb, var(--bs-success) 25%, transparent);
        color: var(--bs-success);
    }
    .mcp-badge-denied {
        background: color-mix(in srgb, var(--bs-warning) 20%, transparent);
        color: var(--bs-warning);
    }
    .mcp-badge-error {
        background: color-mix(in srgb, var(--bs-danger) 25%, transparent);
        color: var(--bs-danger);
    }

    .mcp-toast-stack {
        position: fixed;
        right: 24px;
        bottom: 24px;
        left: auto;
        top: auto;
        transform: none;
        z-index: 1090;
        width: min(400px, calc(100vw - 40px));
        display: flex;
        flex-direction: column;
        gap: 10px;
        pointer-events: none;
    }
    .mcp-toast-stack .toast {
        pointer-events: auto;
        width: 100%;
        max-width: none;
        margin: 0;
        background: var(--bs-body-bg);
        color: var(--bs-body-color);
        border: 1px solid rgba(127, 127, 127, 0.35);
        border-left: 3px solid var(--mcp-toast-accent);
        border-radius: 10px;
        box-shadow: 0 10px 28px rgba(0, 0, 0, 0.4);
        overflow: hidden;
    }
    .mcp-toast-stack .toast.mcp-toast-info {
        --mcp-toast-accent: var(--bs-info);
    }
    .mcp-toast-stack .toast.mcp-toast-success {
        --mcp-toast-accent: var(--bs-success);
    }
    .mcp-toast-stack .toast.mcp-toast-error,
    .mcp-toast-stack .toast.mcp-toast-danger {
        --mcp-toast-accent: var(--bs-danger);
    }
    .mcp-toast-stack .toast.mcp-toast-warning {
        --mcp-toast-accent: var(--bs-warning);
    }
    .mcp-toast-stack .toast-header {
        background: transparent;
        color: var(--mcp-toast-accent);
        border-bottom: 0;
        padding: 10px 14px 0;
        font-weight: 600;
    }
    .mcp-toast-stack .toast-header .btn-close {
        display: inline-block;
        margin-left: auto;
        box-sizing: content-box;
        width: 0.6em;
        height: 0.6em;
        padding: 0.25em;
        color: var(--bs-body-color);
        background: transparent
            url("data:image/svg+xml,%3csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' fill='%23ccc'%3e%3cpath d='M.293.293a1 1 0 011.414 0L8 6.586 14.293.293a1 1 0 111.414 1.414L9.414 8l6.293 6.293a1 1 0 01-1.414 1.414L8 9.414l-6.293 6.293a1 1 0 01-1.414-1.414L6.586 8 .293 1.707a1 1 0 010-1.414z'/%3e%3c/svg%3e")
            center/0.6em auto no-repeat;
        border: 0;
        border-radius: 0.25rem;
        opacity: 0.75;
        cursor: pointer;
    }
    .mcp-toast-stack .toast-header .btn-close:hover {
        opacity: 1;
    }
    .mcp-toast-stack .toast-body {
        display: flex;
        align-items: flex-start;
        gap: 10px;
        padding: 10px 14px;
        line-height: 1.5;
        cursor: pointer;
    }
    .mcp-toast-stack .toast-body > i {
        margin-top: 2px;
        color: var(--mcp-toast-accent);
        font-size: 1.1rem;
        flex: 0 0 auto;
    }
    .mcp-toast-stack .toast-header .mcp-toast-tone-icon {
        color: var(--mcp-toast-accent);
        margin-right: 8px;
    }
    .mcp-toast-stack .toast-body > span {
        min-width: 0;
        overflow-wrap: anywhere;
    }

    .btn-ghost {
        background: transparent;
        border: 1px solid transparent;
        color: var(--bs-body-color);
        opacity: 0.85;
        transition: background 150ms ease, color 150ms ease, opacity 150ms ease;
    }
    .btn-ghost:hover {
        background: rgba(127, 127, 127, 0.12);
        color: var(--bs-body-color);
        opacity: 1;
    }
    .btn-ghost:focus-visible {
        outline: 0;
        box-shadow: 0 0 0 0.2rem rgba(13, 110, 253, 0.35);
    }

    /* 状态面板固定使用蓝靛配色，亮色和暗色宿主主题中保持相同的状态对比度。 */
    .mcp-hero {
        container: mcp-status-panel / inline-size;
        display: grid;
        gap: 10px;
        min-width: 0;
        padding: 11px;
        margin-bottom: 12px;
        border: 1px solid #496699;
        border-radius: var(--mcp-panel-radius, 10px);
        background: linear-gradient(115deg, #141b30, #11182a 65%);
        color: #f2f5fc;
    }
    .mcp-hero-header,
    .mcp-hero-title,
    .mcp-hero-actions {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
    }
    .mcp-hero-header {
        justify-content: space-between;
        gap: 8px 12px;
        padding: 0 2px 0 5px;
    }
    .mcp-hero-title {
        gap: 8px 11px;
        min-width: 0;
    }
    .mcp-hero-title h2 {
        margin: 0;
        color: inherit;
        font-size: 18px;
        font-weight: 700;
        line-height: 1.25;
    }
    .mcp-ver {
        padding: 2px 9px;
        border: 1px solid #465671;
        border-radius: 999px;
        color: #c6cee1;
        font-size: 12px;
        font-weight: 600;
        line-height: 17px;
    }
    .mcp-hero-actions {
        gap: 6px;
        margin-inline-start: auto;
    }
    .mcp-panel-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-height: 32px;
        padding: 4px 10px;
        border: 1px solid #779fe7;
        border-radius: 6px;
        background: #253a5b;
        color: #bfd7ff;
        cursor: pointer;
        font: inherit;
        font-size: 14px;
        font-weight: 650;
        line-height: 18px;
    }
    .mcp-panel-btn:hover:not(:disabled) {
        background: #304a70;
    }
    .mcp-panel-btn.secondary {
        background: #202c41;
        color: #d4e5ff;
        border-color: #526683;
    }
    .mcp-panel-btn.secondary:hover:not(:disabled) {
        background: #2c3950;
    }
    .mcp-panel-btn:disabled {
        opacity: 0.6;
        cursor: default;
    }
    .mcp-lanes {
        display: grid;
        grid-template-columns: minmax(0, 1fr) minmax(0, 1.96fr);
        gap: 10px;
    }
    .mcp-lane {
        display: flex;
        flex-direction: column;
        gap: 6px;
        min-width: 0;
        padding: 9px 10px 10px 14px;
        border: 1px solid #4a5b7a;
        border-radius: 9px;
        background: linear-gradient(115deg, #1e2738, #1c2536);
    }
    .mcp-lane-head {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 4px 9px;
    }
    .mcp-lane-h {
        display: flex;
        align-items: center;
        gap: 10px;
        margin: 0;
        color: #f0f3fb;
        font-size: 14px;
        font-weight: 650;
        line-height: 18px;
    }
    .mcp-lane-h i {
        width: 19px;
        color: #c6cede;
        font-size: 16px;
        text-align: center;
    }
    .mcp-lane-body {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 5px 6px;
        min-width: 0;
    }
    .mcp-lane-status {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 2px 7px;
        background: #ffffff0d;
        border-radius: 5px;
        color: #aab6cb;
        font-size: 12px;
        font-weight: 650;
        line-height: 18px;
        white-space: nowrap;
    }
    .mcp-lane-status::before {
        content: '';
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: currentColor;
    }
    .mcp-lane-status[data-state='running'] {
        background: #193b35;
        color: #83e8b6;
    }
    .mcp-lane-status[data-state='starting'],
    .mcp-lane-status[data-state='paused'] {
        background: #3b3023;
        color: #f5ca76;
    }
    .mcp-lane-status[data-state='error'] {
        color: #ff959d;
    }
    .mcp-chip {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        min-width: 0;
        max-width: 100%;
        padding: 3px 9px;
        border: 1px solid #536079;
        border-radius: 999px;
        background: rgba(255, 255, 255, 0.035);
        color: #bdc5d6;
        font-size: 12px;
        line-height: 18px;
    }
    /* 文字标签和数值共用中西文字体与基线，避免代码字体的字面高度使数字显得下沉。 */
    .mcp-chip:not(.lan) {
        align-items: baseline;
        font-family: 'Microsoft YaHei UI', 'PingFang SC', 'Noto Sans CJK SC', sans-serif;
        font-size: 13px;
    }
    .mcp-chip b {
        color: #eef2fb;
        font: inherit;
        font-weight: 600;
        font-variant-numeric: tabular-nums;
    }
    .mcp-chip.idle {
        opacity: 0.78;
    }
    .mcp-address code {
        min-width: 0;
        color: #77b6ff;
        font: inherit;
        overflow-wrap: anywhere;
        user-select: text;
    }
    .mcp-chip.lan,
    .mcp-pause-bar {
        border: 1px solid #82704c;
        background: #352f26;
        color: #f4cf82;
    }
    .mcp-pause-bar {
        display: flex;
        align-items: baseline;
        flex-wrap: wrap;
        gap: 3px 10px;
        padding: 6px 10px;
        border-radius: 6px;
        font-size: 13px;
    }
    .mcp-hero.paused {
        border-color: #a58b56;
    }
    .mcp-lane .lane-msg {
        color: #c5cfe1;
        font-size: 12px;
        line-height: 1.4;
        overflow-wrap: anywhere;
    }
    .mcp-hero button:focus-visible {
        outline: 2px solid #aed2ff;
        outline-offset: 2px;
    }
    @container mcp-status-panel (max-width: 620px) {
        .mcp-lanes {
            grid-template-columns: minmax(0, 1fr);
        }
    }

    .mcp-client-card {
        background: rgba(127, 127, 127, 0.06);
        border: 1px solid var(--bs-border-color, rgba(127, 127, 127, 0.35));
        border-radius: var(--mcp-panel-radius, 10px);
        padding: 16px;
        transition: border-color 150ms ease, box-shadow 150ms ease;
    }
    .mcp-client-head {
        display: flex;
        align-items: center;
        gap: 12px;
        margin-bottom: 12px;
    }
    .mcp-avatar {
        width: 40px;
        height: 40px;
        border-radius: 10px;
        display: grid;
        place-items: center;
        font-weight: 800;
        font-size: 15px;
        letter-spacing: -0.02em;
        color: #fff;
        flex: 0 0 auto;
        overflow: hidden;
    }
    .mcp-avatar-logo {
        width: 22px;
        height: 22px;
        display: block;
        object-fit: contain;

        pointer-events: none;
    }
    .mcp-avatar.claude {
        background: rgba(217, 119, 87, 0.18);
    }
    .mcp-avatar.codex {
        background: #fff;
    }
    .mcp-avatar.cursor {
        background: transparent;
        padding: 0;
    }
    .mcp-avatar.cursor .mcp-avatar-logo {
        width: 40px;
        height: 40px;
    }
    .mcp-avatar.other {
        background: var(--bs-primary);
        color: #fff;
        font-size: 11px;
        letter-spacing: 0.02em;
    }
    .mcp-client-name {
        font-size: 1.05rem;
        font-weight: 700;
        margin: 0;
        line-height: 1.2;
    }
    .mcp-client-sub {
        font-size: 12px;
        opacity: 0.78;
        margin: 2px 0 0;
    }
    .mcp-status-pill {
        margin-left: auto;
        padding: 3px 10px;
        border-radius: 999px;
        font-size: 12px;
        font-weight: 700;
        white-space: nowrap;
    }
    .mcp-status-pill.on {
        background: color-mix(in srgb, var(--bs-success) 22%, transparent);
        color: var(--bs-success);
        border: 1px solid color-mix(in srgb, var(--bs-success) 35%, transparent);
    }
    .mcp-status-pill.off {
        background: color-mix(in srgb, var(--bs-secondary) 20%, transparent);
        color: var(--bs-body-color);
        opacity: 0.9;
        border: 1px solid color-mix(in srgb, var(--bs-secondary) 35%, transparent);
    }
    .mcp-status-pill.warn {
        background: color-mix(in srgb, var(--bs-warning) 18%, transparent);
        color: var(--bs-warning);
        border: 1px solid color-mix(in srgb, var(--bs-warning) 35%, transparent);
    }
    .mcp-status-pill.err {
        background: color-mix(in srgb, var(--bs-danger) 22%, transparent);
        color: var(--bs-danger);
        border: 1px solid color-mix(in srgb, var(--bs-danger) 35%, transparent);
    }
    .mcp-path-row {
        font-size: 12px;
        opacity: 0.78;
        margin-bottom: 12px;
    }
    .mcp-path-row.mcp-path-ellipsis {
        display: grid;
        grid-template-columns: auto minmax(0, 1fr);
        gap: 8px;
        align-items: center;
        overflow: hidden;
    }
    .mcp-path-row.mcp-path-ellipsis .lab {
        opacity: 0.7;
        white-space: nowrap;
    }
    .mcp-path-row.mcp-path-ellipsis code,
    .mcp-path-row.mcp-path-ellipsis .mcp-path-value {
        display: block;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        background: rgba(127, 127, 127, 0.2);
        padding: 2px 6px;
        border-radius: 4px;
        color: inherit;
    }
    .mcp-client-actions {
        display: flex;
        gap: 8px;
        flex-wrap: wrap;
        align-items: center;
    }

    .mcp-cfg-section {
        background: rgba(127, 127, 127, 0.06);
        border: 1px solid var(--bs-border-color, rgba(127, 127, 127, 0.35));
        border-radius: var(--mcp-panel-radius, 10px);
        padding: 0;
        margin-bottom: 16px;
    }
    .mcp-cfg-section-h {
        display: flex;
        align-items: center;
        gap: 8px;
        margin: 0;
        padding: 10px 13px;
        font-size: 13px;
        font-weight: 700;
        letter-spacing: 0.02em;
        color: var(--bs-body-color);
    }
    .mcp-cfg-section-h .badge {
        font-weight: 600;
    }
    .mcp-cfg-row {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        gap: 12px;
        align-items: center;
        padding: 8px 13px;
        border-top: 1px solid rgba(127, 127, 127, 0.18);
        transition: background 150ms ease;
    }
    .mcp-cfg-row:hover {
        background: rgba(127, 127, 127, 0.06);
    }
    .mcp-cfg-row .mcp-cfg-help {
        font-size: 12px;
        opacity: 0.78;
        margin-top: 4px;
    }
    .mcp-cfg-read-row {
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
    }
    .mcp-cfg-read-description {
        flex: 1 1 14rem;
        min-width: 0;
    }
    .mcp-cfg-read-controls {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        column-gap: 6px;
        row-gap: 4px;
    }
    .mcp-cfg-read-limit {
        width: 5rem;
    }

    .mcp-count-pill {
        padding: 2px 10px;
        border-radius: 999px;
        font-size: 12px;
        font-weight: 600;
        background: rgba(127, 127, 127, 0.14);
        border: 1px solid rgba(127, 127, 127, 0.3);
    }

    .mcp-audit-bar {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        align-items: center;
        margin-bottom: 12px;
    }
    .mcp-audit-bar .form-control,
    .mcp-audit-bar .form-select {
        width: auto;
        min-width: 140px;
    }
    .mcp-table-wrap {
        border: 1px solid var(--bs-border-color, rgba(127, 127, 127, 0.35));
        border-radius: 10px;
        overflow: auto;
        max-height: 420px;
    }
    .mcp-table-wrap table {
        margin-bottom: 0;
    }
    .mcp-table-wrap table thead th {
        position: sticky;
        top: 0;
        z-index: 1;
        background: var(--bs-body-bg);
        box-shadow: 0 1px 0 rgba(127, 127, 127, 0.35);
    }
    .mcp-table-wrap tbody tr {
        transition: background 150ms ease;
    }
    .mcp-table-wrap tbody tr:hover {
        background: rgba(13, 110, 253, 0.08) !important;
    }
    .mcp-empty-state {
        text-align: center;
        padding: 48px 16px;
        border: 1px dashed rgba(127, 127, 127, 0.4);
        border-radius: 12px;
        background: rgba(127, 127, 127, 0.04);
    }
    .mcp-empty-state .mcp-empty-ico {
        width: 56px;
        height: 56px;
        margin: 0 auto 12px;
        border-radius: 14px;
        display: grid;
        place-items: center;
        background: rgba(13, 110, 253, 0.12);
        color: var(--bs-primary);
        font-size: 22px;
    }

    .mcp-settings {
        --mcp-type-1: 1.25rem;
        --mcp-type-2: 0.9375rem;
        --mcp-type-3: 0.8125rem;
        --mcp-space-16: 16px;
        --mcp-space-24: 24px;
        --mcp-panel-radius: 10px;
    }
    .mcp-type-1,
    .mcp-settings > h3 {
        font-size: var(--mcp-type-1, 1.25rem);
        font-weight: 700;
        line-height: 1.3;
    }
    .mcp-type-2,
    .mcp-cfg-section-h,
    .mcp-client-name,
    .mcp-section-card > h5 {
        font-size: var(--mcp-type-2, 0.9375rem);
        font-weight: 700;
        line-height: 1.35;
    }
    .mcp-type-3,
    .mcp-cfg-help,
    .mcp-client-sub,
    .mcp-path-row {
        font-size: var(--mcp-type-3, 0.8125rem);
        line-height: 1.45;
    }
    .mcp-cfg-section,
    .mcp-section-card,
    .mcp-client-card {
        margin-bottom: var(--mcp-space-16, 16px);
    }
    .mcp-settings .mcp-settings-nav {
        margin-bottom: var(--mcp-space-16, 16px);
        border-bottom: 1px solid color-mix(in srgb, var(--bs-body-color) 18%, transparent);
        row-gap: 2px;
    }
    .mcp-settings-nav .nav-link.active {
        border-bottom-color: var(--bs-primary);
    }
    .mcp-page-head {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 8px 12px;
        margin-bottom: 12px;
    }
    .mcp-page-head h2 {
        margin: 0;
        color: inherit;
        font-size: var(--mcp-type-1, 1.25rem);
        line-height: 1.35;
        font-weight: 700;
    }
    .mcp-page-actions {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px;
    }
    .mcp-page-actions .btn {
        border-radius: 6px;
        min-height: 31px;
    }
    .mcp-settings .form-switch .form-check-input {
        --mcp-switch-track: color-mix(in srgb, var(--bs-body-color) 11%, var(--bs-body-bg));
        --mcp-switch-thumb: color-mix(in srgb, var(--bs-body-color) 72%, var(--bs-body-bg));
        --mcp-switch-position: 0.51rem;
        appearance: none;
        width: 2.1rem;
        height: 1.15rem;
        border: 1px solid color-mix(in srgb, var(--bs-body-color) 32%, var(--bs-body-bg));
        border-radius: 999px;
        background:
            radial-gradient(circle at var(--mcp-switch-position) 50%, var(--mcp-switch-thumb) 0.32rem, transparent 0.36rem),
            var(--mcp-switch-track);
    }
    .mcp-settings .form-switch .form-check-input:checked {
        --mcp-switch-track: color-mix(in srgb, var(--bs-primary) 38%, var(--bs-body-bg));
        --mcp-switch-thumb: color-mix(in srgb, var(--bs-primary) 65%, var(--bs-body-color));
        --mcp-switch-position: calc(100% - 0.51rem);
        border-color: var(--bs-primary);
    }
    .mcp-settings .btn-primary {
        border-color: color-mix(in srgb, var(--bs-primary) 60%, transparent);
        background-color: color-mix(in srgb, var(--bs-primary) 15%, var(--bs-body-bg));
        color: color-mix(in srgb, var(--bs-primary) 70%, var(--bs-body-color));
    }
    .mcp-settings .btn-primary:hover:not(:disabled) {
        background-color: color-mix(in srgb, var(--bs-primary) 24%, var(--bs-body-bg));
    }

    .mcp-settings :focus-visible,
    .mcp-toast-stack :focus-visible,
    .mcp-modal :focus-visible {
        outline: 2px solid var(--bs-primary);
        outline-offset: 2px;
    }
    .mcp-settings .btn,
    .mcp-settings .nav-link,
    .mcp-settings .form-check-input,
    .mcp-settings .form-control,
    .mcp-settings .form-select,
    .mcp-settings .mcp-client-card,
    .mcp-settings .mcp-cfg-row,
    .mcp-toast-stack .toast,
    .mcp-modal .btn {
        transition:
            background-color 150ms ease,
            border-color 150ms ease,
            color 150ms ease,
            box-shadow 150ms ease,
            opacity 150ms ease,
            transform 150ms ease;
    }

    .mcp-ui-state {
        text-align: center;
        padding: 48px 16px;
        border: 1px dashed rgba(127, 127, 127, 0.4);
        border-radius: 12px;
        background: rgba(127, 127, 127, 0.04);
    }
    .mcp-ui-state-ico {
        width: 56px;
        height: 56px;
        margin: 0 auto 12px;
        border-radius: 14px;
        display: grid;
        place-items: center;
        background: rgba(13, 110, 253, 0.12);
        color: var(--bs-primary);
        font-size: 22px;
    }
    .mcp-ui-state-loading .mcp-ui-state-ico {
        background: rgba(127, 127, 127, 0.12);
        color: var(--bs-secondary);
    }
    .mcp-ui-state-title {
        font-size: var(--mcp-type-2, 0.9375rem);
        font-weight: 700;
        margin-bottom: 4px;
    }
    .mcp-ui-state-hint {
        font-size: var(--mcp-type-3, 0.8125rem);
        opacity: 0.78;
    }

    .mcp-kv {
        display: grid;
        grid-template-columns: 48px 1fr auto;
        gap: 8px;
        align-items: center;
        padding: 8px 10px;
        border: 1px solid rgba(127, 127, 127, 0.22);
        border-radius: 8px;
        background: rgba(127, 127, 127, 0.06);
        margin-bottom: 8px;
    }
    .mcp-kv.mcp-kv-tail {
        margin-bottom: 12px;
    }
    .mcp-kv .k {
        font-size: 12px;
        opacity: 0.72;
    }
    .mcp-kv .v,
    .mcp-kv .v.mono {
        font-size: 12.5px;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        min-width: 0;
        font-family: "Source Code Pro", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    }
    .mcp-kv .ico {
        width: 28px;
        height: 28px;
        border-radius: 6px;
        border: 1px solid rgba(127, 127, 127, 0.3);
        background: transparent;
        color: var(--bs-body-color);
        opacity: 0.75;
        display: grid;
        place-items: center;
        cursor: pointer;
        padding: 0;
    }
    .mcp-kv .ico:hover:not(:disabled) {
        background: rgba(127, 127, 127, 0.12);
        color: var(--bs-body-color);
        opacity: 1;
    }
    .mcp-kv .ico:disabled {
        opacity: 0.45;
        cursor: not-allowed;
    }
    .mcp-token-band {
        margin-top: 12px;
        padding: 12px 14px;
        border-radius: 10px;
        border: 1px solid rgba(127, 127, 127, 0.25);
        background: rgba(127, 127, 127, 0.05);
        display: flex;
        align-items: center;
        gap: 12px;
        flex-wrap: wrap;
    }
    .mcp-token-band .lab {
        font-size: 12px;
        font-weight: 700;
        white-space: nowrap;
    }
    .mcp-token-band .grow,
    .mcp-token-band .flex-grow-1 {
        flex: 1;
        min-width: 160px;
    }
    .mcp-token-band .mcp-client-actions {
        margin-left: auto;
    }
    .mcp-token-band .mcp-code-chip {
        border-color: rgba(127, 127, 127, 0.35) !important;
    }
    .mcp-prompt-preview {
        max-height: 280px;
        overflow: auto;
    }
    .mcp-reset-details {
        margin-top: 6px;
    }


    .mcp-empty-state {
        text-align: center;
        padding: 48px 16px;
        border: 1px dashed rgba(127, 127, 127, 0.4);
        border-radius: 12px;
        background: rgba(127, 127, 127, 0.04);
    }

`;
