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

    /* 宿主挂载在 body 下。提示透传鼠标事件，避免挡住标签和弹窗操作。 */
    .mcp-toast-stack {
        position: fixed;
        top: clamp(72px, 12vh, 120px);
        left: 50%;
        transform: translateX(-50%);
        z-index: 1090;
        width: min(520px, calc(100vw - 32px));
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 8px;
        pointer-events: none;
    }
    .mcp-toast-stack .mcp-message {
        display: flex;
        align-items: flex-start;
        gap: 9px;
        max-width: 100%;
        box-sizing: border-box;
        padding: 8px 16px;
        line-height: 1.5;
        font-size: 13px;
        background: var(--bs-body-bg);
        background: color-mix(in srgb, var(--mcp-toast-accent) 10%, var(--bs-body-bg));
        color: color-mix(in srgb, var(--mcp-toast-accent) 44%, var(--bs-body-color));
        border: 1px solid color-mix(in srgb, var(--mcp-toast-accent) 35%, var(--bs-body-bg));
        border-radius: 9px;
        box-shadow: 0 5px 16px rgba(0, 0, 0, .2);
    }
    .mcp-toast-stack .mcp-toast-info { --mcp-toast-accent: var(--bs-info); }
    .mcp-toast-stack .mcp-toast-success { --mcp-toast-accent: var(--bs-success); }
    .mcp-toast-stack .mcp-toast-error,
    .mcp-toast-stack .mcp-toast-danger { --mcp-toast-accent: var(--bs-danger); }
    .mcp-toast-stack .mcp-toast-warning { --mcp-toast-accent: var(--bs-warning); }
    .mcp-toast-stack .mcp-message svg {
        color: var(--mcp-toast-accent);
        flex: none;
        width: 17px;
        height: 17px;
        margin-top: 1px;
    }
    .mcp-toast-stack .mcp-message span {
        min-width: 0;
        overflow-wrap: anywhere;
        white-space: pre-line;
    }
    .mcp-toast-stack .mcp-message strong {
        margin-inline-end: 8px;
    }
    @media (prefers-reduced-motion: no-preference) {
        .mcp-toast-stack .mcp-message {
            animation: mcp-message-in 150ms ease-out;
        }
    }
    @keyframes mcp-message-in {
        from { transform: translateY(-6px); opacity: 0; }
        to { transform: translateY(0); opacity: 1; }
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

    /* 极光仅在状态面板内绘制，CSS 动画不触发 Angular 逐帧变更检测。 */
    .mcp-hero {
        container: mcp-status-panel / inline-size;
        position: relative;
        isolation: isolate;
        overflow: hidden;
        min-width: 0;
        margin-bottom: 0;
        border-radius: 17px;
        background:
            radial-gradient(ellipse at 9% -14%, #064c52, transparent 45%),
            radial-gradient(ellipse at 90% 30%, #272453, transparent 50%), #060f20;
        box-shadow: inset 0 0 0 1px #80ffe735, inset 0 1px 0 #c4fff249, 0 9px 23px -7px #0005;
        color: #f3f5f7;
        --mcp-wave-period: 6s;
        --mcp-spark-period: 3.5s;
    }
    .mcp-hero[data-motion='starting'] {
        --mcp-wave-period: 1.6s;
        --mcp-spark-period: 1s;
    }
    .mcp-hero-header,
    .mcp-hero-title,
    .mcp-hero-actions {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
    }
    .mcp-hero-header {
        position: relative;
        justify-content: space-between;
        gap: 10px 12px;
        padding: 16px 19px 15px;
    }
    .mcp-aurora {
        position: absolute;
        z-index: -1;
        pointer-events: none;
        inset: 0 0 0 18%;
        width: 82%;
        height: 100%;
        background:
            radial-gradient(ellipse at 30% 45%, #00bfdb58, transparent 46%),
            radial-gradient(ellipse at 70% 55%, #444afb66, transparent 52%),
            radial-gradient(circle, #bffeff50 .7px, transparent 1px) 0 0 / 43px 31px,
            radial-gradient(circle, #e1fbff77 .8px, transparent 1px) 0 0 / 67px 23px;
        mask-image: linear-gradient(90deg, transparent max(0px, 220px - 18cqw), black 34%, black 65%, transparent);
        transition: opacity .35s;
    }
    .mcp-wave {
        transform-origin: center;
        animation: mcp-drift var(--mcp-wave-period) ease-in-out infinite alternate;
    }
    .mcp-echo {
        opacity: .76;
        animation-direction: alternate-reverse;
    }
    .mcp-sparks {
        stroke: #e1ffff;
        stroke-width: 3;
        stroke-linecap: round;
        stroke-dasharray: .7 99.3;
        filter: drop-shadow(0 0 3px #68ffff) drop-shadow(0 0 5px #45cfff);
        animation: mcp-stream var(--mcp-spark-period) linear infinite;
    }
    .mcp-echo .mcp-sparks {
        animation-delay: -1.45s;
    }
    @keyframes mcp-drift {
        from { transform: translate(-5%, -4%) scale(1.13, .78); }
        to { transform: translate(6%, 6%) scale(1.13, 1.12); }
    }
    @keyframes mcp-stream {
        to { stroke-dashoffset: -100; }
    }
    .mcp-stack {
        width: 39px;
        height: 39px;
        filter: drop-shadow(0 3px 9px #22ffcc63);
    }
    .mcp-hero[data-motion='idle'] .mcp-aurora {
        opacity: .28;
    }
    .mcp-hero[data-motion='idle'] .mcp-stack {
        filter: grayscale(.85);
    }
    .mcp-hero[data-motion='idle'] :is(.mcp-wave, .mcp-sparks) {
        animation-play-state: paused;
    }
    @media (prefers-reduced-motion: reduce) {
        .mcp-hero :is(.mcp-wave, .mcp-sparks, .fa-spin) {
            animation: none;
        }
    }
    .mcp-hero-title {
        gap: 10px;
        min-width: 0;
    }
    .mcp-hero-title h2 {
        margin: 0;
        color: inherit;
        font-size: 20px;
        font-weight: 600;
        line-height: 1.3;
    }
    .mcp-ver {
        padding: 1px 7px;
        border-radius: 6px;
        color: #99faec;
        background: #0e363fef;
        box-shadow: inset 0 0 0 1px #76ffee40;
        font: 12px/18px 'Cascadia Mono', Consolas, monospace;
    }
    .mcp-hero-actions {
        gap: 8px;
        margin-inline-start: auto;
    }
    .mcp-panel-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 7px;
        min-height: 33px;
        padding: 4px 12px;
        border: none;
        border-radius: 8px;
        background: #091930ee;
        box-shadow: inset 0 0 0 1px #c5f6ff45;
        color: #f1f3ff;
        cursor: pointer;
        font: inherit;
        font-size: 13px;
        font-weight: 500;
        line-height: 18px;
        transition: filter .2s, transform .2s;
    }
    .mcp-panel-btn svg {
        width: 16px;
        height: 16px;
        fill: none;
        stroke: currentColor;
        stroke-width: 1.75;
        stroke-linecap: round;
        stroke-linejoin: round;
    }
    .mcp-panel-btn.secondary {
        background: linear-gradient(112deg, #bbffef, #60ffdc 45%, #65dbff);
        box-shadow: inset 0 1px 1px #ffffffac, 0 3px 19px #34ffdf32;
        color: #052039;
        font-weight: 600;
    }
    .mcp-panel-btn:hover:not(:disabled) {
        filter: brightness(1.2);
        transform: translateY(-1px);
    }
    .mcp-panel-btn:disabled {
        opacity: .7;
        cursor: default;
    }
    .mcp-hero button:focus-visible {
        outline: 2px solid #aed2ff;
        outline-offset: 2px;
    }
    .mcp-lanes {
        display: grid;
        grid-template-columns: 35% minmax(0, 1fr);
        gap: 10px;
        padding: 0 14px 14px;
    }
    .mcp-lane {
        display: flex;
        flex-direction: column;
        gap: 8px;
        min-width: 0;
        padding: 14px 16px;
        border: 1px solid #6affdb38;
        border-radius: 11px;
        background: linear-gradient(120deg, #0e343df2, #071a29dc);
        box-shadow: inset 0 1px #ffffff0f;
        --mcp-lane-icon: #60ffdc;
    }
    .mcp-lane + .mcp-lane {
        border-color: #82c3ff40;
        background: linear-gradient(120deg, #122945e8, #131c38ed);
        --mcp-lane-icon: #77cbff;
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
        gap: 9px;
        margin: 0;
        color: inherit;
        font-size: 14px;
        font-weight: 600;
        line-height: 20px;
    }
    .mcp-lane-h svg {
        width: 22px;
        height: 22px;
        fill: none;
        stroke: var(--mcp-lane-icon);
        stroke-width: 1.75;
        stroke-linecap: round;
        stroke-linejoin: round;
        filter: drop-shadow(0 0 6px color-mix(in srgb, var(--mcp-lane-icon) 40%, transparent));
    }
    .mcp-lane-body {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 4px 12px;
        min-width: 0;
        padding-inline-start: 31px;
    }
    .mcp-lane-status {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        color: #aab6cb;
        font-size: 12px;
        font-weight: 500;
        line-height: 20px;
        white-space: nowrap;
    }
    .mcp-lane-status::before {
        content: '';
        width: 6px;
        height: 6px;
        border-radius: 50%;
        background: currentColor;
        box-shadow: 0 0 8px currentColor, 0 0 0 3px color-mix(in srgb, currentColor 11%, transparent);
    }
    .mcp-lane-status[data-state='running'] { color: #54f4b4; }
    .mcp-lane-status[data-state='starting'] { color: #8edfff; }
    .mcp-lane-status[data-state='paused'] { color: #f5ca76; }
    .mcp-lane-status[data-state='error'] { color: #ff959d; }
    .mcp-chip {
        display: inline-flex;
        align-items: baseline;
        gap: 7px;
        min-width: 0;
        max-width: 100%;
        color: #a5bdd1;
        font: 13px/20px 'Microsoft YaHei UI', 'PingFang SC', 'Noto Sans CJK SC', sans-serif;
    }
    .mcp-chip b {
        color: #eef2fb;
        font-weight: 600;
        font-variant-numeric: tabular-nums;
    }
    .mcp-chip.idle { opacity: .78; }
    .mcp-chip.mcp-port-edit {
        padding: 0;
        border: 0;
        background: transparent;
        cursor: pointer;
    }
    .mcp-port-edit svg {
        width: 14px;
        height: 14px;
        align-self: center;
        fill: none;
        stroke: currentColor;
        stroke-width: 1.7;
        stroke-linejoin: round;
    }
    .mcp-port-edit:is(:hover, :focus-visible) { color: #83e3ff; }
    .mcp-address code {
        min-width: 0;
        color: #8edfff;
        font: 13px/20px 'Cascadia Mono', Consolas, monospace;
        overflow-wrap: anywhere;
        white-space: normal;
        user-select: text;
    }
    .mcp-chip.lan,
    .mcp-pause-bar {
        border: 1px solid #82704c;
        border-radius: 6px;
        background: #352f26;
        color: #f4cf82;
        padding: 1px 7px;
    }
    .mcp-pause-bar {
        margin: 0 14px 10px;
        padding: 6px 10px;
        font-size: 13px;
    }
    .mcp-lane .lane-msg {
        color: #c5cfe1;
        font-size: 12px;
        line-height: 1.4;
        overflow-wrap: anywhere;
    }
    @container mcp-status-panel (min-width: 700px) {
        .mcp-address {
            border-inline-start: 1px solid #95c7ff47;
            padding-inline-start: 12px;
        }
    }
    @container mcp-status-panel (max-width: 699px) {
        .mcp-lane-body { padding-inline-start: 0; }
    }
    @container mcp-status-panel (max-width: 620px) {
        .mcp-lanes { grid-template-columns: minmax(0, 1fr); }
        .mcp-hero-actions { flex: 1 1 100%; }
        .mcp-panel-btn { flex: 1; padding-inline: 5px; }
        .mcp-aurora {
            left: 40%;
            width: 60%;
            mask-image: linear-gradient(90deg, transparent, black 65%, transparent),
                linear-gradient(transparent 25%, black 52%, transparent);
            mask-composite: intersect;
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
    .mcp-cfg-inline-row {
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
    }
    .mcp-cfg-description {
        flex: 1 1 14rem;
        min-width: 0;
    }
    .mcp-cfg-controls {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        margin-inline-start: auto;
        justify-content: flex-end;
        gap: 8px 18px;
        font-size: 13px;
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
    .mcp-settings .mcp-nav-row {
        container: mcp-navigation / inline-size;
        display: flex;
        align-items: stretch;
        min-height: 48px;
        gap: 12px;
        margin-bottom: var(--mcp-space-16, 16px);
        border-bottom: 1px solid color-mix(in srgb, var(--bs-body-color) 18%, transparent);
    }
    .mcp-settings .mcp-settings-nav {
        flex: 1;
        min-width: 0;
        margin-bottom: 0;
        border-bottom: 0;
        row-gap: 2px;
    }
    .mcp-settings-nav .nav-link {
        height: 100%;
        padding-block: 6px;
    }
    .mcp-settings .mcp-github-star {
        align-self: center;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex: none;
        gap: 6px;
        min-height: 29px;
        padding: 3px 10px;
        margin-block: 3px;
        color: var(--bs-body-color);
        font-size: 0.8125rem;
        font-weight: 500;
        white-space: nowrap;
        border-radius: 7px;
        border: 1px solid color-mix(in srgb, currentColor 18%, transparent);
        background: color-mix(in srgb, currentColor 5%, transparent);
    }
    .mcp-github-star svg {
        width: 16px;
        height: 16px;
        color: color-mix(in srgb, #ffce63 85%, var(--bs-body-color));
        stroke: currentColor;
        stroke-width: 1.75;
        stroke-linejoin: round;
        fill: transparent;
        transition: fill 150ms ease, filter 150ms ease;
    }
    .mcp-github-star:is(:hover, :focus-visible) {
        border-color: #e4ad43a6;
        background: #e4ad4317;
    }
    .mcp-github-star:is(:hover, :focus-visible) svg {
        fill: currentColor;
        filter: drop-shadow(0 0 4px #ffcd6059);
    }
    @container mcp-navigation (max-width: 510px) {
        .mcp-settings .mcp-github-star {
            padding-inline: 7px;
        }
        .mcp-github-star span {
            display: none;
        }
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
