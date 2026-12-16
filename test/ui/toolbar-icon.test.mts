import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EMPTY } from 'rxjs';
import { loadService } from '../helpers/load-service.mjs';

test('工具栏图标用局部内联样式保留彩色填充，暂停时显示琥珀色', () => {
    const { TabbyMcpToolbarButtonProvider } = loadService(
        'src/services/toolbar-button.provider.ts',
        {
            'tabby-core': { ToolbarButtonProvider: class {} },
            'tabby-settings': { SettingsTabComponent: class {} },
        },
    );
    const control = { paused: false };
    const provider = new TabbyMcpToolbarButtonProvider({}, control, {}, { hotkey$: EMPTY });
    const [{ icon }] = provider.provide();
    assert.match(icon, /transform:scale\(1\.125\)/);
    assert.deepEqual(
        [...icon.matchAll(/<path style="fill:(#[0-9A-F]{6});fill-opacity:1"/g)].map(
            match => match[1],
        ),
        ['#71B6FF', '#A889FA', '#49DBCA'],
    );
    control.paused = true;
    assert.match(provider.provide()[0].icon, /style="fill:#F5CA76;fill-opacity:1"/);
});
