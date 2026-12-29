import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Subject } from 'rxjs';
import { loadService } from '../helpers/load-service.mjs';

const modalStyle = loadService('src/components/modal-style.ts');
const ruleModule = loadService('src/components/whitelistRuleModal.component.ts', {
    './modal-style': modalStyle,
});
const previewModule = loadService('src/components/whitelistTestModal.component.ts', {
    './modal-style': modalStyle,
    './whitelistRuleModal.component': ruleModule,
});
const { TabbyMcpWhitelistTabComponent } = loadService(
    'src/components/settings/whitelistTab.component.ts',
    {
        '../whitelistRuleModal.component': ruleModule,
        '../whitelistTestModal.component': previewModule,
    },
);
const { DEFAULT_WHITELIST } = loadService('src/core/whitelist.ts');

/** 使用真实编辑器和弹窗，只替换宿主的打开/关闭及配置广播边界。 */
function fixture(settings: { whitelist?: string[]; confirmNonWhitelisted?: boolean } = {}) {
    const changed$ = new Subject<void>();
    let saves = 0;
    const config = {
        store: { tabbyMcp: settings },
        changed$,
        async save() {
            saves++;
            changed$.next();
        },
    };
    const zone = { run: fn => fn() };
    const notices: string[] = [];
    let dialog, opened;
    const host = {
        open(type, options) {
            assert.equal(options.keyboard, true);
            const { promise, resolve, reject } = Promise.withResolvers();
            const active = {
                close: value => {
                    instance.ngOnDestroy?.();
                    resolve(value);
                },
                dismiss: () => {
                    instance.ngOnDestroy?.();
                    reject('escape');
                },
            };
            const instance = new type(active, config, zone, host);
            opened = options;
            dialog = instance;
            return { componentInstance: instance, result: promise };
        },
    };
    const confirm = { ask: async () => true };
    const component = new TabbyMcpWhitelistTabComponent(
        config,
        {
            warning: value => notices.push(value),
            error: value => notices.push(value),
            success: value => notices.push(value),
        },
        confirm,
        host,
        zone,
    );
    function external(rules: string[]) {
        config.store.tabbyMcp = { ...config.store.tabbyMcp, whitelist: rules };
        changed$.next();
    }
    return {
        config,
        component,
        confirm,
        host,
        external,
        notices,
        dialog: () => dialog,
        options: () => opened,
        saves: () => saves,
    };
}

test('分组使用归一后的规则顺序，正则默认折叠；折叠及浏览不保存', () => {
    const f = fixture();
    assert.deepEqual(f.component.rules, DEFAULT_WHITELIST);
    f.external([]);
    assert.deepEqual(f.component.groups, []);
    const raw = [
        'git status',
        'pwd',
        'docker ps',
        '/^git +show$/',
        'git log',
        '/usr/bin/env',
        'pwd',
    ];
    f.external(raw);
    assert.deepEqual(
        f.component.groups.map(g => [g.key, g.rules.map(r => r.index)]),
        [
            ['simple', [1, 5]],
            ['prefix:git', [0, 4]],
            ['prefix:docker', [2]],
            ['regex', [3]],
        ],
    );
    assert.equal(f.component.groups[1].rules[0].text, 'git status');
    assert.deepEqual([...f.component.collapsed], ['regex']);
    f.component.toggleGroup('regex');
    assert.equal(f.component.collapsed.has('regex'), false);
    f.component.toggleGroup('prefix:git');
    assert.equal(f.component.collapsed.has('prefix:git'), true);
    f.component.toggleGroup('prefix:git');
    f.component.ngOnDestroy();
    assert.deepEqual(f.config.store.tabbyMcp.whitelist, raw);
    assert.equal(f.saves(), 0);
});

test('白名单全局确认缺省开启，修改后命令测试沿用同一字段', async () => {
    const f = fixture({ whitelist: ['pwd'] });
    assert.equal(f.component.confirmNonWhitelisted, true);
    f.component.openTest();
    const preview = f.dialog();
    preview.setCommand('unlisted-command');
    preview.previewCommand();
    assert.equal(preview.previewStatusKey, 'whitelist.testConfirm');

    // 仅在进入 Angular 区域后读取开关，避免只检查组件字段而漏掉界面未更新。
    let disabled = true;
    f.component.zone = {
        run(fn) {
            fn();
            disabled = f.component.confirmationSaving;
        },
    };
    const input = { checked: false };
    await f.component.changeConfirmation({ target: input });
    assert.equal(disabled, false);
    assert.equal(f.config.store.tabbyMcp.confirmNonWhitelisted, false);
    assert.deepEqual(f.config.store.tabbyMcp.whitelist, ['pwd']);
    assert.equal(preview.previewStatusKey, 'whitelist.testNoConfirm');
    assert.equal(f.saves(), 1);

    f.config.save = async () => {
        throw Error('disk full');
    };
    input.checked = true;
    disabled = true;
    await f.component.changeConfirmation({ target: input });
    assert.equal(disabled, false);
    assert.equal(input.checked, false);
    assert.equal(f.component.confirmNonWhitelisted, false);
    assert.equal(f.component.confirmationSaving, false);
    assert.match(f.notices[0], /disk full/);
    preview.modal.dismiss();
    f.component.ngOnDestroy();
});

test('增删改单条规则保留原顺序，跨窗口新增不被覆盖，相同规则确认不重复写入', async () => {
    const f = fixture({ whitelist: ['git log', 'pwd', 'docker ps'] });
    const edit = f.component.editRule(1, 'pwd');
    f.external(['ls', 'git log', 'pwd', 'docker ps']);
    f.dialog().setValue('whoami');
    await f.dialog().commit();
    await edit;
    assert.deepEqual(f.component.rules, ['ls', 'git log', 'whoami', 'docker ps']);
    const del = f.component.editRule(1, 'git log');
    await f.dialog().commit(true);
    await del;
    const add = ruleModule.editWhitelistRule(f.host, f.config, { initial: 'new rule' });
    f.external([...f.component.rules, 'new rule']);
    await f.dialog().commit();
    assert.equal(await add, true);
    assert.equal(f.saves(), 2);
    assert.deepEqual(f.component.rules, ['ls', 'whoami', 'docker ps', 'new rule']);
    const another = f.component.editRule();
    f.dialog().setValue('head');
    await f.dialog().commit();
    await another;
    assert.equal(f.component.rules.at(-1), 'head');
    const cancel = f.component.editRule(0, 'ls');
    f.dialog().setValue('not saved');
    f.dialog().modal.dismiss();
    await cancel;
    assert.equal(f.component.rules[0], 'ls');
    f.component.ngOnDestroy();
});

test('打开期间原项被替换时，单条操作不覆盖新配置', async () => {
    const f = fixture({ whitelist: ['pwd', 'ls'] });
    const dialog = f.component.editRule(0, 'pwd');
    f.dialog().setValue('date');
    const after = ['whoami', 'ls'];
    f.external(after);
    await f.dialog().commit();
    assert.ok(f.dialog().error);
    await f.dialog().commit(true);
    assert.deepEqual(f.component.rules, after);
    assert.equal(f.saves(), 0);
    f.dialog().modal.dismiss();
    await dialog;
    f.component.ngOnDestroy();
});

test('批量编辑可留空或调整顺序，取消及未修改正文保留原样；外部改动须重新打开', async () => {
    const raw = ['  custom rule ', 'pwd', 'pwd'];
    const f = fixture({ whitelist: raw });
    let pending = f.component.editBulk();
    assert.equal(f.dialog().value, 'custom rule\npwd');
    await f.dialog().commit();
    await pending;
    assert.equal(f.saves(), 0);
    assert.deepEqual(f.config.store.tabbyMcp.whitelist, raw);
    pending = f.component.editBulk();
    f.dialog().setValue('pwd\nls');
    await f.dialog().commit();
    await pending;
    assert.deepEqual(f.component.rules, ['pwd', 'ls']);
    pending = f.component.editBulk();
    f.dialog().setValue('git log');
    f.external(['one', 'two']);
    await f.dialog().commit();
    assert.ok(f.dialog().error);
    assert.deepEqual(f.component.rules, ['one', 'two']);
    f.dialog().modal.dismiss();
    await pending;
    pending = f.component.editBulk();
    f.dialog().setValue(' \n');
    await f.dialog().commit();
    await pending;
    assert.deepEqual(f.component.rules, []);
    assert.equal(f.saves(), 2);
    f.component.ngOnDestroy();
});

test('旧的空格变体只显示一次；单条新增和批量保存按相同规则去重', async () => {
    const raw = [' git    status  ', 'git status', 'ls'];
    const f = fixture({ whitelist: raw });
    assert.deepEqual(f.component.rules, ['git status', 'ls']);
    let pending = f.component.editRule();
    f.dialog().setValue('  git\t status  ');
    await f.dialog().commit();
    await pending;
    assert.equal(f.saves(), 0);
    assert.deepEqual(f.config.store.tabbyMcp.whitelist, raw);
    pending = f.component.editBulk();
    f.dialog().setValue(" git  status \ngit status\n ls   -l \necho 'a  b'\n/^pwd  $/");
    await f.dialog().commit();
    await pending;
    const saved = ['git status', 'ls -l', "echo 'a  b'", '/^pwd  $/'];
    assert.deepEqual(f.config.store.tabbyMcp.whitelist, saved);
    pending = f.component.editRule(0, 'git status');
    await f.dialog().commit(true);
    await pending;
    assert.deepEqual(f.component.rules, saved.slice(1));
    assert.equal(f.saves(), 2);
    f.component.ngOnDestroy();
});

test('恢复默认从最新名单发起确认，确认期间的外部改动不被替换', async () => {
    const f = fixture({ whitelist: ['old'] });
    f.confirm.ask = async () => {
        f.external(['remote']);
        return true;
    };
    await f.component.reset();
    assert.deepEqual(f.component.rules, ['remote']);
    assert.equal(f.saves(), 0);
    f.confirm.ask = async () => true;
    await f.component.reset();
    assert.deepEqual(f.component.rules, DEFAULT_WHITELIST);
    assert.equal(f.saves(), 1);
    f.component.ngOnDestroy();
});

test('失败保存会回滚草稿并可重试，期间的其他窗口更新保留', async () => {
    const f = fixture({ whitelist: ['pwd'] });
    const pending = f.component.editRule();
    f.dialog().setValue('date');
    const save = f.config.save;
    f.config.save = async () => {
        throw Error('disk full');
    };
    await f.dialog().commit();
    assert.match(f.dialog().error, /disk full/);
    assert.deepEqual(f.config.store.tabbyMcp.whitelist, ['pwd']);
    f.config.save = async () => {
        f.external(['new']);
        throw Error('another failure');
    };
    await f.dialog().commit();
    assert.deepEqual(f.component.rules, ['new']);
    f.config.save = save;
    await f.dialog().commit();
    await pending;
    assert.deepEqual(f.component.rules, ['new', 'date']);
    f.component.ngOnDestroy();
});

test('命令测试独立打开、不写配置；沿用实际规则和清理，广播与再次输入更新结果', () => {
    const f = fixture({ whitelist: ['git status', '/^head(?: |$)/'] });
    f.component.openTest();
    const p = f.dialog();
    assert.equal(f.options().ariaLabelledBy, 'mcp-whitelist-test-title');
    assert.equal(p.preview, null);
    p.setCommand('git\u0000 sta\ntus | unknown | head -1');
    p.previewCommand();
    assert.equal(p.preview.modified, true);
    assert.deepEqual(
        p.preview.result.segments.map(s => s.matchedRule),
        ['git status', undefined, '/^head(?: |$)/'],
    );
    assert.equal(p.previewStatusKey, 'whitelist.testConfirm');
    f.config.store.tabbyMcp.confirmNonWhitelisted = false;
    f.config.changed$.next();
    assert.equal(p.previewStatusKey, 'whitelist.testNoConfirm');
    p.setCommand('git status > example.txt');
    assert.equal(p.preview, null);
    p.previewCommand();
    assert.equal(p.preview.result.policyReason, 'redirect');
    assert.deepEqual(p.preview.result.segments, []);
    p.setCommand('\r\n\u0000');
    p.previewCommand();
    assert.equal(p.previewStatusKey, 'whitelist.testEmpty');
    p.modal.dismiss();
    f.component.openTest();
    assert.equal(f.dialog().testCommand, '');
    assert.equal(f.dialog().preview, null);
    f.dialog().modal.close();
    f.component.ngOnDestroy();
    assert.equal(f.saves(), 0);
});
