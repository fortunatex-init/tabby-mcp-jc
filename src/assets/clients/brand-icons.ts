import CLAUDE_SVG from './claude.svg';
import CODEX_SVG from './codex.svg';
import CURSOR_SVG from './cursor.svg';

/** 每个品牌的图形仅维护在对应 SVG 文件中，由 webpack 在构建时导入文本。 */
export type ClientBrandIcon = 'claude' | 'codex' | 'cursor';

export { CLAUDE_SVG, CODEX_SVG, CURSOR_SVG };

export const CLIENT_BRAND_SVG: Record<ClientBrandIcon, string> = {
    claude: CLAUDE_SVG,
    codex: CODEX_SVG,
    cursor: CURSOR_SVG,
};

/** 将本地 SVG 转为图片地址，运行时不依赖外部网络或额外文件。 */
export function brandSvgDataUrl(brand: string): string | null {
    const svg = CLIENT_BRAND_SVG[brand as ClientBrandIcon];
    if (!svg) return null;
    return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}
