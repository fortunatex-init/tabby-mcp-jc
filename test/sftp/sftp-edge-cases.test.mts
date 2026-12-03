import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadService } from '../helpers/load-service.mjs';

const { uploadFile, downloadFile } = loadService('src/core/sftp-transfer.ts');

/** 每项测试使用独立临时目录；清理前核对目录仍属于本测试生成的位置。 */
function tempDirectory(t: TestContext): string {
    const parent = path.resolve(os.tmpdir());
    const dir = fs.mkdtempSync(path.join(parent, 'tabby-sftp-edge-'));
    t.after(() => {
        assert.equal(path.dirname(path.resolve(dir)), parent);
        assert.ok(path.basename(dir).startsWith('tabby-sftp-edge-'));
        fs.rmSync(dir, { recursive: true, force: true });
    });
    return dir;
}

/** 只替换 SFTP 网络边界，本地文件、句柄关闭、临时文件及原子替换均执行真实 IO。 */
function remoteFixture(data = Buffer.alloc(0)) {
    const calls: string[] = [];
    let uploaded: Buffer | undefined;
    const sftp = {
        async stat() {
            calls.push('stat');
            return { isDirectory: false, size: data.length, mode: 0o100644 };
        },
        async upload(_remotePath: string, transfer: any) {
            calls.push('upload');
            const chunks: Uint8Array[] = [];
            for (;;) {
                const chunk = await transfer.read();
                if (!chunk.length) break;
                chunks.push(chunk);
            }
            uploaded = Buffer.concat(chunks);
            transfer.close();
        },
        async download(_remotePath: string, transfer: any) {
            calls.push('download');
            if (data.length) await transfer.write(data);
            transfer.close();
        },
    };
    return { sftp, calls, uploaded: () => uploaded };
}

test('空文件上传仍创建远端空内容，并返回零字节', async t => {
    const dir = tempDirectory(t);
    const source = path.join(dir, 'empty.bin');
    fs.writeFileSync(source, '');
    const remote = remoteFixture();
    assert.equal(await uploadFile(remote.sftp, source, '/empty', () => {}), 0);
    assert.deepEqual(remote.uploaded(), Buffer.alloc(0));
    assert.deepEqual(remote.calls, ['upload']);
});

test('空文件下载正确替换已有非空目标，且不残留临时目录', async t => {
    const dir = tempDirectory(t);
    const target = path.join(dir, 'existing.bin');
    fs.writeFileSync(target, 'old contents');
    const remote = remoteFixture();
    assert.equal(await downloadFile(remote.sftp, '/empty', target, () => {}), 0);
    assert.equal(fs.statSync(target).size, 0);
    assert.deepEqual(fs.readdirSync(dir), ['existing.bin']);
});

test('下载替换目标时把原文件权限应用到新句柄', async t => {
    const dir = tempDirectory(t);
    const target = path.join(dir, 'private-script');
    const mode = 0o700;
    fs.writeFileSync(target, 'old', { mode });
    const applied: number[] = [];
    const api = {
        ...fs.promises,
        //noinspection JSUnusedGlobalSymbols
        async lstat(p: string) {
            const stat = await fs.promises.lstat(p);
            // Windows 也验证传给文件句柄的 POSIX 模式，实际模式位在 POSIX 上另行检查。
            if (os.platform() === 'win32' && p === target) stat.mode = 0o100000 | mode;
            return stat;
        },
        async open(p: string, flags: string) {
            const handle = await fs.promises.open(p, flags);
            const chmod = handle.chmod.bind(handle);
            handle.chmod = async bits => {
                applied.push(Number(bits));
                return chmod(bits);
            };
            return handle;
        },
    };
    const service = loadService('src/core/sftp-transfer.ts', { fs: { ...fs, promises: api } });
    await service.downloadFile(remoteFixture(Buffer.from('new')).sftp, '/source', target, () => {});
    assert.deepEqual(applied, [mode]);
    assert.equal(fs.readFileSync(target, 'utf8'), 'new');
    if (os.platform() !== 'win32') assert.equal(fs.statSync(target).mode & 0o777, mode);
});

test('缺失上传源或源为目录时不调用 SFTP 上传，并关闭已打开的本地句柄', async t => {
    const dir = tempDirectory(t);
    for (const source of [path.join(dir, 'missing.bin'), dir]) {
        const remote = remoteFixture();
        await assert.rejects(uploadFile(remote.sftp, source, '/unused', () => {}));
        assert.deepEqual(remote.calls, []);
    }
    // Windows 上仍持有目录句柄会妨碍重命名；成功重命名也验证错误路径已经释放句柄。
    const nested = path.join(dir, 'nested');
    fs.mkdirSync(nested);
    await assert.rejects(uploadFile(remoteFixture().sftp, nested, '/unused', () => {}));
    fs.renameSync(nested, path.join(dir, 'renamed'));
});

test('下载父目录不存在时不创建层级目录，也不读取远端内容', async t => {
    const dir = tempDirectory(t);
    const remote = remoteFixture(Buffer.from('data'));
    const target = path.join(dir, 'missing-parent', 'target.bin');
    await assert.rejects(
        downloadFile(remote.sftp, '/source', target, () => {}),
        {
            code: 'ENOENT',
        },
    );
    assert.deepEqual(remote.calls, ['stat']);
    assert.deepEqual(fs.readdirSync(dir), []);
});

test('远端源不存在或为目录时保留原文件，并且不创建本地临时目录', async t => {
    const dir = tempDirectory(t);
    const target = path.join(dir, 'existing.bin');
    fs.writeFileSync(target, 'keep');
    for (const directory of [false, true]) {
        const remote = remoteFixture();
        remote.sftp.stat = async () => {
            if (!directory) throw new Error('SFTP source missing');
            return { isDirectory: true, size: 0, mode: 0o040755 };
        };
        await assert.rejects(downloadFile(remote.sftp, '/source', target, () => {}));
        assert.equal(fs.readFileSync(target, 'utf8'), 'keep');
        assert.deepEqual(fs.readdirSync(dir), ['existing.bin']);
    }
});

test('远端流提前结束或多出字节时拒绝替换目标，并清理临时文件', async t => {
    const dir = tempDirectory(t);
    const target = path.join(dir, 'existing.bin');
    fs.writeFileSync(target, 'original');
    for (const advertisedSize of [2, 9]) {
        const remote = remoteFixture(Buffer.from('four'));
        remote.sftp.stat = async () => ({
            isDirectory: false,
            size: advertisedSize,
            mode: 0o100644,
        });
        await assert.rejects(
            downloadFile(remote.sftp, '/source', target, () => {}),
            /下载字节数与远端文件大小不一致/,
        );
        assert.equal(fs.readFileSync(target, 'utf8'), 'original');
        assert.deepEqual(fs.readdirSync(dir), ['existing.bin']);
    }
});

test('本地重命名失败时保留原有目录及内容，并清理下载临时文件', async t => {
    const dir = tempDirectory(t);
    const target = path.join(dir, 'existing-directory');
    fs.mkdirSync(target);
    fs.writeFileSync(path.join(target, 'sentinel'), 'keep');
    const remote = remoteFixture(Buffer.from('download bytes'));
    await assert.rejects(downloadFile(remote.sftp, '/source', target, () => {}));
    assert.equal(fs.readFileSync(path.join(target, 'sentinel'), 'utf8'), 'keep');
    assert.deepEqual(fs.readdirSync(dir), ['existing-directory']);
});

test('上传中途读取失败后释放本地句柄，下载方 cancel 后不继续写入目标', async t => {
    const dir = tempDirectory(t);
    const source = path.join(dir, 'source.bin');
    const target = path.join(dir, 'target.bin');
    fs.writeFileSync(source, Buffer.alloc(100000, 3));
    fs.writeFileSync(target, 'keep');
    const remote = remoteFixture(Buffer.from('payload'));
    remote.sftp.upload = async (_path, transfer) => {
        assert.ok((await transfer.read()).length > 0);
        throw new Error('SFTP disconnected');
    };
    await assert.rejects(
        uploadFile(remote.sftp, source, '/source', () => {}),
        /SFTP disconnected/,
    );
    fs.renameSync(source, path.join(dir, 'source-renamed.bin'));
    remote.sftp.download = async (_path, transfer) => {
        transfer.cancel();
        await transfer.write(Buffer.from('payload'));
    };
    await assert.rejects(
        downloadFile(remote.sftp, '/source', target, () => {}),
        /传输已取消/,
    );
    assert.equal(fs.readFileSync(target, 'utf8'), 'keep');
    assert.deepEqual(fs.readdirSync(dir).sort(), ['source-renamed.bin', 'target.bin']);
});

test('同一会话中等价远端路径的上传也必须串行，避免共用原生临时文件', async () => {
    const { ToolsService } = loadService('src/services/tools.service.ts');
    const service = new ToolsService({}, {}, {}, {}, {}, {});
    const ssh = {};
    let active = 0;
    let maximumConcurrent = 0;
    let release: () => void;
    const gate = new Promise<void>(resolve => {
        release = resolve;
    });
    const work = async () => {
        active++;
        maximumConcurrent = Math.max(maximumConcurrent, active);
        await gate;
        active--;
        return 1;
    };
    const uploads = ['/tmp/file', '/tmp/./file', '/tmp/parent/../file'].map(remotePath =>
        service.withUploadLock(ssh, remotePath, work),
    );
    try {
        await new Promise(resolve => setImmediate(resolve));
        assert.equal(maximumConcurrent, 1);
    } finally {
        release!();
    }
    assert.deepEqual(await Promise.all(uploads), [1, 1, 1]);
});
