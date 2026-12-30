'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { parseArgs } = require('node:util');
const { chromium } = require('playwright-core');
const { buildDiagrams } = require('../src/diagram');
const { C4Error } = require('../src/model');
const Atlas = require('../media/atlas');
const Simulation = require('../media/simulation');

const media = path.join(__dirname, '..', 'media');

async function launch(executablePath) {
  if (executablePath) return chromium.launch({ executablePath });
  for (const channel of ['chrome', 'msedge', undefined]) {
    try {
      return await chromium.launch({ channel });
    } catch (error) {
      if (!/executable (doesn't exist|is not found)/i.test(error.message)) throw error;
    }
  }
  throw new Error('未找到 Chrome、Edge 或 Playwright Chromium。请用 --browser 指定浏览器，或运行 npx playwright-core install chromium。');
}

function enclosing(boxes) {
  if (!boxes.length) return { x: 0, y: 0, width: 1, height: 1 };
  const rects = boxes.map(Atlas.rect);
  const left = Math.min(...rects.map(rect => rect.left));
  const right = Math.max(...rects.map(rect => rect.right));
  const top = Math.min(...rects.map(rect => rect.top));
  const bottom = Math.max(...rects.map(rect => rect.bottom));
  return { x: (left + right) / 2, y: (top + bottom) / 2, width: right - left, height: bottom - top };
}

function pathStatuses(model, view, links) {
  const projected = new Map(links.flatMap(link => link.relations.map(rel => [rel.id, link])));
  const scope = view?.scope && new Set(view.scope.relations);
  const sceneRelations = view?.scene && new Set(view.scene.wide.edges.flatMap(edge => edge.relations.map(rel => rel.relation ?? rel.id)));
  return model.relations.filter(rel => rel.route || rel.path).map(rel => {
    const link = projected.get(rel.id);
    let status;
    if (sceneRelations) status = sceneRelations.has(rel.id) ? 'automatic-view' : 'outside-view';
    else if (scope && !scope.has(rel.id)) status = 'outside-view';
    else if (link?.path) status = 'applied';
    else status = link ? 'projected' : 'hidden-by-collapse';
    return { id: rel.id, kind: rel.route ? 'route' : 'path', status };
  });
}

function frame(model, { viewId, focusId, orientation = 'wide', layout, rect, width = 1440, height = 900 }) {
  if (!['wide', 'tall'].includes(orientation)) throw new Error('--orientation 须为 wide 或 tall。');
  if (![width, height].every(n => Number.isInteger(n) && n >= 64 && n <= 4096)) {
    throw new Error('--width 和 --height 须为 64 到 4096 之间的整数。');
  }
  const view = model.views.find(entry => entry.id === viewId);
  if (viewId != null && !view) throw new Error(`找不到视图 ${viewId}。`);
  const base = model.atlas[orientation];
  if (layout && !['overview', 'details', 'overlay'].includes(layout)) throw new Error('--layout 须为 overview、details 或 overlay。');
  if (!layout && view?.scene && focusId != null) {
    layout = base.nodes.some(node => node.id === focusId) ? 'overlay' : 'details';
  }
  const scene = Atlas.perspective(base, view, layout);
  const stage = { x: width / 2, y: height / 2, width, height };
  const frameId = view?.scope ? focusId ?? view.frame : undefined;
  const atlas = Atlas.prepare(scene, stage, view?.scope, frameId);
  const focus = atlas.nodes.get(focusId);
  if (focusId != null && !focus) throw new Error(`找不到元素 ${focusId}。`);
  if (focusId != null && atlas.visible && !atlas.visible.has(focusId)) {
    throw new Error(`元素 ${focusId} 不在视图 ${viewId} 的可见范围内。`);
  }
  atlas.expanded ??= new Set();
  if (scene.layer) {
    for (const node of atlas.nodes.values()) if (node.children.length) atlas.expanded.add(node.id);
  }
  for (let node = view?.scope ? undefined : focus; node; node = atlas.nodes.get(node.parent)) {
    if (node.children.length) atlas.expanded.add(node.id);
  }
  const { boxes } = Atlas.project(atlas, atlas.home);
  const visible = [...boxes.keys()].map(id => atlas.nodes.get(id));
  const links = Atlas.visibleLinks(atlas, boxes);
  const authored = links.filter(link => link.path);
  let bounds;
  let z;
  if (rect != null) {
    const parts = rect.split(',');
    const [x, y, w, h] = parts.map(Number);
    if (parts.length !== 4 || parts.some(part => !part.trim()) ||
        ![x, y, w, h].every(n => Number.isFinite(n) && Math.abs(n) <= 1e8) || w < 0.01 || h < 0.01) {
      throw new Error('--rect 须为 x,y,width,height，宽高最小为 0.01，数值的绝对值最大为 100000000。');
    }
    bounds = { x: x + w / 2, y: y + h / 2, width: w, height: h };
    z = Math.min(width / w, height / h);
    width = Math.max(1, Math.round(w * z));
    height = Math.max(1, Math.round(h * z));
  } else if (frameId) {
    bounds = atlas.home;
    z = bounds.z;
  } else {
    bounds = focus ?? enclosing([...visible, ...scene.groups, ...authored.map(Atlas.pathBounds)]);
    const pad = Math.min(92, width / 4, height / 4);
    z = Math.min((width - 2 * pad) / bounds.width, (height - 2 * pad) / bounds.height, focus ? Infinity : 1.65);
  }
  const camera = { x: bounds.x, y: bounds.y, z };
  const world = { x: camera.x - width / (2 * z), y: camera.y - height / (2 * z), width: width / z, height: height / z };
  return {
    scene, scope: view?.scope, frameId, expanded: [...atlas.expanded], camera,
    viewport: { width, height },
    geometry: {
      view: viewId ?? null, focus: focusId ?? null, frame: rect == null ? frameId ?? null : null,
      orientation, width, height, world, pixelsPerUnit: z,
      nodes: visible.map(node => ({
        id: node.id, parent: node.parent ?? null, x: node.x, y: node.y, width: node.width, height: node.height,
        local: { ...node.local, width: node.width / node.scale, height: node.height / node.scale },
        pinned: view?.scene ? !!node.viewPos?.[scene.layer === 'variables' ? 'dynamic' : scene.layer] : scene.manual && !!node.pos,
      })),
      paths: authored.map(link => ({ id: link.relations[0].id, ...link.pathTransform })),
      pathStatuses: pathStatuses(model, view, links),
      warnings: model.warnings,
    },
  };
}

async function renderPng(model, options) {
  const { geometry, viewport, ...drawing } = frame(model, options);
  let variableValues;
  if (model.views.some(view => view.id === geometry.view && view.type === 'variables')) {
    const { variableGraph } = model;
    const { values } = Simulation.create(variableGraph).initial();
    variableValues = variableGraph.variables.map(variable => [variable.id, Simulation.display(variable, values.get(variable.id))]);
  }
  const browser = await launch(options.browser);
  try {
    const page = await browser.newPage({ viewport, reducedMotion: 'reduce' });
    await page.setContent('<!doctype html><html lang="zh-CN"><main><svg id="canvas"></svg></main></html>');
    await page.addStyleTag({ path: path.join(media, 'diagram.css') });
    for (const file of ['atlas.js', 'glyphs.js', 'render.js']) await page.addScriptTag({ path: path.join(media, file) });
    await page.evaluate(async ({ scene, scope, frameId, expanded, camera, viewport, kindNames, variableValues }) => {
      await document.fonts.ready;
      const { width, height } = viewport;
      const atlas = Atlas.prepare(scene, { x: width / 2, y: height / 2, width, height }, scope, frameId);
      atlas.expanded = new Set(expanded);
      const canvas = document.getElementById('canvas');
      const drawing = renderer(canvas, atlas, { kindNames, snapshot: true });
      drawing.draw(Atlas.project(atlas, camera), camera, atlas.stage);
      if (variableValues) drawing.activity({ relations: new Set(), values: new Map(variableValues) });
    }, { ...drawing, viewport, kindNames: model.kindNames, variableValues });
    await page.waitForFunction(() => !document.querySelector('[data-loading-icon]'));
    return { png: await page.screenshot(), geometry };
  } finally {
    await browser.close();
  }
}

async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: {
    output: { type: 'string', short: 'o' }, view: { type: 'string' }, focus: { type: 'string' },
    orientation: { type: 'string' }, layout: { type: 'string' }, rect: { type: 'string' },
    width: { type: 'string' }, height: { type: 'string' }, browser: { type: 'string' },
    help: { type: 'boolean', short: 'h' },
  } });
  if (values.help) {
    console.log('用法: npm run --silent render -- <入口.c4> -o <输出.png> [--view ID] [--focus ID]\n' +
      '  [--rect=x,y,width,height] [--width 1440] [--height 900] [--orientation wide|tall] [--layout overview|details|overlay]\n' +
      '  [--browser 浏览器路径]');
    return;
  }
  if (positionals.length !== 1 || !values.output || path.extname(values.output).toLowerCase() !== '.png') {
    throw new Error('请指定一个 .c4 入口和 -o <输出.png>。使用 --help 查看参数。');
  }
  const filename = path.resolve(positionals[0]);
  const output = path.resolve(values.output);
  const model = buildDiagrams(await fs.readFile(filename, 'utf8'), { filename });
  const { png, geometry } = await renderPng(model, {
    viewId: values.view, focusId: values.focus, rect: values.rect, orientation: values.orientation, layout: values.layout,
    width: values.width === undefined ? undefined : Number(values.width),
    height: values.height === undefined ? undefined : Number(values.height),
    browser: values.browser ?? process.env.CODE_ATLAS_BROWSER,
  });
  await fs.writeFile(output, png);
  console.log(JSON.stringify({ png: output, ...geometry }, null, 2));
}

if (require.main === module) {
  main().catch(async error => {
    if (error instanceof C4Error) {
      const source = await fs.readFile(error.filename, 'utf8').catch(() => '');
      const lines = source.slice(0, error.offset).split(/\r\n|\r|\n/);
      console.error(`${error.filename}:${lines.length}:${lines.at(-1).length + 1} ${error.message}`);
    } else {
      console.error(error.message);
    }
    process.exitCode = 1;
  });
}

module.exports = { frame, renderPng, launch };
