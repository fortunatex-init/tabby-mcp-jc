export {
    BACKUP_SUFFIX,
    OWNERSHIP_MARKER,
    OWNERSHIP_MARKERS,
    TMP_SUFFIX,
    isOurPath,
    normalizeUrl,
    samePath,
    sameUrl,
    writeAtomic,
    writeConfigFile,
} from '../core/config-io';

export type { WriteConfigResult } from '../core/config-io';

export interface ClientStatus {
    configPath: string;
    configExists: boolean;
    parseError?: string;
    installed: boolean;
    /** 同名条目是否存在；决定写入前是否需要明确确认覆盖。 */
    entryExists?: boolean;
    orphans?: boolean;
    stale: boolean;
    conflict: boolean;
    recordedEndpoint?: string;
    recordedShimPath?: string;
}

/** 供客户端导航和详情共用，解析错误及需要处理的配置优先于已接入状态。 */
export function clientStatusTone(status?: ClientStatus): 'on' | 'off' | 'warn' | 'err' {
    if (status?.parseError) return 'err';
    if (status?.conflict || (status?.installed && status.stale)) return 'warn';
    return status?.installed ? 'on' : 'off';
}

export interface ActionResult {
    ok: boolean;
    message: string;
}
