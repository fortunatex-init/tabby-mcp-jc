import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadService, MockFileDownload, MockFileUpload } from '../helpers/load-service.mjs';

/** 真实本地 IO 使用独立临时目录；SFTP 和宿主实例仅替换边界，保留宿主生命周期语义。 */
function directory(t: TestContext): string {
    const parent = path.resolve(os.tmpdir());
    const root = fs.mkdtempSync(path.join(parent, 'tabby-native-transfer-'));
    t.after(() => {
        assert.equal(path.dirname(path.resolve(root)), parent);
        assert.ok(path.basename(root).startsWith('tabby-native-transfer-'));
        fs.rmSync(root, { recursive: true, force: true });
    });
    return root;
}

function load(mocks = {}) {
    return loadService('src/core/sftp-transfer.ts', mocks);
}

/** 在完成真实文件关闭后注入 close 错误，验证错误优先级与原文件保护。 */
function closeFailureFs() {
    return {
        ...fs,
        promises: {
            ...fs.promises,
            async open(...args: Parameters<typeof fs.promises.open>) {
                const handle = await fs.promises.open(...args);
                return {
                    stat: handle.stat.bind(handle),
                    read: handle.read.bind(handle),
                    write: handle.write.bind(handle),
                    chmod: handle.chmod.bind(handle),
                    async close() {
                        await handle.close();
                        throw new Error('injected close cleanup failure');
                    },
                };
            },
        },
    };
}

test('上传注册宿主 FileUpload，原生字节进度和速度可读，SFTP 返回前不提前完成', async t => {
    const root = directory(t);
    const source = path.join(root, '上传进度.bin');
    const content = Buffer.alloc(150000, 17);
    fs.writeFileSync(source, content);
    const { uploadFile } = load();
    let now = 1000;
    t.mock.method(Date, 'now', () => now);
    const registered: any[] = [];
    const sftp = {
        async upload(_path: string, transfer: any) {
            assert.equal(transfer, registered[0]);
            let count = 0;
            for (;;) {
                now += 100;
                const chunk = await transfer.read();
                if (!chunk.length) break;
                count += chunk.length;
                assert.equal(transfer.getCompletedBytes(), count);
                assert.ok(Number.isFinite(transfer.getSpeed()) && transfer.getSpeed() > 0);
                assert.equal(transfer.isComplete(), false);
            }
            assert.equal(count, content.length);
            transfer.close();
            transfer.close();
            assert.equal(transfer.isComplete(), false);
        },
    };
    const bytes = await uploadFile(
        sftp,
        source,
        '/remote/progress.bin',
        () => {},
        transfer => {
            registered.push(transfer);
            assert.ok(transfer instanceof MockFileUpload);
            assert.equal(transfer.filePath, source);
            assert.equal(transfer.getName(), path.basename(source));
            assert.equal(transfer.getSize(), content.length);
            assert.equal(transfer.getMode(), fs.statSync(source).mode);
            assert.equal(transfer.getCompletedBytes(), 0);
            assert.equal(transfer.isComplete(), false);
        },
    );
    assert.equal(registered.length, 1);
    assert.equal(bytes, content.length);
    assert.equal(registered[0].isComplete(), true);
    assert.equal(registered[0].isCancelled(), false);
    fs.renameSync(source, path.join(root, 'handle-released.bin'));
});

test('下载展示逻辑目标路径，满字节及 SFTP close 后仍等待真实 rename 才完成', async t => {
    const root = directory(t);
    const target = path.join(root, '下载目标.bin');
    fs.writeFileSync(target, 'old target');
    const content = Buffer.from('完整下载内容');
    let registered: any;
    let renameEntered: () => void;
    const entered = new Promise<void>(resolve => {
        renameEntered = resolve;
    });
    let releaseRename: () => void;
    const gate = new Promise<void>(resolve => {
        releaseRename = resolve;
    });
    const { downloadFile } = load({
        fs: {
            ...fs,
            promises: {
                ...fs.promises,
                async rename(from: string, to: string) {
                    assert.equal(registered.isComplete(), false);
                    assert.equal(registered.getCompletedBytes(), content.length);
                    assert.equal(fs.readFileSync(target, 'utf8'), 'old target');
                    renameEntered();
                    await gate;
                    await fs.promises.rename(from, to);
                    assert.equal(registered.isComplete(), false);
                },
            },
        },
    });
    const pending = downloadFile(
        {
            async stat() {
                return { size: content.length, mode: 0o100640, isDirectory: false };
            },
            async download(_path: string, transfer: any) {
                await transfer.write(content.subarray(0, 3));
                assert.equal(transfer.getCompletedBytes(), 3);
                await transfer.write(content.subarray(3));
                transfer.close();
                transfer.close();
                assert.equal(transfer.isComplete(), false);
            },
        },
        '/remote/source.bin',
        target,
        () => {},
        transfer => {
            registered = transfer;
            assert.ok(transfer instanceof MockFileDownload);
            assert.equal(transfer.filePath, target);
            assert.equal(transfer.getName(), path.basename(target));
            assert.equal(transfer.getSize(), content.length);
            assert.equal(transfer.getMode(), 0o100640);
            assert.equal(transfer.isComplete(), false);
        },
    );
    await entered;
    assert.equal(registered.isComplete(), false);
    releaseRename();
    assert.equal(await pending, content.length);
    assert.equal(registered.isComplete(), true);
    assert.deepEqual(fs.readFileSync(target), content);
    assert.deepEqual(fs.readdirSync(root), [path.basename(target)]);
});

test('空文件不会在注册时提前完成，成功提交后才显示完成', async t => {
    const root = directory(t);
    const source = path.join(root, 'empty-source');
    const target = path.join(root, 'empty-target');
    fs.writeFileSync(source, '');
    fs.writeFileSync(target, 'old');
    const { uploadFile, downloadFile } = load();
    let upload: any;
    let download: any;
    await uploadFile(
        {
            async upload(_path: string, transfer: any) {
                assert.equal((await transfer.read()).length, 0);
                transfer.close();
                assert.equal(transfer.isComplete(), false);
            },
        },
        source,
        '/empty',
        () => {},
        transfer => {
            upload = transfer;
            assert.equal(transfer.getSize(), 0);
            assert.equal(transfer.isComplete(), false);
        },
    );
    assert.equal(upload.isComplete(), true);
    await downloadFile(
        {
            async stat() {
                return { size: 0, mode: 0o100644, isDirectory: false };
            },
            async download(_path: string, transfer: any) {
                transfer.close();
                assert.equal(transfer.isComplete(), false);
            },
        },
        '/empty',
        target,
        () => {},
        transfer => {
            download = transfer;
            assert.equal(transfer.getSize(), 0);
            assert.equal(transfer.isComplete(), false);
        },
    );
    assert.equal(download.isComplete(), true);
    assert.equal(fs.statSync(target).size, 0);
});

test('原生上传 cancel 中止后续读取，SFTP 通用 catch 不能覆盖专用取消结果', async t => {
    const root = directory(t);
    const source = path.join(root, 'source');
    fs.writeFileSync(source, Buffer.alloc(100000, 1));
    const { uploadFile } = load();
    let native: any;
    await assert.rejects(
        uploadFile(
            {
                async upload(_path: string, transfer: any) {
                    await transfer.read();
                    transfer.cancel();
                    try {
                        await transfer.read();
                    } catch {
                        transfer.setStatus('generic SFTP failure after cancel');
                        transfer.cancel();
                        throw new Error('generic SFTP failure after cancel');
                    }
                },
            },
            source,
            '/remote',
            () => {},
            transfer => {
                native = transfer;
            },
        ),
        { code: 'transfer_cancelled' },
    );
    assert.equal(native.isCancelled(), true);
    assert.equal(native.isComplete(), false);
    assert.match(native.getStatus(), /取消/);
    assert.doesNotMatch(native.getStatus(), /generic/);
    fs.renameSync(source, path.join(root, 'released'));
});

test('原生下载 cancel 保留原目标并清理临时文件', async t => {
    const root = directory(t);
    const target = path.join(root, 'target');
    fs.writeFileSync(target, 'keep');
    const { downloadFile } = load();
    let native: any;
    await assert.rejects(
        downloadFile(
            {
                async stat() {
                    return { size: 7, mode: 0o100644, isDirectory: false };
                },
                async download(_path: string, transfer: any) {
                    await transfer.write(Buffer.from('pay'));
                    transfer.cancel();
                    try {
                        await transfer.write(Buffer.from('load'));
                    } catch {
                        transfer.setStatus('generic download failure');
                        transfer.cancel();
                        throw new Error('generic download failure');
                    }
                },
            },
            '/remote',
            target,
            () => {},
            transfer => {
                native = transfer;
            },
        ),
        { code: 'transfer_cancelled' },
    );
    assert.equal(native.isCancelled(), true);
    assert.equal(native.isComplete(), false);
    assert.equal(native.getCompletedBytes(), 3);
    assert.match(native.getStatus(), /取消/);
    assert.equal(fs.readFileSync(target, 'utf8'), 'keep');
    assert.deepEqual(fs.readdirSync(root), ['target']);
});

test('传输失败时同一原生对象显示取消及首个错误原因，而不是伪成功', async t => {
    const root = directory(t);
    const source = path.join(root, 'source');
    const target = path.join(root, 'target');
    fs.writeFileSync(source, 'data');
    fs.writeFileSync(target, 'keep');
    const { uploadFile, downloadFile } = load();
    let upload: any;
    let download: any;
    const failure = new Error('network disconnected');
    await assert.rejects(
        uploadFile(
            {
                async upload() {
                    throw failure;
                },
            },
            source,
            '/remote',
            () => {},
            transfer => {
                upload = transfer;
            },
        ),
        error => error === failure,
    );
    await assert.rejects(
        downloadFile(
            {
                async stat() {
                    return { size: 4, mode: 0o100644, isDirectory: false };
                },
                async download(_path: string, transfer: any) {
                    transfer.setStatus(failure.message);
                    transfer.cancel();
                    throw failure;
                },
            },
            '/remote',
            target,
            () => {},
            transfer => {
                download = transfer;
            },
        ),
        error => error === failure,
    );
    for (const native of [upload, download]) {
        assert.equal(native.isCancelled(), true);
        assert.equal(native.isComplete(), false);
        assert.match(native.getStatus(), /network disconnected/);
    }
    assert.equal(fs.readFileSync(target, 'utf8'), 'keep');
});

test('下载 rename 失败后原生对象显示失败取消，不能因字节已满而显示完成', async t => {
    const root = directory(t);
    const target = path.join(root, 'directory');
    fs.mkdirSync(target);
    fs.writeFileSync(path.join(target, 'sentinel'), 'keep');
    const { downloadFile } = load();
    let native: any;
    await assert.rejects(
        downloadFile(
            {
                async stat() {
                    return { size: 4, mode: 0o100644, isDirectory: false };
                },
                async download(_path: string, transfer: any) {
                    await transfer.write(Buffer.from('data'));
                    transfer.close();
                },
            },
            '/remote',
            target,
            () => {},
            transfer => {
                native = transfer;
            },
        ),
    );
    assert.equal(native.getCompletedBytes(), 4);
    assert.equal(native.isCancelled(), true);
    assert.equal(native.isComplete(), false);
    assert.ok(native.getStatus().length > 0);
    assert.equal(fs.readFileSync(path.join(target, 'sentinel'), 'utf8'), 'keep');
    assert.deepEqual(fs.readdirSync(root), ['directory']);
});

test('finally 关闭文件失败不能掩盖先发生的原生取消', async t => {
    const root = directory(t);
    const source = path.join(root, 'source');
    fs.writeFileSync(source, 'data');
    const { uploadFile } = load({ fs: closeFailureFs() });
    let native: any;
    await assert.rejects(
        uploadFile(
            {
                async upload(_path: string, transfer: any) {
                    transfer.cancel();
                    await transfer.read();
                },
            },
            source,
            '/remote',
            () => {},
            transfer => {
                native = transfer;
            },
        ),
        { code: 'transfer_cancelled' },
    );
    assert.equal(native.isCancelled(), true);
    assert.match(native.getStatus(), /取消/);
    assert.doesNotMatch(native.getStatus(), /cleanup failure/);
    fs.renameSync(source, path.join(root, 'released'));
});

test('下载最后的文件关闭失败保留原目标，并使原生传输显示失败取消', async t => {
    const root = directory(t);
    const target = path.join(root, 'target');
    fs.writeFileSync(target, 'keep');
    const { downloadFile } = load({ fs: closeFailureFs() });
    let native: any;
    await assert.rejects(
        downloadFile(
            {
                async stat() {
                    return { size: 4, mode: 0o100644, isDirectory: false };
                },
                async download(_path: string, transfer: any) {
                    await transfer.write(Buffer.from('data'));
                    transfer.close();
                },
            },
            '/remote',
            target,
            () => {},
            transfer => {
                native = transfer;
            },
        ),
        /injected close cleanup failure/,
    );
    assert.equal(native.isCancelled(), true);
    assert.equal(native.isComplete(), false);
    assert.match(native.getStatus(), /injected close cleanup failure/);
    assert.equal(fs.readFileSync(target, 'utf8'), 'keep');
    assert.deepEqual(fs.readdirSync(root), ['target']);
});

test('原生列表注册失败也会取消已创建的传输并释放文件', async t => {
    const root = directory(t);
    const source = path.join(root, 'source');
    fs.writeFileSync(source, 'data');
    const { uploadFile } = load();
    let native: any;
    let calls = 0;
    await assert.rejects(
        uploadFile(
            {
                async upload() {
                    calls++;
                },
            },
            source,
            '/remote',
            () => {},
            transfer => {
                native = transfer;
                throw new Error('register failed');
            },
        ),
        /register failed/,
    );
    assert.equal(calls, 0);
    assert.equal(native.isCancelled(), true);
    assert.equal(native.isComplete(), false);
    assert.match(native.getStatus(), /register failed/);
    fs.renameSync(source, path.join(root, 'released'));
});
