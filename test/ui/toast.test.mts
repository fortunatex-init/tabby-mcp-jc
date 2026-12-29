import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadService } from '../helpers/load-service.mjs';

const { ToastService } = loadService('src/services/toast.service.ts');
const { mcpModalOptions } = loadService('src/components/modal-style.ts');
const zone = { run: (render: () => void) => render() };

test('重复复制只保留一个节点，从最后一次复制重新计时四秒', context => {
    context.mock.timers.enable({ apis: ['setTimeout'] });
    const host = new ToastService(zone);
    host.success('clients.tokenCopied');
    const row = host.toasts[0];
    assert.equal(row.title, undefined);
    assert.equal(row.message, '已复制 Token');
    context.mock.timers.tick(1500);
    host.success('已复制 Token');
    host.success('clients.tokenCopied');
    assert.equal(host.toasts.length, 1);
    assert.equal(host.toasts[0], row);
    context.mock.timers.tick(3999);
    assert.equal(host.toasts.length, 1);
    context.mock.timers.tick(1);
    assert.equal(host.toasts.length, 0);
});

test('保留不同操作的标题和类型，过期或淘汰的提示不影响新消息', context => {
    context.mock.timers.enable({ apis: ['setTimeout'] });
    const host = new ToastService(zone);
    host.notice('A');
    host.success('A', '标题');
    host.warning('A');
    host.error('A');
    assert.equal(host.toasts.length, 4);
    context.mock.timers.tick(1000);
    host.danger('A');
    assert.equal(host.toasts.length, 4);
    assert.equal(host.toasts[0].title, '标题');
    context.mock.timers.tick(3000);
    assert.equal(host.toasts.length, 1);
    assert.equal(host.toasts[0].kind, 'danger');
    context.mock.timers.tick(1000);
    assert.equal(host.toasts.length, 0);
});

test('普通、危险和警告操作弹窗均保持居中', () => {
    for (const kind of ['primary', 'warning', 'danger']) {
        assert.equal(mcpModalOptions(kind).centered, true);
    }
});
