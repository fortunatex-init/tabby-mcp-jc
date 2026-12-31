import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import manifest from '../package.json' with { type: 'json' };
import { PREFERRED_PROTOCOL_VERSION } from '../src/core/protocol.ts';
import { SERVER_INSTRUCTIONS } from '../src/core/server-info.ts';
import { TOOL_DEFINITIONS } from '../src/core/tool-definitions.ts';

/** 容器使用镜像声明的默认命令，避免手工指定入口掩盖 Dockerfile 配置错误。 */
function startShim(dir: string) {
    if (process.argv[2] === '--docker') {
        return spawn('docker', ['run', '--rm', '--network=none', '-i', 'tabby-mcp-inspect'], {
            stdio: ['pipe', 'pipe', 'inherit'],
            timeout: 30000,
        });
    }
    // Glama 根据 package.json 的 main 推断 tsx 命令。直接调用 CLI 可跨平台复现。
    const source = process.argv[2] === '--source';
    const args = source
        ? [fileURLToPath(import.meta.resolve('tsx/cli')), manifest.main]
        : ['shim.js'];
    if (!source) copyFileSync(new URL('../dist/shim.js', import.meta.url), join(dir, 'shim.js'));
    return spawn(process.execPath, args, {
        cwd: source ? new URL('../', import.meta.url) : dir,
        env: {
            PATH: process.env.PATH,
            TEMP: dir,
            TMP: dir,
            TMPDIR: dir,
            HOME: dir,
            USERPROFILE: dir,
            APPDATA: dir,
            XDG_CONFIG_HOME: dir,
            XDG_RUNTIME_DIR: dir,
        },
        stdio: ['pipe', 'pipe', 'inherit'],
        windowsHide: true,
        timeout: 15000,
    });
}

/** 对独立产物与镜像执行同一组发现检查，不加载用户配置或调用终端工具。 */
async function checkDiscovery(dir: string) {
    const child = startShim(dir);
    const closed = once(child, 'close');
    const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();

    /** 握手成功后才能继续发请求，stdout 上额外的日志也会破坏 stdio 协议。 */
    async function request(id: number, method: string, params = {}) {
        child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
        const line = await lines.next();
        assert.ok(!line.done, `Missing ${method} response`);
        const response = JSON.parse(line.value);
        assert.equal(response.jsonrpc, '2.0');
        assert.equal(response.id, id);
        assert.equal(response.error, undefined);
        return response.result;
    }

    try {
        const init = await request(1, 'initialize', {
            protocolVersion: PREFERRED_PROTOCOL_VERSION,
            capabilities: {},
            clientInfo: { name: 'check-shim', version: manifest.version },
        });
        assert.equal(init.protocolVersion, PREFERRED_PROTOCOL_VERSION);
        assert.equal(init.serverInfo.name, manifest.name);
        assert.equal(init.serverInfo.title, 'Tabby MCP by JC');
        assert.equal(init.serverInfo.version, manifest.version);
        assert.ok(init.capabilities.tools);
        assert.equal(init.instructions, SERVER_INSTRUCTIONS);
        child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
        const { tools } = await request(2, 'tools/list');
        assert.deepEqual(tools, TOOL_DEFINITIONS);
        console.log(`Verified ${manifest.name}@${manifest.version} and ${tools.length} MCP tools`);
    } finally {
        child.stdin.end();
        const [code, signal] = await closed;
        assert.equal(code, 0, `shim exited with ${signal ?? code}`);
    }
}

const dir = mkdtempSync(join(tmpdir(), 'tabby-mcp-discovery-'));
try {
    await checkDiscovery(dir);
} finally {
    rmSync(dir, { recursive: true, force: true });
}
