import { Injectable } from '@angular/core';
import { AppService, HotkeysService, ToolbarButton, ToolbarButtonProvider } from 'tabby-core';
import { SettingsTabComponent } from 'tabby-settings';

import { McpControlService } from './mcp-control.service';
import { ToastService } from './toast.service';
import { HOTKEY_TOGGLE_PAUSE } from './hotkey.provider';
import { t } from '../i18n/t';

const SETTINGS_TAB_ID = 'tabby-mcp';

/** Tabby 的主题为工具栏 path 设置统一填充和透明度，局部内联样式保留图标颜色。 */
// 主星的可见轮廓比相邻齿轮小。仅放大绘制区域，保持按钮原有宽度和点击范围。
const SPARK_ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -0.5 20 20" style="transform:scale(1.125);transform-origin:center">
    <path style="fill:#71B6FF;fill-opacity:1" d="M8.5 2 11 8l6 2.5-6 2.5-2.5 6L6 13l-6-2.5L6 8Z"/>
    <path style="fill:#A889FA;fill-opacity:1" d="M8.5 10.5 17 10.5 11 13l-2.5 6Z"/>
    <path style="fill:#49DBCA;fill-opacity:1" d="M16.5 0 17.6 2.4 20 3.5l-2.4 1.1L16.5 7l-1.1-2.4L13 3.5l2.4-1.1Z"/>
</svg>`;

const PAUSE_ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" style="fill:#F5CA76;fill-opacity:1">
    <rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/>
</svg>`;

@Injectable()
export class TabbyMcpToolbarButtonProvider extends ToolbarButtonProvider {
    constructor(
        private app: AppService,
        private control: McpControlService,
        private toast: ToastService,
        hotkeys: HotkeysService,
    ) {
        super();
        hotkeys.hotkey$.subscribe(id => {
            if (id === HOTKEY_TOGGLE_PAUSE) this.togglePause();
        });
    }

    provide(): ToolbarButton[] {
        const paused = this.control.paused;
        return [
            {
                icon: paused ? PAUSE_ICON : SPARK_ICON,
                title: paused ? t('toolbar.paused') : t('settings.pluginTitle'),
                weight: 9,
                click: () => this.openSettings(),
                submenu: async () => [
                    {
                        title: paused ? t('toolbar.resume') : t('toolbar.pauseAll'),
                        click: () => this.togglePause(),
                    },
                ],
            },
        ];
    }

    private togglePause(): void {
        if (this.control.paused) {
            this.control.resume();
            this.toast.success(t('toolbar.resumed'));
        } else {
            this.control.pauseAll();
            this.toast.notice(t('toolbar.pausedToast'));
        }
    }

    private openSettings(): void {
        const existing = this.app.tabs.find(t => t instanceof SettingsTabComponent) as
            SettingsTabComponent | undefined;
        if (existing) {
            existing.activeTab = SETTINGS_TAB_ID;
            this.app.selectTab(existing);
            return;
        }
        this.app.openNewTabRaw({
            type: SettingsTabComponent,
            inputs: { activeTab: SETTINGS_TAB_ID },
        });
    }
}
