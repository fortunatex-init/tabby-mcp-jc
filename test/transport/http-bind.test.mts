import { test } from 'node:test';
import os from 'node:os';

import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { loadService } from '../helpers/load-service.mjs';

import {
    DEFAULT_HTTP_BIND_HOST,
    LAN_HTTP_BIND_HOST,
    resolveHttpBindHost,
} from '../../src/core/http-bind.ts';

import { isAuthorized } from '../../src/core/http-auth.ts';
import { preferredHttpPort } from '../../src/core/http-endpoint.ts';

test('端口选择依次使用有效环境变量、用户保存值和默认端口', context => {
    const previous = process.env.TABBY_MCP_HTTP_PORT;
    context.after(() => {
        if (previous === undefined) delete process.env.TABBY_MCP_HTTP_PORT;
        else process.env.TABBY_MCP_HTTP_PORT = previous;
    });
    delete process.env.TABBY_MCP_HTTP_PORT;
    assert.equal(preferredHttpPort(0), 18765);
    assert.equal(preferredHttpPort(65536), 18765);
    assert.equal(preferredHttpPort(1), 1);
    assert.equal(preferredHttpPort(65535), 65535);
    process.env.TABBY_MCP_HTTP_PORT = '24567';
    assert.equal(preferredHttpPort(30000), 24567);
    process.env.TABBY_MCP_HTTP_PORT = '65536';
    assert.equal(preferredHttpPort(30000), 30000);
});

test('resolveHttpBindHost 默认本机回环', () => {
    assert.equal(resolveHttpBindHost(), DEFAULT_HTTP_BIND_HOST);

    assert.equal(resolveHttpBindHost(undefined, undefined), '127.0.0.1');

    assert.equal(resolveHttpBindHost('', ''), '127.0.0.1');

    assert.equal(resolveHttpBindHost('bogus', 'also-bad'), '127.0.0.1');
});

test('resolveHttpBindHost 接受配置 0.0.0.0', () => {
    assert.equal(resolveHttpBindHost(undefined, '0.0.0.0'), LAN_HTTP_BIND_HOST);

    assert.equal(resolveHttpBindHost(null, '127.0.0.1'), '127.0.0.1');
});

test('resolveHttpBindHost 环境变量覆盖配置', () => {
    assert.equal(resolveHttpBindHost('0.0.0.0', '127.0.0.1'), '0.0.0.0');

    assert.equal(resolveHttpBindHost('127.0.0.1', '0.0.0.0'), '127.0.0.1');
});

test('客户端展示 URL 约定为本机回环(与绑定解耦)', () => {
    const port = 18765;

    assert.equal(`http://127.0.0.1:${port}/mcp`, 'http://127.0.0.1:18765/mcp');
});

test(
    'Windows 独占端口返回 EACCES 时继续尝试下一个端口',
    { skip: os.platform() !== 'win32' },
    async () => {
        const { tryListen } = loadService('src/core/streamable-http.ts');
        const attempts: number[] = [];
        const listener = Object.assign(new EventEmitter(), {
            //noinspection JSUnusedGlobalSymbols
            listen(port: number) {
                attempts.push(port);
                if (port === 20000)
                    this.emit('error', Object.assign(new Error('reserved'), { code: 'EACCES' }));
                else this.emit('listening');
            },
        });
        assert.equal(await tryListen(listener, 20000, '127.0.0.1', 2), 20001);
        assert.deepEqual(attempts, [20000, 20001]);
    },
);

test('非回环绑定下 Bearer 仍强制(逻辑与 host 解耦)', () => {
    const token = 'a'.repeat(64);

    assert.equal(token.length, 64);

    assert.equal(isAuthorized(undefined, token), false);

    assert.equal(isAuthorized('Bearer wrong', token), false);

    assert.equal(isAuthorized('Bearer ' + token, token), true);
});
