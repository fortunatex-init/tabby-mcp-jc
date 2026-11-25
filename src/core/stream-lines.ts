import { StringDecoder } from 'string_decoder';

const MAX_LINE_BYTES = 4 * 1024 * 1024;

/** 按行接收管道消息，跨数据块保留未解码完整的 UTF-8 字符。 */
export function onLines(
    stream: NodeJS.ReadableStream,
    onLine: (line: string) => void,
    onOverflow: () => void,
): void {
    const decoder = new StringDecoder('utf8');
    let buf = '';
    stream.on('data', (chunk: Buffer | string) => {
        buf += typeof chunk === 'string' ? chunk : decoder.write(chunk);
        let idx: number;
        while ((idx = buf.indexOf('\n')) >= 0) {
            const line = buf.slice(0, idx);
            buf = buf.slice(idx + 1);
            if (line.trim()) {
                onLine(line);
            }
        }
        if (buf.length > MAX_LINE_BYTES) {
            buf = '';
            onOverflow();
        }
    });
}
