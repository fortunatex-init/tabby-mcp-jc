import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** 测试统一从辅助文件位置定位仓库，避免依赖调用命令的工作目录。 */
export const PROJECT_ROOT = fileURLToPath(new URL('../../', import.meta.url));

/** 解析仓库中的源码、测试入口和夹具文件。 */
export function projectPath(...segments) {
    return path.resolve(PROJECT_ROOT, ...segments);
}
