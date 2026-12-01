import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Subject } from 'rxjs';
import { marked } from 'marked';

import { loadService } from '../helpers/load-service.mjs';
import { projectPath } from '../helpers/paths.mjs';

const angular = {
    Component: () => target => target,
    Injectable: () => target => target,
    Input: () => () => {},
    ViewChild: () => () => {},
    ViewEncapsulation: { None: 2 },
};

/** 仅替换 Angular/CDK 宿主，保留真实组件逻辑及真实 Markdown 解析器。 */
class TreeControl {
    expansionModel = { selected: [] as any[] };
    dataNodes: any[] = [];
    getChildren: (node: any) => any[];
    constructor(getChildren: (node: any) => any[]) {
        this.getChildren = getChildren;
    }
    collapseAll() {
        this.expansionModel.selected = [];
    }
    expand(node: any) {
        if (!this.isExpanded(node)) this.expansionModel.selected.push(node);
    }
    isExpanded(node: any) {
        return this.expansionModel.selected.includes(node);
    }
    toggle(node: any) {
        if (this.isExpanded(node))
            this.expansionModel.selected = this.expansionModel.selected.filter(x => x !== node);
        else this.expand(node);
    }
}

const { TabbyMcpSkillsTabComponent } = loadService(
    'src/components/settings/skillsTab.component.ts',
    {
        '@angular/core': angular,
        '@angular/cdk/tree': { NestedTreeControl: TreeControl },
        '@angular/cdk/collections': {
            ArrayDataSource: class {
                data: any[];
                constructor(data: any[]) {
                    this.data = data;
                }
            },
        },
        marked: { marked },
        '../modal-style': { mcpModalOptions: () => ({}) },
    },
);
const { SkillConfirmModalComponent, skillDiff } = loadService(
    'src/components/skillConfirmModal.component.ts',
    {
        '@angular/core': angular,
    },
);

const { SkillCreateModalComponent } = loadService('src/components/skillCreateModal.component.ts', {
    '@angular/core': angular,
});
const { TabbyMcpSettingsTabComponent } = loadService(
    'src/components/settings/settingsTab.component.ts',
    {
        '@angular/core': angular,
        'tabby-settings': { SettingsTabProvider: class {} },
    },
);

function fixture() {
    const documents = new Map([
        ['SKILL.md', { content: '# Root', revision: 'root-1' }],
        ['nested/help.md', { content: 'Original help', revision: 'help-1' }],
    ]);
    const changes = new Subject<void>();
    const calls: any[] = [];
    let approve = true;
    let conflict = false;
    let createResponse: { kind: 'file' | 'directory'; name: string } | null = null;
    const service = {
        rootDir: '/dedicated/skills',
        pendingCount: 0,
        changed$: changes,
        async list() {
            calls.push(['list']);
            return [
                { name: 'SKILL.md', path: 'SKILL.md', kind: 'file' },
                {
                    name: 'nested',
                    path: 'nested',
                    kind: 'directory',
                    children: [{ name: 'help.md', path: 'nested/help.md', kind: 'file' }],
                },
            ];
        },
        async read(path: string) {
            calls.push(['read', path]);
            return { ...documents.get(path)! };
        },
        async save(path: string, content: string, revision: string) {
            calls.push(['save', path, content, revision]);
            if (conflict) throw new Error('revision conflict');
            documents.set(path, { content, revision: 'saved-2' });
            changes.next();
        },
        async createFile(path: string, content: string) {
            calls.push(['createFile', path]);
            documents.set(path, { content, revision: 'created-1' });
        },
        async createDirectory(path: string) {
            calls.push(['createDirectory', path]);
        },
        async rename(path: string, newPath: string, revision?: string) {
            calls.push(['rename', path, newPath, revision]);
            for (const [filePath, file] of [...documents]) {
                if (filePath === path || filePath.startsWith(path + '/')) {
                    documents.set(newPath + filePath.slice(path.length), file);
                    documents.delete(filePath);
                }
            }
        },
        async delete(path: string, revision?: string) {
            calls.push(['delete', path, revision]);
        },
    };
    const component = new TabbyMcpSkillsTabComponent(
        service,
        {
            async ask(...args: any[]) {
                calls.push(['confirm', ...args]);
                return approve;
            },
        },
        {
            success(key: string) {
                calls.push(['toast', key]);
            },
        },
        { run: action => action() },
        {
            open() {
                const ref = {
                    componentInstance: { parentPath: '' },
                    result: createResponse
                        ? Promise.resolve(createResponse)
                        : Promise.reject(new Error('dismissed')),
                };
                calls.push(['modal', ref]);
                return ref;
            },
        },
    );
    return {
        component,
        service,
        calls,
        documents,
        approve(value: boolean) {
            approve = value;
        },
        conflict(value: boolean) {
            conflict = value;
        },
        createResponse(value: { kind: 'file' | 'directory'; name: string } | null) {
            createResponse = value;
        },
    };
}

const rootNode = { name: 'SKILL.md', path: 'SKILL.md', kind: 'file' };
const helpNode = { name: 'help.md', path: 'nested/help.md', kind: 'file' };

test('技能手动保存携带读入版本，保存成功才更新草稿基线', async () => {
    const { component: ui, calls } = fixture();
    await ui.select(rootNode);
    ui.draft = '# Changed';
    await ui.save();
    assert.deepEqual(
        calls.find(call => call[0] === 'save'),
        ['save', 'SKILL.md', '# Changed', 'root-1'],
    );
    assert.equal(ui.dirty, false);
    ui.draft = '# Again';
    await ui.save();
    assert.equal(calls.filter(call => call[0] === 'save').at(-1)[3], 'saved-2');
});

test('保存冲突和外部 changed 通知刷新树但保留草稿、原版本与编辑状态', async () => {
    const f = fixture();
    const ui = f.component;
    ui.ngOnInit();
    await ui.select(rootNode);
    ui.editing = true;
    ui.draft = 'Keep my unsaved draft';
    f.documents.set('SKILL.md', { content: 'External edit', revision: 'external-2' });
    f.service.changed$.next();
    await Promise.resolve();
    assert.equal(ui.draft, 'Keep my unsaved draft');
    assert.equal(ui.editing, true);
    f.conflict(true);
    await ui.save();
    assert.equal(ui.error, 'revision conflict');
    assert.equal(ui.draft, 'Keep my unsaved draft');
    assert.equal(ui.dirty, true);
    assert.equal(ui.busy, false);
    assert.equal(f.calls.filter(call => call[0] === 'read').length, 1);
    await ui.save();
    assert.equal(f.calls.filter(call => call[0] === 'save').at(-1)[3], 'root-1');
    ui.ngOnDestroy();
});

test('拒绝丢弃草稿时切换、重新载入和新建文件均不替换编辑区', async () => {
    const f = fixture();
    const ui = f.component;
    await ui.select(rootNode);
    ui.draft = 'unsaved';
    f.approve(false);
    await ui.select(helpNode);
    await ui.reloadFile();
    ui.selectedNode = { name: 'skills', path: '', kind: 'directory' };
    f.createResponse({ kind: 'file', name: 'new.md' });
    await ui.create();
    assert.equal(ui.openPath, 'SKILL.md');
    assert.equal(ui.draft, 'unsaved');
    assert.equal(f.calls.filter(call => call[0] === 'read').length, 1);
    assert.equal(
        f.calls.some(call => call[0] === 'createFile'),
        false,
    );
    assert.equal(ui.busy, false);
});

test('文件树搜索保留匹配文件的祖先，展开折叠不读文件或丢失草稿', async () => {
    const { component: ui, calls } = fixture();
    await ui.refreshTree();
    ui.draft = 'draft';
    ui.search = 'help';
    ui.applyFilter();
    assert.equal(ui.visibleNodes.length, 1);
    assert.equal(ui.visibleNodes[0].path, '');
    assert.equal(ui.visibleNodes[0].children[0].path, 'nested');
    assert.equal(ui.visibleNodes[0].children[0].children[0].path, 'nested/help.md');
    assert.equal(ui.treeControl.isExpanded(ui.visibleNodes[0]), true);
    ui.treeControl.collapseAll();
    ui.treeControl.expand(ui.visibleNodes[0]);
    assert.equal(ui.treeControl.isExpanded(ui.visibleNodes[0]), true);
    assert.equal(ui.draft, 'draft');
    assert.equal(
        calls.some(call => call[0] === 'read'),
        false,
    );
});

test('快速连续切换文件被 busy 串行化，慢读取不能覆盖第二次编辑', async () => {
    const f = fixture();
    let finish: (value: any) => void = () => {};
    f.service.read = async () =>
        new Promise(resolve => {
            finish = resolve;
        });
    const pending = f.component.select(rootNode);
    const second = f.component.select(helpNode);
    await Promise.resolve();
    finish({ content: 'Root after delayed read', revision: 'root-1' });
    await Promise.all([pending, second]);
    assert.equal(f.component.openPath, 'SKILL.md');
    assert.equal(f.component.draft, 'Root after delayed read');
});

test('Markdown 使用真实解析器，HTML 只进入 Angular sanitizer 边界，确认内容只用转义插值', () => {
    const ui = fixture().component;
    ui.draft =
        '# Heading\n\n**bold**\n\n<script>window.injected=true</script>\n<img src=x onerror="window.injected=true">';
    ui.updatePreview();
    assert.match(ui.previewHtml, /<h1>Heading<\/h1>/);
    assert.match(ui.previewHtml, /<strong>bold<\/strong>/);
    const page = fs.readFileSync(
        projectPath('src/components/settings/skillsTab.component.ts'),
        'utf8',
    );
    const modal = fs.readFileSync(
        projectPath('src/components/skillConfirmModal.component.ts'),
        'utf8',
    );
    assert.match(page, /\[innerHTML\]="previewHtml"/);
    assert.doesNotMatch(page, /bypassSecurityTrust|SafeHtml|nativeElement\.innerHTML|eval\(/);
    assert.match(modal, /\{\{ row\.before \}\}/);
    assert.match(modal, /\{\{ row\.after \}\}/);
    assert.doesNotMatch(modal, /\[innerHTML\]|<textarea|contenteditable/);
});

test('确认弹窗通过属性赋值更新两栏，proposal 不会被 UI 改写', () => {
    const instance = new SkillConfirmModalComponent({ close() {} });
    instance.source = 'MCP caller';
    instance.relativePath = 'nested/help.md';
    instance.description = 'Add useful instructions';
    instance.proposedContent = 'first\n<script>text only</script>\nlast';
    instance.currentContent = 'first\nold\nlast';
    assert.deepEqual(
        instance.diffRows.map(row => row.changed),
        [false, true, false],
    );
    assert.equal(instance.proposedContent, 'first\n<script>text only</script>\nlast');
    assert.equal(instance.diffRows[1].before, 'old');
    assert.equal(instance.diffRows[1].after, '<script>text only</script>');
});

test('逐行差异在重复行、首尾增删、新建、空内容及大文件时均完整保留两侧原文', () => {
    const samples: [string | null, string][] = [
        [null, '# New'],
        ['', ''],
        ['a\nb\na\nc', 'a\nx\na\nc\n'],
        ['one\ntwo\nthree', 'two'],
        ['before\n'.repeat(700), 'after\n'.repeat(700)],
    ];
    let seed = 71;
    const random = () => {
        seed = (seed * 16807) % 2147483647;
        return seed;
    };
    for (let i = 0; i < 300; i++) {
        const lines = () =>
            Array.from({ length: (random() % 20) + 1 }, () => String(random() % 5)).join('\n');
        samples.push([lines(), lines()]);
    }
    for (const [before, after] of samples) {
        const rows = skillDiff(before, after);
        assert.deepEqual(
            rows.filter(row => row.before !== null).map(row => row.before),
            before === null ? [] : before.split('\n'),
        );
        assert.deepEqual(
            rows.filter(row => row.after !== null).map(row => row.after),
            after.split('\n'),
        );
        for (const row of rows) if (!row.changed) assert.equal(row.before, row.after);
    }
});

test('根目录默认展开但不选中，加号仅选中目录时显示并可创建', async () => {
    const f = fixture();
    const ui = f.component;
    assert.equal(ui.canCreate, false);
    await ui.create();
    await ui.refreshTree();
    const root = ui.visibleNodes[0];
    assert.equal(root.name, 'skills');
    assert.equal(root.path, '');
    assert.equal(root.kind, 'directory');
    assert.equal(ui.treeControl.isExpanded(root), true);
    assert.equal(ui.selectedNode, null);
    assert.equal(ui.canCreate, false);
    await ui.select(rootNode);
    assert.equal(ui.canCreate, false);
    await ui.create();
    assert.equal(
        f.calls.some(call => call[0] === 'modal'),
        false,
    );
    await ui.select(root);
    assert.equal(ui.treeControl.isExpanded(root), true, '选择文件夹名称不应折叠目录');
    assert.equal(ui.canCreate, true);
    assert.equal(ui.canModifySelected, false);
    await ui.beginRename();
    await ui.removeSelected();
    assert.equal(
        f.calls.some(call => ['rename', 'delete', 'confirm'].includes(call[0])),
        false,
    );
    await ui.select(root.children.find(node => node.kind === 'directory'));
    assert.equal(ui.canCreate, true);
    assert.equal(ui.canModifySelected, true);
    const page = fs.readFileSync(
        projectPath('src/components/settings/skillsTab.component.ts'),
        'utf8',
    );
    assert.match(page, /\[disabled\]="!canCreate"/);
    assert.match(page, /\*ngIf="selectedNode\?\.kind === 'directory'"/);
    assert.doesNotMatch(page, /expandAll|skills\.collapseAll|beginCreate|submitOperation/);
});

test('仅有SKILL.md的初始目录仍能选择根，取消弹窗保留草稿且不写入', async () => {
    const f = fixture();
    f.service.list = async () => [rootNode];
    await f.component.refreshTree();
    assert.equal(f.component.visibleNodes[0].children.length, 1);
    await f.component.select(rootNode);
    f.component.draft = 'Preserved draft';
    await f.component.select(f.component.visibleNodes[0]);
    await f.component.create();
    assert.equal(f.component.draft, 'Preserved draft');
    assert.equal(f.component.openPath, 'SKILL.md');
    assert.equal(f.component.busy, false);
    assert.equal(
        f.calls.some(call => ['createFile', 'createDirectory', 'confirm'].includes(call[0])),
        false,
    );
});

test('创建类型与选中父目录正确映射，文件进入编辑区而文件夹保留当前草稿', async () => {
    const f = fixture();
    await f.component.refreshTree();
    await f.component.select(f.component.visibleNodes[0]);
    f.createResponse({ kind: 'file', name: 'root-note.md' });
    await f.component.create();
    assert.deepEqual(
        f.calls.find(call => call[0] === 'createFile'),
        ['createFile', 'root-note.md'],
    );
    assert.equal(f.calls.find(call => call[0] === 'modal')[1].componentInstance.parentPath, '');
    assert.equal(f.component.openPath, 'root-note.md');
    assert.equal(f.component.editing, true);
    f.component.draft = 'root-note draft';
    const nested = f.component.visibleNodes[0].children.find(node => node.kind === 'directory');
    await f.component.select(nested);
    f.createResponse({ kind: 'directory', name: 'examples' });
    await f.component.create();
    assert.deepEqual(
        f.calls.find(call => call[0] === 'createDirectory'),
        ['createDirectory', 'nested/examples'],
    );
    assert.equal(
        f.calls.filter(call => call[0] === 'modal').at(-1)[1].componentInstance.parentPath,
        'nested',
    );
    assert.equal(f.component.draft, 'root-note draft');
    assert.equal(
        f.calls.some(call => call[0] === 'confirm'),
        false,
    );
    f.createResponse({ kind: 'file', name: 'help2.md' });
    f.approve(true);
    await f.component.create();
    assert.deepEqual(f.calls.filter(call => call[0] === 'createFile').at(-1), [
        'createFile',
        'nested/help2.md',
    ]);
    assert.equal(f.component.openPath, 'nested/help2.md');
});

test('新建弹窗拒绝空白和路径，只为 Markdown 文件补齐缺少的后缀', () => {
    const closed: any[] = [];
    const modal = new SkillCreateModalComponent({ close: result => closed.push(result) });
    for (const name of [' ', '.', '..', 'nested/file.md', 'nested\\file.md']) {
        modal.name = name;
        modal.confirm();
        assert.ok(modal.error);
    }
    assert.equal(closed.length, 0);
    for (const [input, expected] of [
        [' 武汉理工大学 ', '武汉理工大学.md'],
        ['file.txt', 'file.txt.md'],
        ['技能.md', '技能.md'],
        ['  Note.MD  ', 'Note.MD'],
    ]) {
        modal.name = input;
        modal.confirm();
        assert.deepEqual(closed.at(-1), { kind: 'file', name: expected });
    }
    modal.kind = 'directory';
    modal.name = ' examples ';
    modal.confirm();
    assert.deepEqual(closed.at(-1), { kind: 'directory', name: 'examples' });
});

test('拖动按容器约束左右宽度，键盘可调，结束和销毁移除所有监听', () => {
    const ui = fixture().component;
    const listeners = new Map<string, (event: any) => void>();
    const removed: string[] = [];
    let containerWidth = 900;
    ui.layoutRef = {
        nativeElement: {
            ownerDocument: {
                addEventListener: (type, callback) => listeners.set(type, callback),
                removeEventListener: (type, callback) => {
                    assert.equal(listeners.get(type), callback);
                    listeners.delete(type);
                    removed.push(type);
                },
            },
            getBoundingClientRect: () => ({ width: containerWidth }),
        },
    };
    const pointer = (clientX: number, pointerId = 7) => ({
        button: 0,
        clientX,
        pointerId,
        preventDefault() {},
    });
    ui.startResize(pointer(100));
    assert.equal(listeners.size, 3);
    listeners.get('pointermove')!(pointer(1000));
    assert.equal(ui.treeWidth, 581);
    listeners.get('pointermove')!(pointer(-1000));
    assert.equal(ui.treeWidth, 200);
    listeners.get('pointermove')!(pointer(120, 8));
    assert.equal(ui.treeWidth, 200);
    ui.resizeByKeyboard({ key: 'ArrowRight', preventDefault() {} });
    assert.equal(ui.treeWidth, 220);
    containerWidth = 500;
    ui.resizeByKeyboard({ key: 'ArrowRight', preventDefault() {} });
    assert.equal(ui.treeWidth, 181);
    listeners.get('pointerup')!(pointer(120));
    assert.equal(listeners.size, 0);
    assert.equal(removed.length, 3);
    ui.startResize(pointer(100));
    ui.ngOnDestroy();
    assert.equal(listeners.size, 0);
    assert.equal(removed.length, 6);
    const page = fs.readFileSync(
        projectPath('src/components/settings/skillsTab.component.ts'),
        'utf8',
    );
    assert.match(page, /role="separator"/);
    assert.match(page, /aria-orientation="vertical"/);
    assert.match(page, /ResizeObserver/);
});

test('容器ResizeObserver调整宽度并在组件销毁时断开', () => {
    const previous = Object.getOwnPropertyDescriptor(globalThis, 'ResizeObserver');
    let callback = () => {};
    let observed: any;
    let disconnected = false;
    Object.defineProperty(globalThis, 'ResizeObserver', {
        configurable: true,
        value: class {
            constructor(action: () => void) {
                callback = action;
            }
            observe(element: any) {
                observed = element;
            }
            disconnect() {
                disconnected = true;
            }
        },
    });
    try {
        const ui = fixture().component;
        let width = 900;
        const element = { getBoundingClientRect: () => ({ width }) };
        ui.layoutRef = { nativeElement: element };
        ui.ngAfterViewInit();
        assert.equal(observed, element);
        ui.treeWidth = 500;
        width = 650;
        callback();
        assert.equal(ui.treeWidth, 331);
        ui.ngOnDestroy();
        assert.equal(disconnected, true);
    } finally {
        if (previous) Object.defineProperty(globalThis, 'ResizeObserver', previous);
        else delete (globalThis as any).ResizeObserver;
    }
});

test('重命名和删除携带用户开始操作时的目录revision快照', async () => {
    const f = fixture();
    f.component.selectedNode = {
        name: 'nested',
        path: 'nested',
        kind: 'directory',
        revision: 'before-rename',
    };
    f.createResponse({ kind: 'directory', name: 'renamed' });
    const renaming = f.component.beginRename();
    f.component.selectedNode = {
        name: 'nested',
        path: 'nested',
        kind: 'directory',
        revision: 'after-rename-prompt',
    };
    await renaming;
    assert.deepEqual(
        f.calls.find(call => call[0] === 'rename'),
        ['rename', 'nested', 'renamed', 'before-rename'],
    );
    f.component.selectedNode = {
        name: 'nested',
        path: 'nested',
        kind: 'directory',
        revision: 'before-delete',
    };
    const pending = f.component.removeSelected();
    f.component.selectedNode = {
        name: 'nested',
        path: 'nested',
        kind: 'directory',
        revision: 'after-delete-prompt',
    };
    await pending;
    assert.deepEqual(
        f.calls.find(call => call[0] === 'delete'),
        ['delete', 'nested', 'before-delete'],
    );
});

test('切换设置标签前确认技能草稿，拒绝保留内容且快速重复点击不能绕过确认', async () => {
    const { component: ui } = fixture();
    await ui.select(rootNode);
    ui.draft = 'Keep this draft';
    let resolve: (accepted: boolean) => void = () => {};
    let prompts = 0;
    ui.confirm = {
        ask() {
            prompts++;
            return new Promise<boolean>(done => {
                resolve = done;
            });
        },
    };
    const settings = Object.create(TabbyMcpSettingsTabComponent.prototype);
    settings.tab = 'skills';
    settings.skillsTab = ui;
    const declined = settings.setTab('clients');
    await settings.setTab('config');
    assert.equal(settings.tab, 'skills');
    assert.equal(prompts, 1);
    resolve(false);
    await declined;
    assert.equal(settings.tab, 'skills');
    assert.equal(ui.draft, 'Keep this draft');
    assert.equal(ui.busy, false);
    const accepted = settings.setTab('clients');
    await settings.setTab('audit');
    assert.equal(prompts, 2);
    resolve(true);
    await accepted;
    assert.equal(settings.tab, 'clients');
    await settings.setTab('config');
    assert.equal(settings.tab, 'config');
    assert.equal(prompts, 2);
});

test('文件重命名弹窗预填父目录与原名，取消或拒绝丢稿均不写入', async () => {
    const f = fixture();
    await f.component.select(helpNode);
    f.component.draft = 'Keep my draft';
    await f.component.beginRename();
    const properties = f.calls.find(call => call[0] === 'modal')[1].componentInstance;
    assert.deepEqual(properties, {
        mode: 'rename',
        parentPath: 'nested',
        name: 'help.md',
        originalName: 'help.md',
        kind: 'file',
    });
    assert.equal(f.component.draft, 'Keep my draft');
    assert.equal(
        f.calls.some(call => ['rename', 'confirm'].includes(call[0])),
        false,
    );
    f.createResponse({ kind: 'file', name: 'renamed.md' });
    f.approve(false);
    await f.component.beginRename();
    assert.equal(f.component.draft, 'Keep my draft');
    assert.equal(f.component.openPath, 'nested/help.md');
    assert.equal(
        f.calls.some(call => call[0] === 'rename'),
        false,
    );
    assert.equal(f.component.busy, false);
});

test('确认文件重命名只执行一次，文件夹重命名同步当前子文件路径', async () => {
    const f = fixture();
    await f.component.select(helpNode);
    f.component.draft = 'Draft to discard';
    f.createResponse({ kind: 'file', name: 'renamed.md' });
    await Promise.all([f.component.beginRename(), f.component.beginRename()]);
    assert.equal(f.calls.filter(call => call[0] === 'rename').length, 1);
    assert.equal(f.component.openPath, 'nested/renamed.md');
    assert.equal(f.component.draft, 'Original help');
    f.component.selectedNode = {
        name: 'nested',
        path: 'nested',
        kind: 'directory',
        revision: 'folder-1',
    };
    f.createResponse({ kind: 'directory', name: 'renamed-folder' });
    await f.component.beginRename();
    assert.deepEqual(f.calls.filter(call => call[0] === 'rename').at(-1), [
        'rename',
        'nested',
        'renamed-folder',
        'folder-1',
    ]);
    assert.equal(f.component.openPath, 'renamed-folder/renamed.md');
    const folderModal = f.calls.filter(call => call[0] === 'modal').at(-1)[1].componentInstance;
    assert.equal(folderModal.kind, 'directory');
    assert.equal(folderModal.parentPath, '');
});

test('重命名模式保留名称校验与类型，工具栏刷新加号更多按右侧顺序排列', () => {
    const closed: any[] = [];
    const modal = new SkillCreateModalComponent({ close: value => closed.push(value) });
    modal.mode = 'rename';
    modal.kind = 'file';
    modal.name = 'renamed.txt';
    modal.confirm();
    assert.equal(closed.length, 0);
    modal.name = ' renamed.md ';
    modal.confirm();
    assert.deepEqual(closed[0], { kind: 'file', name: 'renamed.md' });
    modal.kind = 'directory';
    modal.name = 'renamed-folder';
    modal.confirm();
    assert.deepEqual(closed[1], { kind: 'directory', name: 'renamed-folder' });
    const modalSource = fs.readFileSync(
        projectPath('src/components/skillCreateModal.component.ts'),
        'utf8',
    );
    assert.match(modalSource, /\*ngIf="mode === 'create'"/);
    assert.match(modalSource, /mode === 'rename' \? 'skills.rename' : 'skills.create'/);
    const page = fs.readFileSync(
        projectPath('src/components/settings/skillsTab.component.ts'),
        'utf8',
    );
    const toolbar = page.slice(
        page.indexOf('<div class="mcp-skills-tree-toolbar">'),
        page.indexOf('<div class="mcp-skills-tree-search">'),
    );
    assert.ok(toolbar.indexOf('skills.files') < toolbar.indexOf('(click)="refreshTree()"'));
    assert.ok(toolbar.indexOf('(click)="refreshTree()"') < toolbar.indexOf('(click)="create()"'));
    assert.ok(toolbar.indexOf('(click)="create()"') < toolbar.indexOf('ngbDropdownToggle'));
    assert.match(toolbar, /skills.moreActions/);
    assert.match(toolbar, /selectedNode\?\.name/);
    assert.match(toolbar, /ngbDropdownItem[^>]*class="text-danger"/);
    assert.equal((page.match(/\(click\)="removeSelected\(\)"/g) || []).length, 1);
    assert.doesNotMatch(
        page,
        /mcp-skills-inline-form|operationName|submitRename|expandAll|skills\.collapseAll/,
    );
});

test('根目录和子目录新建后展开当前可见父节点与祖先，选择名称不改变展开状态', async () => {
    const f = fixture();
    const tree = [
        rootNode,
        { name: 'nested', path: 'nested', kind: 'directory', children: [] as any[] },
    ];
    f.service.list = async () => structuredClone(tree);
    f.service.createDirectory = async path => {
        const entry = { name: path.split('/').at(-1), path, kind: 'directory', children: [] };
        if (path.includes('/')) tree[1].children.push(entry);
        else tree.push(entry);
    };
    await f.component.refreshTree();
    const initialRoot = f.component.visibleNodes[0];
    await f.component.select(initialRoot);
    assert.equal(f.component.treeControl.isExpanded(initialRoot), true);
    f.component.treeControl.collapseAll();
    await f.component.select(initialRoot);
    assert.equal(f.component.treeControl.isExpanded(initialRoot), false);
    f.createResponse({ kind: 'directory', name: 'created-at-root' });
    await f.component.create();
    const newRoot = f.component.visibleNodes[0];
    assert.notEqual(newRoot, initialRoot);
    assert.equal(f.component.treeControl.isExpanded(newRoot), true);
    assert.ok(newRoot.children.some(node => node.path === 'created-at-root'));
    const nested = newRoot.children.find(node => node.path === 'nested');
    await f.component.select(nested);
    assert.equal(f.component.treeControl.isExpanded(nested), false);
    f.component.treeControl.collapseAll();
    f.createResponse({ kind: 'directory', name: 'created-inside' });
    await f.component.create();
    const refreshedRoot = f.component.visibleNodes[0];
    const refreshedNested = refreshedRoot.children.find(node => node.path === 'nested');
    assert.notEqual(refreshedNested, nested);
    assert.equal(f.component.treeControl.isExpanded(refreshedRoot), true);
    assert.equal(f.component.treeControl.isExpanded(refreshedNested), true);
    assert.ok(refreshedNested.children.some(node => node.path === 'nested/created-inside'));
});

test('删除文件和文件夹使用不同提示，文件提示不包含目录内容说明', async () => {
    const file = fixture();
    file.component.selectedNode = helpNode;
    file.approve(false);
    await file.component.removeSelected();
    const filePrompt = file.calls.find(call => call[0] === 'confirm');
    assert.equal(filePrompt[1], 'skills.deleteFileTitle');
    assert.match(filePrompt[2], /nested\/help\.md/);
    assert.doesNotMatch(filePrompt[2], /文件夹|folder|全部|contents/);
    const folder = fixture();
    folder.component.selectedNode = { name: 'nested', path: 'nested', kind: 'directory' };
    folder.approve(false);
    await folder.component.removeSelected();
    const folderPrompt = folder.calls.find(call => call[0] === 'confirm');
    assert.equal(folderPrompt[1], 'skills.deleteFolderTitle');
    assert.match(folderPrompt[2], /nested/);
    assert.match(folderPrompt[2], /全部内容|all its contents/);
});

test('树严格单节点选中，祖先和子项不继承高亮，未选或根目录时隐藏更多菜单', async () => {
    const f = fixture();
    await f.component.refreshTree();
    const root = f.component.visibleNodes[0];
    const file = root.children.find(node => node.kind === 'file');
    const directory = root.children.find(node => node.kind === 'directory');
    const child = directory.children[0];
    const nodes = [root, file, directory, child];
    assert.equal(nodes.filter(node => f.component.isSelected(node)).length, 0);
    await f.component.select(directory);
    assert.deepEqual(
        nodes.map(node => f.component.isSelected(node)),
        [false, false, true, false],
    );
    await f.component.select(child);
    assert.deepEqual(
        nodes.map(node => f.component.isSelected(node)),
        [false, false, false, true],
    );
    await f.component.select(root);
    assert.deepEqual(
        nodes.map(node => f.component.isSelected(node)),
        [true, false, false, false],
    );
    const page = fs.readFileSync(
        projectPath('src/components/settings/skillsTab.component.ts'),
        'utf8',
    );
    assert.match(page, /ngbDropdown[^>]*\*ngIf="selectedNode\?\.path"/);
    assert.equal((page.match(/\[attr\.aria-selected\]="isSelected\(node\)"/g) || []).length, 2);
    assert.equal((page.match(/\[class\.selected\]="isSelected\(node\)"/g) || []).length, 2);
    assert.match(
        page,
        /\.mcp-skills-tree-row > \.btn\s*\{[^}]*border: 0 !important;[^}]*box-shadow: none !important;/,
    );
    assert.match(page, /\.mcp-skills-tree-row > \.btn:focus-visible\s*\{/);
    assert.match(page, /\.mcp-skills-tree-row\.selected\s*\{[^}]*border-left-color:/);
    assert.doesNotMatch(page, /\.selected\s+\.mcp-skills-tree-row/);
});
