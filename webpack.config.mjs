/// <reference types="node" />
import * as path from 'path';
import * as url from 'url';

const __dirname = url.fileURLToPath(new URL('.', import.meta.url));

const tsRule = {
    test: /\.ts$/,
    use: {
        loader: 'ts-loader',
        options: { configFile: path.resolve(__dirname, 'tsconfig.json') },
    },
};

const plugin = {
    name: 'plugin',
    target: 'node',
    context: __dirname,
    entry: './src/index.ts',
    devtool: false,
    mode: 'production',
    optimization: { minimize: true },
    resolve: { extensions: ['.ts', '.js'] },
    module: {
        rules: [
            tsRule,
            // SVG 以文本嵌入插件包，避免图形内容在 TypeScript 中重复维护。
            { test: /\.svg$/i, type: 'asset/source' },
        ],
    },
    node: { __dirname: false, __filename: false },
    output: {
        path: path.resolve(__dirname, 'dist'),
        // dist/index.js 是共用入口。插件包单独输出，避免覆盖源码检出时的 stdio 入口。
        filename: 'plugin.js',
        libraryTarget: 'umd',
    },
    externals: [
        'fs',
        'path',
        'os',
        'net',
        'crypto',
        'child_process',
        'util',
        'events',
        'http',
        'https',
        'zone.js',
        'ngx-toastr',
        '@ng-bootstrap/ng-bootstrap',
        // CDK Tree 由本插件打包；Angular 框架仍复用宿主，保持类型与注入器身份一致。
        /^@angular\/(?!cdk(?:\/|$))/,
        /^rxjs/,
        /^tabby-/,
        { electron: 'commonjs electron', 'original-fs': 'commonjs original-fs' },
    ],
};

const shim = {
    name: 'shim',
    target: 'node',
    context: __dirname,
    entry: './src/shim.ts',
    devtool: false,
    mode: 'production',
    optimization: { minimize: true },
    resolve: { extensions: ['.ts', '.js'] },
    module: { rules: [tsRule] },
    output: {
        path: path.resolve(__dirname, 'dist'),
        filename: 'shim.js',
    },
};

const httpServer = {
    name: 'http-server',
    target: 'node',
    // 独立 Node 进程直接使用 fs，仅 Electron 需要按需加载其内置 original-fs。
    externals: { 'original-fs': 'commonjs original-fs' },
    context: __dirname,
    entry: './src/http-server.ts',
    devtool: false,
    mode: 'production',
    optimization: { minimize: true },
    resolve: { extensions: ['.ts', '.js'] },
    module: { rules: [tsRule] },
    output: {
        path: path.resolve(__dirname, 'dist'),
        filename: 'http-server.js',
    },
};

//noinspection JSUnusedGlobalSymbols
export default [plugin, shim, httpServer];
