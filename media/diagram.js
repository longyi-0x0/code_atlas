'use strict';

const vscode = typeof acquireVsCodeApi === 'function' ? acquireVsCodeApi() : undefined;
const $ = id => document.getElementById(id);
const canvas = $('canvas');
const directory = $('directory');
const filter = $('filter');
const choices = $('choices');
const inspector = $('inspector');
const state = vscode?.getState() ?? {};
const visits = new Map(state.visits ?? []);
const previousVisits = state.previousVisits ?? [];
const nextVisits = state.nextVisits ?? [];
let recentQueries = state.recentQueries ?? [];
const levels = ['全景', '系统', '容器', '组件', '代码'];
const titles = ['系统全景', '系统上下文', '容器图', '组件图', '代码图'];
let model, nodes, searchIndex, problem, view, scene, atlas, drawing, projection, camera, animation;
let pathKey, selection, popupTrigger, inspectorTrigger, saveTimer, resizeFrame;
let simulation, variableIndex, simulated, activeAction, selectedLoop, playback;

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

function heading(parent, title, action) {
  const row = el('div', parent, null, 'panel-title');
  el('strong', row, title);
  const close = button(row, '', 'close', action);
  close.setAttribute('aria-label', '关闭 ' + title);
  close.title = '关闭 (Esc)';
  return close;
}

function source(location = {}) {
  const { filename, offset, end, issue } = location;
  vscode.postMessage({ type: 'source', filename, offset, end, issue, version: model?.version });
}

function declarationButton(parent, label, location) {
  if (!vscode) return;
  const control = button(parent, label, 'code', () => source(location), 'source');
  control.dataset.declaration = '';
  control.disabled = !!problem;
  control.title = problem ? '修复模型错误后可以定位声明' : '';
  return control;
}

function restoreFocus(origin) {
  const target = origin?.isConnected && origin.getClientRects().length ? origin : canvas;
  target.focus({ preventScroll: true });
}

function openPopup(panel, trigger = document.activeElement) {
  closePopup();
  popupTrigger = trigger;
  panel.hidden = false;
  for (const id of ['navigator', 'search']) $(id).setAttribute('aria-expanded', String(panel === directory));
}

function closePopup(restore = false) {
  if (directory.hidden && choices.hidden) return;
  directory.hidden = choices.hidden = true;
  for (const id of ['navigator', 'search']) $(id).setAttribute('aria-expanded', 'false');
  if (restore) restoreFocus(popupTrigger);
  popupTrigger = undefined;
}

function search() {
  if (!model) return;
  if (directory.hidden) {
    openPopup(directory);
    filter.value = '';
    listResults();
  }
  filter.focus();
}

function markMatches(element, value, words) {
  const lower = value.toLowerCase();
  let start = 0;
  while (start < value.length) {
    let best = -1, length = 0;
    for (const word of words) {
      const i = lower.indexOf(word, start);
      if (i >= 0 && (best < 0 || i < best || (i === best && word.length > length))) {
        best = i;
        length = word.length;
      }
    }
    if (best < 0) {
      element.append(value.slice(start));
      break;
    }
    element.append(value.slice(start, best));
    el('mark', element, value.slice(best, best + length));
    start = best + length;
  }
}

function openSearchResult(entry) {
  const query = filter.value.trim();
  if (query) recentQueries = [query, ...recentQueries.filter(item => item !== query)].slice(0, 5);
  closePopup(true);
  switch (entry.type) {
    case 'view':
      openView(model.views.find(v => v.id === entry.id));
      break;
    case 'relation':
      locateRelation(entry.id);
      break;
    case 'variable':
    case 'instance':
      travel(() => {
        const next = model.views.find(v => v.id === entry.viewId);
        if (view !== next) mount(next, visits.get(next.id));
        showNode(entry.id, true);
      });
      break;
    default:
      locateNode(entry.id);
  }
  save();
}

function listResults() {
  if (!model) return;
  const results = $('results');
  const query = filter.value.trim();
  results.replaceChildren();
  results.scrollTop = 0;
  const status = $('result-status');
  status.hidden = !query;

  function row(entry, words = [], browse = false) {
    const glyph = entry.type === 'relation' ? 'arrow' : entry.type === 'view'
      ? entry.kind === '变量图' ? 'flow' : entry.kind === '部署图' ? 'cloud' : 'fit'
      : glyphFor(entry.node);
    const control = button(results, '', glyph, () => openSearchResult(entry), 'result search-result');
    const text = el('span', control, null, 'search-copy');
    markMatches(el('strong', text), entry.name, words);
    const context = entry.path.filter(Boolean).join(' › ');
    const extra = [entry.id, ...entry.terms].find(value => value &&
      words.some(word => value.toLowerCase().includes(word)) &&
      words.every(word => ![entry.name, context, entry.protocol ?? ''].some(text => text.toLowerCase().includes(word))));
    if ((!browse && context) || extra) markMatches(el('span', text, null, 'result-context'), [context, extra].filter(Boolean).join(' · '), words);
    const kind = [entry.kind, entry.protocol].filter(Boolean).join(' · ');
    markMatches(el('small', control, null, 'result-kind'), kind, words);
    if (browse && entry.node) control.style.paddingInlineStart = 10 + (entry.node.level - 1) * 15 + 'px';
    control.title = [entry.name, context, kind, extra].filter(Boolean).join(' · ');
  }

  if (query) {
    const matches = AtlasSearch.find(searchIndex, query);
    status.textContent = matches.count > matches.entries.length
      ? '找到 ' + matches.count + ' 项，显示前 ' + matches.entries.length + ' 项'
      : matches.count ? '找到 ' + matches.count + ' 项' : '没有匹配项';
    for (const entry of matches.entries) row(entry, matches.words);
    if (!matches.count) el('p', results, '试试名称、标识符、调用动作或协议。');
    return;
  }
  if (recentQueries.length) {
    el('h3', results, '最近搜索');
    for (const query of recentQueries) button(results, query, 'history', () => {
      filter.value = query;
      listResults();
      filter.focus();
    }, 'result');
  }
  const views = searchIndex.filter(entry => entry.type === 'view');
  if (views.length) {
    el('h3', results, '已定义视图');
    for (const entry of views) row(entry, [], true);
  }
  const elements = searchIndex.filter(entry => entry.type === 'node');
  if (elements.length) {
    el('h3', results, '模型元素');
    for (const entry of elements.slice(0, 80)) row(entry, [], true);
    if (elements.length > 80) el('p', results, '输入关键词查找其余元素。');
  }
}

function choose(title, items, select, origin) {
  openPopup(choices);
  choices.className = 'surface popover ' + origin;
  choices.replaceChildren();
  heading(choices, title, () => closePopup(true));
  for (const item of items) {
    const row = button(choices, item.name ?? item.title, item.kind ? glyphFor(item) : null, () => {
      closePopup(true);
      select(item);
    }, 'result');
    row.title = item.name ?? item.title;
    if (item.id === view?.id) row.setAttribute('aria-current', 'true');
    if (item.kind && item.parent) el('small', row, atlas.nodes.get(item.parent)?.name);
  }
  (choices.querySelector('[aria-current]') ?? choices.querySelector('.result'))?.focus();
}

function viewKey(entry = view) {
  return entry?.id ?? '';
}

function remember() {
  if (!atlas) return;
  const current = {
    view: viewKey(), frame: view?.frame, viewport: Atlas.captureCamera(atlas, camera, projection), selection,
  };
  visits.set(current.view, current);
  return current;
}

function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const current = remember();
    if (!current) return;
    vscode?.setState({
      activeView: current.view, visits: [...visits], previousVisits, nextVisits, recentQueries,
    });
  }, 120);
}

function updateHistory() {
  $('history').hidden = !atlas || !scene.nodes.length;
  $('history-back').disabled = !previousVisits.length;
  $('history-forward').disabled = !nextVisits.length;
}

function travel(action) {
  const current = remember();
  if (current) previousVisits.push(current);
  if (previousVisits.length > 50) previousVisits.shift();
  nextVisits.length = 0;
  closePopup(true);
  action();
  updateHistory();
  save();
}

function history(from, to) {
  const entry = from.pop();
  if (!entry) return;
  to.push(remember());
  closePopup();
  const next = model.views.find(v => v.id === entry.view);
  mount(next, entry.view && !next ? visits.get('') : entry);
  updateHistory();
  if (document.activeElement?.disabled) restoreFocus(canvas);
  save();
}

const levelKinds = [undefined, 'system', 'system', 'container', 'component'];

function nodesFor(level) {
  const nodes = [...atlas.nodes.values()].filter(n =>
    n.kind === levelKinds[level] && (level === 1 || n.children.length));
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
  if (!index) return home();
  const existing = ancestors(projection.focus).find(n => n.kind === levelKinds[index]);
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
  const key = view ? view.id : level + ':' + focus?.id;
  if (pathKey === key) return;
  pathKey = key;
  const trail = $('trail');
  const hadFocus = trail.contains(document.activeElement);
  trail.replaceChildren();
  $('view-name').textContent = view?.title ?? (level ? titles[level] : model.defaultView);
  $('hint').hidden = !!view || !!level;
  trail.hidden = !view && !level;
  if (view) {
    button(trail, '返回架构', 'back', () => switchView());
    icon(trail, 'right', 14);
    const siblings = model.views.filter(v => v.type === view.type);
    if (view.scene && siblings.length > 1) button(trail, view.title, 'down', () => mode(view.type)).title = view.title;
    else el('span', trail, view.title, 'current-view').title = view.title;
  } else {
    for (const [i, item] of Array.from($('levels').children).entries()) {
      item.setAttribute('aria-current', i === level ? 'step' : 'false');
      item.classList.toggle('visited', i < level);
    }
    if (focus) {
      const up = button(trail, '', 'up', upLevel);
      up.setAttribute('aria-label', '返回上一级');
      up.title = '返回上一级 (Esc)';
      button(trail, '全景', null, home);
      const chain = ancestors(focus);
      trail.title = chain.map(n => n.name).join(' › ');
      for (const n of chain) {
        icon(trail, 'right', 14);
        const crumb = button(trail, n.name, null, () => focusNode(n.id, level === 1));
        crumb.title = n.name;
      }
      trail.lastChild.setAttribute('aria-current', 'true');
    }
  }
  if (hadFocus) restoreFocus(trail.querySelector('button:last-child'));
}

function orientation() {
  return innerWidth < innerHeight * 0.94 ? 'tall' : 'wide';
}

function stageRect() {
  const compact = innerWidth < 740, narrow = innerWidth < 520, short = innerHeight < 520;
  const top = short ? narrow && !view ? 114 : 104 : narrow && !view ? 126 : compact ? 108 : 118;
  const bottom = short ? 56 : 82;
  const margin = compact ? 14 : 46;
  const left = margin + ($('simulation').hidden ? 0 : $('simulation').offsetWidth);
  const right = view || narrow ? margin : compact ? 68 : 121;
  const width = Math.max(60, innerWidth - left - right);
  const height = Math.max(48, innerHeight - top - bottom);
  return { x: left + width / 2, y: top + height / 2, width, height };
}

function paint(next) {
  camera = next;
  projection = Atlas.project(atlas, camera, projection);
  drawing.draw(projection, camera, atlas.stage);
  updatePath();
  const scale = Atlas.ruler(camera.z);
  $('ruler').style.width = scale.width + 'px';
  $('distance').textContent = scale.units + ' 单位';
  const ratio = camera.z / atlas.home.z;
  $('ratio').textContent = ratio >= 10 ? Number(ratio.toFixed(1)) + '×' : Math.round(ratio * 100) + '%';
  $('zoom-in').disabled = camera.z >= atlas.max;
  $('zoom-out').disabled = camera.z <= atlas.min;
  const screen = { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
  $('recenter').hidden = !scene.nodes.length || [...projection.boxes.values()].some(box => Atlas.overlaps(Atlas.rect(box), screen));
  save();
}

function stop() {
  cancelAnimationFrame(animation);
  animation = undefined;
}

function fly(target, duration = 360) {
  stop();
  const start = performance.now(), from = camera;
  if (from.x === target.x && from.y === target.y && from.z === target.z) return;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return paint(target);
  const distance = Math.hypot((from.x - target.x) / atlas.stage.width, (from.y - target.y) / atlas.stage.height);
  const longJump = distance * Math.min(from.z, target.z) > 1.5;
  let mid;
  if (longJump) {
    mid = { x: (from.x + target.x) / 2, y: (from.y + target.y) / 2, z: Math.max(atlas.min, 0.8 / distance) };
    duration = 520;
  }
  function frame(now) {
    const t = Atlas.clamp((now - start) / duration, 0, 1);
    if (t === 1) {
      animation = undefined;
      paint(target);
      return;
    }
    if (!mid) paint(Atlas.tween(from, target, Atlas.ease(t)));
    else if (t < 0.5) paint(Atlas.tween(from, mid, Atlas.ease(2 * t)));
    else paint(Atlas.tween(mid, target, Atlas.ease(2 * t - 1)));
    animation = requestAnimationFrame(frame);
  }
  animation = requestAnimationFrame(frame);
}

function focusNode(id, context = false) {
  const node = atlas.nodes.get(id);
  if (!node) return;
  const target = Atlas.navigationCamera(node, context);
  if (!selection && camera.x === target.x && camera.y === target.y && camera.z === target.z) return closePopup(true);
  travel(() => {
    if (!selection?.pinned) closeInspector();
    fly(target);
  });
}

function locateNode(id) {
  const node = nodes.get(id);
  if (!node) return;
  if (!view && node.children.length) return focusNode(id);
  travel(() => {
    if (view) mount(undefined, visits.get(''));
    if (node.children.length) {
      if (!selection?.pinned) closeInspector();
      fly(Atlas.navigationCamera(atlas.nodes.get(id)));
    } else showNode(id, true);
  });
}

function showRelated(id) {
  if (!atlas.nodes.has(id) || atlas.visible && !atlas.visible.has(id)) return locateNode(id);
  inspectNode(id);
}

function home() {
  closePopup(true);
  if (camera.x === atlas.home.x && camera.y === atlas.home.y && camera.z === atlas.home.z) return;
  travel(() => {
    if (!selection?.pinned) closeInspector();
    fly(atlas.home);
  });
}

function fit() {
  closePopup(true);
  const focus = !view && projection.focus;
  fly(focus ? Atlas.focusCamera(focus, projection.level === 1) : atlas.home);
}

function upLevel() {
  if (view) return switchView();
  const parent = projection.focus?.parent;
  if (parent) return focusNode(parent);
  if (projection.level === 2) return focusNode(projection.focus.id, true);
  home();
}

function zoom(factor, x = atlas.stage.x, y = atlas.stage.y) {
  closePopup();
  stop();
  paint(Atlas.zoomAt(atlas, camera, camera.z * factor, x, y));
}

function currentRelations() {
  return atlas.edges.flatMap(edge => edge.relations);
}

function renderInspector(moveFocus = false) {
  const wasFocused = inspector.contains(document.activeElement);
  inspector.hidden = !selection;
  inspector.replaceChildren();
  if (!selection) return;
  const node = atlas.nodes.get(selection.node);
  const close = heading(inspector, node?.name ?? '交互关系', () => closeInspector(true));

  function toggle(label, glyph, property) {
    const action = button(inspector, label, glyph, () => {
      selection = { ...selection, [property]: !selection[property] };
      action.setAttribute('aria-pressed', String(selection[property]));
      drawing.select(selection);
      save();
    }, 'inspect-toggle');
    action.setAttribute('aria-pressed', String(!!selection[property]));
  }

  if (node) {
    el('div', inspector, [kindLabel(node, model.kindNames), node.instance, node.tech].filter(Boolean).join(' · '), 'meta');
    const location = node.instance
      ? searchIndex.find(e => e.type === 'instance' && e.id === node.id && e.viewId === view.id)?.path
      : ancestors(node).slice(0, -1).map(n => n.name);
    if (location?.length) el('p', inspector, location.join(' › '), 'inspector-path');
    if (node.description) el('p', inspector, node.description);
    if (node.variable) {
      const id = node.variableId ?? node.id;
      const output = el('p', inspector, variableValue(id), 'inspector-value');
      output.dataset.variableValue = id;
    } else if (!view?.scene) {
      const owned = model.variableGraph.variables.filter(variable => variable.owner === node.id || variable.owner.startsWith(node.id + '.'));
      if (owned.length) {
        el('h3', inspector, '变量 · ' + owned.length);
        for (const variable of owned) {
          const item = button(inspector, variable.name, 'flow', () => openVariable(variable.id), 'result');
          const output = el('small', item, variableValue(variable.id), 'result-kind');
          output.dataset.variableValue = variable.id;
        }
      }
    }
    for (const method of node.methods) el('code', inspector, method);

    const links = (view ? currentRelations() : model.relations).filter(rel =>
      rel.from === node.id || rel.to === node.id);
    for (const [title, related, outward] of [
      [node.variable ? '流向与影响' : '调用了谁', links.filter(rel => rel.from === node.id), true],
      [node.variable ? '来源与依赖' : '被谁调用', links.filter(rel => rel.from !== node.id), false],
    ]) {
      if (!related.length) continue;
      el('h3', inspector, title + ' · ' + related.length);
      for (const rel of related) {
        const id = outward ? rel.to : rel.from;
        const peer = atlas.nodes.get(id) ?? nodes.get(id);
        const row = button(inspector, '', outward ? 'arrow' : 'back', () => showRelated(id), 'result relation-result');
        const text = el('span', row, null, 'search-copy');
        el('strong', text, outward ? rel.toName : rel.fromName);
        el('span', text, [rel.kind === 'pipe' ? rel.label : rel.shortLabel ?? rel.label,
          rel.protocol, !rel.variable && (rel.async ? '异步' : '同步')]
          .filter(Boolean).join(' · '), 'result-context');
        row.title = [peer.name, rel.label, rel.protocol].filter(Boolean).join(' · ');
      }
    }
    if (links.length) toggle('突出直接关系', 'focus', 'isolated');
    if (view) button(inspector, '在架构中查看', 'fit', () => locateNode(node.owner ?? node.sourceId ?? node.id), 'primary');
    if (vscode && node.hasSourceModel) {
      const enter = button(inspector, '进入源模型', 'arrow', () => {
        vscode.postMessage({ type: 'enterSource', id: node.sourceId ?? node.id, version: model.version });
      }, 'primary');
      enter.dataset.declaration = '';
      enter.disabled = !!problem;
    }
    if (node.instance) declarationButton(inspector, '定位到实例声明', node.instanceLocation);
    declarationButton(inspector, node.instance ? '定位到服务定义' : '定位到模型源码', node);
  } else {
    const selected = new Set(selection.relations);
    for (const rel of currentRelations().filter(rel => selected.has(rel.id))) {
      const from = atlas.nodes.get(rel.from), to = atlas.nodes.get(rel.to);
      el('h3', inspector, rel.kind === 'pipe' ? '数量流动' : rel.variable ? rel.shortLabel ?? rel.label :
        [rel.async ? '异步消息' : '同步调用', rel.protocol].filter(Boolean).join(' · '));
      el('p', inspector, rel.label);
      const caller = button(inspector, rel.fromName, 'back', () => showRelated(from.id), 'result');
      caller.title = '来源 · ' + rel.fromPath;
      const receiver = button(inspector, rel.toName, 'arrow', () => showRelated(to.id), 'result');
      receiver.title = '去向 · ' + rel.toPath;
      declarationButton(inspector, '定位到关系声明', rel);
    }
  }
  toggle('固定详情', 'pin', 'pinned');
  if (moveFocus || wasFocused) close.focus({ preventScroll: true });
}

function setSelection(next, focus = false) {
  selection = next;
  renderInspector(focus);
  drawing.select(selection);
  save();
}

function closeInspector(restore = false) {
  if (!selection) return;
  setSelection(undefined);
  if (restore) restoreFocus(inspectorTrigger);
  inspectorTrigger = undefined;
}

function revealNode(node) {
  const stage = Atlas.rect(atlas.stage);
  let next = camera;
  let box = projection.boxes.get(node.id);
  if (!box || !Atlas.overlaps(Atlas.rect(box), stage)) {
    const parent = atlas.nodes.get(node.parent);
    const z = parent?.focusZ ?? (node.children.length ? node.contextZ : Math.min(node.focusZ, atlas.home.z * 1.8));
    next = { x: node.x, y: node.y, z };
    box = Atlas.project(atlas, next).boxes.get(node.id);
  }
  if (box) {
    const panel = inspector.getBoundingClientRect();
    const width = box.open ? 30 : Math.min(box.width, atlas.stage.width * 0.6);
    const height = box.open ? 30 : Math.min(box.height, atlas.stage.height * 0.6);
    if (Atlas.overlaps(Atlas.rect({ ...box, width, height }), panel)) {
      const side = innerWidth >= 640;
      const targetX = side ? Math.max(stage.left + width / 2, panel.left - width / 2 - 12) : box.x;
      const targetY = side ? box.y : Math.max(stage.top + height / 2, panel.top - height / 2 - 12);
      next = { x: next.x + (box.x - targetX) / next.z, y: next.y + (box.y - targetY) / next.z, z: next.z };
    }
  }
  fly(next);
}

function showNode(id, focus = false) {
  const node = atlas.nodes.get(id);
  if (!node) return;
  inspectorTrigger = document.activeElement;
  setSelection({ node: id, pinned: selection?.pinned }, focus);
  revealNode(node);
}

function inspectNode(id, focus = false) {
  if (selection?.node === id) return;
  travel(() => showNode(id, focus));
}

function inspectLink(link, focus = false) {
  const relations = link.relations.map(rel => rel.id);
  if (relations.join() === selection?.relations?.join()) return;
  travel(() => {
    inspectorTrigger = document.activeElement;
    setSelection({ relations, pinned: selection?.pinned }, focus);
  });
}

function locateRelation(id) {
  travel(() => {
    if (view) mount(undefined, visits.get(''));
    const edge = atlas.edges.find(edge => edge.relations.some(rel => rel.id === id));
    if (!edge) return;
    inspectorTrigger = document.activeElement;
    setSelection({ relations: [id] }, true);
    const stage = Atlas.rect(atlas.stage);
    const onScreen = id => {
      const box = projection.boxes.get(id);
      return box && Atlas.overlaps(Atlas.rect(box), stage);
    };
    const visible = Atlas.visibleLinks(atlas, projection.boxes).some(link =>
      link.relations.some(rel => rel.id === id) && onScreen(link.from) && onScreen(link.to));
    if (!visible) {
      const parent = atlas.nodes.get(edge.parent);
      fly(parent ? Atlas.focusCamera(parent) : atlas.home);
    }
  });
}

function switchView(next) {
  if (view === next) return closePopup(true);
  travel(() => mount(next, visits.get(next?.id ?? '')));
}

function openView(entry) {
  switchView(entry);
}

function mode(type) {
  const candidates = model.views.filter(v => v.type === type);
  if (candidates.length === 1) openView(candidates[0]);
  else choose('选择部署环境', candidates, openView, 'view-choice');
}

function openVariable(id) {
  travel(() => {
    const next = model.views.find(entry => entry.type === 'variables');
    if (view !== next) mount(next, visits.get(next.id));
    showNode(id, true);
  });
}

function variableValue(id) {
  return AtlasSimulation.display(variableIndex.get(id), simulated?.values.get(id));
}

function prepareSimulation(graph) {
  pauseSimulation();
  simulation = graph.variables.length ? AtlasSimulation.create(graph) : undefined;
  variableIndex = new Map(graph.variables.map(variable => [variable.id, variable]));
  const actions = $('action-list'), loops = $('loop-list');
  actions.replaceChildren();
  loops.replaceChildren();
  for (const action of graph.actions) {
    const input = variableIndex.get(action.input);
    const control = button(actions, '', 'play', () => playAction(action), 'simulation-action');
    el('span', control, action.name);
    el('small', control, `${input.name} · ${AtlasSimulation.display(input, action.value)}`);
    control.dataset.action = action.id;
  }
  if (!graph.actions.length) el('p', actions, '在模型中声明 action 即可播放。');
  for (const loop of graph.loops) {
    const kind = loop.type === 'balancing' ? '平衡' : '增强';
    const control = button(loops, '', 'flow', () => {
      pauseSimulation();
      selectedLoop = selectedLoop === loop ? undefined : loop;
      if (view?.type === 'variables') renderSimulation();
      else mode('variables');
    }, 'simulation-action');
    el('span', control, loop.name);
    el('small', control, `${kind}回路${loop.verified ? '' : ' · 极性待定'}`);
    control.dataset.loop = loop.id;
  }
  $('loop-control').hidden = !graph.loops.length;
  resetSimulation();
}

function resetSimulation() {
  pauseSimulation();
  simulated = simulation?.initial();
  selectedLoop = activeAction = undefined;
  $('simulation-error').hidden = true;
}

function renderSimulation() {
  if ($('simulation').hidden || !simulated) return;
  const diagram = view?.type === 'variables';
  const loop = diagram && selectedLoop;
  const active = new Set();
  if (diagram) {
    for (const id of loop?.variables ?? simulated.activeVariables) active.add(id);
  } else {
    for (const id of simulated.owners) {
      for (let node = nodes.get(id); node; node = nodes.get(node.parent)) active.add(node.id);
    }
  }
  const values = diagram && new Map([...variableIndex.keys()].map(id => [id, variableValue(id)]));
  drawing.activity({ nodes: active, relations: diagram ? new Set(loop?.connections ?? simulated.activeConnections) : simulated.relations,
    values, isolate: !!loop });
  for (const output of inspector.querySelectorAll('[data-variable-value]')) {
    output.textContent = variableValue(output.dataset.variableValue);
  }
  for (const action of $('action-list').querySelectorAll('button')) {
    action.classList.toggle('playing', !!playback && action.dataset.action === activeAction?.id);
  }
  for (const control of $('loop-list').querySelectorAll('button')) {
    control.setAttribute('aria-pressed', String(control.dataset.loop === loop?.id));
  }
  const time = `${Number(simulated.time.toPrecision(4))} 小时`;
  $('simulation-time').textContent = playback ? `播放中 · ${time}` : time;
}

function updateSimulation(createFrame) {
  const error = $('simulation-error');
  try {
    simulated = createFrame(simulated);
    error.hidden = true;
    renderSimulation();
    return true;
  } catch (problem) {
    pauseSimulation();
    error.textContent = problem.message;
    error.hidden = false;
    renderSimulation();
    return false;
  }
}

function pauseSimulation() {
  clearInterval(playback);
  playback = undefined;
}

function playAction(action) {
  pauseSimulation();
  selectedLoop = undefined;
  activeAction = action;
  if (!updateSimulation(frame => simulation.start(frame, action))) return;
  const start = simulated.time, total = 24;
  let tick = 0;
  playback = setInterval(() => {
    tick++;
    const end = start + action.hours * (tick / total);
    if (tick === total) pauseSimulation();
    updateSimulation(frame => simulation.advance(frame, end - frame.time));
  }, 140);
  renderSimulation();
}

function mount(nextView, entry) {
  stop();
  const previousView = view;
  view = nextView;
  $('simulation').hidden = !simulation || view?.type === 'deployment';
  if ($('simulation').hidden) pauseSimulation();
  const nextScene = (view?.scene ?? model.atlas)[orientation()];
  atlas = Atlas.prepare(nextScene, stageRect(), view?.scope, view?.frame);
  const rebuilt = scene !== nextScene || view !== previousView;
  if (rebuilt) {
    scene = nextScene;
    drawing = renderer(canvas, atlas, { kindNames: model.kindNames, showContext: !view });
    pathKey = undefined;
    projection = undefined;
    renderLevels();
  }

  const previousSelection = selection;
  selection = entry?.selection;
  if (selection?.node && (!atlas.nodes.has(selection.node) || atlas.visible && !atlas.visible.has(selection.node))) {
    selection = undefined;
  }
  if (selection?.relations) {
    const ids = new Set(currentRelations().map(rel => rel.id));
    if (!selection.relations.some(id => ids.has(id))) selection = undefined;
  }
  document.querySelector('main').dataset.view = view?.type ?? 'structure';
  $('zoom').hidden = $('scale').hidden = !(atlas.visible?.size ?? scene.nodes.length);
  $('legend').hidden = !atlas.edges.length || view?.type === 'variables';
  $('workspace').textContent = model.workspace;
  $('navigator').title = model.workspace + ' · 浏览架构目录';
  $('search').disabled = $('navigator').disabled = false;
  $('modes').hidden = !model.views.some(v => v.scene);
  for (const mode of $('modes').children) {
    mode.hidden = mode.id !== 'structure' && !model.views.some(v => v.type === mode.id);
    mode.setAttribute('aria-pressed', String(mode.id === (view?.scene ? view.type : 'structure')));
  }
  canvas.setAttribute('aria-label', view?.title ?? model.workspace + ' · C4 架构图');
  const viewport = entry?.frame === view?.frame ? entry?.viewport : undefined;
  paint(Atlas.restoreCamera(atlas, viewport));
  drawing.select(selection);
  if (rebuilt || selection !== previousSelection) renderInspector();
  renderSimulation();
  updateHistory();
  updateMessage();
}

function updateMessage() {
  const message = $('message');
  const warnings = model?.warnings ?? [];
  message.classList.toggle('stale', !!model && (!!problem || warnings.length > 0));
  message.replaceChildren();
  if (problem) {
    el('strong', message, problem.location ?? '模型错误');
    el('p', message, problem.message);
    if (model) el('span', message, '正在显示上一次有效的图。', 'status-detail');
    if (problem.location) button(message, '定位错误', 'code', () => source({ issue: 0 }), 'source');
    for (const [index, related] of (problem.related ?? []).entries()) {
      const control = button(message, related.label + ' · ' + related.location, 'code',
        () => source({ issue: index + 1 }), 'source');
      control.title = related.location;
    }
    message.hidden = false;
  } else if (warnings.length) {
    for (const [index, warning] of warnings.entries()) {
      el('p', message, warning.message);
      if (vscode) {
        const control = button(message, '定位图标注解', 'code', () => source({ issue: index }), 'source');
        control.title = warning.location;
      }
    }
    message.hidden = false;
  } else {
    message.hidden = !!(atlas?.visible?.size ?? scene?.nodes.length);
    if (!message.hidden) el('p', message, view
      ? '此视图没有元素。可以切回架构图继续浏览。'
      : vscode ? '模型里还没有元素。打开模型源码添加系统或人员。' : '模型里还没有元素。');
  }
  for (const control of inspector.querySelectorAll('[data-declaration]')) {
    control.disabled = !!problem;
    control.title = problem ? '修复模型错误后可以定位声明' : '';
  }
}

function diagramMessage(data) {
  $('return-entry').hidden = !data.canReturn;
  if (data.type === 'error') {
    problem = data;
    if (!model) $('navigator').disabled = $('search').disabled = true;
    updateMessage();
  } else if (data.type === 'diagram') {
    const before = remember();
    const wanted = before?.view ?? state.activeView;
    model = data;
    problem = undefined;
    nodes = new Map(model.atlas.wide.nodes.map(n => [n.id, n]));
    prepareSimulation(model.variableGraph);
    searchIndex = AtlasSearch.index(model);
    const restored = data.focus ? undefined : model.views.find(v => v.id === wanted);
    if (!choices.hidden) closePopup(true);
    mount(restored, visits.get(restored?.id ?? ''));
    if (data.focus) locateNode(data.focus);
    if (!directory.hidden) listResults();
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
  if (data?.peer != null) return { peer: data.peer };
  if (data?.edge != null) return { link: drawing.edge(data.edge) };
  if (data?.node != null || data?.info != null) return { node: data.node ?? data.info, info: data.info != null };
}

function activate(target, keyboard = false) {
  const item = hit(target);
  if (item?.peer) inspectNode(item.peer, keyboard);
  else if (item?.link) inspectLink(item.link, keyboard);
  else if (item?.node) {
    const n = atlas.nodes.get(item.node);
    if (view?.scope && n.children.length && !item.info) locateNode(n.id);
    else if (n.children.length && !item.info) focusNode(n.id);
    else inspectNode(n.id, keyboard);
  } else if (!selection?.pinned) closeInspector();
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
  if (!canvas.classList.contains('dragging')) drawing.hover();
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
  if (event.type === 'pointerup' && target && model && canvas.contains(target)) activate(target);
}

for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(type, release);
canvas.addEventListener('pointerover', event => {
  if (model && !pointers.size) {
    const item = hit(event.target);
    drawing.hover(item?.link ?? item?.node ?? item?.peer);
  }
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

$('navigator').onclick = () => directory.hidden ? search() : closePopup(true);
$('search').onclick = search;
$('structure').onclick = () => view ? switchView() : home();
$('variables').onclick = () => mode('variables');
$('deployment').onclick = () => mode('deployment');
$('reset-simulation').onclick = () => {
  resetSimulation();
  renderSimulation();
};
$('zoom-in').onclick = () => zoom(1.32);
$('zoom-out').onclick = () => zoom(1 / 1.32);
$('ratio').onclick = $('recenter').onclick = home;
$('fit').onclick = fit;
$('history-back').onclick = () => history(previousVisits, nextVisits);
$('history-forward').onclick = () => history(nextVisits, previousVisits);
filter.addEventListener('input', listResults);
filter.addEventListener('keydown', event => {
  if (event.isComposing || event.keyCode === 229) return;
  if (event.key === 'Enter') $('results').querySelector('button')?.click();
  else if (event.key === 'ArrowDown') $('results').querySelector('button')?.focus();
  else return;
  event.preventDefault();
});

document.addEventListener('pointerdown', event => {
  if (event.target.closest('#directory, #choices, #navigator, #search')) return;
  closePopup();
});
document.addEventListener('keydown', event => {
  if (!model || event.ctrlKey || event.metaKey || event.altKey || event.isComposing || event.keyCode === 229) return;
  if (event.key === 'Escape') {
    if (!directory.hidden || !choices.hidden) closePopup(true);
    else if (selection) closeInspector(true);
    else upLevel();
  } else if (event.target.matches('input, select, textarea')) return;
  else if (event.target.closest('#directory, #choices') && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
    const rows = [...event.target.closest('.popover').querySelectorAll('.result')];
    const i = rows.indexOf(event.target);
    (rows[i + (event.key === 'ArrowDown' ? 1 : -1)] ?? (directory.hidden ? event.target : filter)).focus();
  } else if ((event.key === 'Enter' || event.key === ' ') && event.target.closest('#canvas [role="button"]')) {
    activate(event.target, true);
  } else if (event.key === '/') search();
  else if (event.key === '[') history(previousVisits, nextVisits);
  else if (event.key === ']') history(nextVisits, previousVisits);
  else if (event.key === '0' || event.key === 'Home') home();
  else if (event.key === 'f' || event.key === 'F') fit();
  else if (event.key === '+' || event.key === '=') zoom(1.32);
  else if (event.key === '-') zoom(1 / 1.32);
  else return;
  event.preventDefault();
});

window.addEventListener('resize', () => {
  if (!model || resizeFrame) return;
  resizeFrame = requestAnimationFrame(() => {
    resizeFrame = undefined;
    mount(view, remember());
  });
});
if (vscode) {
  $('source').onclick = () => source();
  $('return-entry').onclick = () => vscode.postMessage({ type: 'returnEntry' });
  window.addEventListener('message', ({ data }) => diagramMessage(data));
  vscode.postMessage({ type: 'ready' });
} else {
  diagramMessage(JSON.parse($('diagram-data').textContent));
  document.title = `${model.workspace} · Code Atlas`;
}
