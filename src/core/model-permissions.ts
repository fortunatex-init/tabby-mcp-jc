import { ToolError } from './tool-error';

/** 操作开关、MCP 快照字段和拒绝码保持一一对应。旧配置缺失的字段一律视为关闭。 */
export const MODEL_PERMISSIONS = {
    allowWriteTerminal: {
        field: 'allow_write_terminal',
        code: 'write_disabled',
        label: '写入终端',
    },
    allowSendKeys: { field: 'allow_send_keys', code: 'send_keys_disabled', label: '发送特殊按键' },
    allowListProfiles: {
        field: 'allow_list_profiles',
        code: 'profiles_disabled',
        label: '查看连接配置',
    },
    allowConnectTab: {
        field: 'allow_connect_tab',
        code: 'connect_disabled',
        label: '打开或重连终端',
    },
    allowCloseTab: { field: 'allow_close_tab', code: 'close_disabled', label: '关闭临时终端' },
    allowListFiles: {
        field: 'allow_list_files',
        code: 'list_files_disabled',
        label: '浏览远端目录',
    },
    allowReadSkills: {
        field: 'allow_read_skills',
        code: 'skill_read_disabled',
        label: '读取共享技能',
    },
    allowSaveSkill: {
        field: 'allow_save_skill',
        code: 'skill_save_disabled',
        label: '保存共享技能',
    },
} as const;

export type ModelPermission = keyof typeof MODEL_PERMISSIONS;
export type ModelPermissionSettings = Record<ModelPermission, boolean>;

/** 只接受明确开启的布尔值，拒绝时提示对应设置项。 */
export function requirePermission(settings: ModelPermissionSettings, key: ModelPermission): void {
    if (settings?.[key] === true) return;
    const { code, label } = MODEL_PERMISSIONS[key];
    throw new ToolError(
        code,
        '模型权限中的「' + label + '」已关闭，请停止该操作，不要重试或绕过。',
    );
}

/** 快照只输出公开的开关，不暴露白名单、配置内容或凭据。 */
export function permissionSnapshot(settings: ModelPermissionSettings) {
    return Object.fromEntries(
        Object.entries(MODEL_PERMISSIONS).map(([key, { field }]) => [
            field,
            settings?.[key] === true,
        ]),
    );
}
