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
        },
    },
);

/** 记录每次保存时的实际权限，用可控的决策模拟取消、关闭或确认弹窗。 */
function settings(initial?: boolean, save: () => Promise<void> = async () => {}) {
    const cfg: {
        allowWriteTerminal?: boolean;
        allowAutoEnter?: boolean;
        confirmNonWhitelisted?: boolean;
        waitForEnter?: boolean;
    } = { allowWriteTerminal: true, ...(initial === undefined ? {} : { allowAutoEnter: initial }) };
    const saves: boolean[] = [];
    const errors: string[] = [];
    const messages: string[] = [];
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
        {
            error: (message: string) => errors.push(message),
            success: (message: string) => messages.push(message),
        },
        {
            ask(...args: unknown[]) {
                prompts.push(args);
                return decision.promise;
            },
        },
        { detectChanges() {} },
    );
    const change = (enabled: boolean) => page.selectEnterMode(enabled);
    return { page, cfg, saves, errors, prompts, decision, change, messages };
}

test('自动回车默认关闭；旧配置及开关都不会在确认前授予权限', async () => {
    const { TabbyMcpConfigProvider } = loadService('src/services/config.ts');
    const defaults = new TabbyMcpConfigProvider().defaults.tabbyMcp;
    assert.equal(defaults.allowAutoEnter, false);
    assert.equal(defaults.confirmNonWhitelisted, true);

    assert.match(
        template,
        /id="cmcp-auto-enter"[^>]*\[attr.aria-pressed\]="allowAutoEnter"[^>]*\(click\)="selectEnterMode\(true\)"/,
    );
    const s = settings();
    const opening = s.change(true);
    await s.change(true);
    assert.equal(s.prompts.length, 1);
    assert.equal(s.prompts[0][3], 'warning');
    assert.equal(s.page.autoEnterPending, true);
    assert.equal(s.page.writeHelp, 'config.waitModeHelp');
    assert.equal(s.page.allowAutoEnter, false);
    assert.deepEqual(s.cfg, { allowWriteTerminal: true });
    assert.deepEqual(s.saves, []);
    s.decision.resolve(false);
    await opening;
    assert.equal(s.page.autoEnterPending, false);
    assert.deepEqual(s.cfg, { allowWriteTerminal: true });
    assert.deepEqual(s.saves, []);
});

test('共用确认弹窗将警告、危险与普通级别分别传给窗口和按钮', async () => {
    const { ConfirmService } = loadService('src/services/confirm.service.ts', {
        '../components/modal-style': loadService('src/components/modal-style.ts'),
    });
    for (const accent of ['warning', 'danger', 'primary']) {
        const instance = { accent: '' };
        const confirm = new ConfirmService(
            {
                open(_component: unknown, options: { windowClass: string; centered: boolean }) {
                    assert.equal(options.windowClass, 'mcp-modal mcp-modal-' + accent);
                    assert.equal(options.centered, true);
                    return { componentInstance: instance, result: Promise.resolve(true) };
                },
            },
            { run: (open: () => unknown) => open() },
        );
        assert.equal(await confirm.ask('title', 'body', 'ok', accent), true);
        assert.equal(instance.accent, accent);
    }
});

test('同意后仅保存一次，关闭立即收回权限，原有白名单设置保持原值', async () => {
    const s = settings(false);
    s.cfg.confirmNonWhitelisted = false;
    const opening = s.change(true);
    s.decision.resolve(true);
    await opening;
    assert.deepEqual(s.cfg, {
        allowWriteTerminal: true,
        allowAutoEnter: true,
        confirmNonWhitelisted: false,
    });
    assert.deepEqual(s.saves, [true]);
    const closing = s.change(false);
    assert.equal(s.page.allowAutoEnter, false);
    await closing;
    assert.deepEqual(s.saves, [true, false]);
    assert.equal(s.cfg.confirmNonWhitelisted, false);
    assert.equal(s.prompts.length, 1);
});

test('写入开启后显示两个互斥按钮，当前模式不可取消，重复点击不保存', async () => {
    assert.match(template, /\*ngIf="cfg.allowReadTerminal === true"[^]*?id="cmcp-max-lines"/);
    const group = template.split('*ngIf="writeEnabled"')[1].split('</div>')[0];
    assert.equal(group.match(/<button/g)?.length, 2);
    assert.match(
        group,
        /id="cmcp-wait"[^>]*\[attr.aria-pressed\]="!allowAutoEnter"[^>]*\(click\)="selectEnterMode\(false\)"/,
    );
    assert.match(group, /id="cmcp-auto-enter"/);
    assert.doesNotMatch(group, /checkbox|waitForEnter/);
    const s = settings(false);
    await s.change(false);
    assert.equal(s.page.writeHelp, 'config.waitModeHelp');
    s.decision.resolve(true);
    await s.change(true);
    await s.change(true);
    assert.equal(s.page.writeHelp, 'config.allowAutoEnterHelp');
    await s.change(false);
    assert.equal(s.page.writeHelp, 'config.waitModeHelp');
    assert.deepEqual(s.saves, [true, false]);
    assert.deepEqual(s.messages, ['config.autoModeSaved', 'config.waitModeSaved']);
});

test('关闭并重新开启写入后，不能使用旧弹窗授权', async () => {
    const s = settings(false);
    const opening = s.change(true);
    await s.page.changePermission('allowWriteTerminal', { target: { checked: false } });
    await s.page.changePermission('allowWriteTerminal', { target: { checked: true } });
    s.decision.resolve(true);
    await opening;
    assert.equal(s.cfg.allowAutoEnter, false);
    assert.deepEqual(s.messages, []);
});

test('关闭写入后拒绝旧确认和隐藏控件事件，再次开启保留原偏好', async () => {
    const s = settings(false);
    s.cfg.waitForEnter = true;
    const opening = s.change(true);
    await s.page.changePermission('allowWriteTerminal', { target: { checked: false } });
    s.decision.resolve(true);
    await opening;
    assert.equal(s.page.writeEnabled, false);
    assert.equal(s.cfg.allowAutoEnter, false);
    await s.change(true);
    assert.equal(s.prompts.length, 1);
    assert.equal(s.cfg.waitForEnter, true);
    const saved = settings(true);
    await saved.page.changePermission('allowWriteTerminal', { target: { checked: false } });
    assert.equal(saved.page.allowAutoEnter, false);
    assert.equal(saved.cfg.allowAutoEnter, true);
    await saved.page.changePermission('allowWriteTerminal', { target: { checked: true } });
    assert.equal(saved.page.allowAutoEnter, true);
});

test('模型权限页保留终端与文件传输分组，不重复展示客户端监听范围', () => {
    assert.ok(
        template.indexOf('config.terminalOperations') < template.indexOf('config.fileTransfer'),
    );
    assert.doesNotMatch(template, /cmcp-confirm|cmcp-audit|cmcp-bind|httpBindHost|networkDetails/);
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

test('新增权限逐项默认关闭，全部绑定开关且提供中英文说明，保存失败撤销开启', async () => {
    const { TabbyMcpConfigProvider } = loadService('src/services/config.ts');
    const { MODEL_PERMISSIONS } = loadService('src/core/model-permissions.ts');
    const defaults = new TabbyMcpConfigProvider().defaults.tabbyMcp;
    assert.equal(Object.keys(MODEL_PERMISSIONS).length, 8);
    for (const key of Object.keys(MODEL_PERMISSIONS)) {
        assert.equal(defaults[key], false, key);
        assert.ok(template.includes("'" + key + "'"), key);
        for (const lang of ['zh', 'en']) {
            assert.ok(MESSAGES['config.' + key][lang]);
            assert.ok(MESSAGES['config.' + key + 'Help'][lang]);
        }
        const s = settings(true);
        await s.page.changePermission(key, { target: { checked: true } });
        assert.equal(s.cfg[key], true);
        assert.equal(s.cfg.allowAutoEnter, true);
        s.page.config.save = async () => {
            throw new Error('test failure');
        };
        const input = { checked: true };
        await s.page.changePermission(key, { target: input });
        assert.equal(s.cfg[key], false);
        assert.equal(input.checked, false);
    }
});
