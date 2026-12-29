'use strict';

const { randomBytes } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');

const scriptFiles = ['atlas.js', 'glyphs.js', 'search.js', 'render.js', 'simulation.js', 'diagram.js'];

function webviewPage(resource, cspSource) {
  return page({
    policy: `default-src 'none'; img-src data:; style-src ${cspSource}; script-src ${cspSource};`,
    stylesheet: `<link rel="stylesheet" href="${resource('diagram.css')}">`,
    scripts: scriptFiles.map(file => `<script src="${resource(file)}"></script>`).join('\n  '),
  });
}

async function standalonePage(model, media) {
  const nonce = randomBytes(16).toString('base64');
  const [css, ...scripts] = await Promise.all(['diagram.css', ...scriptFiles]
    .map(file => fs.readFile(path.join(media, file), 'utf8')));
  const data = JSON.stringify({ ...model, type: 'diagram' }, (key, value) => key === 'filename' ? undefined : value)
    .replace(/</g, '\\u003c');
  return page({
    policy: `default-src 'none'; img-src data:; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}';`,
    stylesheet: `<style nonce="${nonce}">\n${css}</style>`,
    scripts: [`<script type="application/json" id="diagram-data">${data}</script>`,
      ...scripts.map(code => `<script nonce="${nonce}">\n${code}</script>`)].join('\n  '),
    standalone: true,
  });
}

function page({ policy, stylesheet, scripts, standalone = false }) {
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="${policy}">
  ${stylesheet}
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
        <button id="variables" data-icon="flow" aria-label="变量图" title="变量图">变量图</button>
        <button id="deployment" data-icon="cloud" aria-label="部署图" title="部署图">部署图</button>
      </nav>
      <div class="actions surface">
        <button id="search" data-icon="search" aria-label="搜索模型" aria-controls="directory" aria-expanded="false" title="搜索模型 (/)">搜索<kbd>/</kbd></button>
        ${standalone ? '' : '<button id="source" data-icon="code" aria-label="打开源码" title="并排打开模型源码">源码</button>'}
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
    <aside id="simulation" class="surface" aria-label="系统动作" hidden>
      <div class="simulation-header"><strong>动作</strong><button id="reset-simulation" title="回到初始状态">重置</button></div>
      <div id="action-list" role="group" aria-label="可播放动作"></div>
      <div id="loop-control" hidden>
        <strong>反馈回路</strong>
        <div id="loop-list" role="group" aria-label="反馈回路"></div>
      </div>
      <output id="simulation-time" aria-live="off">0 小时</output>
      <output id="simulation-error" role="status" hidden></output>
    </aside>
  </main>
  ${scripts}
</body>
</html>`;
}

module.exports = { webviewPage, standalonePage };
