import { test } from 'node:test';
import assert from 'node:assert/strict';

import { classifyInput, LineTracker } from '../../src/core/line-state.ts';

const prompt = { left: 'PS C:\\>', right: '' };
const echoed = { left: 'PS C:\\> first', right: '' };

test('尚未回显的输入不会被多次无关输出解锁', () => {
    const tracker = new LineTracker();
    tracker.recordInput(classifyInput('first'), 'ai', () => prompt);
    for (let i = 0; i < 5; i++) {
        tracker.recordOutput(prompt);
        assert.equal(tracker.judge(prompt), 'ai_unsubmitted');
    }
});

test('长输入尚未回显时，普通删除或 Esc 不能证明整行已清空', () => {
    for (const key of ['\x08', '\x7f', '\x1b[3~', '\x1b']) {
        const tracker = new LineTracker();
        tracker.recordInput(classifyInput('a long pending command'), 'ai', () => prompt);
        tracker.recordInput(classifyInput(key), 'user', () => prompt);
        tracker.recordOutput(prompt);
        assert.equal(tracker.judge(prompt), 'user_typing', JSON.stringify(key));
    }
});

test('已有回显后删除或清空输入可恢复可写状态，右侧剩余文本仍拒绝', () => {
    for (const key of ['\x08', '\x7f', '\x1b[3~', '\x1b', '\x15', '\x0b']) {
        const tracker = new LineTracker();
        tracker.recordInput(classifyInput('first'), 'ai', () => prompt);
        tracker.recordOutput(echoed);
        tracker.recordInput(classifyInput(key), 'user', () => echoed);
        tracker.recordOutput(prompt);
        assert.equal(tracker.judge(prompt), null, JSON.stringify(key));
    }
    const tracker = new LineTracker();
    tracker.recordInput(classifyInput('first'), 'ai', () => prompt);
    tracker.recordOutput(echoed);
    tracker.recordInput(classifyInput('\x15'), 'user', () => echoed);
    tracker.recordOutput({ left: prompt.left, right: 'first' });
    assert.equal(tracker.judge({ left: prompt.left, right: 'first' }), 'user_typing');
});

test('旧输入的回显证据不能解锁清空后尚未回显的新输入', () => {
    const tracker = new LineTracker();
    tracker.recordInput(classifyInput('first'), 'ai', () => prompt);
    tracker.recordOutput(echoed);
    tracker.recordInput(classifyInput('\x15'), 'user', () => echoed);
    tracker.recordOutput(prompt);

    // 用户清空后又开始输入，但 MCP 在这段间隙没有检查过输入行。
    tracker.recordInput(classifyInput('second'), 'user', () => prompt);
    tracker.recordOutput(prompt);
    assert.equal(tracker.judge(prompt), 'user_typing');
});

test('清空回显与新输入交叠时，旧回显证据也不能放行新输入', () => {
    const tracker = new LineTracker();
    tracker.recordInput(classifyInput('first'), 'ai', () => prompt);
    tracker.recordOutput(echoed);
    tracker.recordInput(classifyInput('\x15'), 'user', () => echoed);

    // 输入 second 时，Ctrl+U 的回显尚未解析，因此采样仍是旧内容。
    tracker.recordInput(classifyInput('second'), 'user', () => echoed);
    tracker.recordOutput(prompt);
    assert.equal(tracker.judge(prompt), 'user_typing');
});

test('按回车复位后不能沿用上一条命令的回显证据', () => {
    const tracker = new LineTracker();
    tracker.recordInput(classifyInput('first'), 'ai', () => prompt);
    tracker.recordOutput(echoed);
    tracker.recordInput(classifyInput('\r'), 'user', () => echoed);
    tracker.recordInput(classifyInput('second'), 'ai', () => prompt);
    tracker.recordOutput(prompt);
    assert.equal(tracker.judge(prompt), 'ai_unsubmitted');
});

test('明确清空输入可处理回显合并，混合插入的批次保守拒绝', () => {
    const tracker = new LineTracker();
    tracker.recordInput(classifyInput('first'), 'user', () => prompt);
    tracker.recordInput(classifyInput('\x15'), 'user', () => prompt);
    tracker.recordOutput(prompt);
    assert.equal(tracker.judge(prompt), null);

    const mixed = new LineTracker();
    mixed.recordInput(classifyInput('first\x15'), 'user', () => prompt);
    mixed.recordOutput(prompt);
    assert.equal(mixed.judge(prompt), 'user_typing');
});
