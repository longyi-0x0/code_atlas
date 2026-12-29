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
          void webview.postMessage({
            type: 'diagram', version: document.version, ...buildDiagrams(document.getText()),
          });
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
          const position = message.diagnostic ? errorPosition :
            Number.isSafeInteger(message.offset) && message.version === document.version
              ? document.positionAt(message.offset) : undefined;
          const existing = vscode.window.visibleTextEditors.find(editor => editor.document === document);
          await vscode.window.showTextDocument(document, {
            viewColumn: existing?.viewColumn ?? vscode.ViewColumn.Beside,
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
  const resource = name => webview.asWebviewUri(vscode.Uri.joinPath(media, name));
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; script-src ${webview.cspSource};">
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
  <script src="${resource('search.js')}"></script>
  <script src="${resource('render.js')}"></script>
  <script src="${resource('diagram.js')}"></script>
</body>
</html>`;
}

module.exports = { activate };
