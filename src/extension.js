'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vscode = require('vscode');
const { buildDiagrams } = require('./diagram');
const { C4Error, canonicalPath } = require('./model');
const { webviewPage, standalonePage } = require('./page');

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

  function readModel(document, filename, sources, onDependency) {
    sources.set(filename, document.getText());
    const open = new Map(vscode.workspace.textDocuments.filter(doc => doc.uri.scheme === 'file')
      .map(doc => [fileOf(doc), doc]));
    return buildDiagrams(sources.get(filename), {
      filename,
      readFile(target) {
        if (document.uri.scheme !== 'file') throw new Error('请先将入口保存为本地 .c4 文件');
        const source = open.get(target)?.getText() ?? fs.readFileSync(target, 'utf8');
        sources.set(target, source);
        return source;
      },
      onDependency,
    });
  }

  async function exportHtml(uri) {
    if (uri?.scheme !== 'file' || !/\.c4$/i.test(uri.path)) return;
    const sources = new Map();
    try {
      const destination = await vscode.window.showSaveDialog({
        title: '导出为单文件 HTML',
        defaultUri: uri.with({ path: uri.path.replace(/\.c4$/i, '.html') }),
        filters: { HTML: ['html', 'htm'] },
        saveLabel: '导出',
      });
      if (!destination) return;
      if (!/\.html?$/i.test(destination.path)) {
        void vscode.window.showErrorMessage('请使用 .html 或 .htm 文件名导出。');
        return;
      }
      const document = await vscode.workspace.openTextDocument(uri);
      const model = readModel(document, fileOf(document), sources);
      const html = await standalonePage(model, media.fsPath);
      await vscode.workspace.fs.writeFile(destination, Buffer.from(html, 'utf8'));
      void vscode.window.showInformationMessage(`已导出 ${path.basename(destination.path)}。`);
    } catch (error) {
      if (error instanceof C4Error) {
        const location = locationLabel(error.filename, error.offset, sources.get(error.filename) ?? '');
        void vscode.window.showErrorMessage(`${location} · ${error.message}`);
      } else {
        output.appendLine(error.stack ?? String(error));
        void vscode.window.showErrorMessage('无法导出 HTML。详细信息见 Code Atlas 输出面板。');
      }
    }
  }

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
      webview.html = webviewPage(name => webview.asWebviewUri(vscode.Uri.joinPath(media, name)), webview.cspSource);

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
        const sources = new Map();
        const dependencies = new Set();
        const watched = new Set();
        diagnostics = [];
        hasError = false;
        const label = item => locationLabel(item.filename, item.offset, sources.get(item.filename) ?? '');
        let message;
        let valid = false;
        try {
          const model = readModel(document, filename, sources, (requested, canonical) => {
            dependencies.add(requested);
            dependencies.add(canonical);
            watched.add(requested);
            watched.add(canonical);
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
    vscode.commands.registerCommand('codeAtlas.exportHtml', exportHtml),
    vscode.window.registerCustomEditorProvider(editorType, provider, {
      webviewOptions: { retainContextWhenHidden: true },
    }),
  );
}

module.exports = { activate };
