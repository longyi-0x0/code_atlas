'use strict';

const vscode = acquireVsCodeApi();
const $ = id => document.getElementById(id);
const canvas = $('canvas');
const directory = $('directory');
const filter = $('filter');
const choices = $('choices');
const inspector = $('inspector');
const state = vscode.getState() ?? {};
const levels = ['全景', '系统', '容器', '组件', '代码'];
const titles = ['系统全景', '系统上下文', '容器图', '组件图', '代码图'];
let model, view, atlas, drawing, projection, camera, animation;
let pathKey, selectedStep, previousCamera, returnFocus;
let structuralCamera = state.structure;
let saveTimer;

function el(tag, parent, content, cls) {
  const element = document.createElement(tag);
  if (content != null) element.textContent = content;
  if (cls) element.className = cls;
  parent.append(element);
  return element;
}

function button(parent, label, glyph, action, cls) {
  const control = el('button', parent, null, cls);
  if (glyph) icon(control, glyph, 17);
  if (label) el('span', control, label);
  control.addEventListener('click', action);
  return control;
}

function heading(parent, title) {
  const row = el('div', parent, null, 'panel-title');
  el('strong', row, title);
  const close = button(row, '', 'close', () => closePanels(true));
  close.setAttribute('aria-label', '关闭');
}

function source(offset) {
  vscode.postMessage({ type: 'source', offset });
}

function openPanel(panel, trigger = document.activeElement) {
  closePanels();
  returnFocus = trigger;
  panel.hidden = false;
  $('navigator').setAttribute('aria-expanded', String(panel === directory));
}

function closePanels(restore = false) {
  const wasOpen = !inspector.hidden;
  for (const panel of [directory, inspector, choices]) panel.hidden = true;
  $('navigator').setAttribute('aria-expanded', 'false');
  if (wasOpen) {
    drawing?.select();
    if (restore && previousCamera) fly(previousCamera);
    previousCamera = undefined;
  }
  if (restore) (returnFocus?.isConnected ? returnFocus : $('navigator'))?.focus({ preventScroll: true });
}

function search() {
  openPanel(directory);
  filter.value = '';
  listResults();
  filter.focus();
}

function listResults() {
  const results = $('results');
  results.replaceChildren();
  const query = filter.value.trim().toLowerCase();
  const match = parts => parts.join(' ').toLowerCase().includes(query);
  const entries = model.atlas[orientation()].nodes.filter(n =>
    match([n.id, n.name, n.tech, n.description, ...n.methods, kindLabel(n)]));
  if (entries.length) {
    el('h3', results, '模型元素');
    for (const n of entries) {
      const row = button(results, n.name, glyphFor(n), () => locate(n.id), 'result');
      row.title = [n.name, n.description, n.tech].filter(Boolean).join(' · ');
      row.style.paddingInlineStart = 10 + (query ? 0 : (n.level - 1) * 15) + 'px';
      el('small', row, n.children.length ? countLabel(n) : kindLabel(n));
    }
  }
  const views = model.views.filter(v => match([v.title, v.viewName, v.id]));
  if (views.length) {
    el('h3', results, '已定义视图');
    for (const v of views) {
      const row = button(results, v.title, v.type === 'dynamic' ? 'play' : v.type === 'deployment' ? 'cloud' : 'fit',
        () => openView(v), 'result');
      el('small', row, v.viewName);
    }
  }
  if (!entries.length && !views.length) el('p', results, '没有匹配的节点或视图');
}

function openView(entry) {
  closePanels();
  if (entry.scene) {
    mount(entry);
    return;
  }
  if (view) mount();
  if (entry.type === 'landscape') home();
  else if (entry.type === 'context') focusNode(entry.focus, true);
  else locate(entry.focus);
}

function choose(title, items, select, origin) {
  openPanel(choices);
  choices.className = 'surface popover ' + origin;
  choices.replaceChildren();
  heading(choices, title);
  for (const item of items) {
    const row = button(choices, item.name ?? item.title, item.kind ? glyphFor(item) : null, () => {
      closePanels();
      select(item);
    }, 'result');
    if ((item.step && item.step === selectedStep) || item.id === view?.id) row.setAttribute('aria-current', 'true');
    if (item.kind && item.parent) el('small', row, atlas.nodes.get(item.parent)?.name);
  }
  choices.querySelector('[aria-current], .result')?.focus();
}

function nodesFor(level) {
  const all = Array.from(atlas.nodes.values());
  const nodes = level === 1 ? all.filter(n => n.kind === 'system') :
    all.filter(n => n.level === level - 1 && n.children.length);
  if (!projection?.focus || projection.level > level) return nodes;
  const branch = nodes.filter(n => ancestors(n).some(p => p.id === projection.focus.id));
  return branch.length ? branch : nodes;
}

function ancestors(node) {
  const result = [];
  for (let n = node; n; n = atlas.nodes.get(n.parent)) result.unshift(n);
  return result;
}

function goLevel(index) {
  closePanels();
  if (!index) return home();
  const existing = ancestors(projection.focus).find(n => n.level === Math.max(index - 1, 1));
  if (existing && (index === 1 || existing.children.length)) return focusNode(existing.id, index === 1);
  const candidates = nodesFor(index);
  const select = n => focusNode(n.id, index === 1);
  if (candidates.length === 1) select(candidates[0]);
  else if (candidates.length) choose('选择' + titles[index] + '的范围', candidates, select, 'level-choice');
}

function renderLevels() {
  const rail = $('levels');
  rail.replaceChildren();
  rail.hidden = !!view || !atlas.nodes.size;
  if (rail.hidden) return;
  for (const [index, name] of levels.entries()) {
    const item = button(rail, '', null, () => goLevel(index));
    if (index) el('span', item, 'C' + index);
    else icon(el('span', item), 'grid', 15);
    el('span', item, name);
    item.title = titles[index];
    item.setAttribute('aria-label', titles[index]);
    if (index && !nodesFor(index).length) {
      item.disabled = true;
      item.title = '模型中没有' + name;
    }
  }
}

function updatePath() {
  const { focus, level } = projection;
  const key = level + ':' + focus?.id;
  if (pathKey === key) return;
  pathKey = key;
  const trail = $('trail');
  trail.replaceChildren();
  $('view-name').textContent = view?.title ?? titles[level];
  $('hint').hidden = !!view || !!level;
  trail.hidden = !view && !level;
  if (view) {
    button(trail, '返回架构', 'back', () => mount());
    icon(trail, 'right', 14);
    button(trail, view.title, null, () => mode(view.type));
    if (model.views.filter(v => v.type === view.type).length > 1) icon(trail.lastChild, 'down', 14);
    return;
  }
  for (const [i, item] of Array.from($('levels').children).entries()) {
    item.setAttribute('aria-current', i === level ? 'step' : 'false');
    item.classList.toggle('visited', i < level);
  }
  if (!focus) return;
  const up = button(trail, '', 'back', back);
  up.setAttribute('aria-label', '返回上一级');
  up.title = '返回上一级 (Esc)';
  button(trail, '全景', null, home);
  for (const n of ancestors(focus)) {
    icon(trail, 'right', 14);
    const crumb = button(trail, n.name, null, () => focusNode(n.id, level === 1));
    crumb.title = n.name;
  }
  trail.lastChild.setAttribute('aria-current', 'true');
}

function orientation() {
  return innerWidth < innerHeight * 0.94 ? 'tall' : 'wide';
}

function stageRect() {
  const compact = innerWidth < 740, narrow = innerWidth < 520;
  const top = innerHeight < 520 ? 68 : narrow || compact ? 108 : 118;
  const bottom = innerHeight < 520 ? 58 : view?.steps && compact ? 138 : 82;
  const left = compact ? 14 : 46;
  const right = view || narrow ? left : compact ? 68 : 121;
  const width = Math.max(100, innerWidth - left - right);
  const height = Math.max(88, innerHeight - top - bottom);
  return { x: left + width / 2, y: top + height / 2, width, height };
}

function paint(next) {
  camera = next;
  projection = Atlas.project(atlas, camera, projection);
  drawing.draw(projection, camera);
  updatePath();
  const scale = Atlas.ruler(camera.z);
  $('ruler').style.width = scale.width + 'px';
  $('distance').textContent = scale.units + ' 单位';
  const ratio = camera.z / atlas.home.z;
  $('ratio').textContent = ratio >= 10 ? Number(ratio.toFixed(1)) + '×' : Math.round(ratio * 100) + '%';
  $('zoom-in').disabled = camera.z >= atlas.max;
  $('zoom-out').disabled = camera.z <= atlas.min;
  if (!view) structuralCamera = camera;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => vscode.setState({
    structure: structuralCamera, view: view?.id, camera, step: selectedStep,
    orientation: orientation(), focus: projection.focus?.id, level: projection.level,
  }), 120);
}

function stop() {
  cancelAnimationFrame(animation);
  animation = undefined;
}

function fly(target, duration = 460) {
  stop();
  const start = performance.now(), from = camera;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return paint(target);
  const distance = Math.hypot((from.x - target.x) / atlas.stage.width, (from.y - target.y) / atlas.stage.height);
  const longJump = distance * Math.min(from.z, target.z) > 1.5;
  const mid = { x: (from.x + target.x) / 2, y: (from.y + target.y) / 2, z: Math.max(atlas.min, 0.8 / distance) };
  if (longJump) duration = 680;
  function frame(now) {
    const t = Atlas.clamp((now - start) / duration, 0, 1);
    if (t === 1) {
      animation = undefined;
      paint(target);
    } else {
      if (!longJump) paint(Atlas.tween(from, target, Atlas.ease(t)));
      else if (t < 0.5) paint(Atlas.tween(from, mid, Atlas.ease(2 * t)));
      else paint(Atlas.tween(mid, target, Atlas.ease(2 * t - 1)));
      animation = requestAnimationFrame(frame);
    }
  }
  animation = requestAnimationFrame(frame);
}

function focusNode(id, context = false) {
  closePanels();
  const n = atlas.nodes.get(id);
  if (!n) return;
  fly({ x: n.x, y: n.y, z: context ? n.contextZ : n.focusZ });
}

function locate(id) {
  closePanels();
  if (view) mount();
  const n = atlas.nodes.get(id);
  if (!n) return;
  if (n.children.length) focusNode(id);
  else inspect(n);
}

function home() {
  closePanels();
  fly(atlas.home);
}

function fit() {
  if (!view && projection.focus) focusNode(projection.focus.id, projection.level === 1);
  else home();
}

function back() {
  if (view) return mount();
  const parent = projection.focus?.parent;
  if (parent) focusNode(parent);
  else home();
}

function zoom(factor, x = atlas.stage.x, y = atlas.stage.y) {
  closePanels();
  stop();
  paint(Atlas.zoomAt(atlas, camera, camera.z * factor, x, y));
}

function inspect(n) {
  openPanel(inspector);
  previousCamera = camera;
  drawing.select(n.id);
  inspector.replaceChildren();
  heading(inspector, n.name);
  el('div', inspector, [kindLabel(n), n.instance, n.tech].filter(Boolean).join(' · '), 'meta');
  if (n.description) el('p', inspector, n.description);
  for (const method of n.methods) el('code', inspector, method);
  const id = n.sourceId ?? n.id;
  const links = model.relations.filter(rel => rel.from === id || rel.to === id);
  const nodes = model.atlas[orientation()].nodes;
  if (links.length) {
    el('h3', inspector, '直接关系 · ' + links.length);
    for (const rel of links) {
      const out = rel.from === id;
      const peer = nodes.find(item => item.id === (out ? rel.to : rel.from));
      const row = button(inspector, peer.name, out ? 'arrow' : 'back', () => locate(peer.id), 'result');
      el('small', row, rel.label);
      row.title = [rel.label, rel.protocol, rel.async ? '异步' : '同步'].filter(Boolean).join(' · ');
    }
  }
  if (view) button(inspector, '在架构中聚焦', 'fit', () => locate(id), 'primary');
  button(inspector, '定位到源码', 'code', () => source(n.offset), 'source');
  const z = n.focusZ;
  const x = innerWidth < 640 ? 0 : Math.min(154, innerWidth / 5);
  const y = innerWidth < 640 ? -innerHeight * 0.17 : 0;
  fly({ x: n.x + x / z, y: n.y - y / z, z });
}

function inspectLink(link) {
  if (view?.steps) {
    const next = link.relations.find(rel => rel.step > selectedStep) ?? link.relations[0];
    chooseStep(next.step);
    return;
  }
  openPanel(inspector);
  inspector.replaceChildren();
  drawing.select(link);
  heading(inspector, '交互关系');
  for (const rel of link.relations) {
    const from = atlas.nodes.get(rel.from), to = atlas.nodes.get(rel.to);
    el('h3', inspector, [rel.async ? '异步消息' : '同步调用', rel.protocol].filter(Boolean).join(' · '));
    el('p', inspector, rel.label);
    button(inspector, from.name, 'back', () => locate(from.sourceId ?? from.id), 'result').title = '调用方';
    button(inspector, to.name, 'arrow', () => locate(to.sourceId ?? to.id), 'result').title = '接收方';
    button(inspector, '定位到源码', 'code', () => source(rel.offset), 'source');
  }
}

function mode(type) {
  closePanels();
  const candidates = model.views.filter(v => v.type === type);
  if (candidates.length === 1) openView(candidates[0]);
  else choose(type === 'dynamic' ? '选择交互场景' : '选择部署环境', candidates, openView, 'view-choice');
}

function chooseStep(number) {
  const rel = view?.steps?.[number - 1];
  if (!rel) return;
  selectedStep = number;
  const step = $('step');
  step.replaceChildren();
  const from = atlas.nodes.get(rel.from), to = atlas.nodes.get(rel.to);
  el('span', step, number + ' / ' + view.steps.length, 'index');
  const title = el('span', step, null, 'step-title');
  el('strong', title, [rel.label, rel.protocol].filter(Boolean).join(' · '));
  el('span', title, from.name + ' → ' + to.name);
  icon(step, 'down', 16);
  drawing.step(number);
  $('prev').disabled = number === 1;
  $('next').disabled = number === view.steps.length;
}

function mount(nextView, preserve = false) {
  stop();
  closePanels();
  const old = atlas;
  const oldFocus = projection?.focus;
  const oldCamera = camera;
  view = nextView;
  const scene = (view?.scene ?? model.atlas)[orientation()];
  atlas = Atlas.prepare(scene, stageRect());
  drawing = renderer(canvas, atlas);
  pathKey = projection = undefined;
  const empty = !scene.nodes.length;
  $('message').hidden = !empty;
  $('message').textContent = empty ? '当前范围还没有元素。' : '';
  $('zoom').hidden = $('scale').hidden = empty;
  $('legend').hidden = !scene.edges.length || !!view?.steps;
  $('workspace').textContent = model.workspace;
  $('navigator').title = model.workspace + ' · 浏览架构目录';
  $('search').disabled = $('navigator').disabled = false;
  $('story').hidden = !view?.steps?.length;
  $('modes').hidden = !model.views.some(v => v.scene);
  for (const mode of $('modes').children) {
    mode.hidden = mode.id !== 'structure' && !model.views.some(v => v.type === mode.id);
    mode.setAttribute('aria-pressed', String(mode.id === (view?.type ?? 'structure')));
  }
  canvas.setAttribute('aria-label', view?.title ?? model.workspace + ' · C4 架构图');
  renderLevels();
  let next = atlas.home;
  if (preserve && old) {
    const anchor = oldFocus && atlas.nodes.get(oldFocus.id);
    const before = anchor ? oldFocus : old.home;
    const after = anchor || atlas.home;
    const ratio = (after.focusZ ?? after.z) / (before.focusZ ?? before.z);
    if (!oldFocus || anchor) next = {
      x: after.x + (oldCamera.x - before.x) / ratio, y: after.y + (oldCamera.y - before.y) / ratio,
      z: Atlas.clamp(oldCamera.z * ratio, atlas.min, atlas.max),
    };
  } else if (!old && state.orientation === orientation() && state.view === view?.id && state.camera) {
    next = state.camera;
  } else if (!view && structuralCamera) {
    next = structuralCamera;
  }
  paint(next);
  if (view?.steps) chooseStep(Math.min(view.steps.length, preserve ? selectedStep ?? state.step ?? 1 : 1));
  else selectedStep = undefined;
}

function diagramMessage(data) {
  if (data.type === 'error') {
    stop();
    clearTimeout(saveTimer);
    closePanels();
    model = undefined;
    const message = $('message');
    message.hidden = false;
    message.replaceChildren();
    el('strong', message, data.location ?? '模型错误');
    el('p', message, data.message);
    button(message, '打开源码', 'code', () => source(), 'source');
    canvas.replaceChildren();
    for (const id of ['modes', 'levels', 'trail', 'story', 'legend', 'hint', 'scale', 'zoom']) $(id).hidden = true;
    $('view-name').textContent = '模型错误';
    $('navigator').disabled = $('search').disabled = true;
  } else if (data.type === 'diagram') {
    const wanted = atlas ? view?.id : state.view;
    model = data;
    const restored = model.views.find(v => v.scene && v.id === wanted);
    mount(restored, restored?.id === wanted);
  }
}

const pointers = new Map();
let gesture, pressed;

function pointPair() {
  const [a, b = a] = pointers.values();
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, distance: Math.hypot(a.x - b.x, a.y - b.y) };
}

function hit(target) {
  const data = target.closest('[role="button"]')?.dataset;
  if (data?.edge != null) return drawing.edge(data.edge);
  return data?.node ?? data?.info;
}

function activate(target) {
  const item = hit(target);
  if (typeof item === 'object' && item) inspectLink(item);
  else if (item) {
    const n = atlas.nodes.get(item);
    if (n.children.length && !target.closest('[data-info]')) focusNode(n.id);
    else inspect(n);
  }
}

canvas.addEventListener('pointerdown', event => {
  if (!model || event.button > 1 || pointers.size >= 2) return;
  stop();
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  gesture = pointPair();
  pressed = pointers.size === 1 && event.button === 0 ? { ...gesture, target: event.target } : null;
  canvas.setPointerCapture(event.pointerId);
});

canvas.addEventListener('pointermove', event => {
  if (!model || !pointers.has(event.pointerId)) return;
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  const next = pointPair();
  if (pressed && Math.hypot(pressed.x - next.x, pressed.y - next.y) < 5) return;
  pressed = null;
  canvas.classList.add('dragging');
  const panned = {
    x: camera.x - (next.x - gesture.x) / camera.z,
    y: camera.y - (next.y - gesture.y) / camera.z, z: camera.z,
  };
  paint(gesture.distance && next.distance
    ? Atlas.zoomAt(atlas, panned, camera.z * next.distance / gesture.distance, next.x, next.y) : panned);
  gesture = next;
});

function release(event) {
  if (!pointers.delete(event.pointerId)) return;
  const target = pressed?.target;
  pressed = null;
  gesture = pointers.size ? pointPair() : undefined;
  if (!gesture) canvas.classList.remove('dragging');
  if (event.type === 'pointerup' && target && model) activate(target);
}
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(type, release);
canvas.addEventListener('pointerover', event => {
  if (model && !pointers.size) drawing.hover(hit(event.target));
});
canvas.addEventListener('pointerleave', () => drawing?.hover());
canvas.addEventListener('wheel', event => {
  event.preventDefault();
  if (!model || !event.deltaY) return;
  const delta = event.deltaY * (event.deltaMode ? 16 : 1);
  zoom(Math.exp(-Atlas.clamp(delta, -120, 120) * (event.ctrlKey ? 0.01 : 0.0021)), event.clientX, event.clientY);
}, { passive: false });

for (const element of document.querySelectorAll('[data-icon]')) {
  const label = document.createElement('span');
  label.append(...element.childNodes);
  icon(element, element.dataset.icon, element.id === 'logo' ? 23 : 18);
  if (label.childNodes.length) element.append(label);
}
$('navigator').onclick = () => directory.hidden ? search() : closePanels(true);
$('search').onclick = search;
$('source').onclick = () => source();
$('structure').onclick = () => view ? mount() : home();
$('dynamic').onclick = () => mode('dynamic');
$('deployment').onclick = () => mode('deployment');
$('prev').onclick = () => chooseStep(selectedStep - 1);
$('next').onclick = () => chooseStep(selectedStep + 1);
$('step').onclick = () => choose(view.title, view.steps.map(s => ({ ...s, name: s.step + '. ' + s.label })),
  s => chooseStep(s.step), 'step-choice');
$('zoom-in').onclick = () => zoom(1.32);
$('zoom-out').onclick = () => zoom(1 / 1.32);
$('ratio').onclick = home;
$('fit').onclick = fit;
filter.addEventListener('input', listResults);
filter.addEventListener('keydown', event => {
  if (event.key === 'Enter') $('results').querySelector('button')?.click();
  if (event.key === 'ArrowDown') $('results').querySelector('button')?.focus();
});

document.addEventListener('pointerdown', event => {
  if (event.target.closest('.popover, #navigator, #search')) return;
  closePanels();
});
document.addEventListener('keydown', event => {
  if (!model || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
  if (event.key === 'Escape') {
    if (!directory.hidden || !choices.hidden || !inspector.hidden) closePanels(true);
    else back();
  } else if (event.target === filter) return;
  else if (event.target.closest('.popover') && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
    const rows = [...event.target.closest('.popover').querySelectorAll('.result')];
    const i = rows.indexOf(event.target);
    (rows[i + (event.key === 'ArrowDown' ? 1 : -1)] ?? (directory.hidden ? event.target : filter)).focus();
  } else if ((event.key === 'Enter' || event.key === ' ') && canvas.contains(event.target)) activate(event.target);
  else if (event.key === '/') search();
  else if (event.key === '0' || event.key === 'Home') home();
  else if (event.key === 'f' || event.key === 'F') fit();
  else if (event.key === '+' || event.key === '=') zoom(1.32);
  else if (event.key === '-') zoom(1 / 1.32);
  else if (event.key === 'ArrowRight' && selectedStep) chooseStep(selectedStep + 1);
  else if (event.key === 'ArrowLeft' && selectedStep) chooseStep(selectedStep - 1);
  else return;
  event.preventDefault();
});

window.addEventListener('resize', () => { if (model) mount(view, true); });
window.addEventListener('message', ({ data }) => diagramMessage(data));
vscode.postMessage({ type: 'ready' });
