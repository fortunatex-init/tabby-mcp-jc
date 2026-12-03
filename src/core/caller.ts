export type ClientInfoLike =
    | {
          name?: unknown;
          version?: unknown;
      }
    | null
    | undefined;

/** 将客户端握手名称归一为当前产品名，兼容更名前的 Cursor 标识。 */
export function callerLabel(clientInfo: ClientInfoLike): string | undefined {
    const name = typeof clientInfo?.name === 'string' ? clientInfo.name.trim() : '';
    const version = typeof clientInfo?.version === 'string' ? clientInfo.version.trim() : '';
    if (!name) {
        return undefined;
    }
    const lower = name.toLowerCase();
    if (lower.includes('codex')) {
        return 'Codex';
    }
    if (lower.includes('claude')) {
        return 'Claude';
    }
    if (lower.includes('cursor') || /\bgrok[\s_-]*build\b/.test(lower)) {
        return 'Grok Build';
    }
    return version ? `${name} ${version}` : name;
}
