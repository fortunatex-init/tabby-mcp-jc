import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Subject } from 'rxjs';
import { loadService } from '../helpers/load-service.mjs';
import type { WhitelistRuleModalComponent } from '../../src/components/whitelistRuleModal.component.js';

const { checkWhitelist, parseWhitelistRegex } = loadService('src/core/whitelist.ts');
const ruleModule = loadService('src/components/whitelistRuleModal.component.ts', {
    './modal-style': loadService('src/components/modal-style.ts'),
});
const { WhitelistTestModalComponent } = loadService(
    'src/components/whitelistTestModal.component.ts',
    {
        './whitelistRuleModal.component': ruleModule,
    },
);

/** 用内存配置连接真实测试弹窗及规则编辑弹窗，只替换宿主的显示和落盘操作。 */
function fixture(initial: string[] = []) {
    const saves: string[][] = [];
    const config = {
        store: { tabbyMcp: { whitelist: initial } },
        changed$: new Subject<void>(),
        save() {
            saves.push([...config.store.tabbyMcp.whitelist]);
            config.changed$.next();
        },
    };
    const editors: WhitelistRuleModalComponent[] = [];
    const dialogs = {
        open(component) {
            assert.equal(component, ruleModule.WhitelistRuleModalComponent);
            const decision = Promise.withResolvers<boolean>();
            const editor = new component({ close: decision.resolve, dismiss: decision.reject });
            editors.push(editor);
            return { componentInstance: editor, result: decision.promise };
        },
    };
    const modal = new WhitelistTestModalComponent({}, config, { run: fn => fn() }, dialogs);
    function preview(command: string) {
        modal.setCommand(command);
        modal.previewCommand();
        return modal.preview.result;
    }
    return { config, saves, editors, modal, preview };
}

test('未命中片段使用完整匹配文本生成精确正则，保留引号、正则字符及长参数', async t => {
    const f = fixture(['pwd']);
    t.mock.timers.enable({ apis: ['setTimeout'] });
    t.after(() => f.modal.ngOnDestroy());
    const input = { isConnected: true, focus: t.mock.fn() };
    const normal = 'inspect "a/b.+?[$^] | x\\\\y" ' + 'z'.repeat(250);
    const original = normal + ' 2>/dev/null';
    const { segments } = f.preview('pwd | ' + original + ' ; ' + original);
    assert.equal(segments[1].command, original);
    assert.equal(segments[1].matchText, normal);
    const adding = f.modal.addSegment(segments[1], input);
    await f.modal.addSegment(segments[2]);
    assert.equal(f.editors.length, 1);
    const rule = f.editors[0].value;
    assert.ok(parseWhitelistRegex(rule));
    assert.equal(checkWhitelist(original, [rule]).allowed, true);
    for (const other of [normal + ' extra', 'x' + normal, normal.replace('a/b.', 'a/bX')]) {
        assert.equal(checkWhitelist(other, [rule]).allowed, false);
    }
    assert.deepEqual(f.config.store.tabbyMcp.whitelist, ['pwd']);
    assert.deepEqual(f.saves, []);
    f.config.store.tabbyMcp.whitelist = ['pwd', 'external'];
    f.config.changed$.next();
    await f.editors[0].commit();
    await adding;
    t.mock.timers.tick(1);
    assert.equal(input.focus.mock.callCount(), 1);
    assert.deepEqual(f.saves, [['pwd', 'external', rule]]);
    assert.equal(f.modal.preview.result.allowed, true);
    assert.deepEqual(
        f.modal.preview.result.segments.map(s => s.matchedRule),
        ['pwd', rule, rule],
    );
});

test('取消快捷新增保留空名单；已命中、过期、空段及策略拦截均不提供添加', async t => {
    const f = fixture();
    t.after(() => f.modal.ngOnDestroy());
    const missed = f.preview('sample').segments[0];
    const adding = f.modal.addSegment(missed);
    f.editors[0].modal.dismiss();
    await adding;
    assert.equal(f.modal.preview.result.allowed, false);
    assert.deepEqual(f.config.store.tabbyMcp.whitelist, []);
    f.config.store.tabbyMcp.whitelist = ['pwd'];
    const mixed = f.preview('pwd | other');
    await f.modal.addSegment(mixed.segments[0]);
    await f.modal.addSegment(missed);
    for (const command of [' ', ' ; ; ', 'sample > file.txt']) {
        assert.deepEqual(f.preview(command).segments, []);
        await f.modal.addSegment(missed);
    }
    assert.deepEqual(
        f.editors.map(e => e.value),
        ['/^sample$/'],
    );
    assert.deepEqual(f.saves, []);
});

test('等待确认时其他窗口已加入同一规则，不重复保存也不改变现有顺序', async t => {
    const f = fixture();
    t.after(() => f.modal.ngOnDestroy());
    const adding = f.modal.addSegment(f.preview('sample').segments[0]);
    const external = ['other', '/^sample$/', 'last'];
    f.config.store.tabbyMcp.whitelist = [...external];
    f.config.changed$.next();
    await f.editors[0].commit();
    await adding;
    assert.deepEqual(f.config.store.tabbyMcp.whitelist, external);
    assert.deepEqual(f.saves, []);
    assert.equal(f.modal.preview.result.allowed, true);
});
