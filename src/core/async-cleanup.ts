/** 始终清理资源，并优先报告先发生的操作错误。 */
export async function withCleanup<T>(
    run: () => Promise<T>,
    cleanup: () => Promise<void>,
): Promise<T> {
    let result: T;
    try {
        result = await run();
    } catch (error) {
        try {
            await cleanup();
        } catch {
            // 操作失败时，清理错误不能覆盖最初的原因。
        }
        throw error;
    }
    await cleanup();
    return result;
}
