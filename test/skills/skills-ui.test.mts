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
    //noinspection JSUnusedGlobalSymbols
    Input: () => () => {},
    ViewChild: () => () => {},
    ViewEncapsulation: { None: 2 },
};

/** 仅替换 Angular/CDK 宿主，保留真实组件逻辑及真实 Markdown 解析器。 */
class TreeControl {
    expansionModel = { selected: [] as any[] };
    //noinspection JSUnusedGlobalSymbols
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
    //noinspection JSUnusedGlobalSymbols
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
    let createResponse: { kind: 'file' | 'directory'; name: string; parentPath?: string } | null =
        null;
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
        async restoreGuide(revision: string) {
            calls.push(['restoreGuide', revision]);
            if (documents.get('SKILL.md')?.revision !== revision)
                throw new Error('revision conflict');
            documents.set('SKILL.md', { content: '# Default guide', revision: 'restored-2' });
            changes.next();
        },
        async createFile(path: string, content: string) {
            calls.push(['createFile', path]);
            documents.set(path, { content, revision: 'created-1' });
        },
        async createDirectory(path: string) {
            calls.push(['createDirectory', path]);
        },
        async reorder(parent: string, paths: string[]) {
            calls.push(['reorder', parent, paths]);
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
                const componentInstance = { parentPath: '' };
                const response = createResponse;
                const ref = {
                    componentInstance,
                    result: response
                        ? Promise.resolve().then(() => ({
                              parentPath: componentInstance.parentPath,
                              ...response,
                          }))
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
        createResponse(
            value: { kind: 'file' | 'directory'; name: string; parentPath?: string } | null,
        ) {
            createResponse = value;
        },
    };
}

const rootNode = { name: 'SKILL.md', path: 'SKILL.md', kind: 'file' };
const notesNode = { name: 'notes.md', path: 'notes.md', kind: 'file' };
const helpNode = { name: 'help.md', path: 'nested/help.md', kind: 'file' };
const nestedNode = { path: 'nested', name: 'nested', kind: 'directory' };

/** 构造 CDK 同级落点事件，跨容器场景由具体用例替换 previousContainer。 */
function reorderEvent(nodes: any[], from: number, to: number) {
    const container = { data: nodes };
    return {
        previousContainer: container,
        container,
        previousIndex: from,
        currentIndex: to,
        item: { data: nodes[from] },
        isPointerOverContainer: true,
    };
}

test('根级与目录内拖动分别保存顺序，展开状态、选中节点与未保存草稿不变', async () => {
    const f = fixture();
    const nested = {
        name: 'nested',
        path: 'nested',
        kind: 'directory',
        children: [helpNode, { name: 'second.md', path: 'nested/second.md', kind: 'file' }],
    };
    const tree = [rootNode, nested, notesNode];
    f.service.list = async () => structuredClone(tree);
    f.service.reorder = async (parent, paths) => {
        f.calls.push(['reorder', parent, paths]);
        const siblings = parent ? nested.children : tree;
        siblings.sort((a, b) => paths.indexOf(a.path) - paths.indexOf(b.path));
    };
    await f.component.refreshTree();
    await f.component.select(helpNode);
    f.component.draft = 'Keep draft';
    f.component.treeControl.expand(f.component.visibleNodes[1]);
    await f.component.reorder(reorderEvent(f.component.visibleNodes, 0, 2));
    await f.component.reorder(reorderEvent(f.component.visibleNodes, 2, 0));
    await f.component.reorder(reorderEvent(f.component.visibleNodes, 2, 1));
    assert.deepEqual(
        f.component.visibleNodes.map(node => node.path),
        ['SKILL.md', 'notes.md', 'nested'],
    );
    const directory = f.component.visibleNodes[2];
    assert.equal(f.component.treeControl.isExpanded(directory), true);
    await f.component.reorder(reorderEvent(directory.children, 1, 0));
    assert.deepEqual(
        f.calls.filter(call => call[0] === 'reorder'),
        [
            ['reorder', '', ['SKILL.md', 'notes.md', 'nested']],
            ['reorder', 'nested', ['nested/second.md', 'nested/help.md']],
        ],
    );
    assert.equal(f.component.draft, 'Keep draft');
    assert.equal(f.component.openPath, 'nested/help.md');
    assert.equal(
        f.calls.some(call => ['confirm', 'save', 'rename'].includes(call[0])),
        false,
    );
});

test('拖出列表、跨级、未改变位置与忙碌期间均不保存，失败后保留原树和草稿', async () => {
    const f = fixture();
    const entries = await f.service.list();
    f.service.list = async () => [...entries, notesNode];
    await f.component.refreshTree();
    const nodes = f.component.visibleNodes;
    const event = reorderEvent(nodes, 1, 2);
    await f.component.reorder({ ...event, isPointerOverContainer: false });
    await f.component.reorder({ ...event, previousContainer: { data: nodes } });
    await f.component.reorder(reorderEvent(nodes, 0, 0));
    await f.component.reorder(reorderEvent([rootNode, helpNode], 0, 1));
    f.component.busy = true;
    await f.component.reorder(event);
    f.component.busy = false;
    assert.equal(
        f.calls.some(call => call[0] === 'reorder'),
        false,
    );
    f.component.draft = 'Keep draft';
    f.service.reorder = async () => {
        throw new Error('排序冲突');
    };
    await f.component.reorder(event);
    assert.equal(f.component.error, '排序冲突');
    assert.equal(f.component.draft, 'Keep draft');
    assert.deepEqual(
        f.component.visibleNodes.map(node => node.path),
        ['SKILL.md', 'nested', 'notes.md'],
    );
    assert.equal(f.component.busy, false);
});

test('搜索结果内拖动只重排可见节点，隐藏的同级节点保持原位', async () => {
    const f = fixture();
    f.service.list = async () =>
        ['keep-a.md', 'hidden.md', 'keep-b.md'].map(name => ({
            name,
            path: name,
            kind: 'file',
        }));
    await f.component.refreshTree();
    f.component.search = 'keep';
    f.component.applyFilter();
    await f.component.reorder(reorderEvent(f.component.visibleNodes, 1, 0));
    assert.deepEqual(
        f.calls.find(call => call[0] === 'reorder'),
        ['reorder', '', ['keep-b.md', 'hidden.md', 'keep-a.md']],
    );
});

/** 根据实际文档路径重建树，验证移动后的选中节点与目标目录展开状态。 */
function relocationFixture() {
    const f = fixture();
    const directories = new Set(['nested', 'nested/child', 'destination']);
    const parentOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')));
    f.service.list = async () => {
        const children = (parent: string): any[] => [
            ...[...directories]
                .filter(path => parentOf(path) === parent)
                .map(path => ({
                    path,
                    name: path.split('/').at(-1),
                    kind: 'directory',
                    children: children(path),
                })),
            ...[...f.documents.keys()]
                .filter(path => parentOf(path) === parent)
                .map(path => ({ path, name: path.split('/').at(-1), kind: 'file' })),
        ];
        return children('');
    };
    const rename = f.service.rename;
    f.service.rename = async (path, newPath, revision) => {
        await rename(path, newPath, revision);
        for (const directory of [...directories]) {
            if (directory === path || directory.startsWith(path + '/')) {
                directories.delete(directory);
                directories.add(newPath + directory.slice(path.length));
            }
        }
    };
    return f;
}

test('编辑文件仅更换上级目录也会移动，支持移入文件夹及返回根目录', async () => {
    const f = relocationFixture();
    await f.component.refreshTree();
    await f.component.select(helpNode);
    f.createResponse({ kind: 'file', name: 'help.md', parentPath: 'destination' });
    await f.component.beginEdit(helpNode);
    assert.deepEqual(f.calls.find(call => call[0] === 'rename')?.slice(0, 3), [
        'rename',
        'nested/help.md',
        'destination/help.md',
    ]);
    assert.equal(f.component.openPath, 'destination/help.md');
    assert.equal(f.component.draft, 'Original help');
    assert.ok(
        f.component.treeControl.expansionModel.selected.some(node => node.path === 'destination'),
    );
    f.createResponse({ kind: 'file', name: 'help.md', parentPath: '' });
    await f.component.beginEdit({ ...helpNode, path: 'destination/help.md' });
    assert.equal(f.component.openPath, 'help.md');
    assert.equal(f.documents.has('destination/help.md'), false);
});

test('编辑文件夹可同时改名和移动，搜索不缩减目录选项且保留当前子文件路径', async () => {
    const f = relocationFixture();
    await f.component.refreshTree();
    await f.component.select(helpNode);
    f.component.search = 'nested';
    f.component.applyFilter();
    f.createResponse({ kind: 'directory', name: 'renamed', parentPath: 'destination' });
    await f.component.beginEdit(nestedNode);
    const properties = f.calls.find(call => call[0] === 'modal')[1].componentInstance;
    assert.deepEqual(properties.parentDirectories, ['', 'destination']);
    assert.equal(f.component.openPath, 'destination/renamed/help.md');
    assert.equal(f.component.draft, 'Original help');
    assert.equal(f.documents.has('nested/help.md'), false);
});

test('编辑节点拒绝更换类型或移入自身后代，原路径不变时不写入也不丢弃草稿', async () => {
    const f = relocationFixture();
    await f.component.refreshTree();
    await f.component.select(helpNode);
    f.component.draft = 'Keep this draft';
    for (const request of [
        { kind: 'file' as const, name: 'help.md', parentPath: 'nested' },
        { kind: 'directory' as const, name: 'help.md', parentPath: '' },
        { kind: 'file' as const, name: 'help.md', parentPath: 'missing' },
    ]) {
        f.createResponse(request);
        await f.component.beginEdit(helpNode);
    }
    for (const parentPath of ['nested', 'nested/child']) {
        f.createResponse({ kind: 'directory', name: 'nested', parentPath });
        await f.component.beginEdit(nestedNode);
    }
    assert.equal(
        f.calls.some(call => ['rename', 'confirm'].includes(call[0])),
        false,
    );
    assert.equal(f.component.openPath, 'nested/help.md');
    assert.equal(f.component.draft, 'Keep this draft');
});

test('编辑弹窗返回目标父目录，未列出的上级目录不能提交', () => {
    const closed: any[] = [];
    const modal = new SkillCreateModalComponent({ close: value => closed.push(value) });
    modal.mode = 'edit';
    modal.kind = 'file';
    modal.originalName = 'help.md';
    modal.name = 'help';
    modal.parentDirectories = ['', 'destination'];
    modal.parentPath = 'missing';
    modal.confirm();
    assert.equal(closed.length, 0);
    modal.parentPath = 'destination';
    modal.confirm();
    assert.deepEqual(closed, [{ kind: 'file', name: 'help.md', parentPath: 'destination' }]);
});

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

test('旧技能未填信息时内容不变，填写后保存完整文件，预览只显示正文', async () => {
    const f = fixture();
    const ui = f.component;
    const body = '# 部署\n\n按步骤执行。\n';
    f.documents.set(helpNode.path, { content: body, revision: 'old-format' });
    await ui.select(helpNode);
    ui.editing = true;
    assert.deepEqual(ui.metadata, { name: '', description: '', keywords: '' });
    assert.equal(ui.dirty, false);
    await ui.save();
    assert.equal(
        f.calls.some(([op]) => op === 'save'),
        false,
    );

    ui.editMetadata('name', 'Docker 部署');
    ui.editMetadata('description', '在 Debian 主机安装 Docker');
    ui.editMetadata('keywords', '容器，docker, ');
    assert.equal(ui.metadata.keywords, '容器，docker, ');
    ui.editMetadata('keywords', '容器，docker, compose');
    assert.equal(ui.dirty, true);
    assert.ok(ui.draft.endsWith(body));
    assert.equal(f.documents.get(helpNode.path).content, body);
    await ui.save();
    assert.deepEqual(
        f.calls.find(([op]) => op === 'save'),
        ['save', helpNode.path, ui.draft, 'old-format'],
    );
    await ui.reloadFile();
    assert.deepEqual(ui.metadata, {
        name: 'Docker 部署',
        description: '在 Debian 主机安装 Docker',
        keywords: '容器, docker, compose',
    });
    assert.match(ui.previewHtml, /<h1>部署<\/h1>/);
    assert.doesNotMatch(ui.previewHtml, /Debian|compose|keywords|<hr/);
    assert.equal(ui.dirty, false);
});

test('直接编辑 Markdown 后表单同步，仅更新指定字段，冲突保留草稿，取消还原', async () => {
    const f = fixture();
    const ui = f.component;
    await ui.select(helpNode);
    ui.editing = true;
    ui.draft = '---\nname: DevOps\ncustom: keep-me\nkeywords: [docker, linux]\n---\n# Help';
    ui.updatePreview();
    assert.deepEqual(ui.metadata, { name: 'DevOps', description: '', keywords: 'docker, linux' });
    ui.editMetadata('description', '故障排查');
    assert.ok(ui.draft.includes('custom: keep-me'));
    assert.ok(ui.draft.includes('keywords: [docker, linux]'));
    const draft = ui.draft;
    f.conflict(true);
    await ui.save();
    assert.equal(ui.draft, draft);
    assert.equal(ui.metadata.description, '故障排查');
    f.approve(false);
    await ui.select(rootNode);
    assert.equal(ui.draft, draft);
    f.approve(true);
    await ui.cancelEdit();
    assert.deepEqual(ui.metadata, { name: '', description: '', keywords: '' });
    assert.equal(ui.draft, 'Original help');
    assert.equal(ui.dirty, false);
});

test('用途可换行，关键词内含逗号时保留原始列表供源码编辑', async () => {
    const ui = fixture().component;
    await ui.select(helpNode);
    ui.editing = true;
    ui.draft = '---\ndescription: |\n  第一步\n  第二步\n---\n# Help';
    ui.updatePreview();
    assert.equal(ui.metadata.description, '第一步\n第二步');
    ui.editMetadata('description', '第一步\n第二步\n第三步');
    ui.updatePreview();
    assert.equal(ui.metadata.description, '第一步\n第二步\n第三步');
    const raw = '---\nkeywords: ["one,two", "three"]\n---\n# Help';
    ui.draft = raw;
    ui.updatePreview();
    assert.equal(ui.metadata, null);
    ui.editMetadata('keywords', 'new');
    assert.equal(ui.draft, raw);
});

test('新建技能可填信息，指南与包含重复字段的文件头仅接受源码编辑', async () => {
    const f = fixture();
    const ui = f.component;
    f.createResponse({ kind: 'file', name: 'new.md' });
    await ui.create('');
    ui.editMetadata('name', 'New');
    assert.equal(ui.dirty, true);
    assert.match(ui.draft, /New/);
    const raw = '---\nname: first\nname: duplicate\n---\n# Test';
    ui.draft = raw;
    ui.updatePreview();
    assert.equal(ui.metadata, null);
    ui.editMetadata('name', 'Changed');
    assert.equal(ui.draft, raw);
    await ui.select(rootNode);
    ui.editing = true;
    assert.equal(ui.metadata, null);
    ui.editMetadata('name', 'Changed');
    assert.equal(ui.draft, '# Root');
});

test('指南按显示名和路径可搜索，禁用结构编辑；子目录同名文件仍可编辑和删除', async () => {
    const f = fixture();
    const ui = f.component;
    await ui.refreshTree();
    for (const query of ['使用指南', 'skill.md']) {
        ui.search = query;
        ui.applyFilter();
        assert.deepEqual(
            ui.visibleNodes.map(node => node.name),
            ['MCP使用指南'],
        );
    }
    await ui.select(ui.visibleNodes[0]);
    await ui.beginEdit(rootNode);
    await ui.removeNode(rootNode);
    assert.ok(!f.calls.some(call => ['confirm', 'rename', 'delete'].includes(call[0])));
    const nested = { name: 'SKILL.md', path: 'nested/SKILL.md', kind: 'file' };
    f.documents.set(nested.path, { content: 'nested', revision: 'nested-1' });
    await ui.select(nested);
    await ui.removeNode(nested);
    assert.ok(f.calls.some(call => call[0] === 'delete' && call[1] === nested.path));
});

test('恢复指南只确认一次，取消与版本冲突均保留草稿，成功后载入默认内容及新版本', async () => {
    const f = fixture();
    const ui = f.component;
    await ui.select(rootNode);
    ui.editing = true;
    ui.draft = 'Unsaved';
    f.approve(false);
    await ui.restoreGuide();
    assert.equal(ui.draft, 'Unsaved');
    assert.equal(ui.editing, true);
    assert.match(f.calls.find(call => call[0] === 'confirm')[2], /未保存|unsaved/i);
    assert.ok(!f.calls.some(call => call[0] === 'restoreGuide'));
    f.approve(true);
    f.documents.set('SKILL.md', { content: 'External update', revision: 'external-2' });
    await ui.restoreGuide();
    assert.deepEqual(
        f.calls.find(call => call[0] === 'restoreGuide'),
        ['restoreGuide', 'root-1'],
    );
    assert.equal(ui.error, 'revision conflict');
    assert.equal(ui.draft, 'Unsaved');
    await ui.reloadFile();
    ui.draft = 'Another draft';
    const count = f.calls.filter(call => call[0] === 'confirm').length;
    await Promise.all([ui.restoreGuide(), ui.restoreGuide()]);
    assert.equal(f.calls.filter(call => call[0] === 'confirm').length, count + 1);
    assert.equal(ui.draft, '# Default guide');
    assert.equal(ui.dirty, false);
    assert.equal(ui.editing, false);
    ui.draft = 'After restore';
    await ui.save();
    assert.equal(f.calls.find(call => call[0] === 'save')[3], 'restored-2');
});

test('右键恢复未打开的指南使用磁盘版本并保留当前文件的编辑状态', async () => {
    const f = fixture();
    const ui = f.component;
    await ui.select(helpNode);
    ui.editing = true;
    ui.draft = 'Keep this draft';
    f.documents.set('SKILL.md', { content: 'Latest guide', revision: 'current-guide' });
    await ui.restoreGuide();
    assert.deepEqual(
        f.calls.find(call => call[0] === 'restoreGuide'),
        ['restoreGuide', 'current-guide'],
    );
    assert.doesNotMatch(f.calls.find(call => call[0] === 'confirm')[2], /未保存|unsaved/i);
    assert.equal(f.documents.get('SKILL.md')?.content, '# Default guide');
    assert.equal(ui.openPath, helpNode.path);
    assert.equal(ui.isSelected(helpNode), true);
    assert.equal(ui.editing, true);
    assert.equal(ui.draft, 'Keep this draft');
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

test('异步读取完成后在 Angular 区域内解除忙碌，选中与预览同时就绪', async () => {
    const { component } = fixture();
    const rendered: unknown[] = [];
    (component as any).zone.run = (action: () => void) => {
        action();
        rendered.push([component.busy, component.isSelected(rootNode), component.previewHtml]);
    };
    await component.select(rootNode);
    assert.deepEqual(rendered, [[false, true, '<h1>Root</h1>\n']]);
});

test('拒绝丢弃草稿时切换、重新载入和新建文件均不替换编辑区', async () => {
    const f = fixture();
    const ui = f.component;
    await ui.select(rootNode);
    ui.draft = 'unsaved';
    f.approve(false);
    await ui.select(helpNode);
    await ui.reloadFile();
    f.createResponse({ kind: 'file', name: 'new.md' });
    await ui.create('');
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
    assert.equal(ui.visibleNodes[0].path, 'nested');
    assert.equal(ui.visibleNodes[0].children[0].path, 'nested/help.md');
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

test('隐藏技能根节点，空白区域可打开新建，忙碌或无效父目录时不开弹窗', async () => {
    const f = fixture();
    const ui = f.component;
    await ui.refreshTree();
    assert.deepEqual(
        ui.visibleNodes.map(node => node.path),
        ['SKILL.md', 'nested'],
    );
    assert.equal(
        ui.visibleNodes.some(node => node.path === ''),
        false,
    );
    await ui.create('');
    assert.equal(f.calls.find(call => call[0] === 'modal')[1].componentInstance.parentPath, '');
    assert.equal(
        f.calls.some(call => ['rename', 'delete', 'confirm'].includes(call[0])),
        false,
    );
    await ui.create(helpNode.path);
    ui.busy = true;
    await ui.create(nestedNode.path);
    assert.equal(f.calls.filter(call => call[0] === 'modal').length, 1);
    const page = fs.readFileSync(
        projectPath('src/components/settings/skillsTab.component.ts'),
        'utf8',
    );
    assert.match(page, /\[cdkContextMenuTriggerFor\]="treeBackgroundMenu"/);
    assert.doesNotMatch(page, /expandAll|skills\.collapseAll|beginCreate|submitOperation/);
});

test('仅有SKILL.md时直接显示文件，取消新建保留草稿且不写入', async () => {
    const f = fixture();
    f.service.list = async () => [rootNode];
    await f.component.refreshTree();
    assert.equal(f.component.visibleNodes.length, 1);
    assert.equal(f.component.visibleNodes[0].path, 'SKILL.md');
    await f.component.select(rootNode);
    f.component.draft = 'Preserved draft';
    await f.component.create('');
    assert.equal(f.component.draft, 'Preserved draft');
    assert.equal(f.component.openPath, 'SKILL.md');
    assert.equal(f.component.busy, false);
    assert.equal(
        f.calls.some(call => ['createFile', 'createDirectory', 'confirm'].includes(call[0])),
        false,
    );
});

test('新建默认使用右键位置，文件进入编辑区而新建文件夹保留当前草稿', async () => {
    const f = fixture();
    await f.component.refreshTree();
    f.createResponse({ kind: 'file', name: 'root-note.md' });
    await f.component.create('');
    assert.deepEqual(
        f.calls.find(call => call[0] === 'createFile'),
        ['createFile', 'root-note.md'],
    );
    assert.equal(f.calls.find(call => call[0] === 'modal')[1].componentInstance.parentPath, '');
    assert.equal(f.component.openPath, 'root-note.md');
    assert.equal(f.component.editing, true);
    f.component.draft = 'root-note draft';
    f.createResponse({ kind: 'directory', name: 'examples' });
    await f.component.create(nestedNode.path);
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
    await f.component.create(nestedNode.path);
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
        [' 示例大学 ', '示例大学.md'],
        ['file.txt', 'file.txt.md'],
        ['技能.md', '技能.md'],
        ['  Note.MD  ', 'Note.MD'],
    ]) {
        modal.name = input;
        modal.confirm();
        assert.deepEqual(closed.at(-1), { kind: 'file', name: expected, parentPath: '' });
    }
    modal.kind = 'directory';
    modal.name = ' examples ';
    modal.parentDirectories = ['', 'nested'];
    modal.parentPath = 'missing';
    modal.confirm();
    assert.ok(modal.error);
    assert.equal(closed.length, 4);
    modal.parentPath = 'nested';
    modal.confirm();
    assert.deepEqual(closed.at(-1), { kind: 'directory', name: 'examples', parentPath: 'nested' });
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
                //noinspection JSUnusedGlobalSymbols
                removeEventListener: (type, callback) => {
                    assert.equal(listeners.get(type), callback);
                    listeners.delete(type);
                    removed.push(type);
                },
            },
            //noinspection JSUnusedGlobalSymbols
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
    let observed: unknown = undefined;
    let disconnected = false;
    Object.defineProperty(globalThis, 'ResizeObserver', {
        configurable: true,
        value: class {
            constructor(action: () => void) {
                callback = action;
            }
            //noinspection JSUnusedGlobalSymbols
            observe(element: any) {
                observed = element;
            }
            //noinspection JSUnusedGlobalSymbols
            disconnect() {
                disconnected = true;
            }
        },
    });
    try {
        const ui = fixture().component;
        let width = 900;
        //noinspection JSUnusedGlobalSymbols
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

test('编辑和删除携带用户开始操作时的目录revision快照', async () => {
    const f = fixture();
    const directory = { ...nestedNode, revision: 'before-rename' };
    f.createResponse({ kind: 'directory', name: 'renamed' });
    const renaming = f.component.beginEdit(directory);
    directory.revision = 'after-rename-prompt';
    await renaming;
    assert.deepEqual(
        f.calls.find(call => call[0] === 'rename'),
        ['rename', 'nested', 'renamed', 'before-rename'],
    );
    directory.revision = 'before-delete';
    const pending = f.component.removeNode(directory);
    directory.revision = 'after-delete-prompt';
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
    settings.zone = { run: action => action() };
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

test('文件编辑弹窗预填父目录与原名，取消或拒绝丢稿均不写入', async () => {
    const f = fixture();
    await f.component.select(helpNode);
    f.component.draft = 'Keep my draft';
    await f.component.beginEdit(helpNode);
    const properties = f.calls.find(call => call[0] === 'modal')[1].componentInstance;
    assert.deepEqual(properties, {
        mode: 'edit',
        parentPath: 'nested',
        parentDirectories: ['', 'nested'],
        name: 'help',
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
    await f.component.beginEdit(helpNode);
    assert.equal(f.component.draft, 'Keep my draft');
    assert.equal(f.component.openPath, 'nested/help.md');
    assert.equal(
        f.calls.some(call => call[0] === 'rename'),
        false,
    );
    assert.equal(f.component.busy, false);
});

test('确认文件编辑只执行一次，文件夹编辑同步当前子文件路径', async () => {
    const f = fixture();
    await f.component.select(helpNode);
    f.component.draft = 'Draft to discard';
    f.createResponse({ kind: 'file', name: 'renamed.md' });
    await Promise.all([f.component.beginEdit(helpNode), f.component.beginEdit(helpNode)]);
    assert.equal(f.calls.filter(call => call[0] === 'rename').length, 1);
    assert.equal(f.component.openPath, 'nested/renamed.md');
    assert.equal(f.component.draft, 'Original help');
    f.createResponse({ kind: 'directory', name: 'renamed-folder' });
    await f.component.beginEdit({ ...nestedNode, revision: 'folder-1' });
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

test('编辑模式保留名称校验与类型，页头的新建按钮与树右键使用同一流程', () => {
    const closed: any[] = [];
    const modal = new SkillCreateModalComponent({ close: value => closed.push(value) });
    modal.mode = 'edit';
    modal.kind = 'file';
    modal.originalName = 'Help.MD';
    assert.equal(modal.fileSuffix, '.MD');
    modal.name = 'bad/path';
    modal.confirm();
    assert.equal(closed.length, 0);
    modal.name = ' renamed ';
    modal.confirm();
    assert.deepEqual(closed[0], { kind: 'file', name: 'renamed.MD', parentPath: '' });
    modal.name = 'project.v1.md';
    modal.confirm();
    assert.equal(closed.at(-1).name, 'project.v1.MD');
    modal.originalName = 'release.md.MD';
    modal.name = 'release.md';
    modal.confirm();
    assert.equal(closed.at(-1).name, 'release.md.MD');
    modal.kind = 'directory';
    assert.equal(modal.fileSuffix, '');
    modal.name = 'renamed-folder';
    modal.confirm();
    assert.deepEqual(closed.at(-1), { kind: 'directory', name: 'renamed-folder', parentPath: '' });
    const modalSource = fs.readFileSync(
        projectPath('src/components/skillCreateModal.component.ts'),
        'utf8',
    );
    assert.match(modalSource, /\*ngIf="mode === 'create'"/);
    assert.match(modalSource, /mode === 'edit' \? 'skills.edit' : 'skills.create'/);
    const page = fs.readFileSync(
        projectPath('src/components/settings/skillsTab.component.ts'),
        'utf8',
    );
    const heading = page.slice(
        page.indexOf('<header class="mcp-page-head">'),
        page.indexOf('</header>'),
    );
    assert.match(heading, /\(click\)="create\(''\)"/);
    assert.match(heading, /skills\.create/);
    const toolbar = page.slice(
        page.indexOf('<div class="mcp-skills-tree-toolbar">'),
        page.indexOf('<div class="mcp-skills-tree-search">'),
    );
    assert.match(toolbar, /skills\.files[\s\S]*\(click\)="refreshTree\(\)"/);
    assert.equal(toolbar.match(/<button\b/g)?.length, 1, '文件树工具栏只保留刷新按钮');
    assert.doesNotMatch(toolbar, /ngbDropdown|skills\.moreActions|skills\.create/);
    assert.match(page, /\(cdkMenuItemTriggered\)="create\(''\)"/);
    assert.match(page, /\(cdkMenuItemTriggered\)="removeNode\(node\)"/);
    assert.match(page, /\(cdkMenuItemTriggered\)="restoreGuide\(\)"/);
    assert.doesNotMatch(page, /\(click\)="restoreGuide\(\)"/);
    assert.doesNotMatch(
        page,
        /mcp-skills-inline-form|operationName|submitRename|expandAll|skills\.collapseAll/,
    );
});

test('根目录新建直接展示新项，子目录新建后展开当前可见父节点', async () => {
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
    f.createResponse({ kind: 'directory', name: 'created-at-root' });
    await f.component.create('');
    assert.ok(f.component.visibleNodes.some(node => node.path === 'created-at-root'));
    assert.equal(
        f.component.visibleNodes.some(node => node.path === ''),
        false,
    );
    const nested = f.component.visibleNodes.find(node => node.path === 'nested');
    assert.equal(f.component.treeControl.isExpanded(nested), false);
    await f.component.select(nested);
    assert.equal(f.component.treeControl.isExpanded(nested), true);
    assert.equal(f.component.isSelected(nested), false);
    await f.component.select(nested);
    assert.equal(f.component.treeControl.isExpanded(nested), false);
    f.createResponse({ kind: 'directory', name: 'created-inside', parentPath: 'nested' });
    await f.component.create('created-at-root');
    const modal = f.calls.filter(call => call[0] === 'modal').at(-1)[1].componentInstance;
    assert.equal(modal.parentPath, 'created-at-root');
    assert.deepEqual(modal.parentDirectories, ['', 'nested', 'created-at-root']);
    const refreshedNested = f.component.visibleNodes.find(node => node.path === 'nested');
    assert.notEqual(refreshedNested, nested);
    assert.equal(f.component.treeControl.isExpanded(refreshedNested), true);
    assert.ok(refreshedNested.children.some(node => node.path === 'nested/created-inside'));
});

test('右键操作针对菜单节点，并保留无关文件的选中状态和草稿', async () => {
    const f = fixture();
    const ui = f.component;
    await ui.refreshTree();
    await ui.select(rootNode);
    ui.draft = 'Keep this draft';
    await ui.create(nestedNode.path);
    const createModal = f.calls.find(call => call[0] === 'modal')[1];
    assert.equal(createModal.componentInstance.parentPath, 'nested');
    await ui.beginEdit(helpNode);
    const editModal = f.calls.filter(call => call[0] === 'modal').at(-1)[1];
    assert.equal(editModal.componentInstance.originalName, 'help.md');
    await ui.removeNode(helpNode);
    assert.deepEqual(f.calls.find(call => call[0] === 'delete')?.slice(0, 2), [
        'delete',
        'nested/help.md',
    ]);
    assert.equal(ui.isSelected(rootNode), true);
    assert.equal(ui.draft, 'Keep this draft');
    const size = f.calls.length;
    await ui.beginEdit(rootNode);
    await ui.removeNode(rootNode);
    assert.equal(f.calls.length, size);
});

test('删除文件和文件夹使用不同提示，文件提示不包含目录内容说明', async () => {
    const file = fixture();
    file.approve(false);
    await file.component.removeNode(helpNode);
    const filePrompt = file.calls.find(call => call[0] === 'confirm');
    assert.equal(filePrompt[1], 'skills.deleteFileTitle');
    assert.match(filePrompt[2], /nested\/help\.md/);
    assert.doesNotMatch(filePrompt[2], /文件夹|folder|全部|contents/);
    const folder = fixture();
    folder.approve(false);
    await folder.component.removeNode(nestedNode);
    const folderPrompt = folder.calls.find(call => call[0] === 'confirm');
    assert.equal(folderPrompt[1], 'skills.deleteFolderTitle');
    assert.match(folderPrompt[2], /nested/);
    assert.match(folderPrompt[2], /全部内容|all its contents/);
});

test('只高亮当前打开的文件，点击文件夹不改变高亮', async () => {
    const f = fixture();
    await f.component.refreshTree();
    const file = f.component.visibleNodes.find(node => node.kind === 'file');
    const directory = f.component.visibleNodes.find(node => node.kind === 'directory');
    const child = directory.children[0];
    const nodes = [file, directory, child];
    assert.equal(nodes.filter(node => f.component.isSelected(node)).length, 0);
    await f.component.select(directory);
    assert.deepEqual(
        nodes.map(node => f.component.isSelected(node)),
        [false, false, false],
    );
    await f.component.select(child);
    assert.deepEqual(
        nodes.map(node => f.component.isSelected(node)),
        [false, false, true],
    );
    await f.component.select(directory);
    assert.deepEqual(
        nodes.map(node => f.component.isSelected(node)),
        [false, false, true],
    );
    const page = fs.readFileSync(
        projectPath('src/components/settings/skillsTab.component.ts'),
        'utf8',
    );
    assert.match(
        page,
        /\[attr\.aria-selected\]="node.kind === 'file' \? isSelected\(node\) : null"/,
    );
    assert.equal((page.match(/\[class\.selected\]="isSelected\(node\)"/g) || []).length, 1);
    assert.match(
        page,
        /\.mcp-skills-tree-row > \.btn\s*\{[^}]*border: 0 !important;[^}]*box-shadow: none !important;/,
    );
    assert.match(page, /\.mcp-skills-tree-row > \.btn:focus-visible\s*\{/);
    assert.match(page, /\.mcp-skills-tree-row\.selected\s*\{[^}]*border-left-color:/);
    assert.doesNotMatch(page, /\.selected\s+\.mcp-skills-tree-row/);
});
