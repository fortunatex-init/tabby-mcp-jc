import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(new URL('../package.json', import.meta.url)));

/** rustc 对重叠路径使用最后一个匹配项，优先保留更具体的相对路径。 */
function sourceRoots(env) {
    const home = os.homedir();
    return [
        [home, '/user'],
        [
            path.resolve(root, 'native/claude-shim', env.CARGO_HOME || path.join(home, '.cargo')),
            '/cargo',
        ],
        [root, '/workspace'],
    ].sort(([a], [b]) => a.length - b.length);
}

/** 保留调用者指定的编译选项。编码形式可以完整传递含空格的 Windows 路径。 */
export function rustFlags(env, prefix, defaults) {
    const custom = env.RUSTFLAGS || env[prefix + '_RUSTFLAGS'];
    const flags = env.CARGO_ENCODED_RUSTFLAGS
        ? env.CARGO_ENCODED_RUSTFLAGS.split('\x1f')
        : custom
          ? custom.trim().split(/\s+/)
          : defaults;
    const remaps = sourceRoots(env).map(([from, to]) => '--remap-path-prefix=' + from + '=' + to);
    return [...flags, ...remaps].join('\x1f');
}

/** 检查源码、二进制字符串和 Windows 宽字符路径。报错只给出包内文件名。 */
export function checkPaths(file, bytes) {
    const roots = sourceRoots(process.env).map(([dir]) => normalize(dir) + '/');
    for (const text of [
        bytes.toString('utf8'),
        bytes.toString('utf16le'),
        bytes.toString('utf16le', 1),
    ]) {
        const value = normalize(text);
        if (
            roots.some(dir => value.includes(dir)) ||
            /(?:[a-z]:\/users|\/Users|\/home)\/[^/\s\0]+\//.test(value)
        ) {
            throw new Error('Local path in package file: ' + file);
        }
    }
}

/** 兼容 JSON 转义、混用的目录分隔符和 Windows 盘符大小写。 */
function normalize(value) {
    return value.replace(/\\+/g, '/').replace(/[A-Z]:\//g, drive => drive.toLowerCase());
}
