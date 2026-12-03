import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Subject } from 'rxjs';
import { loadService } from '../helpers/load-service.mjs';

const angular = {
    Component: () => target => target,
    ViewChild: () => () => {},
    Output: () => () => {},
    //noinspection JSUnusedGlobalSymbols
    Input: () => () => {},
    EventEmitter: class {
        //noinspection JSUnusedGlobalSymbols
        emit() {}
    },
    ViewEncapsulation: { None: 2 },
};
const ruleEditor = loadService('src/components/whitelistRuleModal.component.ts', {
    '@angular/core': angular,
    './modal-style': loadService('src/components/modal-style.ts'),
});
const dialog = loadService('src/components/whitelistTestModal.component.ts', {
    '@angular/core': angular,
    './modal-style': loadService('src/components/modal-style.ts'),
    './whitelistRuleModal.component': ruleEditor,
});
const mocks = {
    '@angular/core': angular,
    '../whitelistTestModal.component': dialog,
    '../whitelistRuleModal.component': ruleEditor,
};
const { TabbyMcpWhitelistTabComponent } = loadService(
    'src/components/settings/whitelistTab.component.ts',
    mocks,
);
const { TabbyMcpAuditTabComponent } = loadService(
    'src/components/settings/auditTab.component.ts',
    mocks,
);

/** 使用真实弹窗组件，替换 NgbModal 的窗口创建；所有配置变更仅存在于本测试中。 */
function fixture() {
    const config = {
        store: { tabbyMcp: {} as { whitelist?: string[]; confirmNonWhitelisted?: boolean } },
        changed$: new Subject<void>(),
        save: () => assert.fail('测试命令不得保存规则'),
    };
    const dialogs = [];
    const modal = {
        open(component) {
            assert.equal(component, dialog.WhitelistTestModalComponent);
            const instance = new component({}, config, { run: fn => fn() }, modal);
            dialogs.push(instance);
            return { componentInstance: instance, result: Promise.resolve() };
        },
    };
    const logs = Object.create(TabbyMcpAuditTabComponent.prototype);
    logs.modal = modal;
    return { config, logs, modal, dialogs };
}

test('日志仅为有命令的终端写入打开测试弹窗，保留命令首尾空白', () => {
    const { logs, dialogs } = fixture();
    for (const row of [
        { tool: 'write_terminal' },
        { tool: 'write_terminal', text: ' \t ' },
        { tool: 'write_terminal', text: null },
        { tool: 'read_terminal', text: 'git status' },
        { tool: 'upload_file', text: 'file.txt' },
    ]) {
        assert.equal(logs.canTestWhitelist(row), false);
        logs.testWhitelist(row);
    }
    assert.equal(dialogs.length, 0);
    const raw = '  git status  ';
    for (const result of ['ok', 'denied', 'error']) {
        const row = { tool: 'write_terminal', result, text: raw };
        assert.equal(logs.canTestWhitelist(row), true);
        logs.testWhitelist(row);
        const instance = dialogs.at(-1);
        assert.equal(instance.testCommand, raw);
        assert.equal(instance.preview.result.allowed, true);
        instance.ngOnDestroy();
    }
    assert.equal(dialogs.length, 3);
});

test('同一日志反复打开按当前全局配置立即预览，日志上下文保留，规则编辑器普通打开为空', () => {
    const { logs, config, dialogs, modal } = fixture();
    const row = { tool: 'write_terminal', text: '  git status  ' };
    Object.assign(logs, { filterQ: 'query', page: 2 });
    for (const [rules, confirm, expected] of [
        [undefined, true, 'whitelist.testAllowed'],
        [[], true, 'whitelist.testConfirm'],
        [[], false, 'whitelist.testNoConfirm'],
    ] as const) {
        config.store.tabbyMcp.whitelist = rules === undefined ? undefined : [...rules];
        config.store.tabbyMcp.confirmNonWhitelisted = confirm;
        logs.testWhitelist(row);
        const instance = dialogs.at(-1);
        assert.equal(instance.testCommand, row.text);
        assert.equal(instance.previewStatusKey, expected);
        instance.ngOnDestroy();
        assert.equal(logs.filterQ, 'query');
        assert.equal(logs.page, 2);
    }
    const editor = new TabbyMcpWhitelistTabComponent(config, {}, {}, modal, { run: fn => fn() });
    editor.openTest();
    const empty = dialogs.at(-1);
    assert.equal(empty.testCommand, '');
    assert.equal(empty.preview, null);
    empty.ngOnDestroy();
    editor.ngOnDestroy();
});
