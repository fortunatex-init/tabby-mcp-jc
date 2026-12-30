import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assertToolResult } from '../helpers/tool-result.mts';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Subject } from 'rxjs';
import { loadService } from '../helpers/load-service.mjs';

const { ToolsService } = loadService('src/services/tools.service.ts');

/** 模拟已认证 SSH 的 SFTP 边界；实际工具逻辑、本地文件和分块适配器均不替换。 */
function fixture(settings: Record<string, unknown> = {}) {
    const remote = new Map<string, Buffer>();
    const operations: string[] = [];
    let failAfterChunk = false;
    let onChunk = () => {};
    const sftp = {
        async stat(p: string) {
            const bytes = remote.get(p);
            if (!bytes) throw new Error('remote missing');
            return { size: bytes.length, isDirectory: false, mode: 0o100644 };
        },
        async upload(p: string, transfer: any) {
            operations.push('upload');
            const chunks: Uint8Array[] = [];
            for (;;) {
                const chunk = await transfer.read();
                if (!chunk.length) break;
                chunks.push(chunk);
                onChunk();
            }
            remote.set(p, Buffer.concat(chunks));
            transfer.close();
        },
        async open(p: string, flags: number) {
            if (flags === 1) {
                let offset = 0;
                return {
                    async read() {
                        const chunk = remote.get(p)!.subarray(offset, offset + 17003);
                        offset += chunk.length;
                        return chunk;
                    },
                    async close() {},
                };
            }
            assert.equal(flags, 0x0e);
            if (!remote.has(p)) remote.set(p, Buffer.alloc(0));
            return {
                async write(chunk: Uint8Array) {
                    remote.set(p, Buffer.concat([remote.get(p)!, chunk]));
                    onChunk();
                },
                async close() {},
            };
        },
        async download(p: string, transfer: any) {
            operations.push('download');
            const bytes = remote.get(p)!;
            for (let i = 0; i < bytes.length; i += 17003) {
                await transfer.write(bytes.subarray(i, i + 17003));
                onChunk();
                if (failAfterChunk) throw new Error('network disconnected');
            }
            transfer.close();
        },
    };
    const cfg = { store: { tabbyMcp: { ...settings } } };
    const ssh = {
        open: true,
        async openSFTP() {
            operations.push('openSFTP');
            return sftp;
        },
    };
    const tab = {
        title: 'test SSH',
        profile: { type: 'ssh' },
        sshSession: ssh,
        destroyed$: new Subject<void>(),
    };
    const control = {
        paused: false,
        syncFromFlag() {},
        record() {},
        cancelWaits$: new Subject<void>(),
    };
    const audit: any[] = [];
    const tools = new ToolsService(
        { get: () => tab },
        cfg,
        { write: e => audit.push(e) },
        { run: fn => fn() },
        {},
        control,
        { _registerFileTransfer() {} },
    );
    return {
        tools,
        cfg,
        tab,
        ssh,
        control,
        remote,
        operations,
        audit,
        setFail: () => {
            failAfterChunk = true;
        },
        setOnChunk: fn => {
            onChunk = fn;
        },
    };
}

test('断点上传保留中断的数据，重试只追加缺少的字节并拒绝不匹配的前缀', async t => {
    const f = fixture({ allowUploadFile: true });
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tabby-upload-resume-'));
    const source = path.join(root, 'source.bin');
    t.after(() => {
        fs.unlinkSync(source);
        fs.rmdirSync(root);
    });
    const content = Buffer.alloc(150000);
    for (let i = 0; i < content.length; i++) content[i] = i % 251;
    fs.writeFileSync(source, content);
    const target = '/tmp/upload.bin';
    const args = { tab_id: 'tab', local_path: source, remote_path: target, resume: true };

    f.setOnChunk(() => {
        throw new Error('network disconnected');
    });
    await assert.rejects(f.tools.call('upload_file', args), /network disconnected/);
    const partial = f.remote.get(target)!;
    assert.ok(partial.length > 0 && partial.length < content.length);
    assert.deepEqual(partial, content.subarray(0, partial.length));

    f.setOnChunk(() => {});
    const result = await f.tools.call('upload_file', args);
    assert.equal(result.bytes_transferred, content.length - partial.length);
    assert.deepEqual(f.remote.get(target), content);
    assert.equal((await f.tools.call('upload_file', args)).bytes_transferred, 0);

    const otherFile = Buffer.from([255]);
    f.remote.set(target, otherFile);
    await assert.rejects(f.tools.call('upload_file', args), /不是本地源文件的前缀/);
    assert.deepEqual(f.remote.get(target), otherFile);
});

test('新增权限默认关闭，旧配置缺少权限时也在任何传输 I/O 之前拒绝', async () => {
    const { TabbyMcpConfigProvider } = loadService('src/services/config.ts');
    const defaults = new TabbyMcpConfigProvider().defaults.tabbyMcp;
    assert.equal(defaults.allowUploadFile, false);
    assert.equal(defaults.allowDownloadFile, false);
    for (const settings of [{}, { allowUploadFile: false, allowDownloadFile: false }]) {
        const f = fixture(settings);
        for (const tool of ['upload_file', 'download_file']) {
            await assert.rejects(f.tools.call(tool, {}), {
                code: tool === 'upload_file' ? 'upload_disabled' : 'download_disabled',
            });
        }
        assert.deepEqual(f.operations, []);
    }
});

test('两个权限独立，上传和下载经由相同已认证会话并保留二进制与中文路径', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tabby-transfer-'));
    try {
        const local = path.join(dir, '源文件.bin');
        const output = path.join(dir, '下载.bin');
        const bytes = Buffer.from(Array.from({ length: 260000 }, (_, i) => i % 256));
        fs.writeFileSync(local, bytes);
        const f = fixture({ allowUploadFile: true, allowReadTerminal: false, waitForEnter: false });
        const args = { tab_id: 'test', local_path: local, remote_path: '/tmp/中文.bin' };
        const result = await f.tools.call('upload_file', args);
        assertToolResult('upload_file', result);
        assert.equal(result.bytes_transferred, bytes.length);
        assert.deepEqual(f.remote.get(args.remote_path), bytes);
        await assert.rejects(f.tools.call('download_file', { ...args, local_path: output }), {
            code: 'download_disabled',
        });
        f.cfg.store.tabbyMcp.allowUploadFile = false;
        f.cfg.store.tabbyMcp.allowDownloadFile = true;
        fs.writeFileSync(output, 'old destination');
        const downloaded = await f.tools.call('download_file', { ...args, local_path: output });
        assertToolResult('download_file', downloaded);
        assert.equal(downloaded.bytes_transferred, bytes.length);
        assert.deepEqual(fs.readFileSync(output), bytes);
        await assert.rejects(f.tools.call('upload_file', args), { code: 'upload_disabled' });
        assert.deepEqual(f.operations, ['openSFTP', 'upload', 'openSFTP', 'download']);
        assert.equal(
            f.audit.find(e => e.tool === 'download_file' && e.result === 'ok').bytes,
            bytes.length,
        );
        assert.deepEqual(fs.readdirSync(dir).sort(), ['下载.bin', '源文件.bin'].sort());
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('本地标签、未连接 SSH 和断开的调用方均不能发起 SFTP', async () => {
    const f = fixture({ allowUploadFile: true });
    const args = { tab_id: 'test', local_path: 'unused', remote_path: '/unused' };
    f.tab.profile.type = 'local';
    await assert.rejects(f.tools.call('upload_file', args), { code: 'not_ssh' });
    f.tab.profile.type = 'ssh';
    f.ssh.open = false;
    await assert.rejects(f.tools.call('upload_file', args), { code: 'session_closed' });
    f.ssh.open = true;
    const ac = new AbortController();
    ac.abort();
    await assert.rejects(f.tools.call('upload_file', args, { signal: ac.signal }), {
        code: 'client_cancelled',
    });
    assert.deepEqual(f.operations, []);
});

test('下载中断、关闭权限或暂停都保留原文件并清理临时文件', async () => {
    for (const scenario of ['network', 'permission', 'pause', 'abort', 'closed']) {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tabby-cancel-'));
        try {
            const target = path.join(dir, 'existing.bin');
            fs.writeFileSync(target, 'keep me');
            const f = fixture({ allowDownloadFile: true });
            f.remote.set('/file', Buffer.alloc(100000, 7));
            const ac = new AbortController();
            if (scenario === 'network') f.setFail();
            else
                f.setOnChunk(() => {
                    if (scenario === 'permission') f.cfg.store.tabbyMcp.allowDownloadFile = false;
                    if (scenario === 'pause') f.control.cancelWaits$.next();
                    if (scenario === 'abort') ac.abort();
                    if (scenario === 'closed') f.tab.destroyed$.next();
                });
            await assert.rejects(
                f.tools.call(
                    'download_file',
                    { tab_id: 'test', local_path: target, remote_path: '/file' },
                    { signal: ac.signal },
                ),
            );
            assert.equal(fs.readFileSync(target, 'utf8'), 'keep me');
            assert.deepEqual(fs.readdirSync(dir), ['existing.bin']);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    }
});

test('同一 SSH 目标路径的并发上传按顺序执行，不共享 Tabby 临时文件', async () => {
    const f = fixture({ allowUploadFile: true });
    let release: () => void;
    const firstGate = new Promise<void>(resolve => {
        release = resolve;
    });
    let active = 0;
    let maxActive = 0;
    const order: number[] = [];
    const first = f.tools.withUploadLock(f.ssh, '/same', async () => {
        active++;
        maxActive = Math.max(maxActive, active);
        order.push(1);
        await firstGate;
        active--;
        return 1;
    });
    const second = f.tools.withUploadLock(f.ssh, '/same', async () => {
        active++;
        maxActive = Math.max(maxActive, active);
        order.push(2);
        active--;
        return 2;
    });
    await new Promise(resolve => setImmediate(resolve));
    release!();
    assert.deepEqual(await Promise.all([first, second]), [1, 2]);
    assert.equal(maxActive, 1);
    assert.deepEqual(order, [1, 2]);
});

test('目录浏览与下载单独授权并复用 SSH 会话，只返回本层目录元数据', async () => {
    const f = fixture({ allowUploadFile: true, allowDownloadFile: true });
    const list = (remote_path: string) =>
        f.tools.call('list_files', { tab_id: 'ssh', remote_path });
    await assert.rejects(list('/'), { code: 'list_files_disabled' });
    f.cfg.store.tabbyMcp.allowDownloadFile = false;
    f.cfg.store.tabbyMcp.allowListFiles = true;
    for (const p of ['', ' ', 'a\0b']) await assert.rejects(list(p), { code: 'invalid_args' });
    assert.deepEqual(f.operations, []);
    const sftp = await f.ssh.openSFTP();
    Object.assign(sftp, {
        readdir: async (dir: string) => {
            assert.equal(dir, '/tmp/a b');
            return ['.', '..', 'a b.log', '子目录', 'link'].map((name, i) => ({
                name,
                size: i,
                modified: new Date(0),
                isDirectory: i === 3,
                isSymlink: i === 4,
                fullPath: 'private',
            }));
        },
    });
    const result = await list('/tmp/a b');
    assertToolResult('list_files', result);
    assert.deepEqual(result, {
        path: '/tmp/a b',
        entries: [
            { name: 'a b.log', size: 2, type: 'file', modified_at: '1970-01-01T00:00:00.000Z' },
            { name: '子目录', size: 3, type: 'directory', modified_at: '1970-01-01T00:00:00.000Z' },
            { name: 'link', size: 4, type: 'symlink', modified_at: '1970-01-01T00:00:00.000Z' },
        ],
    });
    assert.equal(f.audit.at(-1).remotePath, '/tmp/a b');
    assert.doesNotMatch(JSON.stringify(f.audit), /a b.log/);
});

test('目录返回前撤销权限、断线、暂停或取消时丢弃结果', async () => {
    for (const code of [
        'list_files_disabled',
        'session_closed',
        'paused',
        'client_cancelled',
        'list_failed',
    ]) {
        const f = fixture({ allowListFiles: true });
        const ac = new AbortController();
        const sftp = await f.ssh.openSFTP();
        Object.assign(sftp, {
            readdir: async () => {
                if (code === 'list_files_disabled') f.cfg.store.tabbyMcp.allowListFiles = false;
                if (code === 'session_closed') f.ssh.open = false;
                if (code === 'paused') f.control.cancelWaits$.next();
                if (code === 'client_cancelled') ac.abort();
                if (code === 'list_failed') throw new Error('missing');
                return [];
            },
        });
        await assert.rejects(
            f.tools.call('list_files', { tab_id: 'ssh', remote_path: '/' }, { signal: ac.signal }),
            { code },
        );
        assert.equal(f.audit.at(-1).error, code);
        assert.equal(f.control.cancelWaits$.observed, false);
        assert.equal(f.tab.destroyed$.observed, false);
    }
});
