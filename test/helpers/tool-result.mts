import assert from 'node:assert/strict';
import Ajv2020 from 'ajv/dist/2020.js';
import { TOOL_DEFINITIONS } from '../../src/core/tool-definitions.ts';
import { loadService } from './load-service.mjs';

const { toolResultBody } = loadService('src/core/pipe-client.ts');
const ajv = new Ajv2020({ strict: true });

/** 只编译当前测试实际使用的结构。按传输后的 JSON 验证，忽略宿主对象中未发送的 undefined。 */
export function assertToolResult<T>(name: string, value: T): T {
    const tool = TOOL_DEFINITIONS.find(t => t.name === name);
    assert.ok(tool, name);
    const validate = ajv.compile(tool.outputSchema);
    const result = JSON.parse(JSON.stringify(toolResultBody(value)));
    assert.deepEqual(result.structuredContent, JSON.parse(result.content[0].text));
    assert.ok(validate(result.structuredContent), name + ' ' + ajv.errorsText(validate.errors));
    return value;
}
