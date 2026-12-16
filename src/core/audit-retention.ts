/** 旧配置未设置保留期时沿用原来的 30 天。 */
export const DEFAULT_AUDIT_RETENTION_DAYS = 30;

/** 天数必须是正整数，避免空输入或小数误删当天日志。 */
export function validRetentionDays(value: unknown): value is number {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1;
}
