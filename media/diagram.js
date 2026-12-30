'use strict';

const vscode = typeof acquireVsCodeApi === 'function' ? acquireVsCodeApi() : undefined;
const $ = id => document.getElementById(id);
const canvas = $('canvas');
const sidebar = $('sidebar');
const directory = $('directory');
const directoryItems = $('directory-items');
const navigatorButton = $('navigator');
const backButton = $('history-back');
const forwardButton = $('history-forward');
const modePicker = $('mode-picker');
const modePickerButton = $('mode-picker-button');
const dockedDirectory = matchMedia('(min-width: 860px)');
const inspector = $('inspector');
const simulationPanel = $('simulation');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const state = vscode?.getState() ?? {};
const visits = new Map(state.visits ?? []);
let layout = 'overview';
const previousVisits = state.previousVisits ?? [];
const nextVisits = state.nextVisits ?? [];
const levelTypes = ['landscape', 'context', 'container', 'component', 'code'];
const levelNames = {
  landscape: '全景', context: '上下文', container: '容器', component: '组件',
  code: 'Code', variables: '动态', deployment: '部署',
};
let architectureViewId = state.architectureViewId ?? '';
let deploymentViewId = state.deploymentViewId;
let model, nodes, searchIndex, problem, view, scene, atlas, drawing, projection, camera, animation;
let selection, inspectorTrigger, inspectorMotion, finishViewMotion, saveTimer, resizeFrame;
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

function setDirectory(open) {
  if (open === !directory.hidden) return;
  const entry = remember();
  directory.hidden = !open;
  const label = open ? '收起侧栏' : '打开侧栏';
  navigatorButton.setAttribute('aria-expanded', String(open));
  navigatorButton.setAttribute('aria-label', label);
  navigatorButton.title = label;
  if (atlas && dockedDirectory.matches) mount(view, entry);
  save();
}

function directoryGroup(title, entries, row) {
  if (!entries.length) return;
  const group = el('section', directoryItems, null, 'directory-group');
  el('h2', group, title);
  for (const entry of entries) row(group, entry);
}

function directoryRow(group, entry, glyph, action) {
  const control = button(group, entry.name, glyph, () => {
    if (!dockedDirectory.matches) {
      setDirectory(false);
      restoreFocus(canvas);
    }
    action();
  }, 'directory-item');
  control.title = entry.name;
  return control;
}

function renderVariableDirectory() {
  const section = el('section', directoryItems, null, 'directory-group');
  el('h2', section, '变量');
  const branches = new Map([[undefined, section]]);
  for (const owner of [...atlas.owners.values()].reverse()) {
    const parent = branches.get(owner.parent);
    const row = directoryRow(parent, owner, glyphFor(owner), () => inspectOwner(owner.id, true));
    row.classList.add('directory-owner');
    branches.set(owner.id, el('div', parent, null, 'directory-children'));
  }
  for (const entry of searchIndex.filter(entry => entry.type === 'variable')) {
    const row = directoryRow(branches.get(entry.node.owner), entry, glyphFor(entry.node), () => inspectNode(entry.id, true));
    const value = el('small', row, variableValue(entry.id), 'directory-value');
    value.dataset.variableValue = entry.id;
    row.title = [...entry.path, entry.name].join(' › ');
  }
}

function renderDirectory() {
  const wasFocused = directoryItems.contains(document.activeElement);
  directoryItems.replaceChildren();
  const type = viewMode();
  if (view?.scene) {
    const layouts = [{ name: type === 'variables' ? '动态全景' : '部署全景', id: 'overview', glyph: 'grid' }];
    if (view.overview) layouts.push({ name: '全部变量', id: 'details', glyph: 'activity' });
    layouts.push({ name: '按结构查看', id: 'overlay', glyph: 'structure' });
    directoryGroup('布局', layouts, (group, entry) => {
      const row = directoryRow(group, entry, entry.glyph, () => changeLayout(entry.id));
      row.dataset.layout = entry.id;
      if (entry.id === layout) row.setAttribute('aria-current', 'true');
    });
  }
  if (type === 'variables') {
    renderVariableDirectory();
    if (wasFocused) restoreFocus(directoryItems.querySelector('button'));
    return;
  }
  const views = model.views.filter(entry => viewMode(entry) === type);
  const viewEntries = type === 'structure' ? [undefined, ...views] : views;
  directoryGroup('视图', viewEntries, (group, entry) => {
    const row = directoryRow(group, { name: entry?.title ?? model.defaultView },
      type === 'deployment' ? 'cloud' : entry ? 'structure' : 'grid', () => {
        if (!entry && !view) home();
        else switchView(entry);
      });
    if (entry === view) row.setAttribute('aria-current', 'true');
  });
  const [entryType, title] = type === 'structure' ? ['node', '模型元素'] : ['instance', '部署实例'];
  const entries = searchIndex.filter(entry => entry.type === entryType
    && (type === 'structure' || entry.viewId === viewKey()));
  directoryGroup(title, entries, (group, entry) => {
    const row = directoryRow(group, entry, glyphFor(entry.node),
      type === 'structure' ? () => locateNode(entry.id) : () => inspectNode(entry.id, true));
    if (type === 'structure') row.style.paddingInlineStart = 8 + Math.min(4, entry.node.level - 1) * 11 + 'px';
    if (type === 'structure' && entry.kind) el('small', row, entry.kind);
    row.title = [...entry.path, entry.name, entry.kind].filter(Boolean).join(' · ');
  });
  if (wasFocused) restoreFocus(directoryItems.querySelector('[aria-current]') ?? directoryItems.querySelector('button'));
}

function viewKey(entry = view) {
  return entry?.id ?? '';
}

function remember() {
  if (!atlas) return;
  const current = {
    view: viewKey(), layout, loop: selectedLoop?.id, frame: view?.frame, viewport: Atlas.captureCamera(atlas, camera, projection), selection,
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
      activeView: current.view, visits: [...visits], previousVisits, nextVisits,
      architectureViewId, deploymentViewId, directoryOpen: !directory.hidden,
    });
  }, 120);
}

function travel(action) {
  const current = remember();
  if (current) previousVisits.push(current);
  if (previousVisits.length > 50) previousVisits.shift();
  nextVisits.length = 0;
  action();
  updateHistory();
  save();
}

function updateHistory() {
  backButton.disabled = !previousVisits.length;
  forwardButton.disabled = !nextVisits.length;
}

function history(from, to, alternateButton) {
  const entry = from.pop();
  if (!entry) return;
  const trigger = document.activeElement;
  to.push(remember());
  const next = model.views.find(v => v.id === entry.view);
  const crossing = viewMode() !== AtlasNavigation.mode(next);
  const origin = crossing && !reducedMotion.matches ? drawing.positions() : undefined;
  mount(next, entry.view && !next ? visits.get('') : entry);
  if (origin) finishViewMotion = drawing.transition(origin);
  updateHistory();
  if (trigger.disabled) {
    restoreFocus(trigger === backButton || trigger === forwardButton ? alternateButton : canvas);
  }
  save();
}

function ancestors(node, index = atlas.nodes) {
  const result = [];
  for (let n = node; n; n = index.get(n.parent)) result.unshift(n);
  return result;
}

function focusedOwnership() {
  if (camera.z <= atlas.home.z * 1.06) return;
  for (const owner of atlas.owners.values()) {
    const bounds = Atlas.rect(owner);
    if (camera.x >= bounds.left && camera.x <= bounds.right && camera.y >= bounds.top && camera.y <= bounds.bottom) return owner;
  }
}

function updateContext() {
  const { focus, level } = projection;
  const title = view?.scope ? view.title : model.workspace;
  const heading = $('map-title');
  if (heading.textContent !== title) {
    heading.textContent = title;
    heading.title = title;
  }
  const type = view?.type ?? (level ? levelTypes[level] : model.defaultViewType);
  const owner = nodes.get(selection?.origin?.owner ?? (view?.scene ? currentOwner() : undefined));
  const location = owner ? ancestors(owner, nodes).map(node => node.name) : [];
  const origin = selection?.origin;
  const variable = variableIndex.get(origin?.variable)?.name;
  const source = variable ?? selectedLoop?.name ?? (origin?.loop && model.variableGraph.loops.find(item => item.id === origin.loop)?.name);
  const missing = selection?.missing && (type === 'deployment' ? '当前环境无对应实例' : '无对应内容');
  const label = [levelNames[type], view?.environmentName, location.join(' › '), source, missing,
    !view && level && !owner ? focus?.name : undefined]
    .filter(Boolean).join(' · ');
  const indicator = $('map-level');
  if (indicator.textContent !== label) {
    indicator.textContent = label;
    indicator.title = label;
  }
}

function stageRect() {
  const margin = innerWidth < 600 ? 16 : 24;
  const dock = dockedDirectory.matches && !directory.hidden ? sidebar.getBoundingClientRect() : null;
  const left = (dock?.right ?? 0) + margin;
  const top = Math.max($('masthead').getBoundingClientRect().bottom, $('map-heading').getBoundingClientRect().bottom) + 18;
  const width = Math.max(48, innerWidth - margin - left);
  const height = Math.max(48, innerHeight - margin - top);
  return { x: left + width / 2, y: top + height / 2, width, height };
}

function paint(next) {
  camera = next;
  projection = Atlas.project(atlas, camera, projection);
  drawing.draw(projection, camera, atlas.stage, positionInspector);
  updateContext();
  $('zoom-in').disabled = camera.z >= atlas.max;
  $('zoom-out').disabled = camera.z <= atlas.min;
  const screen = { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
  $('recenter').hidden = !scene.nodes.length || [...projection.boxes.values()].some(box => Atlas.overlaps(Atlas.rect(box), screen));
  save();
}

function stop() {
  cancelAnimationFrame(animation);
  animation = undefined;
  finishViewMotion?.();
  finishViewMotion = undefined;
}

function fly(target, duration = 360) {
  stop();
  const start = performance.now(), from = camera;
  if (from.x === target.x && from.y === target.y && from.z === target.z) return;
  if (reducedMotion.matches) return paint(target);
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
  const target = Atlas.fitCamera(node, atlas.stage, context);
  if (!selection && camera.x === target.x && camera.y === target.y && camera.z === target.z) return;
  travel(() => {
    closeInspector();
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
      closeInspector();
      fly(Atlas.fitCamera(atlas.nodes.get(id), atlas.stage));
    } else showNode(id, true);
  });
}

function showRelated(id) {
  if (view?.overview && variableIndex.has(id) && !atlas.nodes.has(id)) return openVariable(id);
  if (!atlas.nodes.has(id) || atlas.visible && !atlas.visible.has(id)) return locateNode(id);
  inspectNode(id);
}

function home() {
  const target = Atlas.fitMap(atlas);
  if (!selectedLoop && !selection && camera.x === target.x && camera.y === target.y && camera.z === target.z) return;
  travel(() => {
    if (!selection?.pinned) closeInspector();
    selectedLoop = undefined;
    renderSimulation();
    fly(target);
  });
}

function fit() {
  const owner = viewMode() === 'variables' && currentOwner();
  if (atlas.owners.has(owner)) return fly(Atlas.fitOwner(atlas, owner));
  const focus = !view && projection.focus;
  fly(focus ? Atlas.fitCamera(focus, atlas.stage, projection.level === 1) : Atlas.fitMap(atlas));
}

function upLevel() {
  if (viewMode() !== 'structure') {
    if (layout !== 'overview') return changeLayout('overview');
    if (camera.z > atlas.home.z * 1.05) return home();
    return mode('structure');
  }
  if (view) return switchView();
  const parent = projection.focus?.parent;
  if (parent) return focusNode(parent);
  if (projection.level === 2) return focusNode(projection.focus.id, true);
  home();
}

function zoom(factor, x, y) {
  stop();
  const bounds = x == null && drawing.nodeBounds(selection?.node);
  const point = bounds && Atlas.overlaps(bounds, Atlas.rect(atlas.stage))
    ? { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 } : atlas.stage;
  paint(Atlas.zoomAt(atlas, camera, camera.z * factor, x ?? point.x, y ?? point.y));
}

function currentRelations() {
  return [...new Map(atlas.edges.flatMap(edge => edge.relations.map(relation => [relation.id, relation]))).values()];
}

function selectedRelations() {
  if (!selection?.relations) return [];
  const ids = new Set(selection.relations);
  return currentRelations().filter(relation => ids.has(relation.id));
}

function stopInspectorMotion() {
  inspectorMotion?.forEach(animation => animation.cancel());
  inspectorMotion = undefined;
}

function inspectorBounds() {
  const owner = drawing.nodeBounds(selection.owner);
  if (owner && Atlas.overlaps(owner, Atlas.rect(atlas.stage))) return owner;
  const id = selection.node ?? selection.nodes?.find(id => drawing.nodeBounds(id));
  for (let node = atlas.nodes.get(id); node; node = atlas.nodes.get(node.parent)) {
    const bounds = drawing.nodeBounds(node.id);
    if (bounds?.width && bounds.height) return bounds;
    const box = projection.boxes.get(node.id);
    if (box) return Atlas.rect(box);
  }
  const point = selection.relations && drawing.relationPoint(selection.relations, selection.fraction);
  const { x, y } = point ?? atlas.stage;
  return Atlas.rect({ x, y, width: 1, height: 1 });
}

function positionInspector() {
  if (!selection || inspector.hidden) return;
  const area = Atlas.rect(atlas.stage);
  area.right = Math.min(area.right, $('map-tools').getBoundingClientRect().left - 8);
  area.right = Math.max(area.left, area.right);
  inspector.style.maxWidth = `${area.right - area.left}px`;
  inspector.style.setProperty('--inspector-height', `${area.bottom - area.top}px`);
  const { x, y, maxHeight } = Atlas.placePopover(inspectorBounds(), inspector.offsetWidth, inspector.offsetHeight, area);
  if (maxHeight != null) inspector.style.setProperty('--inspector-height', `${maxHeight}px`);
  inspector.style.left = `${x}px`;
  inspector.style.top = `${y}px`;
}

function inspectorOrigin(anchor) {
  if (Atlas.overlaps(anchor, Atlas.rect(atlas.stage))) {
    const panel = inspector.getBoundingClientRect();
    const width = anchor.right - anchor.left, height = anchor.bottom - anchor.top;
    return {
      transform: `translate(${anchor.left - panel.left}px, ${anchor.top - panel.top}px) ` +
        `scale(${width / panel.width}, ${height / panel.height})`,
      opacity: 0.35,
    };
  }
  return { transform: 'translateY(8px)', opacity: 0 };
}

function animateInspector(anchor, closing = false) {
  const content = inspector.firstElementChild;
  const style = getComputedStyle(inspector);
  const visible = closing ? { transform: style.transform, opacity: style.opacity } : { transform: 'none', opacity: 1 };
  const contentOpacity = closing ? getComputedStyle(content).opacity : 1;
  stopInspectorMotion();
  const origin = inspectorOrigin(anchor);
  const duration = closing ? 270 : 370;
  const shell = inspector.animate(closing ? [visible, { ...origin, opacity: 0 }] : [origin, visible], {
    duration, easing: closing ? 'cubic-bezier(.45, 0, .8, .55)' : 'cubic-bezier(.2, .72, .25, 1)', fill: 'both',
  });
  const contentFrames = closing
    ? [{ opacity: contentOpacity }, { opacity: 0, offset: 0.42 }, { opacity: 0 }]
    : [{ opacity: 0 }, { opacity: 0, offset: 0.24 }, { opacity: 1, offset: 0.85 }, { opacity: 1 }];
  const fade = content.animate(contentFrames, { duration, fill: 'both' });
  inspectorMotion = [shell, fade];
  inspector.inert = closing;
  shell.onfinish = () => {
    if (inspectorMotion?.[0] !== shell) return;
    if (closing) {
      renderInspector();
      drawing.select(selection);
    } else stopInspectorMotion();
  };
}

function renderInspector(moveFocus = false) {
  const wasFocused = inspector.contains(document.activeElement);
  stopInspectorMotion();
  inspector.hidden = !selection || !!selection.preview;
  inspector.inert = false;
  inspector.replaceChildren();
  if (inspector.hidden) return;
  const content = el('div', inspector);
  const node = atlas.nodes.get(selection.node);
  const owner = nodes.get(selection.owner);
  const group = selection.nodes;
  const groupedVariables = group && viewMode() === 'variables';
  const title = group ? [owner?.name, groupedVariables ? '变量' : '部署实例'].filter(Boolean).join(' · ') : node?.name ?? '交互关系';
  el('h2', content, title, 'panel-title').id = 'inspector-title';
  if (selection.carrier) {
    el('p', content, `${owner.name}由${nodes.get(selection.carrier).name}承载`, 'meta');
  }

  function toggle(label, glyph, property) {
    const action = button(content, label, glyph, () => {
      selection = { ...selection, [property]: !selection[property] };
      action.setAttribute('aria-pressed', String(selection[property]));
      drawing.select(selection);
      save();
    }, 'inspect-toggle');
    action.setAttribute('aria-pressed', String(!!selection[property]));
  }

  if (node) {
    el('div', content, [kindLabel(node, model.kindNames), node.instance, node.variable ? undefined : node.tech].filter(Boolean).join(' · '), 'meta');
    const location = node.instance
      ? searchIndex.find(e => e.type === 'instance' && e.id === node.id && e.viewId === view.id)?.path
      : (node.variable ? ancestors(nodes.get(node.owner), nodes) : ancestors(node).slice(0, -1)).map(n => n.name);
    if (location?.length) el('p', content, location.join(' › '), 'inspector-path');
    if (node.description) el('p', content, node.description);
    renderViewLinks(content);
    if (node.variable) {
      const id = node.variableId ?? node.id;
      const output = el('p', content, variableValue(id), 'inspector-value');
      output.dataset.variableValue = id;
    } else if (viewMode() !== 'deployment') {
      const owned = model.variableGraph.variables.filter(variable => variable.owner === node.id || variable.owner.startsWith(node.id + '.'));
      if (owned.length) {
        el('h3', content, '变量 · ' + owned.length);
        for (const variable of owned) {
          const item = button(content, variable.name, 'flow', () => openVariable(variable.id), 'result');
          const output = el('small', item, variableValue(variable.id), 'result-kind');
          output.dataset.variableValue = variable.id;
        }
      }
    } else if (!node.instance) {
      const instances = AtlasNavigation.ids(AtlasNavigation.landing(nodes, view, node.id));
      if (instances.length) el('h3', content, '实例 · ' + instances.length);
      for (const id of instances) {
        const instance = atlas.nodes.get(id);
        button(content, instance.instance, 'server', () => inspectNode(id, true), 'result');
      }
    }
    for (const method of node.methods) el('code', content, method);

    const available = node.variable && view.overview && layout === 'overview'
      ? view.scene.wide.edges.flatMap(edge => edge.relations) : view ? currentRelations() : model.relations;
    const links = available.filter(rel =>
      rel.from === node.id || rel.to === node.id);
    for (const [title, related, outward] of [
      [node.variable ? '流向与影响' : '调用了谁', links.filter(rel => rel.from === node.id), true],
      [node.variable ? '来源与依赖' : '被谁调用', links.filter(rel => rel.from !== node.id), false],
    ]) {
      if (!related.length) continue;
      el('h3', content, title + ' · ' + related.length);
      for (const rel of related) {
        const id = outward ? rel.to : rel.from;
        const peer = outward ? rel.toName : rel.fromName;
        const row = button(content, '', outward ? 'arrow' : 'back', () => showRelated(id), 'result relation-result');
        const text = el('span', row, null, 'result-copy');
        el('strong', text, peer);
        el('span', text, [rel.kind === 'pipe' ? rel.label : rel.shortLabel ?? rel.label,
          rel.protocol, !rel.variable && (rel.async ? '异步' : '同步')]
          .filter(Boolean).join(' · '), 'result-context');
        row.title = [peer, rel.label, rel.protocol].filter(Boolean).join(' · ');
      }
    }
    if (links.length) toggle('突出直接关系', 'focus', 'isolated');
    if (view?.scope) button(content, '在全景中查看', 'fit', () => locateNode(node.id), 'primary');
    if (vscode && node.hasSourceModel) {
      const enter = button(content, '进入源模型', 'arrow', () => {
        vscode.postMessage({ type: 'enterSource', id: node.sourceId ?? node.id, version: model.version });
      }, 'primary');
      enter.dataset.declaration = '';
      enter.disabled = !!problem;
    }
    if (node.instance) declarationButton(content, '定位到实例声明', node.instanceLocation);
    declarationButton(content, node.instance ? '定位到服务定义' : '定位到模型源码', node);
  } else if (group) {
    if (groupedVariables && owner?.parent) {
      el('p', content, ancestors(nodes.get(owner.parent), nodes).map(node => node.name).join(' › '), 'inspector-path');
    }
    renderViewLinks(content);
    for (const id of group) {
      const item = atlas.nodes.get(id);
      const row = button(content, [item.name, item.instance].filter(Boolean).join(' · '), glyphFor(item),
        () => inspectNode(id, true), 'result');
      if (groupedVariables) {
        const output = el('small', row, variableValue(id), 'result-kind');
        output.dataset.variableValue = id;
      }
    }
  } else {
    renderViewLinks(content);
    for (const rel of selectedRelations()) {
      const from = atlas.nodes.get(rel.from), to = atlas.nodes.get(rel.to);
      el('h3', content, rel.kind === 'pipe' ? '数量流动' : rel.variable ? rel.shortLabel ?? rel.label :
        [rel.async ? '异步消息' : '同步调用', rel.protocol].filter(Boolean).join(' · '));
      el('p', content, rel.label);
      const caller = button(content, rel.fromName, 'back', () => showRelated(from.id), 'result');
      caller.title = '来源 · ' + rel.fromPath;
      const receiver = button(content, rel.toName, 'arrow', () => showRelated(to.id), 'result');
      receiver.title = '去向 · ' + rel.toPath;
      declarationButton(content, '定位到关系声明', rel);
    }
  }
  toggle('固定详情', 'pin', 'pinned');
  positionInspector();
  if (moveFocus || wasFocused) inspector.focus({ preventScroll: true });
}

function setSelection(next, focus = false) {
  selection = next;
  renderInspector(focus);
  drawing.select(selection);
  updateContext();
  save();
}

function closeInspector(restore = false) {
  if (!selection) return;
  const anchor = inspectorBounds();
  selection = undefined;
  if (restore) restoreFocus(inspectorTrigger);
  inspectorTrigger = undefined;
  if (!inspector.hidden && !reducedMotion.matches) animateInspector(anchor, true);
  else renderInspector();
  drawing.select(selection);
  updateContext();
  save();
}

function revealNode(node) {
  const stage = Atlas.rect(atlas.stage);
  const box = projection.boxes.get(node.id);
  if (box && Atlas.overlaps(drawing.nodeBounds(node.id) ?? Atlas.rect(box), stage)) return;
  if (atlas.owners.has(node.owner)) return fly(Atlas.fitOwner(atlas, node.owner));
  if (node.detailZoom) return fly(Atlas.fitTargets(atlas, [node.id]));
  const parent = atlas.nodes.get(node.parent);
  const z = parent?.focusZ ?? (node.children.length ? node.contextZ : Math.min(node.focusZ, atlas.home.z * 1.8));
  fly({ x: node.x, y: node.y, z });
}

function showNode(id, focus = false, trigger = document.activeElement) {
  const node = atlas.nodes.get(id);
  if (!node) return;
  inspectorTrigger = trigger;
  setSelection({ node: id, pinned: selection?.pinned }, focus);
  if (!canvas.contains(trigger) || trigger.matches('[data-peer]')) revealNode(node);
  if (!reducedMotion.matches) animateInspector(inspectorBounds());
}

function inspectNode(id, focus = false, trigger) {
  if (view?.overview && layout === 'overview' && !atlas.nodes.has(id) && variableIndex.has(id)) return openVariable(id);
  if (selection?.node === id && !selection.carrier && !selection.preview) return;
  travel(() => showNode(id, focus, trigger));
}

function inspectOwner(id, focus = false, trigger = document.activeElement) {
  const owned = AtlasNavigation.ids(AtlasNavigation.landing(nodes, view, id)).filter(key => atlas.nodes.has(key));
  travel(() => {
    inspectorTrigger = trigger;
    setSelection({ owner: id, nodes: owned, pinned: selection?.pinned }, focus);
    fly(Atlas.fitOwner(atlas, id));
  });
}

function linkFraction(line, pointer) {
  if (!pointer) return 0.5;
  const length = line.getTotalLength();
  let nearest = Infinity, fraction = 0;
  for (let step = 0; step <= 32; step++) {
    const point = line.getPointAtLength(length * step / 32);
    const distance = Math.hypot(point.x - pointer.x, point.y - pointer.y);
    if (distance < nearest) {
      nearest = distance;
      fraction = step / 32;
    }
  }
  return fraction;
}

function inspectLink(link, focus, trigger, pointer) {
  const relations = link.relations.map(rel => rel.id);
  if (!selection?.preview && relations.join() === selection?.relations?.join()) return;
  travel(() => {
    inspectorTrigger = trigger;
    setSelection({ relations, fraction: linkFraction(link.line, pointer), pinned: selection?.pinned }, focus);
    if (!reducedMotion.matches) animateInspector(inspectorBounds());
  });
}

function viewMode(entry = view) {
  return AtlasNavigation.mode(entry);
}

function viewForMode(type) {
  if (type === 'structure') return model.views.find(entry => entry.id === architectureViewId);
  const candidates = model.views.filter(entry => entry.type === type);
  return candidates.find(entry => entry.id === deploymentViewId) ?? candidates[0];
}

function currentOwner() {
  return AtlasNavigation.owner(atlas, selection, projection.focus ?? focusedOwnership());
}

function viewSubject(variable) {
  if (variable) return { owner: variableIndex.get(variable)?.owner, variable };
  if (selectedLoop && !selection) {
    const owners = [...new Set(selectedLoop.variables.map(id => variableIndex.get(id).owner))];
    if (owners.length === 1) return { owner: owners[0], loop: selectedLoop.id };
  }
  if (selection?.missing && selection.keys) return { keys: new Set(selection.keys) };
  if (selection?.relations) return { keys: AtlasNavigation.relationKeys(selectedRelations()) };
  return AtlasNavigation.subject(atlas, selection, projection.focus ?? focusedOwnership());
}

function viewDestination(next, { owner, variable, instance, keys } = {}) {
  if (keys?.size) {
    if (next?.scope && [...keys].some(id => !next.scope.relations.includes(id))) next = undefined;
    return { next, landing: AtlasNavigation.relationLanding(model, next, keys) };
  }
  if (next?.scope && owner && !next.scope.visible.includes(owner)) next = undefined;
  return { next, landing: AtlasNavigation.landing(nodes, next, owner, variable, instance) };
}

function renderViewLinks(content) {
  const subject = viewSubject();
  for (const [type, label, glyph] of [
    ['structure', '在架构中查看', 'structure'],
    ['variables', '在动态图中查看', 'activity'],
    ['deployment', '在部署图中查看', 'server'],
  ]) {
    if (type === viewMode()) continue;
    const target = viewForMode(type);
    if ((target || type === 'structure') && viewDestination(target, subject).landing) {
      button(content, label, glyph, () => switchView(target, undefined, true), 'primary');
    }
  }
}

function changeLayout(next) {
  if (layout === next) return home();
  const retained = selection && !selection.missing ? { ...selection, preview: !selection.pinned } : undefined;
  const before = !reducedMotion.matches && drawing.positions();
  travel(() => {
    selectedLoop = undefined;
    mount(view, { layout: next, selection: retained });
    if (before) finishViewMotion = drawing.transition(before);
  });
}

function switchView(next, variable, inspect = false) {
  const crossing = viewMode() !== AtlasNavigation.mode(next) || next?.type === 'deployment';
  const subject = (variable || crossing) ? viewSubject(variable) : undefined;
  const { next: target, landing } = viewDestination(next, subject);
  const requested = AtlasNavigation.layoutFor(target, landing);
  if (view === target && (!variable || atlas.nodes.has(variable))) {
    if (variable) inspectNode(variable, true);
    return;
  }
  const before = !reducedMotion.matches && drawing.positions();
  const trigger = document.activeElement;
  const focus = inspector.contains(trigger);
  const preview = !variable && !inspect && !selection?.pinned;
  const overview = preview && (camera.z <= atlas.home.z * 1.06 || selection?.preview && selection.overview);
  if (!dockedDirectory.matches) setDirectory(false);
  travel(() => {
    // Preserve the original variable/instance across any number of mapped
    // views. A new direct selection starts a fresh trail.
    const origin = subject?.owner ? subject : undefined;
    let mapped;
    if (landing) mapped = { ...landing, origin, preview, overview, pinned: selection?.pinned };
    else if (origin || subject?.keys?.size) {
      mapped = { origin, overview, keys: subject.keys && [...subject.keys], preview: true, missing: true };
    }
    const saved = visits.get(target?.id ?? '');
    const loop = subject?.loop && target?.type === 'variables' && saved?.loop === subject.loop;
    const returning = preview && selection?.preview && landing?.node && saved?.selection?.node === landing.node;
    if (loop || (!crossing && !variable)) mount(target, saved);
    else {
      const restore = returning || (!landing && !overview && saved);
      const entry = restore ? { ...saved, selection: undefined } : { layout: requested };
      mount(target, entry, { landing: mapped, overview: overview || returning, crossing });
    }
    if (!loop && mapped && !mapped.preview) {
      inspectorTrigger = trigger;
      if (focus) restoreFocus(inspector);
    } else if (focus) restoreFocus(canvas);
    if (before) finishViewMotion = drawing.transition(before);
  });
}

function mode(type) {
  if (type === viewMode()) return;
  const next = viewForMode(type);
  if (next || type === 'structure') switchView(next);
}

function openVariable(id) {
  switchView(viewForMode('variables'), id);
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
  actions.hidden = !graph.actions.length;
  $('simulation-footer').hidden = !graph.actions.length;
  for (const loop of graph.loops) {
    const kind = loop.type === 'balancing' ? '平衡' : '增强';
    const control = button(loops, '', 'flow', () => {
      pauseSimulation();
      travel(() => {
        const active = selectedLoop !== loop;
        selectedLoop = active ? loop : undefined;
        if (!dockedDirectory.matches) setDirectory(false);
        if (layout === 'overlay') mount(view, { layout: 'overview', loop: selectedLoop?.id });
        closeInspector();
        renderSimulation();
        fly(active ? Atlas.fitTargets(atlas, [...new Set(loop.variables)]) : atlas.home);
      });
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
  if (!simulated || viewMode() === 'deployment') {
    drawing.activity(undefined);
    return;
  }
  const diagram = view?.type === 'variables';
  const loop = diagram && selectedLoop;
  const active = new Set();
  if (diagram) {
    for (const id of loop?.variables ?? simulated.activeVariables) active.add(id);
  }
  const owners = loop ? loop.variables.map(id => variableIndex.get(id).owner) : simulated.owners;
  for (const id of owners) {
    for (let node = nodes.get(id); node; node = nodes.get(node.parent)) active.add(node.id);
  }
  const values = diagram ? new Map([...variableIndex.keys()].map(id => [id, variableValue(id)])) : undefined;
  const relations = diagram ? new Set([...(loop?.connections ?? simulated.activeConnections), ...simulated.relations]) : simulated.relations;
  drawing.activity({ nodes: active, relations,
    values, isolate: !!loop });
  for (const output of document.querySelectorAll('[data-variable-value]')) {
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

function renderControls() {
  const type = viewMode();
  const hasControls = !$('action-list').hidden || !$('loop-control').hidden;
  simulationPanel.hidden = type !== 'variables' || !hasControls;
  if (type === 'deployment') pauseSimulation();

  const structure = $('structure'), variables = $('variables'), deployment = $('deployment');
  variables.disabled = !model.views.some(entry => entry.type === 'variables');
  deployment.disabled = !model.views.some(entry => entry.type === 'deployment');
  variables.title = variables.disabled ? '动态 · 此模型未声明变量' : '动态';
  deployment.title = deployment.disabled ? '部署 · 此模型未定义部署图' : '部署';
  modePickerButton.disabled = false;
  for (const control of [structure, variables, deployment]) {
    control.setAttribute('aria-pressed', String(type === control.id));
  }
  navigatorButton.disabled = false;
}

function mount(nextView, entry, { reload = false, landing, crossing = false, overview = false } = {}) {
  stop();
  const previousView = view;
  const previousLayout = layout;
  view = nextView;
  layout = view?.scene ? entry?.layout ?? 'overview' : 'overview';
  if (layout === 'details' && !view.overview) layout = 'overview';
  selectedLoop = viewMode() === 'variables' && layout !== 'overlay' ?
    model.variableGraph.loops.find(loop => loop.id === entry?.loop) : undefined;
  if (viewMode() === 'structure') architectureViewId = viewKey();
  else if (viewMode() === 'deployment') deploymentViewId = viewKey();
  renderControls();
  const stage = stageRect();
  const orientation = innerWidth < innerHeight * 0.94 ? 'tall' : 'wide';
  const base = model.atlas[orientation];
  const nextScene = Atlas.perspective(base, view, layout);
  const shared = nextScene.layer ? Atlas.sharedMap(base, stage, [nextScene]) : undefined;
  atlas = Atlas.prepare(nextScene, stage, view?.scope, view?.frame, shared);
  if (view !== previousView) directory.scrollTop = 0;
  if (reload || view !== previousView || previousLayout !== layout) {
    projection = undefined;
    renderDirectory();
  }
  const rebuilt = !drawing || reload || scene?.vertical !== nextScene.vertical;
  if (rebuilt) {
    drawing = renderer(canvas, atlas, { architecture: nodes, kindNames: model.kindNames, showContext: !view });
    projection = undefined;
  } else drawing.use(atlas, !view);
  scene = nextScene;

  const previousSelection = selection;
  selection = landing ?? entry?.selection;
  const visible = id => atlas.nodes.has(id) && (!atlas.visible || atlas.visible.has(id));
  if (selection?.node && !visible(selection.node)) selection = undefined;
  if (selection?.nodes) {
    const ids = selection.nodes.filter(visible);
    if (!ids.length) selection = undefined;
    else if (ids.length !== selection.nodes.length) selection = { ...selection, nodes: ids };
  }
  if (selection?.carrier && (!nodes.has(selection.carrier) || !nodes.has(selection.owner))) {
    selection = { ...selection, carrier: undefined, owner: undefined };
  }
  const relations = selectedRelations();
  if (selection?.relations && !relations.length) selection = undefined;
  const empty = !(atlas.visible?.size ?? scene.nodes.length);
  $('camera-controls').hidden = empty;
  $('map-level').hidden = empty;
  canvas.setAttribute('aria-label', view?.title ?? model.workspace + ' · C4 架构图');
  const viewport = entry?.frame === view?.frame ? entry?.viewport : undefined;
  const owner = selection?.owner ?? atlas.nodes.get(selection?.node)?.owner;
  let restored = viewport ? Atlas.restoreCamera(atlas, viewport) : Atlas.fitMap(atlas);
  const homeBoxes = overview && Atlas.project(atlas, restored).boxes;
  const framed = id => homeBoxes.has(id) && Atlas.overlaps(Atlas.rect(homeBoxes.get(id)), Atlas.rect(atlas.stage));
  const atHome = homeBoxes && (relations.length
    ? relations.every(rel => framed(rel.from) && framed(rel.to))
    : AtlasNavigation.ids(selection).every(framed));
  if (landing && selection && !selection.missing && !atHome) {
    if (relations.length) restored = Atlas.fitRelations(atlas, relations);
    else if (crossing && viewMode() === 'variables') {
      const context = AtlasNavigation.neighbourhood(atlas, selection, model.variableGraph.loops);
      restored = Atlas.fitTargets(atlas, context);
    } else if (atlas.owners.has(owner)) restored = Atlas.fitOwner(atlas, owner);
    else restored = Atlas.fitTargets(atlas, AtlasNavigation.ids(selection));
  }
  paint(restored);
  if (rebuilt || previousLayout !== layout || view !== previousView || selection !== previousSelection || (!selection && !inspector.hidden)) renderInspector();
  drawing.select(selection);
  renderSimulation();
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
  if (vscode) $('return-entry').hidden = !data.canReturn;
  if (data.type === 'error') {
    problem = data;
    updateMessage();
  } else if (data.type === 'diagram') {
    const before = remember();
    const wanted = before?.view ?? state.activeView;
    model = data;
    problem = undefined;
    nodes = new Map(model.atlas.wide.nodes.map(n => [n.id, n]));
    prepareSimulation(model.variableGraph);
    searchIndex = AtlasSearch.index(model);
    if (!atlas) setDirectory(state.directoryOpen ?? dockedDirectory.matches);
    const restored = data.focus ? undefined : model.views.find(v => v.id === wanted);
    mount(restored, visits.get(restored?.id ?? ''), { reload: true });
    updateHistory();
    if (data.focus) locateNode(data.focus);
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
  if (data?.owner != null) return { owner: data.owner };
  if (data?.node != null || data?.info != null) return { node: data.node ?? data.info, info: data.info != null };
}

function activate(target, keyboard = false, pointer) {
  const trigger = target.closest('[role="button"]');
  const item = hit(target);
  if (item?.peer) inspectNode(item.peer, keyboard, trigger);
  else if (item?.link) inspectLink(item.link, keyboard, trigger, pointer);
  else if (item?.owner) inspectOwner(item.owner, keyboard, trigger);
  else if (item?.node) {
    const n = atlas.nodes.get(item.node);
    if (item.info && atlas.owners.has(n.id)) return inspectOwner(n.id, keyboard, trigger);
    if (view?.scope && n.children.length && !item.info) locateNode(n.id);
    else if (n.children.length && !item.info) focusNode(n.id);
    else inspectNode(n.id, keyboard, trigger);
  } else closeInspector();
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
  const click = pressed;
  pressed = null;
  gesture = pointers.size ? pointPair() : undefined;
  if (!gesture) canvas.classList.remove('dragging');
  if (event.type === 'pointerup' && click && model && canvas.contains(click.target)) activate(click.target, false, click);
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
  icon(element, element.dataset.icon, 18);
  if (label.childNodes.length) element.append(label);
}

navigatorButton.onclick = () => setDirectory(directory.hidden);
backButton.onclick = () => history(previousVisits, nextVisits, forwardButton);
forwardButton.onclick = () => history(nextVisits, previousVisits, backButton);
modePicker.addEventListener('toggle', event => {
  if (event.newState === 'open') restoreFocus(modePicker.querySelector('[aria-pressed="true"]'));
});
for (const control of $('modes').children) {
  control.onclick = () => {
    modePicker.hidePopover();
    restoreFocus(modePickerButton);
    mode(control.id);
  };
}
$('reset-simulation').onclick = () => {
  resetSimulation();
  renderSimulation();
};
$('zoom-in').onclick = () => zoom(1.32);
$('zoom-out').onclick = () => zoom(1 / 1.32);
$('recenter').onclick = home;
$('fit').onclick = fit;
document.addEventListener('pointerdown', event => {
  if (!event.target.closest('#canvas, #inspector, #map-history, #mode-picker, #mode-picker-button, #camera-controls, #loop-list, [data-layout], #navigator')) closeInspector();
  if (!directory.hidden && !dockedDirectory.matches && !event.target.closest('#sidebar, #mode-picker, #mode-picker-button')) {
    setDirectory(false);
  }
});
document.addEventListener('keydown', event => {
  if (!model || modePicker.matches(':popover-open') || event.ctrlKey || event.metaKey || event.altKey || event.isComposing || event.keyCode === 229) return;
  if (event.key === 'Escape') {
    if (!directory.hidden && (!dockedDirectory.matches || sidebar.contains(event.target))) {
      setDirectory(false);
      restoreFocus(navigatorButton);
    } else if (selection) closeInspector(true);
    else upLevel();
  } else if (event.target.matches('input, select, textarea')) return;
  else if (event.target.closest('#directory') && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
    const rows = [...directory.querySelectorAll('.directory-item')];
    const i = rows.indexOf(event.target);
    rows[i + (event.key === 'ArrowDown' ? 1 : -1)]?.focus();
  } else if ((event.key === 'Enter' || event.key === ' ') && event.target.closest('#canvas [role="button"]')) {
    activate(event.target, true);
  } else if (event.key === '[') backButton.click();
  else if (event.key === ']') forwardButton.click();
  else if (event.key === '0' || event.key === 'Home') home();
  else if (event.key === 'f' || event.key === 'F') fit();
  else if (event.key === '+' || event.key === '=') zoom(1.32);
  else if (event.key === '-') zoom(1 / 1.32);
  else return;
  event.preventDefault();
});

dockedDirectory.addEventListener('change', () => {
  if (!dockedDirectory.matches) setDirectory(false);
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
