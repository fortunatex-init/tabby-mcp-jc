import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { DragDropModule } from '@angular/cdk/drag-drop';
import { CdkMenuModule } from '@angular/cdk/menu';
import { NgbModule } from '@ng-bootstrap/ng-bootstrap';
import { take } from 'rxjs/operators';
import { ConfigProvider, ConfigService, HotkeyProvider, ToolbarButtonProvider } from 'tabby-core';
import { SettingsTabProvider } from 'tabby-settings';
import { TerminalDecorator } from 'tabby-terminal';

import { TabbyMcpConfigProvider } from './services/config';
import { TabbyMcpDecorator } from './services/terminal-decorator';
import { McpServerService } from './services/mcp-server.service';
import { TabbyMcpToolbarButtonProvider } from './services/toolbar-button.provider';
import { TabbyMcpHotkeyProvider } from './services/hotkey.provider';
import { ActivityTabFlashService } from './services/activity-tab-flash.service';
import { ToastHostService } from './services/toast-host.service';
import { ConfirmModalComponent } from './components/confirmModal.component';
import { SimpleConfirmComponent } from './components/simpleConfirm.component';
import { TabbyMcpAuditTabComponent } from './components/settings/auditTab.component';
import { TabbyMcpClientsTabComponent } from './components/settings/clientsTab.component';
import { McpClientCardComponent } from './components/settings/clientCard.component';
import { McpUiStateComponent } from './components/uiState.component';
import { TabbyMcpConfigTabComponent } from './components/settings/configTab.component';
import { TabbyMcpWhitelistTabComponent } from './components/settings/whitelistTab.component';
import { WhitelistTestModalComponent } from './components/whitelistTestModal.component';
import { WhitelistRuleModalComponent } from './components/whitelistRuleModal.component';
import {
    TabbyMcpSettingsTabComponent,
    TabbyMcpSettingsTabProvider,
} from './components/settings/settingsTab.component';
import { McpTPipe } from './i18n/mcp-t.pipe';
import { McpI18nService } from './services/i18n.service';
import { SkillService } from './services/skill.service';
import { SkillConfirmModalComponent } from './components/skillConfirmModal.component';
import { SkillCreateModalComponent } from './components/skillCreateModal.component';
import { ClaudeDesktopService } from './clients/claude-desktop.service';
import { TabbyMcpSkillsTabComponent } from './components/settings/skillsTab.component';

@NgModule({
    imports: [CommonModule, FormsModule, NgbModule, DragDropModule, CdkMenuModule],
    providers: [
        { provide: ConfigProvider, useClass: TabbyMcpConfigProvider, multi: true },
        { provide: SettingsTabProvider, useClass: TabbyMcpSettingsTabProvider, multi: true },
        { provide: TerminalDecorator, useClass: TabbyMcpDecorator, multi: true },
        { provide: ToolbarButtonProvider, useClass: TabbyMcpToolbarButtonProvider, multi: true },
        { provide: HotkeyProvider, useClass: TabbyMcpHotkeyProvider, multi: true },
    ],
    declarations: [
        ConfirmModalComponent,
        SimpleConfirmComponent,
        TabbyMcpSettingsTabComponent,
        TabbyMcpConfigTabComponent,
        TabbyMcpClientsTabComponent,
        McpClientCardComponent,
        McpUiStateComponent,
        TabbyMcpWhitelistTabComponent,
        WhitelistTestModalComponent,
        WhitelistRuleModalComponent,
        TabbyMcpAuditTabComponent,
        McpTPipe,
        SkillConfirmModalComponent,
        SkillCreateModalComponent,
        TabbyMcpSkillsTabComponent,
    ],
})
export default class TabbyMcpModule {
    constructor(
        config: ConfigService,
        server: McpServerService,
        _flash: ActivityTabFlashService,
        _i18n: McpI18nService,
        toastHost: ToastHostService,
        skills: SkillService,
        claude: ClaudeDesktopService,
    ) {
        toastHost.mount();

        config.ready$.pipe(take(1)).subscribe(() => {
            void skills
                .initialize()
                .catch(error => console.error('[tabby-mcp-jc] 技能初始化失败', error));
            void server.start();
            // 更新已接入的 Claude 启动程序失败时，保留原程序并继续提供其它客户端服务。
            try {
                claude.syncInstalledShim();
            } catch (error) {
                console.error('[tabby-mcp-jc] Claude shim 更新失败', error);
            }
        });

        window.addEventListener('beforeunload', () => {
            void server.stop();
        });
    }
}
