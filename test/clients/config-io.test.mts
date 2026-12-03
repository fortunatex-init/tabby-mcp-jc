import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { writeAtomic } from '../../src/core/config-io.ts';
import { loadService } from '../helpers/load-service.mjs';

test('客户端配置以独占方式创建私有临时文件，写入失败时释放并清理', () => {
    const operations: string[] = [];
    const { writeAtomic: write } = loadService('src/core/config-io.ts', {
        fs: {
            statSync() {
                return undefined;
            },
            openSync(tmp: string, flags: string, mode: number) {
                assert.notEqual(tmp, 'config.toml');
                assert.equal(flags, 'wx');
                assert.equal(mode, 0o600);
                operations.push('open');
                return 9;
            },
            writeFileSync(fd: number) {
                assert.equal(fd, 9);
                throw new Error('write failed');
            },
            closeSync(fd: number) {
                assert.equal(fd, 9);
                operations.push('close');
            },
            unlinkSync() {
                operations.push('unlink');
            },
        },
    });
    assert.throws(() => write('config.toml', 'test'), /write failed/);
    assert.deepEqual(operations, ['open', 'close', 'unlink']);
});

test(
    'POSIX 新配置属于当前用户，替换已有配置后保留原访问权限',
    { skip: os.platform() === 'win32' },
    () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tabby-config-mode-'));
        const target = path.join(dir, 'config.toml');
        try {
            writeAtomic(target, 'new');
            assert.equal(fs.statSync(target).mode & 0o077, 0);
            for (const mode of [0o600, 0o640]) {
                fs.chmodSync(target, mode);
                writeAtomic(target, 'updated');
                assert.equal(fs.statSync(target).mode & 0o777, mode);
                assert.equal(fs.readFileSync(target, 'utf8'), 'updated');
            }
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    },
);
