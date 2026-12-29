import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CONFIRM_NON_WHITELISTED } from '../../src/core/confirm-non-whitelisted.ts';
import { loadService } from '../helpers/load-service.mjs';

test('portFallback 文案 key 约定', async () => {
    const { MESSAGES } = await import('../../src/i18n/messages.ts');
    assert.ok(MESSAGES['settings.portFallback']);
    assert.match(MESSAGES['settings.portFallback'].zh, /端口 \{old\} 被占用，已使用 \{new\}/);
});

test('confirmNonWhitelisted 默认常量为 true', () => {
    assert.equal(DEFAULT_CONFIRM_NON_WHITELISTED, true);
});

test('只有管道和 HTTP 均已运行，设置页才提示重启成功', async () => {
    const { TabbyMcpSettingsTabComponent } = loadService(
        'src/components/settings/settingsTab.component.ts',
        {
            '@angular/core': {
                Component: () => target => target,
                Injectable: () => target => target,
                ViewChild: () => () => {},
                ViewEncapsulation: { None: 2 },
            },
            'tabby-settings': { SettingsTabProvider: class {} },
        },
    );
    const page = Object.create(TabbyMcpSettingsTabComponent.prototype);
    page.zone = { run: callback => callback() };
    const notices: string[] = [];
    page.toast = {
        success: message => notices.push(message),
        error: message => notices.push(message),
    };
    page.server = { restart: async () => {}, status: 'error', statusMessage: 'pipe error' };
    page.httpProcess = {
        restartServing: async () => {},
        status: 'running',
        statusMessage: 'http error',
    };
    await page.restart();
    page.server.status = 'running';
    page.httpProcess.status = 'error';
    await page.restart();
    page.httpProcess.status = 'running';
    await page.restart();
    assert.deepEqual(notices, ['pipe error', 'http error', 'settings.restartedToast']);
});
