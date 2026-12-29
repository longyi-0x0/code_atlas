'use strict';

const vscode = acquireVsCodeApi();
const $ = (id) => document.getElementById(id);
const canvas = $('canvas');
const directory = $('directory');
const navigatorButton = $('navigator');
const storyToggle = $('story-toggle');
const storyPanel = $('story-panel');
const message = $('message');
const fit = $('fit');
const zoomIn = $('zoom-in');
const zoomOut = $('zoom-out');

const levels = { landscape: 45, context: 70, container: 100, component: 185, code: 320 };
const staticTypes = Object.keys(levels);
const glyphs = {
  menu: 'M4 6H20M4 12H20M4 18H15',
  close: 'M6 6 18 18M18 6 6 18',
  back: 'M20 12H4M11 5 4 12 11 19',
  minus: 'M5 12H19',
  plus: 'M5 12H19M12 5V19',
  down: 'M6 9 12 15 18 9',
  person: 'M7 7a5 5 0 1 0 10 0 5 5 0 1 0-10 0M2 23q0-9 10-9t10 9',
  browser: 'M4 3.5H20Q22 3.5 22 5.5V18.5Q22 20.5 20 20.5H4Q2 20.5 2 18.5V5.5Q2 3.5 4 3.5Z M2 9H22M5.5 6.25h.1 M8.5 6.25h.1',
  phone: 'M8 2H16Q18.5 2 18.5 4.5V19.5Q18.5 22 16 22H8Q5.5 22 5.5 19.5V4.5Q5.5 2 8 2Z M10.5 5H13.5 M11 18.8H13',
  payment: 'M4 4H20Q22 4 22 6V18Q22 20 20 20H4Q2 20 2 18V6Q2 4 4 4Z M2 9H22 M6 15H10',
  bell: 'M5.5 10a6.5 6.5 0 1 1 13 0Q18.5 13 21 16Q21.6 17.5 20 17.5H4Q2.4 17.5 3 16Q5.5 13 5.5 10Z M10 20.5Q12 23 14 20.5 M12 2V3.5',
  code: 'M7 6 1.8 12 7 18M17 6 22.2 12 17 18 M14 3 10 21',
  flow: 'M8.5 2.5H15.5V8.5H8.5Z M2 15.5H9V21.5H2Z M15 15.5H22V21.5H15Z M12 8.5V12M5.5 15.5V12H18.5V15.5',
  box: 'M12 2 21 7 21 17 12 22 3 17 3 7Z M3 7 12 12 21 7 M12 12V22 M7.5 4.5 16.5 9.5V13',
  send: 'M2 10 22 2 14 22 10 14Z M10 14 22 2',
  database: 'M3.5 6a8.5 3.6 0 1 0 17 0a8.5 3.6 0 1 0 -17 0 M3.5 6V18a8.5 3.6 0 0 0 17 0V6 M3.5 12a8.5 3.6 0 0 0 17 0',
  arrow: 'M2 12H22M15 5 22 12 15 19',
  check: 'M3 13 9 19 21 5',
};

let model;
let activeView = vscode.getState()?.activeView;
let diagram;
let camera = { x: 0, y: 0, zoom: 1 };
let world;
let grid;
let viewport;
let selectedStep;
let routedSteps = [];
let gesture;
const pointers = new Map();

function svg(tag, attributes, parent, content) {
  const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  if (content !== undefined) element.textContent = content;
  parent.append(element);
  return element;
}

function icon(parent, name, size = 22) {
  const root = svg('svg', { width: size, height: size, viewBox: '0 0 24 24', 'aria-hidden': 'true' }, parent);
  svg('path', { class: 'glyph', d: glyphs[name] }, root);
}

function text(parent, x, y, content, className, width) {
  const label = svg('text', { x, y, class: className }, parent, content);
  if (width && label.getComputedTextLength() > width) {
    label.setAttribute('textLength', width);
    label.setAttribute('lengthAdjust', 'spacingAndGlyphs');
  }
  return label;
}

function glyphFor(node) {
  const value = [node.name, node.description, node.tech].join(' ');
  if (node.kind === 'person') return 'person';
  if (/postgres|mysql|sql|mongo|redis|database|数据库/i.test(value)) return 'database';
  if (/扣款|支付|payment|billing/i.test(node.name)) return 'payment';
  if (/通知|notification/i.test(node.name)) return 'bell';
  if (/手机|移动|mobile|phone/i.test(node.name)) return 'phone';
  if (/网页|浏览器|browser|web/i.test(node.name)) return 'browser';
  if (/事件|发布|event|publish/i.test(node.name)) return 'send';
  if (/策略|policy/i.test(node.name)) return 'check';
  if (/handler/i.test(node.name)) return 'arrow';
  if (/api|workflow/i.test(node.name)) return 'code';
  if (node.kind === 'system' || node.target) return 'flow';
  return 'box';
}

function glyph(parent, name, size, y = 0) {
  svg('path', { class: 'glyph', d: glyphs[name], transform: `translate(${-size / 2},${y - size / 2}) scale(${size / 24})` }, parent);
}

function tile(parent, y = 0) {
  const shape = svg('g', { transform: `translate(0,${y})` }, parent);
  svg('path', { class: 'tile-shadow', d: 'M-56 20 0 -10 56 20 0 50Z' }, shape);
  svg('path', { class: 'tile-front', d: 'M-54 -2V10Q-54 13 -50 15L-6 38Q0 41 6 38L50 15Q54 13 54 10V-2Z' }, shape);
  svg('path', { class: 'tile-side', d: 'M0 29V39.5Q2 40 6 38L50 15Q54 13 54 10V-2Z' }, shape);
  svg('path', { class: 'tile-top', d: 'M-50 -6 -6 -29Q0 -32 6 -29L50 -6Q58 -2 50 2L6 25Q0 28 -6 25L-50 2Q-58 -2 -50 -6Z' }, shape);
  svg('path', { class: 'tile-light', d: 'M-43 13l10 5' }, shape);
  return shape;
}

function stack(parent, scale) {
  const shadow = svg('g', { transform: `scale(${scale})` }, parent);
  svg('ellipse', { class: 'stack-halo', cx: 0, cy: 24, rx: 155, ry: 130 }, shadow);
  const layers = svg('g', { transform: 'scale(1.91 1.7)' }, shadow);
  tile(layers, 37).classList.add('stack-base');
  tile(layers, 18).classList.add('stack-base');
  tile(layers).classList.add('selected-face');
  svg('path', { class: 'stack-symbol', d: 'M-20 -8 0 -18 20 -8 0 2Z M-19 -3 0 7 19 -3M-19 2 0 12 19 2' }, layers);
}

function makeInteractive(group, label, action) {
  group.setAttribute('role', 'button');
  group.setAttribute('aria-label', label);
  group.setAttribute('tabindex', '0');
  group.addEventListener('click', action);
  group.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    action();
  });
}

function renderGroup(group, parent) {
  const x = group.x - group.width / 2;
  const y = group.y - group.height / 2;
  const style = group.style ?? 'scope';
  const layer = svg('g', { class: `boundary ${style}${group.selected ? ' selected' : ''}` }, parent);
  const radius = { platform: 36, 'code-scope': 28 }[style] ?? 16;
  svg('rect', { x, y, width: group.width, height: group.height, rx: radius }, layer);
  const subtitle = group.subtitle ?? (style === 'platform' && group.kind ? model.kindNames[group.kind] : '');
  if (style === 'platform') {
    text(layer, x + 37, y + 44, group.name, 'boundary-name', group.width - 74);
    if (subtitle) text(layer, x + 37, y + 68, subtitle, 'boundary-subtitle', group.width - 74);
  } else if (style === 'code-scope' || style === 'host') {
    const label = style === 'host' ? [group.tech, group.name].filter(Boolean).join(' · ')
      : [group.name, group.tech].filter(Boolean).join(' / ');
    text(layer, group.x, y + (style === 'host' ? 30 : 89), label, 'boundary-center', group.width - 24);
  } else {
    const qualifier = subtitle || (group.tech ? `${group.tech} ${model.kindNames.component}` : '');
    text(layer, x + 35, y + (diagram.framed ? 44 : 25), [group.name, qualifier].filter(Boolean).join(' / '),
      'boundary-label', group.width - 45);
  }
  svg('title', {}, layer, [group.name, group.tech].filter(Boolean).join(' · '));
}

function renderCard(group, node, face) {
  const width = node.width === 108 ? 168 : node.width;
  const height = face === 'card' ? 88 : node.height;
  svg('rect', {
    class: 'card-face', x: -width / 2, y: -height / 2, width, height,
    rx: face === 'instance' ? 10 : 16,
  }, group);
  if (face === 'uml') {
    const nameY = -height / 2 + 46;
    text(group, 0, nameY - 24, `«${node.kind}»`, 'uml-kind centered', width - 22);
    text(group, 0, nameY, node.name, 'uml-title centered', width - 22);
    svg('path', { class: 'uml-rule', d: `M${-width / 2} ${nameY + 16}h${width}` }, group);
    (node.details ?? node.methods).forEach((method, index) => {
      text(group, 0, nameY + 40 + index * 17, method, 'uml-method centered', width - 22);
    });
  } else {
    text(group, 0, -2, node.name, 'node-title centered', width - 22);
    const caption = face === 'instance' ? `容器实例 / ${node.instance}`
      : [node.external ? '外部系统' : '', node.description].filter(Boolean).join(' · ');
    if (caption) text(group, 0, 21, caption, 'node-caption centered', width - 22);
  }
}

function renderNode(node, parent) {
  const face = node.face ?? (node.instance ? 'instance' : ['class', 'interface'].includes(node.kind) ? 'uml'
    : node.kind === 'person' ? 'person' : node.kind === 'system' ? 'endpoint' : 'tile');
  const group = svg('g', {
    class: `node face-${face}${node.selected ? ' selected' : ''}${node.compact ? ' compact' : ''}`,
    transform: `translate(${node.x},${node.y})`,
  }, parent);
  const scale = node.faceScale ?? 1;
  const title = [node.name, model.kindNames[node.kind], node.instance, node.tech, node.description, ...node.methods];
  svg('title', {}, group, title.filter(Boolean).join('\n'));

  if (['card', 'instance', 'uml'].includes(face)) {
    renderCard(group, node, face);
  } else {
    // Dagre sizes include captions, while the reference layouts anchor directly to the symbol.
    const y = diagram.framed ? 0 : -node.height / 2 + 36;
    const symbol = svg('g', { class: 'symbol', transform: `translate(0,${y}) scale(${scale})` }, group);
    if (face === 'stack') {
      stack(symbol, 1);
    } else {
      if (face === 'tile') {
        tile(symbol).classList.toggle('selected-face', node.selected === true);
      } else if (face === 'person') {
        svg('circle', { class: 'person-face', r: 34 }, symbol);
      } else {
        svg('rect', { class: 'endpoint-shadow', x: -37, y: -34, width: 74, height: 74, rx: 21 }, symbol);
        svg('rect', { class: 'endpoint-face', x: -37, y: -37, width: 74, height: 74, rx: 21 }, symbol);
      }
      glyph(symbol, glyphFor(node), face === 'person' ? 30 : face === 'endpoint' ? 34 : 24, face === 'tile' ? -2 : 0);
    }
    const titleY = y + (face === 'stack' ? (node.compact ? 138 : 181)
      : face === 'tile' ? (node.compact ? 72 : scale === 2 ? 124 : 69 + (diagram.type === 'component' ? 16 : 0))
        : face === 'person' ? 62 : 67 * scale + 4);
    const maxWidth = diagram.framed ? (face === 'stack' ? 260 : 185) : node.width - 16;
    const names = diagram.framed ? [node.name] : node.titleLines;
    names.forEach((name, index) => text(group, 0, titleY + index * 20,
      name + (face === 'stack' && node.target ? ' ›' : ''), 'node-title centered', maxWidth));
    if (!node.compact) {
      const caption = node.caption ?? [node.description, node.kind === 'component' ? '' : node.tech].filter(Boolean).join(' · ');
      const details = diagram.framed ? [caption] : node.details;
      details.filter(Boolean).forEach((detail, index) => text(group, 0,
        titleY + (names.length - 1) * 20 + (face === 'stack' ? 30 : 25) + index * 17,
        detail, 'node-caption centered', maxWidth));
    }
    if (node.target && face === 'tile' && scale === 2) {
      text(group, 0, titleY + 74, '＋ 放大查看实现', 'node-hint centered', maxWidth);
    }
  }

  if (node.target) {
    const area = face === 'stack' ? [-112, -65, 224, 258]
      : ['uml', 'instance', 'card'].includes(face) ? [-node.width / 2, -node.height / 2, node.width, node.height]
        : [-62 * scale, diagram.framed ? -34 * scale : -node.height / 2, 124 * scale,
          diagram.framed ? 118 * scale : node.height];
    svg('rect', { class: 'node-hit', x: area[0], y: area[1], width: area[2], height: area[3], rx: 16 }, group);
    makeInteractive(group, `查看 ${node.name}`, () => changeView(node.target, { focus: true }));
  }
}

function renderEdge(edge, paths, labels, nodeMap) {
  let points = edge.points;
  if (!diagram.framed) {
    const from = nodeMap.get(edge.from);
    const to = nodeMap.get(edge.to);
    const socket = (node, toward) => {
      if (node.instance || ['class', 'interface'].includes(node.kind)) return null;
      const radius = node.kind === 'container' || node.kind === 'component' ? 54 : 36;
      return { x: node.x + Math.sign(toward.x - node.x) * radius, y: node.y - node.height / 2 + 36 };
    };
    const a = socket(from, points[1]) ?? points[0];
    const b = socket(to, points.at(-2)) ?? points.at(-1);
    points = [a, ...points.slice(1, -1), b];
  }
  const pathData = (point) => `${point.x} ${point.y}`;
  let d = `M${pathData(points[0])}`;
  if (edge.curve) {
    for (let i = 1; i < points.length; i += 3) d += ` C${points.slice(i, i + 3).map(pathData).join(' ')}`;
  } else if (!diagram.framed && points.length > 2) {
    for (let i = 1; i < points.length - 1; i++) {
      const last = points[i - 1];
      const point = points[i];
      const next = points[i + 1];
      const round = (adjacent) => {
        const ratio = Math.min(0.4, 20 / (Math.hypot(point.x - adjacent.x, point.y - adjacent.y) || 1));
        return pathData({ x: point.x + (adjacent.x - point.x) * ratio, y: point.y + (adjacent.y - point.y) * ratio });
      };
      d += ` L${round(last)} Q${pathData(point)} ${round(next)}`;
    }
    d += ` L${pathData(points.at(-1))}`;
  } else {
    d += ` L${points.slice(1).map(pathData).join(' ')}`;
  }
  const path = svg('path', {
    class: edge.async ? 'edge async' : 'edge', d, 'marker-end': 'url(#arrow)',
  }, paths);
  svg('title', {}, path, `${edge.fromName} → ${edge.toName} · ${edge.label}`);
  if (edge.quiet) return { edge, path };
  const label = svg('g', { class: 'edge-label', transform: `translate(${edge.x},${edge.y})` }, labels);
  const summary = edge.short ? edge.protocol ?? (edge.async ? '异步' : edge.label)
    : [edge.label, edge.protocol].filter(Boolean).join(' · ');
  const lines = diagram.framed || edge.step ? [edge.step ? `${edge.step} · ${summary}` : summary] : edge.lines;
  const pill = edge.step && svg('rect', { y: -23, height: 34, rx: 17, class: 'step-pill' }, label);
  const lengths = lines.map((line, index) => text(label, 0, index * 15, line, 'edge-text centered',
    diagram.framed ? 158 : edge.width + 36).getComputedTextLength());
  if (pill) {
    const width = Math.max(120, Math.max(...lengths) + 14);
    pill.setAttribute('width', width);
    pill.setAttribute('x', -width / 2);
    makeInteractive(label, `步骤 ${edge.step} ${summary}`, () => {
      chooseStep(edge.step);
      setPopover(storyToggle, storyPanel, true);
    });
  }
  return { edge, path, label };
}

function definitions() {
  const defs = svg('defs', {}, canvas);
  grid = svg('pattern', { id: 'dot-grid', patternUnits: 'userSpaceOnUse', width: 24, height: 24 }, defs);
  svg('circle', { cx: 12, cy: 12, r: 0.95, class: 'grid-dot' }, grid);
  for (const [id, light, dark] of [['tile-white', '#f1f4ff', '#ffffff'], ['tile-blue', '#6b82ff', '#4657ed']]) {
    const gradient = svg('linearGradient', { id, x1: 0, y1: 0, x2: '.55', y2: 1 }, defs);
    svg('stop', { 'stop-color': light }, gradient);
    svg('stop', { offset: 1, 'stop-color': dark }, gradient);
  }
  const arrow = svg('marker', {
    id: 'arrow', viewBox: '0 0 10 12', refX: 9, refY: 6,
    markerWidth: 10, markerHeight: 12, markerUnits: 'userSpaceOnUse', orient: 'auto',
  }, defs);
  svg('path', { d: 'M1 1.5 8.5 6 1 10.5', class: 'arrowhead' }, arrow);
  svg('rect', { width: '100%', height: '100%', fill: 'url(#dot-grid)' }, canvas);
}

function setPopover(button, panel, open) {
  button.setAttribute('aria-expanded', String(open));
  panel.hidden = !open;
  if (button === navigatorButton) {
    button.replaceChildren();
    icon(button, open ? 'close' : 'menu');
  }
}

function renderDirectory() {
  const views = $('views');
  views.replaceChildren();
  for (const [heading, types] of [['画布定位', staticTypes], ['场景与环境', ['dynamic', 'deployment']]]) {
    const entries = types.flatMap((type) => model.diagrams.filter((view) => view.type === type));
    if (!entries.length) continue;
    const section = document.createElement('section');
    const headingElement = document.createElement('h2');
    headingElement.textContent = heading;
    section.append(headingElement);
    for (const view of entries) {
      const button = document.createElement('button');
      const name = document.createElement('span');
      const target = document.createElement('span');
      name.textContent = view.viewName;
      target.textContent = view.title;
      button.append(name, target);
      if (view.id === activeView) button.setAttribute('aria-current', 'true');
      button.addEventListener('click', () => changeView(view.id, { focus: true }));
      section.append(button);
    }
    views.append(section);
  }
}

function chooseStep(number, highlight = true) {
  selectedStep = number;
  const current = routedSteps.find(({ edge }) => edge.step === number)?.edge;
  if (!current) return;
  storyToggle.replaceChildren(document.createTextNode(current.label));
  const count = document.createElement('span');
  count.textContent = `${number} / ${routedSteps.length}`;
  storyToggle.append(count);
  icon(storyToggle, 'down', 18);
  for (const { edge, path, label } of routedSteps) {
    path.classList.toggle('selected', highlight && edge.step === number);
    label.classList.toggle('selected', highlight && edge.step === number);
  }
  for (const button of $('step-list').querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String(Number(button.dataset.step) === number));
  }
  const detail = $('step-detail');
  const heading = document.createElement('strong');
  const endpoints = document.createElement('p');
  heading.textContent = [current.label, current.protocol].filter(Boolean).join(' · ');
  endpoints.textContent = `${current.fromName} → ${current.toName}`;
  detail.replaceChildren(heading, endpoints);
  if (current.caller) {
    const locate = document.createElement('button');
    locate.className = 'source';
    locate.textContent = '调用方组件 ↗';
    locate.addEventListener('click', () => changeView(current.caller, { focus: true }));
    detail.append(locate);
  }
}

function renderStory(preserve) {
  const list = $('step-list');
  list.replaceChildren();
  $('story').hidden = !routedSteps.length;
  if (!routedSteps.length) return;
  for (const { edge } of routedSteps) {
    const li = document.createElement('li');
    const button = document.createElement('button');
    button.dataset.step = edge.step;
    button.textContent = edge.label;
    button.addEventListener('click', () => chooseStep(edge.step));
    li.append(button);
    list.append(li);
  }
  const prior = preserve && routedSteps.some(({ edge }) => edge.step === selectedStep);
  chooseStep(prior ? selectedStep : routedSteps[Math.min(1, routedSteps.length - 1)].edge.step, prior && !storyPanel.hidden);
}

function zoomTarget(direction) {
  if (!diagram || !staticTypes.includes(diagram.type)) return;
  const index = staticTypes.indexOf(diagram.type);
  const selected = diagram.nodes.find((node) => node.selected && node.target);
  const descendant = selected ?? diagram.nodes.find((node) => node.target);
  if (direction > 0 && descendant) return descendant.target;
  const next = staticTypes[index + direction];
  const candidates = model.diagrams.filter(({ type }) => type === next);
  if (direction > 0) return candidates.find(({ focus, parent }) => focus === diagram.focus || parent === diagram.focus)?.id;
  return candidates.find(({ focus }) => focus === diagram.focus || focus === diagram.parent)?.id
    ?? (next === 'landscape' ? candidates[0]?.id : undefined);
}

function defaultView() {
  return model.diagrams.find(({ type }) => type === 'container')?.id ?? model.initialView;
}

function changeView(id, { preserve = false, focus = false } = {}) {
  const sameView = preserve && diagram?.id === id;
  diagram = model.diagrams.find((view) => view.id === id);
  activeView = id;
  vscode.setState({ activeView });
  renderDirectory();
  if (!sameView) {
    setPopover(navigatorButton, directory, false);
    setPopover(storyToggle, storyPanel, false);
  }

  $('breadcrumb').textContent = diagram.trail.join(' / ');
  $('breadcrumb').title = $('breadcrumb').textContent;
  const empty = !diagram.nodes.length;
  message.hidden = !empty;
  message.textContent = empty ? '此视图没有可显示的元素。' : '';
  canvas.toggleAttribute('hidden', empty);
  $('zoom').hidden = empty || ['dynamic', 'deployment'].includes(diagram.type);
  $('back').hidden = !['dynamic', 'deployment'].includes(diagram.type);
  $('story').hidden = true;
  $('legend').hidden = empty || diagram.framed || !diagram.edges.length || diagram.type === 'code';
  canvas.replaceChildren();
  world = undefined;
  if (empty) return;

  canvas.setAttribute('aria-label', diagram.label);
  definitions();
  world = svg('g', { class: `world view-${diagram.type}${diagram.framed ? ' framed' : ''}` }, canvas);
  for (const group of diagram.framed ? diagram.groups : diagram.groups.toReversed()) renderGroup(group, world);
  const paths = svg('g', {}, world);
  const labels = svg('g', {}, world);
  const nodes = svg('g', {}, world);
  const nodeMap = new Map(diagram.nodes.map((node) => [node.id, node]));
  const rendered = diagram.edges.map((edge) => renderEdge(edge, paths, labels, nodeMap));
  routedSteps = rendered.filter(({ edge }) => edge.step);
  for (const node of diagram.nodes) renderNode(node, nodes);
  if (diagram.legendAt) text(world, ...diagram.legendAt, '实线 同步调用    虚线 异步消息', 'legend centered');
  if (diagram.type === 'code' && diagram.framed && zoomTarget(-1)) {
    const back = text(world, 720, 674, '− 缩小', 'node-hint centered');
    makeInteractive(back, '缩小到组件图', () => changeView(zoomTarget(-1), { focus: true }));
  }
  renderStory(sameView);
  if (!sameView) resetCamera();
  else applyCamera();
  if (focus) navigatorButton.focus();
}

function measure() {
  viewport = canvas.getBoundingClientRect();
  const w = viewport.width;
  const h = viewport.height;
  const base = diagram.framed ? Math.min(w / diagram.width, h / diagram.height)
    : Math.min(Math.max(1, w - 36) / diagram.width, Math.max(1, h - 104) / diagram.height, 1.2);
  return { w, h, base };
}

function applyCamera() {
  if (!world || canvas.hasAttribute('hidden')) return;
  const { w, h, base } = measure();
  if (!w || !h) return;
  const scale = base * camera.zoom;
  const x = w / 2 + camera.x - diagram.width * scale / 2;
  const y = h / 2 + camera.y - diagram.height * scale / 2 + (diagram.framed ? 0 : 18);
  world.setAttribute('transform', `translate(${x} ${y}) scale(${scale})`);
  grid.setAttribute('patternTransform', `translate(${camera.x % 24} ${camera.y % 24})`);
  fit.textContent = `${Math.round((levels[diagram.type] ?? 100) * camera.zoom)}%`;
  zoomOut.disabled = camera.zoom <= 0.25 || (diagram.type === 'landscape' && camera.zoom === 1);
  zoomIn.disabled = camera.zoom >= 5 || (diagram.type === 'code' && camera.zoom === 1);
  fit.disabled = false;
}

function resetCamera() {
  camera = { x: 0, y: 0, zoom: 1 };
  applyCamera();
}

function zoom(multiplier, clientX, clientY) {
  const { w, h } = measure();
  const next = Math.min(5, Math.max(0.25, camera.zoom * multiplier));
  const ratio = next / camera.zoom;
  const x = clientX === undefined ? camera.x : clientX - viewport.left - w / 2;
  const y = clientY === undefined ? camera.y : clientY - viewport.top - h / 2 - (diagram.framed ? 0 : 18);
  camera.x = x + (camera.x - x) * ratio;
  camera.y = y + (camera.y - y) * ratio;
  camera.zoom = next;
  applyCamera();
}

function levelButton(direction) {
  const target = camera.zoom === 1 && zoomTarget(direction);
  if (target) changeView(target);
  else zoom(direction > 0 ? 1.25 : 0.8);
}

icon($('back'), 'back');
icon(zoomOut, 'minus', 18);
icon(zoomIn, 'plus', 18);
setPopover(navigatorButton, directory, false);
navigatorButton.addEventListener('click', () => setPopover(navigatorButton, directory, directory.hidden));
storyToggle.addEventListener('click', () => setPopover(storyToggle, storyPanel, storyPanel.hidden));
document.addEventListener('pointerdown', ({ target }) => {
  if (!directory.hidden && !directory.contains(target) && !navigatorButton.contains(target)) {
    setPopover(navigatorButton, directory, false);
  }
  if (!$('story').contains(target)) setPopover(storyToggle, storyPanel, false);
});
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  if (!directory.hidden) {
    setPopover(navigatorButton, directory, false);
    navigatorButton.focus();
  }
  if (!storyPanel.hidden) {
    setPopover(storyToggle, storyPanel, false);
    storyToggle.focus();
  }
});

$('back').addEventListener('click', () => changeView(defaultView(), { focus: true }));
$('source').addEventListener('click', () => vscode.postMessage({ type: 'source' }));
fit.addEventListener('click', () => {
  const target = defaultView();
  if (target !== activeView) changeView(target);
  else resetCamera();
});
zoomIn.addEventListener('click', () => levelButton(1));
zoomOut.addEventListener('click', () => levelButton(-1));
new ResizeObserver(applyCamera).observe(canvas);

canvas.addEventListener('wheel', (event) => {
  event.preventDefault();
  if (event.deltaY !== 0) zoom(Math.exp(-Math.max(-100, Math.min(100, event.deltaY)) * 0.0025), event.clientX, event.clientY);
}, { passive: false });

function pointerGeometry() {
  const [first, second = first] = pointers.values();
  return {
    x: (first.x + second.x) / 2, y: (first.y + second.y) / 2,
    distance: Math.hypot(first.x - second.x, first.y - second.y),
  };
}

canvas.addEventListener('pointerdown', (event) => {
  if (event.button !== 0 || event.target.closest('[role="button"]') || pointers.size === 2) return;
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  gesture = pointerGeometry();
  canvas.setPointerCapture(event.pointerId);
  canvas.classList.add('dragging');
});
canvas.addEventListener('pointermove', (event) => {
  if (!pointers.has(event.pointerId)) return;
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  const next = pointerGeometry();
  camera.x += next.x - gesture.x;
  camera.y += next.y - gesture.y;
  if (next.distance && gesture.distance) zoom(next.distance / gesture.distance, next.x, next.y);
  else applyCamera();
  gesture = next;
});
canvas.addEventListener('lostpointercapture', (event) => {
  pointers.delete(event.pointerId);
  gesture = pointers.size ? pointerGeometry() : undefined;
  canvas.classList.toggle('dragging', pointers.size > 0);
});

window.addEventListener('message', ({ data }) => {
  if (data.type === 'error') {
    message.hidden = false;
    const error = document.createElement('p');
    error.textContent = [data.location, data.message].filter(Boolean).join(' · ');
    const source = document.createElement('button');
    source.textContent = '打开源码';
    source.className = 'source';
    source.addEventListener('click', () => vscode.postMessage({ type: 'source' }));
    message.replaceChildren(error, source);
    canvas.setAttribute('hidden', '');
    for (const id of ['story', 'legend', 'zoom', 'back']) $(id).hidden = true;
    $('views').replaceChildren();
    $('breadcrumb').textContent = 'Code Atlas';
  } else if (data.type === 'diagram') {
    model = data;
    if (!model.diagrams.some(({ id }) => id === activeView)) activeView = model.initialView;
    changeView(activeView, { preserve: true });
  }
});

vscode.postMessage({ type: 'ready' });
