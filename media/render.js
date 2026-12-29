'use strict';

const glyphs = {
  menu: 'M4 6H20M4 12H20M4 18H15',
  close: 'M6 6 18 18M18 6 6 18',
  back: 'M20 12H4M11 5 4 12 11 19',
  minus: 'M5 12H19',
  plus: 'M5 12H19M12 5V19',
  down: 'M6 9 12 15 18 9',
  up: 'M6 13 12 7 18 13M12 7v12',
  history: 'M3 12a9 9 0 1 1 2.6 6.4M3 6v6h6m3-5v5l3 2',
  pin: 'm9 3 9 9-4 1-3 5-5-5 5-3 1-4M6 17l-3 4',
  focus: 'M4 5h3m-3 0v3m16-3h-3m3 0v3M4 19h3m-3 0v-3m16 3h-3m3 0v-3M12 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6Z',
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
  if (node.kind === 'interface' || node.kind === 'class') return 'code';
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
  if (node.children?.length) return 'flow';
  return 'box';
}

function symbol(parent, name, x, y, size = 20) {
  return svg('path', {
    class: 'glyph', d: glyphs[name],
    transform: `translate(${x - size / 2} ${y - size / 2}) scale(${size / 24})`,
  }, parent);
}

const measure = document.createElement('canvas').getContext('2d');
const family = getComputedStyle(document.documentElement).fontFamily;

function textWidth(value, size, weight = 500, mono = false) {
  measure.font = weight + ' ' + size + 'px ' + (mono ? 'Consolas, monospace' : family);
  return measure.measureText(value).width;
}

function wrapText(value, width, size, lines = 1, weight = 500, mono = false) {
  let rest = (value ?? '').trim().replace(/\s+/g, ' ');
  const result = [];
  if (width < size) return result;
  while (rest && result.length < lines) {
    if (textWidth(rest, size, weight, mono) <= width) return [...result, rest];
    const chars = Array.from(rest);
    const suffix = result.length + 1 === lines ? '…' : '';
    let lo = 0, hi = chars.length;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (textWidth(chars.slice(0, mid).join('') + suffix, size, weight, mono) <= width) lo = mid;
      else hi = mid - 1;
    }
    if (!lo) break;
    const space = chars.lastIndexOf(' ', lo);
    if (!suffix && space > lo * 0.55) lo = space;
    result.push(chars.slice(0, lo).join('').trimEnd() + suffix);
    rest = chars.slice(lo).join('').trimStart();
  }
  return result;
}

const trimText = (value, width, size, weight, mono) => wrapText(value, width, size, 1, weight, mono)[0] ?? '';

const countLabel = n => `${n.children.length} 个${({ system: '容器', container: '组件', component: '代码元素' })[n.kind]}`;
const kindLabel = (n, kindNames) => n.instance ? '实例' : n.external ? '外部系统' : kindNames[n.kind];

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

function card(parent, node, kindNames) {
  const branch = node.children.length > 0;
  const w = node.width / node.scale, h = node.height / node.scale;
  const glyph = glyphFor(node);
  const tone = node.external ? 'external' : glyph === 'database' ? 'storage' : node.kind;
  const group = svg('g', { class: 'card ' + tone + (branch ? ' branch' : '') }, parent);
  const action = svg('g', {
    class: 'card-action', 'data-node': node.id, role: 'button', tabindex: 0,
    'aria-label': node.name + (branch ? '，聚焦查看 ' + countLabel(node) : '，查看详情'),
  }, group);
  svg('title', {}, action, [node.name, kindLabel(node, kindNames), node.description, node.tech,
    ...node.methods, branch ? '点击聚焦 · ' + countLabel(node) : '点击查看详情'].filter(Boolean).join('\n'));
  const face = svg('g', { transform: 'translate(' + -w / 2 + ' ' + -h / 2 + ')' }, action);
  svg('rect', { class: 'card-base', width: w, height: h, rx: 18 }, face);
  const full = svg('g', { class: 'full' }, face);
  const tall = h > w;
  const code = ['class', 'interface'].includes(node.kind);
  const titleY = tall ? 130 : branch ? 76 : node.description || node.tech || code || node.instance ? 79 : 94;
  const x = branch ? 22 : 19;
  if (branch) {
    symbol(full, glyph, x + 10, 32, 20);
  } else {
    svg('rect', { x, y: 16, width: 36, height: 36, rx: 11, class: 'badge' }, full);
    symbol(full, glyph, x + 18, 34, 21);
  }
  svg('text', { x: x + (branch ? 28 : 46), y: branch ? 37 : 39, class: 'node-kind' }, full, kindLabel(node, kindNames));
  if (!branch) symbol(full, 'expand', w - 23, 27, 15).classList.add('inspect-mark');
  const name = svg('text', { x, y: titleY, class: 'node-title' }, full, node.name);
  const titleWidth = w - 2 * x;
  const size = branch ? 21 : 18;
  const nameWidth = textWidth(node.name, size, 650);
  if (branch) {
    const long = !tall && nameWidth > w - 106;
    stack(full, w - (long ? 41 : 49), tall ? 66 : long ? 24 : 36, long ? 0.62 : 0.85);
  }
  if (nameWidth > titleWidth) {
    const minSize = Math.max(15, size * titleWidth / nameWidth);
    name.setAttribute('font-size', minSize);
    name.textContent = trimText(node.name, titleWidth, minSize, 650);
  }
  if (code) {
    svg('path', { class: 'card-rule', d: `M0 99h${w}` }, full);
    node.methods.slice(0, 3).forEach((method, i) =>
      svg('text', { x, y: 125 + i * 22, class: 'method' }, full, trimText(method, titleWidth, 13, 400, true)));
  } else {
    const details = node.instance ? [node.instance, node.tech] : [node.description, node.tech];
    const lines = wrapText(details.filter(Boolean).join(' · '), titleWidth, 14, tall ? 3 : 2, 400);
    lines.forEach((line, i) => svg('text', { x, y: titleY + 22 + i * 17, class: 'caption' }, full, line));
  }
  if (branch) {
    svg('path', { class: 'card-rule', d: `M${x} ${h - 47}h${w - 2 * x}` }, full);
    svg('text', { x, y: h - 18, class: 'count' }, full, countLabel(node));
    symbol(full, 'expand', w - 30, h - 24, 17);
  }
  const simple = svg('g', { class: 'simple' }, face);
  let details;
  if (branch) {
    details = svg('g', {
      class: 'card-info', 'data-info': node.id, role: 'button', tabindex: 0, 'aria-label': '查看 ' + node.name + ' 详情',
    }, group);
    svg('title', {}, details, '查看 ' + node.name + ' 详情');
    svg('rect', { x: -15, y: -15, width: 30, height: 30, rx: 8 }, details);
    symbol(details, 'info', 0, 0, 18);
  }
  return { group, simple, details, node, w, h, branch, glyph, code };
}

function placeCard(card, box) {
  const { group, simple, details, node, w, h, branch, glyph, code } = card;
  const scale = box.width / w;
  const compact = scale < 0.75;
  group.setAttribute('transform', 'translate(' + box.x + ' ' + box.y + ') scale(' + scale + ')');
  group.classList.toggle('compact', compact);
  if (details) {
    details.style.display = box.width < 56 || box.height < 40 ? 'none' : '';
    const iconScale = compact ? Math.min(2, 0.76 / scale) : 1;
    const x = compact ? -w / 2 + 17 * iconScale : w / 2 - 60;
    const y = compact ? -h / 2 + 17 * iconScale : h / 2 - 24;
    details.setAttribute('transform', 'translate(' + x + ' ' + y + ') scale(' + iconScale + ')');
  }
  if (!compact) return;
  const density = Math.max(0.06, Math.floor(scale * 40) / 40);
  if (card.density === density) return;
  card.density = density;
  simple.replaceChildren();
  const titleSize = Math.min(30, Math.max(22, 11.5 / density));
  const smallSize = Math.min(25, Math.max(16, 10.5 / density));
  const secondary = box.height >= 46 && (code ? node.methods[0] : branch ? countLabel(node) : node.instance);
  const labels = wrapText(node.name, w - 14, titleSize, box.height > 47 ? 2 : 1, 650);
  const showGlyph = box.height >= 47 && (!secondary || box.height >= 73);
  const glyphSize = Math.min(32, 18 / density);
  const lineHeight = titleSize * 1.12;
  const top = (h - labels.length * lineHeight - (secondary ? smallSize * 1.4 : 0) -
    (showGlyph ? glyphSize + 9 : 0)) / 2;
  let y = top;
  if (showGlyph) {
    symbol(simple, glyph, w / 2, top + glyphSize / 2, glyphSize);
    y += glyphSize + 9;
  }
  labels.forEach((label, i) => svg('text', {
    class: 'short-title', x: w / 2, y: y + titleSize * 0.86 + i * lineHeight, 'font-size': titleSize,
  }, simple, label));
  if (secondary) {
    const label = trimText(secondary, w - 14, smallSize, 400, code);
    svg('text', {
      class: 'short-detail' + (code ? ' short-method' : ''), x: w / 2, y: y + labels.length * lineHeight + smallSize,
      'font-size': smallSize,
    }, simple, label);
  }
  if (branch && box.width >= 56) symbol(simple, 'expand', w - 18, 18, 19);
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

function socket(box, point) {
  const dx = point.x - box.x, dy = point.y - box.y;
  const fraction = 0.5 / Math.max(Math.abs(dx) / box.width, Math.abs(dy) / box.height, 1e-6);
  return { x: box.x + dx * fraction, y: box.y + dy * fraction };
}

function route(a, b, points, vertical, lane) {
  if (a === b) {
    const x = a.x + a.width / 2, y = a.y + lane * 23;
    return {
      d: 'M' + x + ' ' + (y - 18) + 'c80 -65 80 101 0 36',
      labels: [{ x: x + 64, y }, { x: x + 47, y: y - 28 }, { x: x + 47, y: y + 28 }],
    };
  }
  const flip = Math.abs(a.x - b.x) < (a.width + b.width) / 2 ||
    (vertical && Math.abs(a.y - b.y) >= (a.height + b.height) / 2);
  // Keep Dagre's route around intermediate nodes. Parallel arrows get their
  // own ports and slightly offset waypoints in either orientation.
  if (points.length > 3) {
    const vertices = points.slice(1, -1).map(p => ({
      x: p.x + (vertical ? lane * 25 : 0), y: p.y + (vertical ? 0 : lane * 25),
    }));
    const start = socket(a, vertices[0]), end = socket(b, vertices.at(-1));
    let d = 'M' + start.x + ' ' + start.y;
    vertices.forEach((p, i) => {
      const n = vertices[i + 1] ?? end;
      d += ' Q' + p.x + ' ' + p.y + ' ' + (p.x + n.x) / 2 + ' ' + (p.y + n.y) / 2;
    });
    const mid = Math.floor(vertices.length / 2);
    const labels = [vertices[mid], ...vertices.filter((_, i) => i !== mid)];
    return { d: d + ' L' + end.x + ' ' + end.y, labels };
  }
  const axis = box => flip ? { x: box.y, y: box.x, width: box.height, height: box.width } : box;
  const p = axis(a), q = axis(b);
  const sign = q.x < p.x ? -1 : 1;
  const x1 = p.x + sign * p.width / 2, x2 = q.x - sign * q.width / 2;
  const dy = q.y - p.y;
  const port = (size, delta) => Atlas.clamp(delta * 0.18, -size * 0.17, size * 0.17) + lane * size * 0.22;
  const y1 = p.y + port(p.height, dy), y2 = q.y + port(q.height, -dy);
  const pair = (x, y) => flip ? y + ' ' + x : x + ' ' + y;
  const mid = (x1 + x2) / 2;
  const d = 'M' + pair(x1, y1) + 'C' + pair(mid, y1) + ' ' + pair(mid, y2) + ' ' + pair(x2, y2);
  const labels = [0.5, 0.30, 0.70, 0.16, 0.84].map(t => {
    const u = 1 - t;
    return axis({
      x: u ** 3 * x1 + 3 * u * t * mid + t ** 3 * x2,
      y: u ** 2 * (1 + 2 * t) * y1 + t ** 2 * (3 - 2 * t) * y2,
    });
  });
  return { d, labels };
}

function peerAnchor(peer, branches, area) {
  const limitX = x => Atlas.clamp(x, area.left + 4, area.right - 4);
  const limitY = y => Atlas.clamp(y, area.top + 4, area.bottom - 4);
  const x = limitX(branches.reduce((sum, { local }) => sum + local.x, 0) / branches.length);
  const y = limitY(branches.reduce((sum, { local }) => sum + local.y, 0) / branches.length);
  const dx = peer.x - x, dy = peer.y - y;
  const xEdge = dx < 0 ? area.left : area.right, yEdge = dy < 0 ? area.top : area.bottom;
  const tx = dx ? (xEdge - x) / dx : Infinity, ty = dy ? (yEdge - y) / dy : Infinity;
  const t = Math.min(tx, ty);
  return { end: { x: limitX(x + dx * t), y: limitY(y + dy * t) }, side: tx <= ty };
}

function pill(parent, cls) {
  const group = svg('g', { class: cls }, parent);
  const bg = svg('rect', { y: -12, height: 24, rx: 7 }, group);
  const text = svg('text', { y: 4.5, 'text-anchor': 'middle' }, group);
  let value, width;
  return {
    group,
    set(label) {
      if (label !== value) {
        value = label;
        text.textContent = label;
        width = Math.ceil(textWidth(label, 13)) + 14;
        bg.setAttribute('x', -width / 2);
        bg.setAttribute('width', width);
      }
      return width;
    },
    place(point) {
      group.style.display = point ? '' : 'none';
      if (point) group.setAttribute('transform', 'translate(' + point.x + ' ' + point.y + ')');
    },
  };
}

function drawLink(parent, link, index, atlas) {
  const { from, to, relations } = link;
  const rel = relations.find(r => r.from === from && r.to === to) ?? relations[0];
  const group = svg('g', { class: 'link' + (rel.async ? ' async' : '') }, parent);
  const action = svg('g', { role: 'button', 'data-edge': index, class: 'link-action', tabindex: 0 }, group);
  const description = relations.map(r => {
    const endpoints = atlas.nodes.get(r.from).name + ' → ' + atlas.nodes.get(r.to).name;
    return endpoints + ' · ' + [r.step && r.step + '.', r.label, r.protocol].filter(Boolean).join(' ');
  }).join('\n');
  action.setAttribute('aria-label', description);
  svg('title', {}, action, description);
  const line = svg('path', { class: 'line' }, action);
  const hit = svg('path', { class: 'hit' }, action);
  let pathLabels;
  if (link.path) {
    line.setAttribute('d', Atlas.pathData(link.path.commands, { x: 0, y: 0, scale: 1 }));
    const length = line.getTotalLength();
    pathLabels = [0.5, 0.30, 0.70, 0.16, 0.84].map(t => line.getPointAtLength(length * t));
  }
  const badge = pill(action, 'pill');
  return { ...link, line, hit, group, badge, rel, pathLabels, badgeLabels: new Map() };
}

function drawPeerBadge(parent, node, incoming) {
  const badge = pill(parent, 'pill peer-pill');
  const title = (incoming ? '来自 ' : '去往 ') + node.name;
  badge.group.setAttribute('role', 'button');
  badge.group.setAttribute('data-peer', node.id);
  badge.group.setAttribute('tabindex', 0);
  badge.group.setAttribute('aria-label', '跳转到画外节点，' + title);
  svg('title', {}, badge.group, '点击定位 · ' + title);
  badge.width = badge.set(trimText(title, 137, 13));
  return badge;
}

function traceLink(link, d) {
  link.line.setAttribute('d', d);
  link.hit.setAttribute('d', d);
}

function relationLabel(link, step, width) {
  const key = (step ?? 0) + ':' + width;
  if (!link.badgeLabels.has(key)) {
    const rel = link.relations.find(r => r.step === step && step != null) ?? link.rel;
    const text = [rel.step && rel.step + '.', rel.label, rel.protocol].filter(Boolean).join(' ');
    const count = link.relations.length > 1 && (step == null || rel.step !== step)
      ? ' +' + (link.relations.length - 1) : '';
    const label = trimText(text, width - textWidth(count, 13), 13) + count;
    link.badgeLabels.set(key, label);
  }
  return link.badgeLabels.get(key);
}

function peerPositions(path, width, area) {
  const inset = width / 2 + 4;
  return [0, -28, 28, -56, 56, -84, 84].map(offset => ({
    x: Atlas.clamp(path.end.x + (path.side ? 0 : offset), area.left + inset, area.right - inset),
    y: Atlas.clamp(path.end.y + (path.side ? offset : 0), area.top + 15, area.bottom - 15),
  }));
}

function renderer(canvas, atlas, { kindNames, showContext = false, snapshot = false }) {
  canvas.replaceChildren();
  definitions(canvas);
  const outlines = svg('g', {}, canvas);
  const lines = svg('g', {}, canvas);
  const peers = svg('g', {}, canvas);
  const faces = svg('g', {}, canvas);
  const frames = atlas.groups.toReversed().map(n => boundary(outlines, n, true));
  const cards = new Map();
  let peerGroups = new Map();
  let links = [], placements = [], obstacles = [], area, signature, hovered, selected, step, context;

  function highlightPeers() {
    for (const { badge, branches } of peerGroups.values()) {
      const has = name => branches.some(({ link }) => link.group.classList.contains(name));
      badge.group.classList.toggle('lit', has('lit'));
      badge.group.classList.toggle('current-step', has('current-step'));
      badge.group.classList.toggle('quiet', branches.every(({ link }) => link.group.classList.contains('quiet')));
    }
  }

  function highlight() {
    const lit = new Set();
    const selectedRelations = selected?.relations && new Set(selected.relations);
    const target = selected?.node ?? context;
    const quietCards = step != null || selected?.isolated || !!context;
    const quietLinks = quietCards || !!selected || hovered != null;
    for (const link of links) {
      const activeStep = step != null && link.relations.some(r => r.step === step);
      const selectedLink = selectedRelations && link.relations.some(r => selectedRelations.has(r.id));
      const matches = id => id != null && (id === link.from || id === link.to);
      const direct = selected?.isolated
        ? link.relations.some(r => r.from === target || r.to === target)
        : matches(target);
      const active = step != null ? activeStep : selected ? direct || selectedLink :
        hovered != null ? hovered === link || matches(hovered) : direct;
      link.group.classList.toggle('lit', !!active);
      link.group.classList.toggle('current-step', activeStep);
      link.group.classList.toggle('quiet', !active && quietLinks);
      if (active) {
        lit.add(link.from);
        lit.add(link.to);
      }
    }
    for (const [id, { face, frame }] of cards) {
      const picked = target === id;
      face.group.classList.toggle('lit', lit.has(id));
      face.group.classList.toggle('picked', picked);
      face.group.classList.toggle('quiet', quietCards && !lit.has(id) && !picked);
      frame?.group.classList.toggle('picked', picked);
    }
    highlightPeers();
  }

  function placePeer({ badge, peer, incoming, branches }, occupied) {
    const { width } = badge;
    const anchor = peerAnchor(peer, branches, area);
    const position = Atlas.placeLabel(peerPositions(anchor, width, area), width + 4, 27, area, occupied);
    badge.place(position);
    const endpoint = position ? { ...position, width, height: 24 } : { ...anchor.end, width: 0, height: 0 };
    for (const { link, local } of branches) {
      const a = incoming ? endpoint : local;
      const b = incoming ? local : endpoint;
      traceLink(link, route(a, b, [], !anchor.side, link.lane).d);
    }
  }

  function labels() {
    if (!area) return;
    const occupied = obstacles.slice();
    const panel = document.getElementById('inspector');
    if (panel && !panel.hidden) occupied.push(panel.getBoundingClientRect());
    const priority = ({ link, badge }) => {
      const { classList } = link?.group ?? badge.group;
      return (classList.contains('current-step') ? 8 : 0) + (classList.contains('lit') ? 4 : 0) + (badge ? 2 : 0);
    };
    const sorted = [...placements, ...peerGroups.values()].sort((a, b) => priority(b) - priority(a));
    for (const placement of sorted) {
      const { link, path } = placement;
      if (!link) {
        placePeer(placement, occupied);
        continue;
      }
      let position;
      for (const max of [156, 96]) {
        const width = link.badge.set(relationLabel(link, step, max));
        position = Atlas.placeLabel(path.labels, width + 6, 27, area, occupied);
        if (position) break;
      }
      link.badge.place(position);
    }
  }

  function draw(projection, camera, stage) {
    const { boxes, point } = projection;
    const z = camera.z;
    const spacing = 24 * 2 ** ((Math.log2(z) % 1 + 1) % 1 - 0.5);
    const origin = point({ x: 0, y: 0 });
    canvas.style.backgroundSize = spacing + 'px ' + spacing + 'px';
    canvas.style.backgroundPosition = origin.x % spacing + 'px ' + origin.y % spacing + 'px';
    area = Atlas.rect(stage);
    obstacles = [];
    for (const frame of frames) {
      const n = frame.node;
      placeBoundary(frame, { ...point(n), width: n.width * z, height: n.height * z });
    }

    const screen = snapshot ? area : { left: 0, top: 64, right: innerWidth, bottom: innerHeight - 50 };
    const onScreen = box => Atlas.overlaps(Atlas.rect(box), screen);
    const nextContext = showContext && projection.level === 1 ? projection.focus.id : undefined;
    let changed = context !== nextContext;
    context = nextContext;
    for (const [id, box] of boxes) {
      const n = box.node;
      if (!cards.has(id) && onScreen(box)) {
        cards.set(id, { face: card(faces, n, kindNames), frame: n.children.length ? boundary(outlines, n) : null });
        changed = true;
      }
    }
    for (const [id, { face, frame }] of cards) {
      const box = boxes.get(id);
      const visible = box && onScreen(box);
      const show = visible && !box.open;
      face.group.style.display = show ? '' : 'none';
      if (frame) {
        frame.group.style.display = visible && box.open ? '' : 'none';
        if (visible && box.open) {
          placeBoundary(frame, box);
          const r = Atlas.rect(box);
          obstacles.push({ left: r.left, right: Math.min(r.right, r.left + 260), top: r.top, bottom: r.top + 43 });
        }
      }
      if (!show) continue;
      obstacles.push(Atlas.rect(box));
      placeCard(face, box);
    }
    const visible = Atlas.visibleLinks(atlas, boxes);
    const key = visible.map(l => [l.from, l.to, ...l.relations.map(r => r.id)].join(':')).join('|');
    if (signature !== key) {
      signature = key;
      const focused = lines.contains(document.activeElement);
      lines.replaceChildren();
      if (focused) canvas.focus({ preventScroll: true });
      links = visible.map((link, index) => drawLink(lines, link, index, atlas));
      const parallel = new Map();
      for (const link of links) {
        const pair = [link.from, link.to].sort().join(':');
        if (!parallel.has(pair)) parallel.set(pair, []);
        parallel.get(pair).push(link);
      }
      for (const set of parallel.values()) set.forEach((link, i) => {
        link.lane = set.length === 1 ? 0 : i * 2 / (set.length - 1) - 1;
      });
      changed = true;
    }
    placements = [];
    const nextPeers = new Map();
    for (const link of links) {
      const a = boxes.get(link.from), b = boxes.get(link.to);
      const aVisible = onScreen(a), bVisible = onScreen(b);
      const hidden = !snapshot && !link.path && !aVisible && !bVisible;
      link.group.style.display = hidden ? 'none' : '';
      if (hidden) continue;
      let path;
      if (link.path) {
        const transform = { ...point(link.pathTransform), scale: z * link.pathTransform.scale };
        path = {
          d: Atlas.pathData(link.path.commands, transform),
          labels: link.pathLabels.map(p => Atlas.pathPoint(transform, p)),
        };
      } else if (!snapshot && aVisible !== bVisible) {
        const peer = aVisible ? b : a;
        const incoming = !aVisible;
        const peerKey = (incoming ? 'in:' : 'out:') + peer.node.id;
        let group = nextPeers.get(peerKey);
        if (!group) {
          const badge = peerGroups.get(peerKey)?.badge ?? drawPeerBadge(peers, peer.node, incoming);
          group = { badge, peer, incoming, branches: [] };
          nextPeers.set(peerKey, group);
        }
        group.branches.push({ link, local: aVisible ? a : b });
        link.badge.place();
        continue;
      } else {
        path = route(a, b, link.cross ? [] : link.points.map(point), atlas.vertical, link.lane);
      }
      traceLink(link, path.d);
      placements.push({ link, path });
    }
    for (const [key, { badge }] of peerGroups) {
      if (nextPeers.has(key)) continue;
      if (badge.group.contains(document.activeElement)) canvas.focus({ preventScroll: true });
      badge.group.remove();
    }
    peerGroups = nextPeers;
    if (changed) highlight();
    else highlightPeers();
    labels();
  }

  return {
    draw, edge: index => links[index],
    hover(target) {
      if (hovered === target) return;
      hovered = target;
      highlight();
    },
    select(value) { selected = value; highlight(); labels(); },
    step(number) { step = number; highlight(); labels(); },
  };
}
