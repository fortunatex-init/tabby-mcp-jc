import * as fs from 'fs';
import * as path from 'path';

import { getStateDir } from './paths';

export function getTokenMetaPath(): string {
    return path.join(getStateDir(), 'token-meta.json');
}

export interface TokenMeta {
    lastRotatedAt: number | null;
    fingerprint?: string;
}

export function readTokenMeta(): TokenMeta {
    try {
        const raw = fs.readFileSync(getTokenMetaPath(), 'utf8');
        const j = JSON.parse(raw);
        return {
            lastRotatedAt: typeof j.lastRotatedAt === 'number' ? j.lastRotatedAt : null,
            fingerprint: typeof j.fingerprint === 'string' ? j.fingerprint : undefined,
        };
    } catch {
        return { lastRotatedAt: null };
    }
}

export function writeTokenMeta(meta: TokenMeta): void {
    fs.mkdirSync(getStateDir(), { recursive: true });
    fs.writeFileSync(getTokenMetaPath(), JSON.stringify(meta, null, 2), 'utf8');
}
