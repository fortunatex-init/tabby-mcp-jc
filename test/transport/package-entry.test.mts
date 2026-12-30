import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import manifest from '../../package.json' with { type: 'json' };

/** 模拟 Tabby 从插件目录加载包。此处没有 stdio 或开发依赖可供意外加载。 */
test('Tabby 从原入口获得插件的原始导出，安装包包含两种入口所需文件', t => {
    const dir = mkdtempSync(join(tmpdir(), 'tabby-package-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    assert.equal(manifest.main, 'dist/index.js');
    for (const file of [manifest.main, 'dist/plugin.js', 'dist/shim.js']) {
        assert.ok(manifest.files.includes(file), file);
    }
    mkdirSync(join(dir, 'dist'));
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ main: manifest.main }));
    copyFileSync(new URL('../../dist/index.js', import.meta.url), join(dir, manifest.main));
    writeFileSync(
        join(dir, 'dist/plugin.js'),
        'module.exports = { default: class TabbyModule {} };',
    );
    const load = createRequire(import.meta.url);
    assert.equal(load(dir), load(join(dir, 'dist/plugin.js')));
});
