'use strict';

const vscode = require('vscode');
const { buildDiagrams } = require('./diagram');
const { C4Error } = require('./model');

function activate(context) {
  const media = vscode.Uri.joinPath(context.extensionUri, 'media');
  const output = vscode.window.createOutputChannel('Code Atlas');

  const provider = {
    resolveCustomTextEditor(document, panel) {
      const { webview } = panel;
      webview.options = { enableScripts: true, localResourceRoots: [media] };
      webview.html = page(webview, media);

      let ready = false;
      let refresh;
      let errorPosition;

      function update() {
        if (!ready) return;
        errorPosition = undefined;
        try {
          void webview.postMessage({ type: 'diagram', ...buildDiagrams(document.getText()) });
        } catch (error) {
          if (error instanceof C4Error) {
            errorPosition = document.positionAt(error.offset);
            void webview.postMessage({
              type: 'error',
              message: error.message,
              location: `第 ${errorPosition.line + 1} 行，第 ${errorPosition.character + 1} 列`,
            });
          } else {
            output.appendLine(error.stack ?? String(error));
            void webview.postMessage({ type: 'error', message: '渲染失败。详细信息见 Code Atlas 输出面板。' });
          }
        }
      }

      const changes = vscode.workspace.onDidChangeTextDocument((event) => {
        if (event.document !== document || !event.contentChanges.length) return;
        clearTimeout(refresh);
        refresh = setTimeout(update, 160);
      });
      const messages = webview.onDidReceiveMessage(async (message) => {
        if (message.type === 'ready') {
          ready = true;
          update();
        } else if (message.type === 'source') {
          const position = errorPosition;
          await vscode.window.showTextDocument(document, {
            viewColumn: vscode.ViewColumn.Beside,
            selection: position && new vscode.Range(position, position),
          });
        }
      });
      panel.onDidDispose(() => {
        clearTimeout(refresh);
        changes.dispose();
        messages.dispose();
      });
    },
  };

  context.subscriptions.push(
    output,
    vscode.window.registerCustomEditorProvider('codeAtlas.diagram', provider, {
      webviewOptions: { retainContextWhenHidden: true },
    }),
  );
}

function page(webview, media) {
  const style = webview.asWebviewUri(vscode.Uri.joinPath(media, 'diagram.css'));
  const script = webview.asWebviewUri(vscode.Uri.joinPath(media, 'diagram.js'));
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; script-src ${webview.cspSource};">
  <link rel="stylesheet" href="${style}">
  <title>Code Atlas</title>
</head>
<body>
  <header class="toolbar">
    <strong id="workspace">Code Atlas</strong>
    <select id="views" aria-label="架构视图" disabled></select>
    <div class="actions">
      <div class="zoom" role="group" aria-label="画布缩放">
        <button id="zoom-out" aria-label="缩小" disabled>−</button>
        <button id="fit" title="适配画布" aria-label="适配画布" disabled>适配</button>
        <button id="zoom-in" aria-label="放大" disabled>+</button>
      </div>
      <button id="source">打开源码</button>
    </div>
  </header>
  <main>
    <div id="message" role="status">正在读取模型…</div>
    <svg id="canvas" role="img" aria-label="C4 架构图" hidden></svg>
    <aside id="steps" aria-label="交互步骤" hidden>
      <h2>交互步骤</h2>
      <ol id="step-list"></ol>
    </aside>
    <div id="legend" hidden><span>同步调用</span><span>异步消息</span></div>
  </main>
  <script src="${script}"></script>
</body>
</html>`;
}

module.exports = { activate };
