// Tabby 通过 require 加载插件，原样转交导出，避免在宿主中启动 stdio。
if (require.main !== module) {
    module.exports = require('./plugin.js');
} else if (require('node:fs').existsSync(require('node:path').join(__dirname, 'shim.js'))) {
    // 安装包只带编译好的桥接程序，无需 tsx 或 TypeScript。
    require('./shim.js');
} else {
    // Glama 在干净的源码目录执行 tsx dist/index.js，此时还没有 webpack 产物。
    require('../src/shim.ts');
}
