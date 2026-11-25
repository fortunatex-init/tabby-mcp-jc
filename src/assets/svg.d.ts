/** SVG 文件由 webpack 的 asset/source 规则作为原始文本导入。 */
declare module '*.svg' {
    const source: string;
    export default source;
}
