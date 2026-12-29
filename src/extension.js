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
  <main>
    <svg id="canvas" role="group" aria-label="C4 架构图" hidden></svg>
    <header class="toolbar">
      <button id="navigator" class="surface icon-button" aria-label="架构视图" aria-controls="directory" aria-expanded="false"></button>
      <button id="back" class="surface icon-button" aria-label="返回架构图" hidden></button>
      <span id="breadcrumb">Code Atlas</span>
      <div id="story" hidden>
        <button id="story-toggle" class="surface" aria-controls="story-panel" aria-expanded="false"></button>
        <section id="story-panel" class="popover" aria-label="交互步骤" hidden>
          <div id="step-detail"></div>
          <ol id="step-list"></ol>
        </section>
      </div>
      <div class="zoom surface" id="zoom" role="group" aria-label="画布缩放" hidden>
        <button id="zoom-out" aria-label="缩小" disabled></button>
        <button id="fit" title="复位到完整程序" aria-label="复位到完整程序" disabled>100%</button>
        <button id="zoom-in" aria-label="放大" disabled></button>
      </div>
    </header>
    <nav id="directory" class="popover" aria-label="架构视图" hidden>
      <div id="views"></div>
      <button id="source" class="source">打开源码</button>
    </nav>
    <div id="message" class="popover" role="status">正在读取模型…</div>
    <div id="legend" hidden><span>实线 同步调用</span><span>虚线 异步消息</span></div>
  </main>
  <script src="${script}"></script>
</body>
</html>`;
}

module.exports = { activate };
