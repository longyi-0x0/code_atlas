'use strict';

const { randomBytes } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');

const scriptFiles = ['atlas.js', 'glyphs.js', 'search.js', 'navigation.js', 'render.js', 'simulation.js', 'diagram.js'];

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
    <aside id="sidebar" class="surface" aria-label="模型浏览">
      <header id="masthead">
        <button id="navigator" data-icon="sidebar" aria-label="打开侧栏" title="打开侧栏" aria-controls="directory" aria-expanded="false" disabled></button>
      </header>
      <div id="directory" hidden>
        <section id="simulation" aria-labelledby="simulation-title" hidden>
          <h2 id="simulation-title">模拟</h2>
          <div id="action-list" role="group" aria-label="可播放动作" hidden></div>
          <div id="loop-control" hidden>
            <strong>反馈回路</strong>
            <div id="loop-list" role="group" aria-label="反馈回路"></div>
          </div>
          <output id="simulation-error" role="status" hidden></output>
          <div id="simulation-footer">
            <output id="simulation-time" aria-live="off">0 小时</output>
            <button id="reset-simulation" data-icon="reset" title="回到初始状态">重置</button>
          </div>
        </section>
        <div id="directory-items"></div>
      </div>
    </aside>
    <header id="map-heading">
      <div id="map-history" class="surface" role="group" aria-label="浏览历史">
        <button id="history-back" data-icon="left" aria-label="后退" title="后退 ([)" disabled></button>
        <button id="history-forward" data-icon="right" aria-label="前进" title="前进 (])" disabled></button>
      </div>
      <h1 id="map-title">Code Atlas</h1>
    </header>
    <div id="map-tools" role="group" aria-label="浏览工具">
      <button id="mode-picker-button" class="surface" data-icon="layers" aria-label="浏览模式" title="浏览模式" aria-haspopup="dialog" popovertarget="mode-picker" disabled></button>
      <div id="mode-picker" class="surface" role="dialog" aria-labelledby="mode-picker-title" popover>
        <h2 id="mode-picker-title">浏览模式</h2>
        <div id="modes">
          <button id="structure" type="button" aria-pressed="true"><span class="mode-preview" data-icon="structure"></span><span>静态</span></button>
          <button id="variables" type="button" aria-pressed="false"><span class="mode-preview" data-icon="activity"></span><span>动态</span></button>
          <button id="deployment" type="button" aria-pressed="false"><span class="mode-preview" data-icon="server"></span><span>部署</span></button>
        </div>
      </div>
      ${standalone ? '' : `<div id="source-tools" class="surface" role="group" aria-label="模型源码">
        <button id="source" data-icon="code" aria-label="打开源码" title="并排打开模型源码"></button>
        <button id="return-entry" data-icon="back" aria-label="返回原入口" title="返回原入口" hidden></button>
      </div>`}
      <div id="camera-controls" hidden>
        <div class="surface" id="zoom" role="group" aria-label="画布缩放">
          <button id="zoom-in" data-icon="plus" aria-label="放大" title="放大 (+)"></button>
          <button id="zoom-out" data-icon="minus" aria-label="缩小" title="缩小 (−)"></button>
        </div>
        <button id="fit" class="surface" data-icon="reset-view" aria-label="适应当前范围" title="适应当前范围 (F)"></button>
      </div>
    </div>
    <div id="map-level" class="surface" title="当前层级" hidden></div>
    <div id="message" class="surface" role="status">正在读取模型…</div>
    <button id="recenter" class="surface" data-icon="reset-view" hidden>内容已移出画面，回到全景</button>
    <aside id="inspector" class="surface popover" aria-labelledby="inspector-title" tabindex="-1" hidden></aside>
  </main>
  ${scripts}
</body>
</html>`;
}

module.exports = { webviewPage, standalonePage };
