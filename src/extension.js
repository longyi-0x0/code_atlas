'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vscode = require('vscode');
const { buildDiagrams } = require('./diagram');
const { C4Error, canonicalPath } = require('./model');

const editorType = 'codeAtlas.diagram';

function watchFile(filename, update) {
  let directory = path.dirname(filename);
  while (!fs.existsSync(directory) && directory !== path.dirname(directory)) directory = path.dirname(directory);
  const pattern = path.relative(directory, filename).split(path.sep).join('/')
    .replace(/[?*\[\]{}]/g, character => '[' + character + ']');
  const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(directory, pattern));
  watcher.onDidChange(update);
  watcher.onDidCreate(update);
  watcher.onDidDelete(update);
  return watcher;
}

function locationLabel(filename, offset, source) {
  const lines = source.slice(0, offset).split(/\r\n|\r|\n/);
  return `${filename} · 第 ${lines.length} 行，第 ${lines.at(-1).length + 1} 列`;
}

function activate(context) {
  const media = vscode.Uri.joinPath(context.extensionUri, 'media');
  const output = vscode.window.createOutputChannel('Code Atlas');
  const panels = new Map();
  const pending = new Map();
  const fileOf = document => canonicalPath(document.uri.fsPath);

  async function openEntry(filename, navigation, column, preferred) {
    const candidates = panels.get(filename);
    const target = candidates?.has(preferred) ? preferred
      : [...(candidates ?? [])].find(editor => editor.panel.viewColumn === column) ?? candidates?.values().next().value;
    if (target) {
      target.navigate(navigation);
      target.panel.reveal();
      return;
    }
    pending.set(filename, navigation);
    try {
      await vscode.commands.executeCommand('vscode.openWith', vscode.Uri.file(filename), editorType, column);
    } catch (error) {
      if (pending.get(filename) === navigation) pending.delete(filename);
      throw error;
    }
  }

  const provider = {
    resolveCustomTextEditor(document, panel) {
      const { webview } = panel;
      const filename = fileOf(document);
      const editors = panels.get(filename) ?? new Set();
      panels.set(filename, editors);
      const watchers = new Map();
      let navigation = pending.get(filename) ?? { origins: [] };
      pending.delete(filename);
      webview.options = { enableScripts: true, localResourceRoots: [media] };
      webview.html = page(webview, media);

      let ready = false;
      let refresh;
      let version = 0;
      let snapshot;
      let diagnostics = [];
      let hasError = false;
      let externalNodes = new Map();
      let observed = new Set();
      let focus = navigation.focus;

      const editor = { panel, navigate };
      editors.add(editor);

      function navigate(next) {
        navigation = next;
        focus = next.focus;
        if (ready) update();
      }

      function update() {
        if (!ready) return;
        const sources = new Map([[filename, document.getText()]]);
        const dependencies = new Set();
        const watched = new Set();
        const open = new Map(vscode.workspace.textDocuments.filter(doc => doc.uri.scheme === 'file')
          .map(doc => [fileOf(doc), doc]));
        diagnostics = [];
        hasError = false;
        const label = item => locationLabel(item.filename, item.offset, sources.get(item.filename) ?? '');
        let message;
        let valid = false;
        try {
          const model = buildDiagrams(sources.get(filename), {
            filename,
            readFile(target) {
              if (document.uri.scheme !== 'file') throw new Error('请先将入口保存为本地 .c4 文件');
              const source = open.get(target)?.getText() ?? fs.readFileSync(target, 'utf8');
              sources.set(target, source);
              return source;
            },
            onDependency(requested, canonical) {
              dependencies.add(requested);
              dependencies.add(canonical);
              watched.add(requested);
              watched.add(canonical);
            },
          });
          valid = true;
          externalNodes = new Map(model.atlas.wide.nodes.filter(node => node.hasSourceModel)
            .map(node => [node.id, node]));
          const selected = focus && model.atlas.wide.nodes.find(node =>
            node.filename === filename && node.sourcePath === focus);
          focus = undefined;
          diagnostics = model.warnings;
          const warnings = diagnostics.map(item => ({ message: item.message, location: label(item) }));
          message = { type: 'diagram', ...model, warnings, focus: selected?.id, version: ++version };
          snapshot = sources;
        } catch (error) {
          hasError = true;
          if (error instanceof C4Error) {
            diagnostics = [error, ...error.related];
            message = {
              type: 'error', message: error.message, location: label(error),
              related: error.related.map(item => ({ label: item.label, location: label(item) })),
            };
          } else {
            output.appendLine(error.stack ?? String(error));
            message = { type: 'error', message: '渲染失败。详细信息见 Code Atlas 输出面板。' };
          }
        }
        if (valid) {
          observed = dependencies;
          for (const [target, watcher] of watchers) {
            if (watched.has(target)) continue;
            watcher.dispose();
            watchers.delete(target);
          }
        } else {
          for (const target of dependencies) observed.add(target);
        }
        if (document.uri.scheme === 'file') {
          for (const target of watched) {
            if (target !== filename && !watchers.has(target)) watchers.set(target, watchFile(target, queueUpdate));
          }
        }
        void webview.postMessage({ ...message, canReturn: !!navigation.origins.length });
      }

      function queueUpdate() {
        clearTimeout(refresh);
        refresh = setTimeout(update, 160);
      }

      function dependencyChanged(doc) {
        if (doc === document || doc.uri.scheme === 'file' && observed.has(fileOf(doc))) queueUpdate();
      }

      const tracking = [
        vscode.workspace.onDidChangeTextDocument(event => {
          if (event.contentChanges.length) dependencyChanged(event.document);
        }),
        vscode.workspace.onDidOpenTextDocument(dependencyChanged),
        vscode.workspace.onDidCloseTextDocument(dependencyChanged),
      ];
      const messages = webview.onDidReceiveMessage(async (message) => {
        try {
          if (message.type === 'ready') {
            ready = true;
            update();
          } else if (message.type === 'source') {
            const current = message.version === version && !hasError;
            const issue = (hasError || current) && Number.isSafeInteger(message.issue) ? diagnostics[message.issue] : undefined;
            const target = issue?.filename ?? (current && snapshot?.has(message.filename) ? message.filename : filename);
            const doc = target === filename ? document : await vscode.workspace.openTextDocument(vscode.Uri.file(target));
            const offset = issue?.offset ?? (current && snapshot?.get(target) === doc.getText() ? message.offset : undefined);
            const position = Number.isSafeInteger(offset) ? doc.positionAt(offset) : undefined;
            const end = position && Number.isSafeInteger(issue?.end ?? message.end)
              ? doc.positionAt(issue?.end ?? message.end) : position;
            const existing = vscode.window.visibleTextEditors.find(editor => editor.document === doc);
            await vscode.window.showTextDocument(doc, {
              viewColumn: existing?.viewColumn ?? vscode.ViewColumn.Beside,
              selection: position && new vscode.Range(position, end),
            });
          } else if (message.type === 'enterSource' && message.version === version && !hasError) {
            const node = externalNodes.get(message.id);
            if (node) await openEntry(node.filename, {
              focus: node.sourcePath,
              origins: [{ filename, editor }, ...navigation.origins].slice(0, 50),
            }, panel.viewColumn);
          } else if (message.type === 'returnEntry' && navigation.origins.length) {
            const [origin, ...origins] = navigation.origins;
            await openEntry(origin.filename, { origins }, panel.viewColumn, origin.editor);
          }
        } catch (error) {
          output.appendLine(error.stack ?? String(error));
          void vscode.window.showErrorMessage('Code Atlas 无法打开源文件。详细信息见 Code Atlas 输出面板。');
        }
      });
      panel.onDidDispose(() => {
        ready = false;
        clearTimeout(refresh);
        for (const subscription of tracking) subscription.dispose();
        for (const watcher of watchers.values()) watcher.dispose();
        editors.delete(editor);
        if (!editors.size) panels.delete(filename);
        messages.dispose();
      });
    },
  };

  context.subscriptions.push(
    output,
    vscode.window.registerCustomEditorProvider(editorType, provider, {
      webviewOptions: { retainContextWhenHidden: true },
    }),
  );
}

function page(webview, media) {
  const resource = name => webview.asWebviewUri(vscode.Uri.joinPath(media, name));
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src ${webview.cspSource}; script-src ${webview.cspSource};">
  <link rel="stylesheet" href="${resource('diagram.css')}">
  <title>Code Atlas</title>
</head>
<body>
  <main>
    <svg id="canvas" role="group" aria-label="C4 架构图" tabindex="-1"></svg>
    <header class="toolbar">
      <button id="navigator" class="surface" aria-label="浏览架构目录" aria-controls="directory" aria-expanded="false">
        <span id="logo" data-icon="layers"></span>
        <span class="title"><strong id="workspace">Code Atlas</strong><span id="view-name">系统全景</span></span>
        <span data-icon="down"></span>
      </button>
      <nav class="modes surface" id="modes" aria-label="视图" hidden>
        <button id="structure" data-icon="structure" aria-label="架构图" title="架构图">架构图</button>
        <button id="dynamic" data-icon="play" aria-label="动态图" title="动态图">动态图</button>
        <button id="deployment" data-icon="cloud" aria-label="部署图" title="部署图">部署图</button>
      </nav>
      <div class="actions surface">
        <button id="search" data-icon="search" aria-label="搜索模型" aria-controls="directory" aria-expanded="false" title="搜索模型 (/)">搜索<kbd>/</kbd></button>
        <button id="source" data-icon="code" aria-label="打开源码" title="并排打开模型源码">源码</button>
      </div>
    </header>
    <div class="navigation">
      <button id="return-entry" class="surface" data-icon="back" hidden>返回原入口</button>
      <div id="history" class="surface" role="group" aria-label="浏览历史" hidden>
        <button id="history-back" data-icon="left" title="返回上一处 ([)" aria-label="返回上一处" aria-keyshortcuts="[" disabled></button>
        <button id="history-forward" data-icon="right" title="前往下一处 (])" aria-label="前往下一处" aria-keyshortcuts="]" disabled></button>
      </div>
      <nav id="trail" class="surface" aria-label="当前位置" hidden></nav>
    </div>
    <nav id="levels" class="surface" aria-label="架构层级" hidden></nav>
    <section id="directory" class="surface popover" aria-label="架构目录" hidden>
      <label class="input-row" data-icon="search">
        <input id="filter" type="search" placeholder="搜索节点、关系、协议或视图" aria-label="搜索节点、关系、协议或视图" aria-controls="results">
        <kbd>Esc</kbd>
      </label>
      <div id="result-status" role="status"></div>
      <div id="results"></div>
    </section>
    <section id="choices" class="surface popover" aria-label="选择聚焦范围" hidden></section>
    <aside id="inspector" class="surface popover" aria-label="详情" hidden></aside>
    <div id="message" class="surface" role="status">正在读取模型…</div>
    <button id="recenter" class="surface" data-icon="fit" hidden>内容已移出画面，回到全景</button>
    <footer>
      <div id="scale" aria-label="比例尺" title="画布单位随缩放变化">
        <div id="ruler"></div><span id="distance"></span>
      </div>
      <div id="legend" hidden>
        <span><i></i>同步调用</span><span><i class="dashed"></i>异步消息</span>
      </div>
      <div id="hint"><span data-icon="pointer">点击聚焦</span><span>滚轮缩放</span><span>拖动平移</span></div>
      <div class="zoom surface" id="zoom" role="group" aria-label="画布缩放" hidden>
        <button id="zoom-out" data-icon="minus" aria-label="缩小" title="缩小 (−)"></button>
        <button id="ratio" title="回到全景 (0)" aria-label="回到全景">100%</button>
        <button id="zoom-in" data-icon="plus" aria-label="放大" title="放大 (+)"></button>
        <button id="fit" data-icon="fit" aria-label="适应当前范围" title="适应当前范围 (F)"></button>
      </div>
    </footer>
    <div id="story" class="surface" hidden>
      <button id="prev" data-icon="left" title="上一步 (←)" aria-label="上一步"></button>
      <button id="step" aria-label="选择交互步骤"></button>
      <button id="next" data-icon="right" title="下一步 (→)" aria-label="下一步"></button>
      <span id="step-status" class="sr-only" role="status"></span>
    </div>
  </main>
  <script src="${resource('atlas.js')}"></script>
  <script src="${resource('glyphs.js')}"></script>
  <script src="${resource('search.js')}"></script>
  <script src="${resource('render.js')}"></script>
  <script src="${resource('diagram.js')}"></script>
</body>
</html>`;
}

module.exports = { activate };
