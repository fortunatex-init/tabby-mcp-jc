import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { loadService } from '../helpers/load-service.mjs';
import { projectPath } from '../helpers/paths.mjs';

/** 使用测试目录和真实发行程序，绝不访问用户配置和凭据。 */
function fixture(t: TestContext) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), '原生 Claude 接入-'));
    const config = path.join(dir, 'claude_desktop_config.json');
    const { ClaudeDesktopService, MCP_SERVER_KEY } = loadService(
        'src/clients/claude-desktop.service.ts',
        {
            './paths': { getStateDir: () => dir },
        },
    );
    const service = new ClaudeDesktopService();
    const source = path.join(dir, 'package', 'bridge');
    fs.mkdirSync(path.dirname(source));
    fs.copyFileSync(
        projectPath(
            'dist/native/' +
                process.platform +
                '-' +
                process.arch +
                '/' +
                path.basename(service.shimPath),
        ),
        source,
    );
    Object.defineProperties(service, {
        configPath: { value: config },
        bundledShimPath: { value: source },
    });
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    return { dir, service, source, config, key: MCP_SERVER_KEY };
}

test('旧版 Claude node 配置须确认一次，迁移备份后不再写入 Token 或 Node 路径', t => {
    const { dir, service, config, key } = fixture(t);
    const previous = path.join(dir, key, 'dist', 'shim.js');
    const original = JSON.stringify({
        mcpServers: { [key]: { command: 'node', args: [previous] } },
        preferences: { theme: 'dark' },
    });
    fs.writeFileSync(config, original);
    assert.equal(service.status().stale, true);
    assert.equal(service.status().recordedShimPath, previous);
    service.syncInstalledShim();
    assert.equal(service.install().ok, false);
    assert.equal(fs.existsSync(service.shimPath), false);
    assert.equal(fs.readFileSync(config, 'utf8'), original);
    assert.equal(service.install(true).ok, true);
    assert.equal(fs.readFileSync(config + '.bak-tabby-mcp-jc', 'utf8'), original);
    assert.deepEqual(JSON.parse(fs.readFileSync(config, 'utf8')), {
        mcpServers: { [key]: { command: service.shimPath, args: [] } },
        preferences: { theme: 'dark' },
    });
    assert.equal(service.status().stale, false);
    if (process.platform !== 'win32') fs.accessSync(service.shimPath, fs.constants.X_OK);
    fs.unlinkSync(service.shimPath);
    assert.equal(service.status().stale, true);
    service.syncInstalledShim();
    assert.equal(service.status().stale, false);
    assert.equal(service.uninstall().ok, true);
    assert.equal(service.status().entryExists, false);
});

test('其他路径的同名程序不能被删除，缺少本机程序时不覆盖配置', t => {
    const { service, config, source, key } = fixture(t);
    const foreign = { command: path.join('other', path.basename(service.shimPath)), args: [key] };
    const original = JSON.stringify({ mcpServers: { [key]: foreign } });
    fs.writeFileSync(config, original);
    service.syncInstalledShim();
    assert.equal(fs.existsSync(service.shimPath), false);
    assert.equal(service.status().conflict, true);
    assert.equal(service.uninstall().ok, false);
    fs.unlinkSync(source);
    assert.equal(service.install(true).ok, false);
    assert.equal(fs.readFileSync(config, 'utf8'), original);
    assert.equal(fs.existsSync(config + '.bak-tabby-mcp-jc'), false);
});

test('Claude 程序运行时可替换 npm 文件并同步新版本，配置和备份保持原样', async t => {
    const { service, source, config } = fixture(t);
    assert.equal(service.install().ok, true);
    const original = fs.readFileSync(config, 'utf8');
    const child = spawn(service.shimPath, [], {
        windowsHide: true,
        env: { ...process.env, PATH: '' },
    });
    const closed = once(child, 'close');
    try {
        await once(child, 'spawn');
        fs.unlinkSync(source);
        fs.writeFileSync(source, 'replacement');
        service.syncInstalledShim();
        assert.equal(fs.readFileSync(service.shimPath, 'utf8'), 'replacement');
        assert.equal(fs.readFileSync(config, 'utf8'), original);
        assert.equal(fs.existsSync(config + '.bak-tabby-mcp-jc'), false);
        assert.equal(child.exitCode, null);
    } finally {
        child.stdin.end();
        await closed;
    }
    service.syncInstalledShim();
    assert.deepEqual(fs.readdirSync(path.dirname(service.shimPath)), [
        path.basename(service.shimPath),
    ]);
});
