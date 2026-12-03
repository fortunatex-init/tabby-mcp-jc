import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Subject } from 'rxjs';

import { loadService, MockFileDownload, MockFileUpload } from '../helpers/load-service.mjs';

const { ToolsService } = loadService('src/services/tools.service.ts');
type Direction = 'upload_file' | 'download_file';

/** 只模拟宿主列表与 SFTP 边界，保留真实 ToolsService、传输适配器和本地文件 I/O。 */
function fixture(direction: Direction, options: { cancel?: boolean; unavailable?: boolean } = {}) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tabby-native-service-'));
    const source = path.join(dir, '上传来源.bin');
    const target = path.join(dir, '下载目标.bin');
    const content = Buffer.from(Array.from({ length: 140003 }, (_, index) => index % 256));
    const original = Buffer.from('原有下载目标');
    fs.writeFileSync(source, content);
    fs.writeFileSync(target, original);

    const rows: any[] = [];
    const audit: any[] = [];
    const operations: string[] = [];
    let inZone = false;
    let zoneEntries = 0;
    let remoteContent = Buffer.from('原有远端内容');
    const remoteOriginal = Buffer.from(remoteContent);

    const sftp = {
        async stat() {
            operations.push('stat');
            return { isDirectory: false, size: content.length, mode: 0o100644 };
        },
        async upload(_remotePath: string, transfer: any) {
            operations.push('upload');
            assert.equal(transfer, rows[0]);
            const chunks: Uint8Array[] = [];
            for (;;) {
                const chunk = await transfer.read();
                if (!chunk.length) break;
                chunks.push(chunk);
            }
            // 最后一个分块已经读完，远端提交尚未完成，列表此时不能提前标记成功。
            assert.equal(transfer.isComplete(), false);
            remoteContent = Buffer.concat(chunks);
            transfer.close();
        },
        async download(_remotePath: string, transfer: any) {
            operations.push('download');
            assert.equal(transfer, rows[0]);
            for (let offset = 0; offset < content.length; offset += 7001) {
                await transfer.write(content.subarray(offset, offset + 7001));
                assert.deepEqual(fs.readFileSync(target), original);
            }
            assert.equal(transfer.isComplete(), false);
            transfer.close();
        },
    };
    const tab = {
        title: 'Native transfer service test',
        profile: { type: 'ssh' },
        destroyed$: new Subject(),
        sshSession: {
            open: true,
            //noinspection JSUnusedGlobalSymbols
            async openSFTP() {
                operations.push('openSFTP');
                return sftp;
            },
        },
    };
    const platform = options.unavailable
        ? {}
        : {
              _registerFileTransfer(transfer: any) {
                  assert.equal(inZone, true, '原生列表注册必须进入 Angular zone');
                  rows.push(transfer);
                  assert.equal(transfer.isComplete(), false);
                  if (options.cancel) transfer.cancel();
              },
          };
    const tools = new ToolsService(
        { get: () => tab },
        { store: { tabbyMcp: { allowUploadFile: true, allowDownloadFile: true } } },
        { write: entry => audit.push(entry) },
        {
            run(action: () => unknown) {
                zoneEntries++;
                inZone = true;
                try {
                    return action();
                } finally {
                    inZone = false;
                }
            },
        },
        {},
        { paused: false, syncFromFlag() {}, record() {}, cancelWaits$: new Subject() },
        platform,
    );
    return {
        dir,
        source,
        target,
        original,
        content,
        remoteOriginal,
        rows,
        audit,
        operations,
        zoneEntries: () => zoneEntries,
        remoteContent: () => remoteContent,
        call: () =>
            tools.call(direction, {
                tab_id: 'tab-1',
                local_path: direction === 'upload_file' ? source : target,
                remote_path: '/tmp/native-transfer.bin',
            }),
    };
}

for (const direction of ['upload_file', 'download_file'] as const) {
    test(`${direction} 在 Angular zone 注册正确宿主类型，完成后更新原生进度`, async () => {
        const f = fixture(direction);
        try {
            const result = await f.call();
            assert.equal(f.rows.length, 1);
            assert.equal(f.zoneEntries(), 1);
            const row = f.rows[0];
            assert.equal(row instanceof MockFileDownload, direction === 'download_file');
            assert.equal(row instanceof MockFileUpload, direction === 'upload_file');
            assert.equal(
                row.getName(),
                path.basename(direction === 'upload_file' ? f.source : f.target),
            );
            assert.equal(row.getSize(), f.content.length);
            assert.equal(row.getCompletedBytes(), f.content.length);
            assert.equal(row.isComplete(), true);
            assert.equal(row.isCancelled(), false);
            assert.equal(result.bytes_transferred, f.content.length);
            assert.deepEqual(
                direction === 'upload_file' ? f.remoteContent() : fs.readFileSync(f.target),
                f.content,
            );
            assert.equal(f.audit.at(-1).result, 'ok');
        } finally {
            fs.rmSync(f.dir, { recursive: true, force: true });
        }
    });

    test(`${direction} 从原生列表取消会映射 transfer_cancelled 并保留原文件`, async () => {
        const f = fixture(direction, { cancel: true });
        try {
            await assert.rejects(f.call(), { code: 'transfer_cancelled' });
            assert.equal(f.rows.length, 1);
            assert.equal(f.rows[0].isCancelled(), true);
            assert.equal(f.rows[0].isComplete(), false);
            assert.equal(f.rows[0].getCompletedBytes(), 0);
            assert.equal(f.audit.at(-1).error, 'transfer_cancelled');
            assert.equal(f.audit.at(-1).result, 'error');
            assert.deepEqual(fs.readFileSync(f.target), f.original);
            assert.deepEqual(fs.readFileSync(f.source), f.content);
            assert.deepEqual(f.remoteContent(), f.remoteOriginal);
            assert.deepEqual(fs.readdirSync(f.dir).sort(), ['下载目标.bin', '上传来源.bin'].sort());
        } finally {
            fs.rmSync(f.dir, { recursive: true, force: true });
        }
    });

    test(`${direction} 缺少原生列表注册入口时拒绝，不执行 SFTP 数据传输`, async () => {
        const f = fixture(direction, { unavailable: true });
        try {
            await assert.rejects(f.call(), { code: 'transfer_unavailable' });
            assert.equal(f.rows.length, 0);
            assert.equal(f.zoneEntries(), 0);
            assert.equal(f.operations.includes('upload'), false);
            assert.equal(f.operations.includes('download'), false);
            assert.equal(f.audit.at(-1).error, 'transfer_unavailable');
            assert.deepEqual(fs.readFileSync(f.target), f.original);
            assert.deepEqual(fs.readFileSync(f.source), f.content);
            assert.deepEqual(fs.readdirSync(f.dir).sort(), ['下载目标.bin', '上传来源.bin'].sort());
        } finally {
            fs.rmSync(f.dir, { recursive: true, force: true });
        }
    });
}
