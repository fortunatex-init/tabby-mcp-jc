import { execSync } from 'node:child_process';
import fs from 'node:fs';
import { checkPaths } from './package-privacy.mjs';

// 由 npm 自己解析 files、忽略规则和自动收录的文件。禁用内层钩子以免重入 prepack。
const [pack] = JSON.parse(
    execSync('npm pack --dry-run --ignore-scripts --json', { encoding: 'utf8' }),
);
for (const { path } of pack.files) {
    checkPaths(path, fs.readFileSync(path));
}

// 目录发布应由 npm 生成元数据，不能沿用本地归档的来源路径。
const manifest = JSON.parse(fs.readFileSync('package.json', 'utf8'));
if ('_from' in manifest || '_resolved' in manifest) {
    throw new Error('Remove _from and _resolved from package.json before packing.');
}
