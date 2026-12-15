import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const crate = path.join(root, 'native', 'claude-shim');
const targets = {
    'win32-x64': 'x86_64-pc-windows-msvc',
    'win32-arm64': 'aarch64-pc-windows-msvc',
    'linux-x64': 'x86_64-unknown-linux-musl',
    'linux-arm64': 'aarch64-unknown-linux-musl',
    'darwin-x64': 'x86_64-apple-darwin',
    'darwin-arm64': 'aarch64-apple-darwin',
};

/** 用 Rust 自带的 LLD 交叉链接静态 musl 和可选的本地 SDK，不修改全局编译器设置。 */
function buildEnvironment(platform, target) {
    const env = { ...process.env };
    const prefix = 'CARGO_TARGET_' + target.toUpperCase().replaceAll('-', '_');
    const flags = [];
    if (platform.startsWith('win32-')) flags.push('-Ctarget-feature=+crt-static');
    if (platform.startsWith('linux-')) flags.push('-Clinker=rust-lld');

    // macOS 使用原生工具链，其它宿主通过 cargo-zigbuild 链接 Darwin 系统库。
    if (platform.startsWith('darwin-') && process.platform !== 'darwin') {
        const build = path.join(root, 'build');
        const zig = path.join(build, 'zig-sdk', 'ziglang');
        const tools = path.join(build, 'zig-tools', 'bin');
        if (fs.existsSync(zig) && fs.existsSync(tools)) {
            env.PATH = [tools, zig, process.env.PATH].join(path.delimiter);
            env.CARGO_ZIGBUILD_CACHE_DIR = build;
            env.ZIG_GLOBAL_CACHE_DIR = path.join(build, 'zig-cache');
            // rustc 从 SDK 根读取版本，链接器在 usr/lib 下查找系统库。
            const darwin = path.join(zig, 'lib', 'libc', 'darwin');
            const sdk = path.join(crate, 'target', 'zig-darwin');
            const lib = path.join(sdk, 'usr', 'lib');
            fs.mkdirSync(lib, { recursive: true });
            for (const [file, dest] of [
                ['SDKSettings.json', sdk],
                ['libSystem.tbd', lib],
            ]) {
                fs.copyFileSync(path.join(darwin, file), path.join(dest, file));
            }
            env.SDKROOT = sdk;
        }
    }
    // Windows 优先支持标准 MSVC 工具链，也允许使用与本机 SDK 配套的离线 ARM64 CRT 库。
    const crt = path.join(root, 'build', 'msvc-arm64');
    if (process.platform === 'win32' && platform === 'win32-arm64' && fs.existsSync(crt)) {
        const kits = path.join(process.env['ProgramFiles(x86)'], 'Windows Kits', '10', 'Lib');
        const version = fs
            .readdirSync(kits)
            .sort()
            .reverse()
            .find(v => fs.existsSync(path.join(kits, v, 'um', 'arm64', 'kernel32.lib')));
        if (!version) throw new Error('Missing Windows SDK for ARM64');
        flags.push('-Clinker=rust-lld', '-Clink-arg=/DEBUG:NONE', '-Lnative=' + crt);
        for (const group of ['um', 'ucrt'])
            flags.push('-Lnative=' + path.join(kits, version, group, 'arm64'));
    }
    if (
        flags.length &&
        !env[prefix + '_RUSTFLAGS'] &&
        !env.RUSTFLAGS &&
        !env.CARGO_ENCODED_RUSTFLAGS
    ) {
        env.CARGO_ENCODED_RUSTFLAGS = flags.join('\x1f');
    }
    return env;
}

/** 本地构建只编译当前架构，npm 发布前重建六个目标，任何一个失败都中止发布。 */
function build(platform) {
    const target = targets[platform];
    if (!target) throw new Error('Unsupported Claude shim platform: ' + platform);
    const binary = 'tabby-mcp-shim' + (platform.startsWith('win32-') ? '.exe' : '');
    const output = path.join(root, 'dist', 'native', platform);
    const command =
        platform.startsWith('darwin-') && process.platform !== 'darwin' ? 'zigbuild' : 'build';
    const args = [command, '--locked', '--release', '--target', target, '--target-dir', 'target'];
    execFileSync('cargo', args, {
        cwd: crate,
        stdio: 'inherit',
        env: buildEnvironment(platform, target),
    });
    fs.mkdirSync(output, { recursive: true });
    fs.copyFileSync(
        path.join(crate, 'target', target, 'release', binary),
        path.join(output, binary),
    );
    console.log('Built ' + platform + '/' + binary);
}

const requested = process.argv[2] || process.platform + '-' + process.arch;
for (const platform of requested === '--all' ? Object.keys(targets) : [requested]) build(platform);
