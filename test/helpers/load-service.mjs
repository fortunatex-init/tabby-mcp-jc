import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import ts from 'typescript';
import { projectPath } from './paths.mjs';

/** 保留宿主按字节判完成及 cancel 调用 close 的语义，验证适配器的生命周期覆盖。 */
//noinspection JSUnusedGlobalSymbols
class MockFileTransfer {
    completedBytes = 0;
    completed = false;
    cancelled = false;
    status = '';
    started = Date.now();
    totalSize = 0;
    increaseProgress(bytes) {
        this.completedBytes += bytes;
    }
    getCompletedBytes() {
        return this.completedBytes;
    }
    getSpeed() {
        return this.completedBytes / Math.max((Date.now() - this.started) / 1000, 0.001);
    }
    getStatus() {
        return this.status;
    }
    setStatus(status) {
        this.status = status;
    }
    setCompleted() {
        this.completed = true;
    }
    setTotalSize(size) {
        this.totalSize = size;
    }
    getSize() {
        return this.totalSize;
    }
    close() {}
    isComplete() {
        return !this.cancelled && (this.completed || this.completedBytes >= this.getSize());
    }
    isCancelled() {
        return this.cancelled;
    }
    cancel() {
        this.cancelled = true;
        this.close();
    }
}

export class MockFileUpload extends MockFileTransfer {}
export class MockFileDownload extends MockFileTransfer {}

/**
 * 在 Node 测试中加载实际服务代码，仅替换 Tabby/Angular 宿主边界。
 * @param {string} relativePath 源文件相对于项目根目录的路径。
 * @param {Record<string, unknown>} mocks 按模块名提供替换项。
 */
export function loadService(relativePath, mocks = {}) {
    const entry = projectPath(relativePath);
    const cache = new Map();
    /** @param {string} filename 待编译源文件的绝对路径。 */
    function load(filename) {
        if (cache.has(filename)) return cache.get(filename).exports;
        const mod = { exports: {} };
        cache.set(filename, mod);
        const nativeRequire = createRequire(filename);
        const localRequire = specifier => {
            if (Object.hasOwn(mocks, specifier)) return mocks[specifier];
            if (specifier === '@angular/core')
                return {
                    Injectable: () => target => target,
                    Component: () => target => target,
                    Output: () => () => {},
                    EventEmitter: class {
                        //noinspection JSUnusedGlobalSymbols
                        emit() {}
                    },
                    ViewEncapsulation: { None: 2 },
                };
            if (specifier.startsWith('tabby-'))
                return {
                    ConfigProvider: class {},
                    BaseTerminalTabComponent: class {},
                    SplitTabComponent: class {},
                    FileUpload: MockFileUpload,
                    FileDownload: MockFileDownload,
                };
            if (specifier === '@ng-bootstrap/ng-bootstrap') return {};
            if (specifier.startsWith('.')) {
                const resolved = path.resolve(path.dirname(filename), specifier + '.ts');
                if (
                    resolved !== entry &&
                    /[\\/]src[\\/](services|components|clients)[\\/]/.test(resolved) &&
                    !resolved.endsWith(path.join('clients', 'client-config.ts'))
                )
                    return {};
                return load(resolved);
            }
            return nativeRequire(specifier);
        };
        const output = ts.transpileModule(fs.readFileSync(filename).toString('utf8'), {
            compilerOptions: {
                module: ts.ModuleKind.CommonJS,
                target: ts.ScriptTarget.ES2020,
                experimentalDecorators: true,
                esModuleInterop: true,
            },
            fileName: filename,
        }).outputText;
        new Function('require', 'module', 'exports', '__dirname', output)(
            localRequire,
            mod,
            mod.exports,
            path.dirname(filename),
        );
        return mod.exports;
    }
    return load(entry);
}
