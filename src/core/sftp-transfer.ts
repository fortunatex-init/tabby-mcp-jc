import * as fs from 'fs';
import * as path from 'path';
import { FileDownload, FileUpload } from 'tabby-core';

const CHUNK_SIZE = 64 * 1024;

/** 注册给 Tabby 原生传输列表的宿主实例，保留原生进度、速度和取消接口。 */
export type NativeTransfer = FileUpload | FileDownload;

/** SFTP 所需的数据接口；状态接口兼容不同 Tabby 版本的类型声明。 */
export type SftpTransfer = NativeTransfer;

/** 只复用已认证会话的 SFTP API，不建立连接，也不持有 SSH 凭据。 */
export interface SftpSession {
    stat(remotePath: string): Promise<{ isDirectory: boolean; size: number; mode: number }>;
    upload(remotePath: string, transfer: FileUpload): Promise<void>;
    download(remotePath: string, transfer: FileDownload): Promise<void>;
}

/** 原生取消应作为独立结果返回，不能被 SFTP 的通用失败处理覆盖。 */
class TransferCancelledError extends Error {
    readonly code = 'transfer_cancelled';

    constructor() {
        super('文件传输已取消');
    }
}

/** 保存提交状态与首个失败原因，区别用户取消和 SFTP 失败后的原生 cancel 调用。 */
class TransferState {
    private committed = false;
    private failed = false;
    private status = '';

    constructor(
        private owner: NativeTransfer,
        private check: () => void,
    ) {}

    /** 每个分块都重新检查权限和取消状态，暂停后不再继续读写本机文件。 */
    assertActive(): void {
        if (this.owner.isCancelled()) throw new TransferCancelledError();
        this.check();
    }

    /** 字节数达到总量不代表文件已经提交到最终位置。 */
    isComplete(): boolean {
        return this.committed && !this.owner.isCancelled();
    }

    /** 只有上传成功返回或下载成功替换目标后才由外层设置完成。 */
    commit(): void {
        this.committed = true;
    }

    getStatus(): string {
        return this.status || (this.owner.isCancelled() ? '文件传输已取消' : '');
    }

    /** 用户已取消时，SFTP catch 中的后续状态更新不能覆盖取消原因。 */
    setStatus(status: string): void {
        if (this.owner.isCancelled() && !this.failed) {
            this.status = '文件传输已取消';
        } else if (!this.failed) {
            this.status = status;
            this.failed = true;
        }
    }

    /** 失败会保留原因并进入原生取消状态；显式用户取消始终返回专用错误。 */
    fail(error: unknown): Error {
        if (error instanceof TransferCancelledError || (this.owner.isCancelled() && !this.failed)) {
            this.status = '文件传输已取消';
            this.owner.cancel();
            return new TransferCancelledError();
        }
        const failure = error instanceof Error ? error : new Error(String(error));
        this.setStatus(failure.message);
        this.owner.cancel();
        return failure;
    }
}

/** 适配宿主上传对象，按本地读取的有效字节更新原生进度与速度。 */
class NativeUpload extends FileUpload {
    private state: TransferState;

    constructor(
        private file: fs.promises.FileHandle,
        readonly filePath: string,
        private size: number,
        private mode: number,
        check: () => void,
    ) {
        super();
        this.state = new TransferState(this, check);
        (this as any).setTotalSize?.(size);
    }

    getName(): string {
        return path.basename(this.filePath);
    }
    getSize(): number {
        return this.size;
    }
    getMode(): number {
        return this.mode;
    }
    getStatus(): string {
        return this.state.getStatus();
    }
    setStatus(status: string): void {
        this.state.setStatus(status);
    }
    isComplete(): boolean {
        return this.state.isComplete();
    }
    assertActive(): void {
        this.state.assertActive();
    }
    commit(): void {
        this.state.commit();
    }
    fail(error: unknown): Error {
        return this.state.fail(error);
    }

    /** SFTP 完成或原生 cancel 都会通知 close；资源由外层 finally 统一释放。 */
    close(): void {}

    /** 读取一个有界分块，空数组表示 EOF。 */
    async read(): Promise<Uint8Array> {
        this.state.assertActive();
        const chunk = Buffer.allocUnsafe(CHUNK_SIZE);
        const { bytesRead } = await this.file.read(chunk, 0, chunk.length, null);
        this.state.assertActive();
        this.increaseProgress(bytesRead);
        return chunk.subarray(0, bytesRead);
    }
}

/** 下载列表展示最终路径，实际数据仍先写入临时文件，以保留原子替换语义。 */
class NativeDownload extends FileDownload {
    private state: TransferState;

    constructor(
        private file: fs.promises.FileHandle,
        readonly filePath: string,
        private size: number,
        private mode: number,
        check: () => void,
    ) {
        super();
        this.state = new TransferState(this, check);
        (this as any).setTotalSize?.(size);
    }

    getName(): string {
        return path.basename(this.filePath);
    }
    getSize(): number {
        return this.size;
    }
    getMode(): number {
        return this.mode;
    }
    getStatus(): string {
        return this.state.getStatus();
    }
    setStatus(status: string): void {
        this.state.setStatus(status);
    }
    isComplete(): boolean {
        return this.state.isComplete();
    }
    assertActive(): void {
        this.state.assertActive();
    }
    commit(): void {
        this.state.commit();
    }
    fail(error: unknown): Error {
        return this.state.fail(error);
    }

    /** 完成通知和取消通知均幂等，不在网络 IO 过程中提前关闭本地句柄。 */
    close(): void {}

    /** 写完整个分块，处理本地文件系统的部分写入。 */
    async write(chunk: Uint8Array): Promise<void> {
        let offset = 0;
        while (offset < chunk.length) {
            this.state.assertActive();
            const { bytesWritten } = await this.file.write(
                chunk,
                offset,
                chunk.length - offset,
                null,
            );
            if (!bytesWritten) throw new Error('本地文件写入未取得进展');
            offset += bytesWritten;
            this.increaseProgress(bytesWritten);
        }
        this.state.assertActive();
    }
}

/** 清理仍会执行，但清理失败不能掩盖先发生的取消或传输错误。 */
async function withCleanup<T>(run: () => Promise<T>, cleanup: () => Promise<void>): Promise<T> {
    let failed = false;
    try {
        return await run();
    } catch (error) {
        failed = true;
        throw error;
    } finally {
        try {
            await cleanup();
        } catch (error) {
            if (!failed) throw error;
        }
    }
}

/** 上传单个文件，远端的临时文件及覆盖流程由 Tabby SFTP 自身处理。 */
export async function uploadFile(
    sftp: SftpSession,
    localPath: string,
    remotePath: string,
    check: () => void,
    register?: (transfer: NativeTransfer) => void,
): Promise<number> {
    check();
    const file = await fs.promises.open(localPath, 'r');
    let transfer: NativeUpload | undefined;
    try {
        await withCleanup(
            async () => {
                const stat = await file.stat();
                if (!stat.isFile()) throw new Error('local_path 必须指向普通文件');
                check();
                transfer = new NativeUpload(file, localPath, stat.size, stat.mode, check);
                register?.(transfer);
                transfer.assertActive();
                await sftp.upload(remotePath, transfer);
                transfer.assertActive();
            },
            () => file.close(),
        );
        transfer!.commit();
        return transfer!.getCompletedBytes();
    } catch (error) {
        throw transfer ? transfer.fail(error) : error;
    }
}

/** 先下载到同目录临时文件，成功后才替换目标；失败或取消不破坏已有文件。 */
export async function downloadFile(
    sftp: SftpSession,
    remotePath: string,
    localPath: string,
    check: () => void,
    register?: (transfer: NativeTransfer) => void,
): Promise<number> {
    check();
    const stat = await sftp.stat(remotePath);
    if (stat.isDirectory) throw new Error('remote_path 必须指向文件，不能是目录');
    check();
    const tempDir = await fs.promises.mkdtemp(
        path.join(path.dirname(localPath), '.tabby-mcp-download-'),
    );
    const tempPath = path.join(tempDir, 'download');
    let transfer: NativeDownload | undefined;
    try {
        await withCleanup(
            async () => {
                const file = await fs.promises.open(tempPath, 'wx');
                await withCleanup(
                    async () => {
                        transfer = new NativeDownload(file, localPath, stat.size, stat.mode, check);
                        register?.(transfer);
                        transfer.assertActive();
                        await sftp.download(remotePath, transfer);
                        transfer.assertActive();
                        if (transfer.getCompletedBytes() !== stat.size)
                            throw new Error('下载字节数与远端文件大小不一致，原目标文件未替换');
                    },
                    () => file.close(),
                );
                transfer!.assertActive();
                await fs.promises.rename(tempPath, localPath);
            },
            async () => {
                await fs.promises.unlink(tempPath).catch(() => undefined);
                await fs.promises.rmdir(tempDir);
            },
        );
        transfer!.commit();
        return transfer!.getCompletedBytes();
    } catch (error) {
        throw transfer ? transfer.fail(error) : error;
    }
}
