import assert from 'node:assert/strict';
import { homedir } from 'node:os';
import { test } from 'node:test';
import { checkPaths, rustFlags } from '../../scripts/package-privacy.mjs';

test('Rust path remapping preserves target flags and paths with spaces', () => {
    const prefix = 'CARGO_TARGET_TEST';
    const defaults = ['-Clinker=rust-lld'];
    const flags = env => rustFlags(env, prefix, defaults).split('\x1f');
    const result = flags({ CARGO_HOME: 'cache with spaces' });
    assert.equal(result[0], defaults[0]);
    assert.ok(result.some(arg => arg.endsWith('cache with spaces=/cargo')));
    assert.ok(result.includes('--remap-path-prefix=' + homedir() + '=/user'));
    assert.ok(result.some(arg => arg.endsWith('=/workspace')));
    assert.equal(flags({ CARGO_TARGET_TEST_RUSTFLAGS: '-Copt-level=2' })[0], '-Copt-level=2');
    assert.deepEqual(flags({ RUSTFLAGS: '-C opt-level=s' }).slice(0, 2), ['-C', 'opt-level=s']);
    const encoded = '-Lnative=some path\x1f-Copt-level=s';
    assert.deepEqual(
        flags({ CARGO_ENCODED_RUSTFLAGS: encoded }).slice(0, 2),
        encoded.split('\x1f'),
    );
});

test('package check rejects user paths without logging the leaked value', () => {
    for (const path of [
        'C:\\Users\\example\\.cargo\\registry',
        'c:/users/example/src',
        JSON.stringify('C:\\Users\\example\\app'),
        '/Users/example/src',
        '/home/example/src',
        process.cwd() + '/src',
    ]) {
        for (const bytes of [
            Buffer.from(path),
            Buffer.from(path, 'utf16le'),
            Buffer.concat([Buffer.of(1), Buffer.from(path, 'utf16le')]),
        ]) {
            assert.throws(() => checkPaths('shim', bytes), {
                message: 'Local path in package file: shim',
            });
        }
    }
    checkPaths('shim', Buffer.from('/cargo/registry/src/lib.rs\0/workspace/src/main.rs'));
});
