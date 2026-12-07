import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadService } from '../helpers/load-service.mjs';
import { MESSAGES } from '../../src/i18n/messages.ts';

let template = '';
const { TabbyMcpConfigTabComponent } = loadService(
    'src/components/settings/configTab.component.ts',
    {
        '@angular/core': {
            Component: (metadata: { template: string }) => (target: unknown) => {
                template = metadata.template;
                return target;
            },
            ViewChild: () => () => {},
        },
    },
);

/** 记录每次保存时的实际权限，用可控的决策模拟取消、关闭或确认弹窗。 */
function settings(initial?: boolean, save: () => Promise<void> = async () => {}) {
    const cfg: {
        allowAutoEnter?: boolean;
        confirmNonWhitelisted?: boolean;
        waitForEnter?: boolean;
    } = initial === undefined ? {} : { allowAutoEnter: initial };
    const saves: boolean[] = [];
    const errors: string[] = [];
    const prompts: unknown[][] = [];
    const decision = Promise.withResolvers<boolean>();
    const page = new TabbyMcpConfigTabComponent(
        {
            store: { tabbyMcp: cfg },
            save() {
                saves.push(cfg.allowAutoEnter === true);
                return save();
            },
        },
        { error: (message: string) => errors.push(message) },
        {},
        {
            ask(...args: unknown[]) {
                prompts.push(args);
                return decision.promise;
            },
        },
    );
    const input = { checked: initial === true };
    function change(enabled: boolean): Promise<void> {
        input.checked = enabled;
        return page.onAutoEnterChange({ target: input });
    }
    return { page, input, cfg, saves, errors, prompts, decision, change };
}

test('自动回车默认关闭；旧配置及开关都不会在确认前授予权限', async () => {
    const { TabbyMcpConfigProvider } = loadService('src/services/config.ts');
    const defaults = new TabbyMcpConfigProvider().defaults.tabbyMcp;
    assert.equal(defaults.allowAutoEnter, false);
    assert.equal(defaults.confirmNonWhitelisted, true);

    const input = template.match(/<input\b[^>]*\bid="cmcp-auto-enter"[^>]*>/)?.[0];
    assert.match(input ?? '', /\[checked\]="allowAutoEnter"/);
    assert.match(input ?? '', /\(change\)="onAutoEnterChange\(\$event\)"/);
    const s = settings();
    const opening = s.change(true);
    await s.change(true);
    assert.equal(s.prompts.length, 1);
    assert.equal(s.prompts[0][3], true);
    assert.equal(s.page.autoEnterPending, true);
    assert.equal(s.input.checked, false);
    assert.equal(s.page.allowAutoEnter, false);
    assert.deepEqual(s.cfg, {});
    assert.deepEqual(s.saves, []);
    s.decision.resolve(false);
    await opening;
    assert.equal(s.page.autoEnterPending, false);
    assert.deepEqual(s.cfg, {});
    assert.deepEqual(s.saves, []);
});

test('同意后仅保存一次，关闭立即收回权限，原有白名单设置保持原值', async () => {
    const s = settings(false);
    s.cfg.confirmNonWhitelisted = false;
    const opening = s.change(true);
    s.decision.resolve(true);
    await opening;
    assert.deepEqual(s.cfg, { allowAutoEnter: true, confirmNonWhitelisted: false });
    assert.deepEqual(s.saves, [true]);
    const closing = s.change(false);
    assert.equal(s.page.allowAutoEnter, false);
    await closing;
    assert.deepEqual(s.saves, [true, false]);
    assert.equal(s.cfg.confirmNonWhitelisted, false);
    assert.equal(s.prompts.length, 1);
});

test('等待回车开关位于自动回车下方，显示条件只取决于自动回车', async () => {
    const autoEnterLabel = template.indexOf('for="cmcp-auto-enter"');
    const waitLabel = template.indexOf('for="cmcp-wait"');
    assert.ok(autoEnterLabel >= 0 && waitLabel > autoEnterLabel);
    assert.match(
        template,
        /<div class="mcp-cfg-row" \*ngIf="!allowAutoEnter">\s*<div>\s*<label[^>]*for="cmcp-wait"/,
    );
    assert.doesNotMatch(template, /config\.waitNeedsRead/);

    const s = settings(false);
    s.cfg.waitForEnter = true;
    const opening = s.change(true);
    s.decision.resolve(true);
    await opening;
    assert.equal(s.page.allowAutoEnter, true);
    assert.equal(s.cfg.waitForEnter, true);
    await s.change(false);
    assert.equal(s.page.allowAutoEnter, false);
    assert.equal(s.cfg.waitForEnter, true);
});

test('全局模型权限先展示，客户端快捷入口只展开网络分组并聚焦监听范围', () => {
    const s = settings();
    const details = { open: false };
    let focused = false;
    s.page.networkDetails = { nativeElement: details };
    s.page.networkSelect = {
        nativeElement: {
            focus() {
                focused = details.open;
            },
        },
    };

    const network = template.match(/<details\b[^>]*>/)?.[0] ?? '';
    assert.match(network, /#networkDetails/);
    assert.doesNotMatch(network, /\bopen\b/);
    assert.ok(
        template.indexOf('config.terminalOperations') < template.indexOf('config.fileTransfer'),
    );
    assert.ok(template.indexOf('config.fileTransfer') < template.indexOf('<details'));
    assert.doesNotMatch(template, /cmcp-confirm|cmcp-audit/);
    s.page.showNetworkSettings();
    assert.equal(details.open, true);
    assert.equal(focused, true);
    assert.deepEqual(s.saves, []);
});

test('设置页在确认期间关闭后，先前的弹窗不能再开启权限', async () => {
    const s = settings(false);
    const opening = s.change(true);
    s.page.ngOnDestroy();
    s.decision.resolve(true);
    await opening;
    assert.equal(s.cfg.allowAutoEnter, false);
    assert.deepEqual(s.saves, []);
});

test('保存失败时反馈错误并保持权限关闭，不会因重复事件发起第二次保存', async () => {
    for (const initiallyEnabled of [false, true]) {
        const { promise: saving, reject: failSave } = Promise.withResolvers<void>();
        const s = settings(initiallyEnabled, () => saving);
        const changing = s.change(!initiallyEnabled);
        s.decision.resolve(true);
        await Promise.resolve();
        assert.deepEqual(s.saves, [!initiallyEnabled]);
        await s.change(!initiallyEnabled);
        failSave(new Error('disk full'));
        await changing;
        assert.equal(s.page.allowAutoEnter, false);
        assert.equal(s.page.autoEnterPending, false);
        assert.deepEqual(s.saves, [!initiallyEnabled]);
        assert.equal(s.errors.length, 1);
        assert.match(s.errors[0], /disk full/);
    }
});

test('中英文提示均区分同意填入与同意立即按回车', () => {
    for (const lang of ['zh', 'en'] as const) {
        const enter = lang === 'zh' ? /回车/ : /Enter/;
        assert.match(MESSAGES['config.allowAutoEnter'][lang], enter);
        assert.match(MESSAGES['config.allowAutoEnterHelp'][lang], /白名单|whitelist/i);
        const confirmation = MESSAGES['config.confirmAutoEnterBody'][lang];
        assert.match(confirmation, /所有 Tabby 终端|all Tabby terminals/);
        assert.match(confirmation, /立即提交|immediately submit/);
        assert.match(
            confirmation,
            /如果已开启“白名单外需确认”|If “Confirm outside the whitelist” is on/,
        );
        assert.match(MESSAGES['confirm.submitTitle'][lang], enter);
        assert.match(MESSAGES['confirm.submitPromise'][lang], /立即|immediately/);
        assert.match(MESSAGES['confirm.submitWrite'][lang], enter);
        assert.doesNotMatch(MESSAGES['confirm.write'][lang], enter);
    }
});
