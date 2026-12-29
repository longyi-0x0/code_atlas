'use strict';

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
  left: 'm15 6-6 6 6 6',
  right: 'm9 6 6 6-6 6',
  search: 'M16 16l5 5M18 10.5A7.5 7.5 0 1 1 3 10.5a7.5 7.5 0 0 1 15 0',
  fit: 'M3 9V5Q3 3 5 3H9M15 3H19Q21 3 21 5V9M21 15V19Q21 21 19 21H15M9 21H5Q3 21 3 19V15',
  layers: 'M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
  structure: 'M8 3h8v6H8zM2 15h7v6H2zM15 15h7v6h-7zM12 9v3M5.5 15v-3h13v3',
  play: 'M9 7l8 5-8 5zM22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0',
  cloud: 'M7 19a5 5 0 1 1-.5-10A6.5 6.5 0 0 1 19 10.5a4.3 4.3 0 0 1-1 8.5z',
  pointer: 'm4 3 16 8-7 2-3 8zM13 13l7 7',
  expand: 'M7 5h12v12M5 19 19 5',
  grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  info: 'M22 12a10 10 0 1 0-20 0 10 10 0 1 0 20 0M12 11v5M12 7.5v.2',
  external: 'M11 5H5Q3 5 3 7V19Q3 21 5 21H17Q19 21 19 19V13M14 3H21V10M11 13 21 3',
  component: 'M5 6H3v4h5V6zM5 14H3v4h5v-4zM6 6V3h14v18H6v-3M6 10v4',
};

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

function glyphFor(node) {
  const value = [node.name, node.tech].join(' ');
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
  if (node.kind === 'system') return node.external ? 'external' : 'layers';
  if (node.kind === 'component') return 'component';
  if (node.kind === 'interface' || node.kind === 'class') return 'code';
  if (node.children?.length) return 'flow';
  return 'box';
}

function symbol(parent, name, x, y, size = 20) {
  return svg('path', {
    class: 'glyph', d: glyphs[name],
    transform: `translate(${x - size / 2} ${y - size / 2}) scale(${size / 24})`,
  }, parent);
}

function trimText(value, width, size) {
  const chars = Array.from((value ?? '').replace(/\s+/g, ' '));
  let length = 0;
  for (let i = 0; i < chars.length; i++) {
    length += size * (/^[\x00-\x7F]$/.test(chars[i]) ? 0.61 : 1);
    if (length > width) return chars.slice(0, Math.max(0, i - 1)).join('') + '…';
  }
  return chars.join('');
}

const countLabel = n => `${n.children.length} 个${({ system: '容器', container: '组件', component: '代码元素' })[n.kind]}`;
const kindLabel = n => n.instance ? '实例' : n.external ? '外部系统' : model.kindNames[n.kind];

function definitions(root) {
  const defs = svg('defs', {}, root);
  for (const [id, start, end] of [['indigo', '#5c70ff', '#3947d9'], ['glass', '#fbfdff', '#a8bcff']]) {
    const g = svg('linearGradient', { id, x1: 0, y1: 0, x2: 0.85, y2: 1 }, defs);
    svg('stop', { 'stop-color': start }, g);
    svg('stop', { offset: 1, 'stop-color': end }, g);
  }
  for (const [id, color] of [['normal', '#8c9cb8'], ['active', '#4b58ec']]) {
    const marker = svg('marker', {
      id, viewBox: '0 0 12 12', refX: 10, refY: 6, markerWidth: 12, markerHeight: 12,
      markerUnits: 'userSpaceOnUse', orient: 'auto',
    }, defs);
    svg('path', { d: 'M2 1.8 9 6 2 10.2', stroke: color, 'stroke-width': 1.8,
      'stroke-linejoin': 'round', 'stroke-linecap': 'round', fill: 'none' }, marker);
  }
}

// The stack marks real contents in a collapsed node.
function stack(parent, x, y, scale) {
  const group = svg('g', { transform: `translate(${x} ${y}) scale(${scale})` }, parent);
  for (let i = 2; i >= 0; i--) {
    const layer = svg('g', { transform: 'translate(0 ' + i * 12 + ')' }, group);
    svg('path', { d: 'M-34 0v5q0 2 3 4l27 14q4 2 8 0L31 9q3-2 3-4V0Z',
      fill: i ? '#9fb3ff' : '#bbcaff', opacity: i ? 0.5 : 1 }, layer);
    svg('path', { d: 'M-31 -4 -5 -18Q0 -21 5 -18L31 -4Q37 0 31 4L5 18Q0 21-5 18L-31 4Q-37 0-31-4Z',
      fill: i ? '#7183fe' : 'url(#glass)', stroke: '#e6edff', opacity: i ? 0.8 : 1 }, layer);
    if (!i) svg('path', { d: 'M-12 0 0 -6.5 12 0 0 6.5Z', fill: '#5668ed' }, layer);
  }
}

function card(parent, node) {
  const branch = node.children.length > 0;
  const w = node.width / node.scale, h = node.height / node.scale;
  const glyph = glyphFor(node);
  const tone = node.external ? 'external' : glyph === 'database' ? 'storage' : node.kind;
  const group = svg('g', {
    class: 'card ' + tone + (branch ? ' branch' : ''), 'data-node': node.id, role: 'button',
    'aria-label': node.name + (branch ? '，聚焦查看 ' + countLabel(node) : '，查看详情'),
  }, parent);
  svg('title', {}, group, [node.name, kindLabel(node), node.description, node.tech,
    ...node.methods, branch ? '点击聚焦 · ' + countLabel(node) : '点击查看详情'].filter(Boolean).join('\n'));
  const face = svg('g', { transform: `translate(${-w / 2} ${-h / 2})` }, group);
  svg('rect', { class: 'card-base', width: w, height: h, rx: 18 }, face);
  const full = svg('g', { class: 'full' }, face);
  const tall = h > w;
  const code = ['class', 'interface'].includes(node.kind);
  const titleY = tall ? 132 : branch ? 80 : node.description || node.tech || code || node.instance ? 84 : 94;
  const x = branch ? 22 : 19;
  if (branch) {
    symbol(full, glyph, x + 10, 32, 20);
  } else {
    svg('rect', { x, y: 16, width: 36, height: 36, rx: 11, class: 'badge' }, full);
    symbol(full, glyph, x + 18, 34, 21);
  }
  svg('text', { x: x + (branch ? 28 : 46), y: branch ? 37 : 39, class: 'node-kind' }, full, kindLabel(node));
  if (!branch) symbol(full, 'expand', w - 23, 27, 15).classList.add('inspect-mark');
  const name = svg('text', { x, y: titleY, class: 'node-title' }, full, node.name);
  const titleWidth = w - 2 * x;
  const size = branch ? 21 : 18;
  if (branch) {
    const long = !tall && name.getComputedTextLength() > w - 106;
    stack(full, w - (long ? 41 : 49), tall ? 66 : long ? 24 : 36, long ? 0.62 : 0.85);
  }
  if (name.getComputedTextLength() > titleWidth) {
    const minSize = Math.max(14, size * titleWidth / name.getComputedTextLength());
    name.setAttribute('font-size', minSize);
    if (name.getComputedTextLength() > titleWidth) name.textContent = trimText(node.name, titleWidth, minSize);
  }
  if (code) {
    svg('path', { class: 'card-rule', d: `M0 99h${w}` }, full);
    node.methods.slice(0, 3).forEach((method, i) =>
      svg('text', { x, y: 125 + i * 22, class: 'method' }, full, trimText(method, titleWidth, 13)));
  } else {
    const details = node.instance ? [node.instance, node.tech] : [node.description, node.tech];
    const value = details.filter(Boolean).join(' · ');
    const caption = svg('text', { x, y: titleY + 25, class: 'caption' }, full, value);
    if (caption.getComputedTextLength() > titleWidth) caption.textContent = trimText(value, titleWidth, 14);
  }
  if (branch) {
    svg('path', { class: 'card-rule', d: `M${x} ${h - 47}h${w - 2 * x}` }, full);
    svg('text', { x, y: h - 18, class: 'count' }, full, countLabel(node));
    symbol(full, 'expand', w - 30, h - 24, 17);
  }
  const simple = svg('g', { class: 'simple' }, face);
  symbol(simple, glyph, w / 2, h / 2 - 19, 34);
  svg('text', { class: 'short-title', x: w / 2, y: h / 2 + 29 }, simple, trimText(node.name, w - 12, 22));
  if (tall) svg('text', { class: 'short-count', x: w / 2, y: h / 2 + 64 }, simple, countLabel(node));
  if (branch) symbol(simple, 'expand', w - 25, 26, 24);
  return group;
}

function boundary(parent, node, host = false) {
  const group = svg('g', { class: host ? 'boundary host' : 'boundary' }, parent);
  const rect = svg('rect', { class: 'outline', rx: host ? 16 : 24 }, group);
  const caption = svg('g', host ? {} : {
    class: 'boundary-caption', role: 'button', 'data-info': node.id, 'aria-label': node.name + ' 详情',
  }, group);
  if (!host) svg('title', {}, caption, '查看 ' + node.name + ' 详情');
  symbol(caption, host ? 'cloud' : glyphFor(node), 12, 0, 19);
  const title = svg('text', { class: 'boundary-name', x: 30, y: 5 }, caption);
  return { group, rect, caption, title, node, host };
}

function placeBoundary(item, box) {
  const { group, rect, caption, title, node, host } = item;
  const x = box.x - box.width / 2, y = box.y - box.height / 2;
  group.setAttribute('transform', `translate(${x} ${y})`);
  rect.setAttribute('width', box.width);
  rect.setAttribute('height', box.height);
  const height = Math.min(31, box.height * 0.075);
  caption.setAttribute('transform', host ? 'translate(12 16) scale(.8)' : `translate(22 ${height})`);
  const label = host ? [node.name, node.tech].filter(Boolean).join(' · ') : node.name + '  ·  ' + countLabel(node);
  title.textContent = trimText(label, host ? box.width - 46 : box.width - 68, host ? 12 : 15);
  if (!host) caption.setAttribute('tabindex', x >= 0 && y >= 0 && x < innerWidth && y < innerHeight ? 0 : -1);
}

function route(a, b, points, vertical, lane) {
  if (a === b) {
    const x = a.x + a.width / 2, y = a.y;
    return { d: `M${x} ${y - 20}c80 -65 80 105 0 40`, x: x + 60, y };
  }
  // Dagre supplies waypoints for long edges that bypass intermediate ranks.
  if (points.length > 3) {
    const mid = points[Math.floor(points.length / 2)];
    const vertices = points.slice(1, -1);
    const socket = (box, p) => {
      const dx = p.x - box.x, dy = p.y - box.y;
      const fraction = 0.5 / Math.max(Math.abs(dx) / box.width, Math.abs(dy) / box.height, 1e-6);
      return { x: box.x + dx * fraction, y: box.y + dy * fraction };
    };
    const start = socket(a, vertices[0]);
    const end = socket(b, vertices.at(-1));
    let d = `M${start.x} ${start.y}`;
    vertices.forEach((p, i) => {
      const next = vertices[i + 1] ?? end;
      d += ` Q${p.x} ${p.y} ${(p.x + next.x) / 2} ${(p.y + next.y) / 2}`;
    });
    return { d: d + ` L${end.x} ${end.y}`, x: mid.x, y: mid.y };
  }
  const axis = (box, flip) => flip
    ? { x: box.y, y: box.x, width: box.height, height: box.width } : box;
  const flip = Math.abs(a.x - b.x) < (a.width + b.width) / 2 ||
    (vertical && Math.abs(a.y - b.y) >= (a.height + b.height) / 2);
  const p = axis(a, flip), q = axis(b, flip);
  const sign = Math.sign(q.x - p.x);
  const x1 = p.x + sign * p.width / 2, x2 = q.x - sign * q.width / 2;
  const dy = q.y - p.y;
  const port = (size, delta) => Atlas.clamp(delta * 0.22 + lane, -size * 0.32, size * 0.32);
  const y1 = p.y + port(p.height, dy), y2 = q.y + port(q.height, -dy);
  const pair = (x, y) => flip ? y + ' ' + x : x + ' ' + y;
  const mid = (x1 + x2) / 2;
  const d = `M${pair(x1, y1)}C${pair(mid, y1)} ${pair(mid, y2)} ${pair(x2, y2)}`;
  return { d, flip, ...axis({ x: mid, y: (y1 + y2) / 2 }, flip) };
}

function outside(box) {
  return box.x + box.width / 2 < 0 || box.y + box.height / 2 < 0 ||
    box.x - box.width / 2 > innerWidth || box.y - box.height / 2 > innerHeight;
}

// Keep offscreen dependencies identifiable. Calls into an open scope
// approach inner cards above/below the row to avoid crossing siblings.
function offscreenRoute(link, a, b, path, vertical) {
  const incoming = outside(a);
  const peer = incoming ? a : b;
  const local = incoming ? b : a;
  if (link.cross && !vertical && !local.open) {
    const side = incoming ? -1 : 1;
    const x = local.x + link.lane;
    const y = local.y + side * local.height / 2;
    const turn = y + side * (Atlas.clamp(local.height * 0.6, 60, 100) + (peer.x < local.x ? 28 : 0));
    const elbow = x + 24 * Math.sign(peer.x - x);
    const far = `${peer.x} ${peer.y}`;
    const control = `${x} ${turn}`;
    const junction = `${elbow} ${turn}`;
    const bend = `${x} ${turn - 24 * side}`;
    const near = `${x} ${y}`;
    const mid = `${(elbow + peer.x) / 2} ${turn}`;
    const d = incoming ? `M${far} Q${mid} ${junction} Q${control} ${bend} L${near}`
      : `M${near} L${bend} Q${control} ${junction} Q${mid} ${far}`;
    return { d, x, y: (turn + y) / 2, label: peer.node.name };
  }
  if (local.open && path.flip) {
    const top = peer.y < local.y;
    const edge = local.y + (top ? -1 : 1) * local.height / 2;
    const offset = Atlas.clamp((peer.x - local.x) * 0.22 + link.lane, -local.width * 0.32, local.width * 0.32);
    return { ...path, x: local.x + offset, y: edge + (top ? -1 : 1) * 31, label: peer.node.name };
  }
  if (local.open && !vertical) {
    const left = peer.x < local.x;
    const edge = local.x + (left ? -1 : 1) * local.width / 2;
    const room = left ? edge : innerWidth - 118 - edge;
    const offset = Atlas.clamp((peer.y - local.y) * 0.22 + link.lane, -local.height * 0.32, local.height * 0.32);
    return { ...path, x: edge + (left ? -1 : 1) * room / 2, y: local.y + offset, room,
      label: room > 94 ? peer.node.name : '' };
  }
  return path;
}

function drawLink(parent, link, index) {
  const { from, to, relations } = link;
  const rel = relations.find(r => r.from === from && r.to === to) ?? relations[0];
  const description = [rel.step && rel.step + '.', rel.label, rel.protocol].filter(Boolean).join(' ');
  const label = trimText(description, 120, 13) + (relations.length > 1 ? ' +' + (relations.length - 1) : '');
  const group = svg('g', {
    class: 'link' + (rel.async ? ' async' : ''), role: 'button', 'data-edge': index,
    'aria-label': description,
  }, parent);
  svg('title', {}, group, relations.map(r => {
    const fromName = atlas.nodes.get(r.from).name, toName = atlas.nodes.get(r.to).name;
    return `${fromName} → ${toName} · ${r.label}`;
  }).join('\n'));
  const line = svg('path', { class: 'line' }, group);
  const hit = svg('path', { class: 'hit' }, group);
  const pill = svg('g', { class: 'pill' }, group);
  const bg = svg('rect', { y: -12, height: 24, rx: 7 }, pill);
  const text = svg('text', { y: 4.5, 'text-anchor': 'middle' }, pill, label);
  let current;
  function setLabel(value) {
    if (current === value) return;
    current = value;
    text.textContent = value;
    const width = Math.ceil(text.getComputedTextLength()) + 14;
    bg.setAttribute('x', -width / 2);
    bg.setAttribute('width', width);
  }
  return { ...link, line, hit, group, pill, label, setLabel };
}

function renderer(canvas, atlas) {
  canvas.replaceChildren();
  definitions(canvas);
  const outlines = svg('g', {}, canvas);
  const lines = svg('g', {}, canvas);
  const faces = svg('g', {}, canvas);
  const frames = atlas.groups.toReversed().map(n => boundary(outlines, n, true));
  const cards = new Map();
  let links = [], signature, hovered, selected, step, context;

  function highlight() {
    const lit = new Set();
    const target = hovered ?? selected ?? context;
    for (const link of links) {
      const active = target != null ? (target === link || target === link.from || target === link.to)
        : step != null && link.relations.some(r => r.step === step);
      link.group.classList.toggle('lit', active);
      link.group.classList.toggle('quiet', !active && (target != null || step != null));
      if (active) {
        lit.add(link.from);
        lit.add(link.to);
      }
      if (step && link.relations.length > 1) {
        const rel = link.relations.find(r => r.step === step);
        link.label = rel ? trimText(rel.step + '. ' + rel.label, 124, 13) :
          link.relations.map(r => r.step).join(' / ') + ' · ' + trimText(link.relations[0].label, 78, 13);
        link.setLabel(link.label);
      }
    }
    for (const [id, { face }] of cards) {
      face.classList.toggle('lit', target === id || lit.has(id));
      face.classList.toggle('picked', (selected ?? context) === id);
      face.classList.toggle('quiet', (step != null || !!context) && !lit.has(id) && target !== id);
    }
  }

  function draw(projection, camera) {
    const { boxes, point } = projection;
    const z = camera.z;
    const spacing = 24 * 2 ** ((Math.log2(z) % 1 + 1) % 1 - 0.5);
    canvas.style.backgroundSize = spacing + 'px ' + spacing + 'px';
    const origin = point({ x: 0, y: 0 });
    canvas.style.backgroundPosition = origin.x % spacing + 'px ' + origin.y % spacing + 'px';
    for (const frame of frames) {
      const n = frame.node;
      placeBoundary(frame, { ...point(n), width: n.width * z, height: n.height * z });
    }

    const nextContext = !view && projection.level === 1 ? projection.focus.id : undefined;
    let changed = context !== nextContext;
    context = nextContext;
    for (const [id, box] of boxes) {
      const n = box.node;
      if (!cards.has(id)) {
        cards.set(id, { face: card(faces, n), frame: n.children.length ? boundary(outlines, n) : null });
        changed = true;
      }
    }
    for (const [id, { face, frame }] of cards) {
      const box = boxes.get(id);
      const onScreen = box && box.x + box.width / 2 > 0 && box.y + box.height / 2 > 0 &&
        box.x - box.width / 2 < innerWidth && box.y - box.height / 2 < innerHeight;
      const show = onScreen && !box.open;
      face.style.display = show ? '' : 'none';
      if (frame) {
        frame.group.style.display = onScreen && box.open ? '' : 'none';
        if (onScreen && box.open) placeBoundary(frame, box);
      }
      if (!show) continue;
      const s = box.width * box.node.scale / box.node.width;
      face.setAttribute('transform', `translate(${box.x} ${box.y}) scale(${s})`);
      face.setAttribute('tabindex', 0);
      face.classList.toggle('compact', s < 0.69);
    }
    const visible = Atlas.visibleLinks(atlas, boxes);
    const key = visible.map(l => [l.from, l.to, ...l.relations.map(r => r.id)].join(':')).join('|');
    if (signature !== key) {
      signature = key;
      lines.replaceChildren();
      links = visible.map((link, index) => drawLink(lines, link, index));
      const parallel = new Map();
      for (const link of links) {
        const pair = [link.from, link.to].sort().join(':');
        if (!parallel.has(pair)) parallel.set(pair, []);
        parallel.get(pair).push(link);
      }
      for (const set of parallel.values()) set.forEach((l, i) => { l.lane = (i - (set.length - 1) / 2) * 42; });
      changed = true;
    }
    const peerLabels = [];
    for (const link of links) {
      const a = boxes.get(link.from), b = boxes.get(link.to);
      const hidden = !!projection.focus && outside(a) && outside(b);
      link.group.style.display = hidden ? 'none' : '';
      if (hidden) continue;
      let path = route(a, b, link.points.map(point), atlas.vertical, link.lane);
      if (outside(a) !== outside(b)) path = offscreenRoute(link, a, b, path, atlas.vertical);
      const { x, y, d, label } = path;
      link.setLabel(label == null ? link.label : trimText(label, Math.min(150, (path.room ?? 150) - 28), 13));
      link.group.classList.toggle('peer', label != null);
      link.line.setAttribute('d', d);
      link.hit.setAttribute('d', d);
      const scale = Math.min(label ? 1 : 1.1, Math.max(0.8, z * Math.min(a.node.scale, b.node.scale)));
      link.pill.setAttribute('transform', `translate(${x} ${y}) scale(${scale})`);
      const overlap = label && peerLabels.some(p => Math.abs(p.x - x) < 108 && Math.abs(p.y - y) < 29);
      const hide = label === '' || overlap || Math.min(a.width, b.width) < 78 ||
        (y < 75 || y > innerHeight - 60);
      link.pill.style.display = hide ? 'none' : '';
      if (label && !hide) peerLabels.push(path);
      link.group.setAttribute('tabindex', x < 0 || x > innerWidth || y < 0 || y > innerHeight ? -1 : 0);
    }
    if (changed) highlight();
  }

  return {
    draw, edge: index => links[index],
    hover(target) { hovered = target; highlight(); },
    select(id) { selected = id; highlight(); },
    step(number) { step = number; highlight(); },
  };
}
