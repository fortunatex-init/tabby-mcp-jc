import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadService } from '../helpers/load-service.mjs';

test('审计尾读限量访问大日志，并正确拼接跨块中文、跳过损坏行、衔接前一天', t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tabby-tail-'));
    const older = path.join(dir, 'audit-2026-01-01.log');
    const newer = path.join(dir, 'audit-2026-01-02.log');
    t.after(() => {
        for (const file of [older, newer]) fs.rmSync(file, { force: true });
        fs.rmdirSync(dir);
    });
    let readBytes = 0;
    const { AuditService } = loadService('src/services/audit.service.ts', {
        '../core/paths': { getAuditDir: () => dir },
        fs: {
            ...fs,
            readSync(fd, buffer, offset, length, position) {
                const count = fs.readSync(fd, buffer, offset, length, position);
                readBytes += count;
                return count;
            },
        },
    });
    const audit = new AuditService({});
    const line = (value: string) => JSON.stringify({ text: value }) + '\n';
    fs.writeFileSync(older, line('旧'));
    fs.writeFileSync(newer, line('常规').repeat(160000) + line('最新'));
    assert.deepEqual(
        audit.tail(50).map(entry => entry.text),
        [...Array(49).fill('常规'), '最新'],
    );
    assert.ok(readBytes <= 32768);
    const large = '甲乙丙'.repeat(10000);
    fs.writeFileSync(newer, line(large) + 'invalid\n' + line('新').trimEnd());
    assert.deepEqual(
        audit.tail(3).map(entry => entry.text),
        ['旧', large, '新'],
    );
});
