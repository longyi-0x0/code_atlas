'use strict';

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
  if (node.variable) return ({ cloud: 'cloud', stock: 'database', state: 'check', flow: 'flow', aux: 'component' })[node.kind] ?? 'box';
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

function nodeSymbol(parent, node, x, y, size) {
  const fallback = symbol(parent, node.icon?.glyph ?? glyphFor(node), x, y, size);
  if (!node.icon?.image) return;
  svg('rect', { class: 'custom-badge', x: x - size * 0.62, y: y - size * 0.62,
    width: size * 1.24, height: size * 1.24, rx: size * 0.25 }, parent);
  const image = svg('image', {
    x: x - size / 2, y: y - size / 2, width: size, height: size,
    preserveAspectRatio: 'xMidYMid meet', 'aria-hidden': 'true', 'data-loading-icon': '',
  }, parent);
  image.addEventListener('load', () => {
    fallback.remove();
    image.removeAttribute('data-loading-icon');
  }, { once: true });
  image.addEventListener('error', () => image.remove(), { once: true });
  image.setAttribute('href', node.icon.image);
}

const systemAppearance = matchMedia('(prefers-color-scheme: dark)');
function syncAppearance() {
  const { classList } = document.body;
  const dark = classList.contains('vscode-dark') || classList.contains('vscode-high-contrast');
  const light = classList.contains('vscode-light') || classList.contains('vscode-high-contrast-light');
  document.documentElement.classList.toggle('dark-theme', dark || !light && systemAppearance.matches);
}
syncAppearance();
systemAppearance.addEventListener('change', syncAppearance);
new MutationObserver(syncAppearance).observe(document.body, { attributes: true, attributeFilter: ['class'] });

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
const kindLabel = (n, kindNames) => n.instance ? '实例' : n.external ? '外部系统' :
  ({ input: '输入云朵', source: '来源云朵', sink: '去向云朵' })[n.role] ?? kindNames[n.kind];

function definitions(root) {
  const defs = svg('defs', {}, root);
  for (const [id, start, end] of [['branch-fill', 'var(--branch-start)', 'var(--branch-end)'], ['glass', '#c1eaff', '#6299c9']]) {
    const g = svg('linearGradient', { id, x1: 0, y1: 0, x2: 0.85, y2: 1 }, defs);
    svg('stop', { 'stop-color': start }, g);
    svg('stop', { offset: 1, 'stop-color': end }, g);
  }
  for (const [id, color] of [['normal', 'var(--route)'], ['active', 'var(--active-route)']]) {
    const marker = svg('marker', {
      id, viewBox: '0 0 12 12', refX: 10, refY: 6, markerWidth: 12, markerHeight: 12,
      markerUnits: 'userSpaceOnUse', orient: 'auto',
    }, defs);
    svg('path', { d: 'M2 1.8 9 6 2 10.2', stroke: color, 'stroke-width': 1.8,
      'stroke-linejoin': 'round', 'stroke-linecap': 'round', fill: 'none' }, marker);
  }
  for (const [id, color] of [['pipe-arrow', 'var(--pipe)'], ['pipe-arrow-active', 'var(--active-pipe)']]) {
    const marker = svg('marker', { id, viewBox: '0 0 13 14', refX: 13, refY: 7,
      markerWidth: 13, markerHeight: 14, markerUnits: 'userSpaceOnUse', orient: 'auto' }, defs);
    svg('path', { d: 'M0 0 13 7 0 14Z', fill: color }, marker);
  }
}

// The stack marks real contents in a collapsed node.
function stack(parent, x, y, scale) {
  const group = svg('g', { transform: `translate(${x} ${y}) scale(${scale})` }, parent);
  for (let i = 2; i >= 0; i--) {
    const layer = svg('g', { transform: 'translate(0 ' + i * 12 + ')' }, group);
    svg('path', { d: 'M-34 0v5q0 2 3 4l27 14q4 2 8 0L31 9q3-2 3-4V0Z',
      fill: i ? '#5a89b9' : '#7bb4da', opacity: i ? 0.5 : 1 }, layer);
    svg('path', { d: 'M-31 -4 -5 -18Q0 -21 5 -18L31 -4Q37 0 31 4L5 18Q0 21-5 18L-31 4Q-37 0-31-4Z',
      fill: i ? '#416d9a' : 'url(#glass)', stroke: '#acd9f7', opacity: i ? 0.8 : 1 }, layer);
    if (!i) svg('path', { d: 'M-12 0 0 -6.5 12 0 0 6.5Z', fill: '#3c719b' }, layer);
  }
}

function variableNode(parent, node, kindNames, vertical) {
  const w = node.width / node.scale, h = node.height / node.scale;
  const group = svg('g', { class: `variable-node variable-${node.kind}` }, parent);
  const action = svg('g', { 'data-node': node.id, role: 'button', tabindex: 0,
    'aria-label': `${node.name}，${kindLabel(node, kindNames)}` }, group);
  svg('title', {}, action, [node.name, kindLabel(node, kindNames), node.tech].filter(Boolean).join('\n'));
  svg('rect', { class: 'variable-hit', x: -w / 2, y: -h / 2, width: w, height: h }, action);

  const flow = node.kind === 'flow';
  if (node.compactOwner) {
    svg('text', { x: 0, y: -h / 2 - 12, class: 'variable-owner', 'text-anchor': 'middle' }, action,
      trimText(node.tech, w + 60, 16, 600));
  }
  if (node.kind === 'cloud') {
    svg('path', {
      class: 'variable-outline', transform: `scale(${w / 184} ${h / 103})`,
      d: 'M-64 39C-86 39-97 18-84 3C-85-18-62-32-43-27C-34-52 1-53 18-35C36-47 61-36 65-18C85-16 99 2 87 19C87 32 72 41 55 39Z',
    }, action);
  } else if (node.kind === 'stock') {
    svg('rect', { class: 'variable-outline', x: -w / 2, y: -h / 2, width: w, height: h, rx: 2 }, action);
    svg('path', { class: 'stock-base', d: `M${-w / 2} ${h / 2 - 9}H${w / 2}` }, action);
  } else if (flow) {
    const valve = svg('g', { transform: vertical ? 'rotate(-90)' : 'rotate(0)' }, action);
    svg('path', { class: 'variable-outline', d: 'M-23-13 23 13V-13L-23 13Z' }, valve);
    svg('path', { class: 'valve-handle', d: 'M0 0V-25M-9-25H9' }, valve);
  } else {
    svg('rect', { class: 'variable-outline', x: -w / 2, y: -h / 2, width: w, height: h, rx: h / 2 }, action);
  }
  const side = flow && vertical;
  const x = side ? 22 : 0;
  const y = flow && !vertical ? 29 : -3;
  const labelWidth = side ? (node.compactOwner ? 150 : w / 2 - x - 1) : w - (node.kind === 'cloud' ? 48 : 20);
  svg('text', { x, y, class: 'variable-title', 'text-anchor': side ? 'start' : 'middle' }, action,
    trimText(node.name, labelWidth, 20, 650));
  const value = svg('text', { x, y: y + 19, class: 'variable-value', 'text-anchor': side ? 'start' : 'middle' }, action);
  return { group, node, w, h, value, labelWidth };
}

function placeVariable(face, box) {
  face.group.setAttribute('transform', `translate(${box.x} ${box.y}) scale(${box.width / face.w} ${box.height / face.h})`);
  face.value.style.display = box.width >= 49 ? '' : 'none';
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
  const tooltip = svg('title', {}, action, [node.name, kindLabel(node, kindNames), node.description, node.tech,
    ...node.methods, branch ? '点击聚焦 · ' + countLabel(node) : '点击查看详情'].filter(Boolean).join('\n'));
  const face = svg('g', { transform: 'translate(' + -w / 2 + ' ' + -h / 2 + ')' }, action);
  svg('rect', { class: 'card-base', width: w, height: h, rx: 18 }, face);
  const full = svg('g', { class: 'full' }, face);
  const tall = h > w;
  const code = ['class', 'interface'].includes(node.kind);
  const titleY = tall ? 130 : branch ? 76 : node.description || node.tech || code || node.instance ? 79 : 94;
  const x = branch ? 22 : 19;
  if (branch) {
    nodeSymbol(full, node, x + 10, 32, 20);
  } else {
    svg('rect', { x, y: 16, width: 36, height: 36, rx: 11, class: 'badge' }, full);
    nodeSymbol(full, node, x + 18, 34, 21);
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
  const structural = svg('g', {}, full);
  if (code) {
    svg('path', { class: 'card-rule', d: `M0 99h${w}` }, structural);
    node.methods.slice(0, 3).forEach((method, i) =>
      svg('text', { x, y: 125 + i * 22, class: 'method' }, structural, trimText(method, titleWidth, 13, 400, true)));
  } else {
    const details = node.instance ? [node.instance, node.tech] : [node.description, node.tech];
    const lines = wrapText(details.filter(Boolean).join(' · '), titleWidth, 14, tall ? 3 : 2, 400);
    lines.forEach((line, i) => svg('text', { x, y: titleY + 22 + i * 17, class: 'caption' }, structural, line));
  }
  const caption = svg('text', { x, y: (branch ? titleY : Math.min(titleY, h - 70)) + 21, class: 'caption map-caption' }, full);
  const footer = svg('g', { class: 'card-footer' }, full);
  svg('path', { class: 'card-rule', d: `M${x} ${h - (branch ? 47 : 37)}h${w - 2 * x}` }, footer);
  const count = svg('text', { x, y: h - 17, class: 'count' }, footer);
  if (branch) symbol(footer, 'expand', w - 30, h - 24, 17);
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
  return { group, action, tooltip, staticTooltip: tooltip.textContent, name, titleY, simple, details, node, w, h, branch, code,
    structural, caption, footer, count };
}

function placeCard(card, box, layer) {
  const { group, simple, details, node, w, h, branch, code } = card;
  const xScale = box.width / w, yScale = box.height / h;
  const scale = Math.min(xScale, yScale);
  const compact = scale < 0.75;
  const type = !node.instance && layer;
  const count = box.node.mapCount;
  const noun = type === 'variables' ? '变量' : '实例';
  const summary = type ? (count ? `${count} 个${noun}` : `无${noun}`) : branch ? countLabel(node) : '';
  const caption = type ? box.node.mapCaption : '';
  const content = JSON.stringify([type, summary, caption]);
  if (card.content !== content) {
    card.content = content;
    card.density = undefined;
    card.name.setAttribute('y', type && !branch ? Math.min(card.titleY, h - 70) : card.titleY);
    card.structural.style.display = type ? 'none' : '';
    card.footer.style.display = summary ? '' : 'none';
    card.count.textContent = summary;
    card.caption.textContent = trimText(caption || '', w - (branch ? 44 : 38), 14, 400);
    card.action.setAttribute('aria-label', node.name + (summary ? `，${branch ? '聚焦查看 ' : ''}${summary}` : '，查看详情'));
    card.tooltip.textContent = type ? [node.name, summary, caption].filter(Boolean).join('\n') : card.staticTooltip;
    group.classList.toggle('map-inactive', Boolean(type && !count));
  }
  group.setAttribute('transform', `translate(${box.x} ${box.y}) scale(${xScale} ${yScale})`);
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
  const secondary = box.height >= 46 && (summary || (code ? node.methods[0] : node.instance));
  const labels = wrapText(node.name, w - 14, titleSize, box.height > 47 ? 2 : 1, 650);
  const showGlyph = box.height >= 47 && (!secondary || box.height >= 73);
  const glyphSize = Math.min(32, 18 / density);
  const lineHeight = titleSize * 1.12;
  const top = (h - labels.length * lineHeight - (secondary ? smallSize * 1.4 : 0) -
    (showGlyph ? glyphSize + 9 : 0)) / 2;
  let y = top;
  if (showGlyph) {
    nodeSymbol(simple, node, w / 2, top + glyphSize / 2, glyphSize);
    y += glyphSize + 9;
  }
  labels.forEach((label, i) => svg('text', {
    class: 'short-title', x: w / 2, y: y + titleSize * 0.86 + i * lineHeight, 'font-size': titleSize,
  }, simple, label));
  if (secondary) {
    const label = trimText(secondary, w - 14, smallSize, 400, code);
    svg('text', {
      class: 'short-detail' + (code && !type ? ' short-method' : ''), x: w / 2, y: y + labels.length * lineHeight + smallSize,
      'font-size': smallSize,
    }, simple, label);
  }
  if (branch && box.width >= 56) symbol(simple, 'expand', w - 18, 18, 19);
}

function boundary(parent, node, host = false) {
  const ownership = node.ownership;
  const classes = ['boundary', host && 'host', ownership && 'ownership ' + node.kind, ownership && node.external && 'external'];
  const group = svg('g', { class: classes.filter(Boolean).join(' '), ...(ownership && { 'data-ownership': node.id }) }, parent);
  const rect = svg('rect', { class: 'outline', rx: host ? 16 : 24 }, group);
  const captionAttrs = ownership ? {
    class: 'boundary-caption', role: 'button', 'data-owner': node.id, 'aria-label': '查看 ' + node.name + ' 中的变量',
  } : host ? {} : {
    class: 'boundary-caption', role: 'button', 'data-info': node.id, 'aria-label': node.name + ' 详情',
  };
  const caption = svg('g', captionAttrs, group);
  const hit = ownership ? svg('rect', { y: -11, height: 24, fill: 'transparent' }, caption) : undefined;
  if (!host) svg('title', {}, caption, captionAttrs['aria-label']);
  if (host) symbol(caption, 'cloud', 12, 0, 19);
  else nodeSymbol(caption, node, 12, 0, 19);
  const title = svg('text', { class: 'boundary-name', x: 30, y: 5 }, caption);
  return { group, rect, caption, title, node, host, hit };
}

function placeBoundary(item, box, { zoom, area, obstacles } = {}) {
  const { group, rect, caption, title, node, host, hit } = item;
  const x = box.x - box.width / 2, y = box.y - box.height / 2;
  group.setAttribute('transform', `translate(${x} ${y})`);
  rect.setAttribute('width', box.width);
  rect.setAttribute('height', box.height);
  const label = node.ownership || node.mapChildren ? node.name : host ? [node.name, node.tech].filter(Boolean).join(' · ') : node.name + '  ·  ' + countLabel(node);
  if (!node.ownership) {
    const height = Math.min(31, box.height * 0.075);
    caption.setAttribute('transform', host ? 'translate(12 16) scale(.8)' : `translate(22 ${height})`);
    title.textContent = trimText(label, box.width - (host ? 46 : 68), host ? 12 : 15);
    if (!host) caption.setAttribute('tabindex', x >= 0 && y >= 0 && x < innerWidth && y < innerHeight ? 0 : -1);
    return;
  }

  const scale = zoom < 0.52 ? 0.82 : 1;
  title.textContent = trimText(label, Math.min(box.width, area.right - area.left) / scale - 49, 15);
  const hitWidth = 31 + textWidth(title.textContent, 15, 600);
  hit.setAttribute('width', hitWidth);
  const width = hitWidth * scale, height = 24 * scale;
  const left = Math.max(x + 9, area.left) + width / 2;
  const right = Math.min(x + box.width - 9, area.right) - width / 2;
  const top = Math.max(y + (scale < 1 ? 13 : 18), area.top + height / 2);
  const bottom = y + box.height - height / 2 - 2;
  const candidates = [{ x: left, y: top }, { x: right, y: top },
    { x: left, y: y - height / 2 - 2 }, { x: left, y: bottom }];
  const position = left <= right && Atlas.overlaps(Atlas.rect(box), area)
    ? Atlas.placeLabel(candidates, width, height, area, obstacles) : undefined;
  const at = position ?? { x: x + 9 + width / 2, y: y + 18 };
  caption.setAttribute('transform', `translate(${at.x - x - width / 2} ${at.y - y - scale}) scale(${scale})`);
  caption.setAttribute('tabindex', position ? 0 : -1);
  if (position) {
    const occupied = Atlas.rect({ ...position, width, height });
    obstacles.push(occupied);
    return occupied;
  }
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

function linkRoute(link, a, b, points, vertical) {
  function anchor(box) {
    if (!box.node?.variable) return box;
    if (box.node.kind === 'cloud') return { ...box, width: box.width * 0.93, height: box.height * 0.78 };
    if (box.node.kind !== 'flow') return box;
    if (link.pipe) return { ...box, width: 1, height: 1 };
    const scale = box.width / box.node.width * box.node.scale;
    return { ...box, width: (vertical ? 54 : 47) * scale, height: (vertical ? 47 : 54) * scale };
  }
  const from = anchor(a);
  const target = a === b ? from : anchor(b);
  // Enter a valve from the control side instead of following the pipe.
  if (!link.pipe && !points.length && b.node?.kind === 'flow' && a !== b) {
    if (vertical && a.x + a.width / 2 < b.x - b.width / 2) return route(from, target, [], false, link.lane);
    if (!vertical && a.y + a.height / 2 < b.y - b.height / 2) return route(from, target, [], true, link.lane);
  }
  return route(from, target, points, vertical, link.lane);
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

function pill(parent, cls, compact = false) {
  const group = svg('g', { class: cls }, parent);
  const height = compact ? 19 : 24;
  const bg = svg('rect', { y: -height / 2, height, rx: compact ? 6 : 7 }, group);
  const text = svg('text', { y: 4.5, 'text-anchor': 'middle' }, group);
  let value, width;
  return {
    group,
    set(label) {
      if (label !== value) {
        value = label;
        text.textContent = label;
        width = Math.ceil(textWidth(label, 13)) + (compact ? 10 : 14);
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
  const { from, to, relations, summary } = link;
  const rel = relations.find(r => r.from === from && r.to === to) ?? relations[0];
  const pipe = rel.kind === 'pipe';
  const group = svg('g', { class: 'link' + (pipe ? ` pipe pipe-${summary?.transfer ? 'exit' : rel.side}` : rel.async ? ' async' : '') }, parent);
  const action = svg('g', { role: 'button', 'data-edge': index, class: 'link-action', tabindex: 0 }, group);
  const description = summary ? `${atlas.nodes.get(from).name} → ${atlas.nodes.get(to).name} · ${summary.label}` : relations.map(r => {
    const endpoints = atlas.nodes.get(r.from).name + ' → ' + atlas.nodes.get(r.to).name;
    return endpoints + ' · ' + [pipe ? r.label : r.shortLabel ?? r.label, r.protocol].filter(Boolean).join(' ');
  }).join('\n');
  action.setAttribute('aria-label', description);
  svg('title', {}, action, description);
  const line = svg('path', { class: 'line' }, action);
  const channel = pipe ? svg('path', { class: 'pipe-channel' }, action) : undefined;
  const hit = svg('path', { class: 'hit' }, action);
  let pathLabels;
  if (link.path) {
    line.setAttribute('d', Atlas.pathData(link.path.commands, { x: 0, y: 0, scale: 1 }));
    const length = line.getTotalLength();
    pathLabels = [0.5, 0.30, 0.70, 0.16, 0.84].map(t => line.getPointAtLength(length * t));
  }
  const badge = pill(action, 'pill', pipe || rel.kind === 'formula');
  return { ...link, line, channel, hit, group, badge, rel, pipe, pathLabels, badgeLabels: new Map() };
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
  link.channel?.setAttribute('d', d);
  link.hit.setAttribute('d', d);
}

function relationLabel(link, active, width) {
  const rel = link.relations.find(relation => active?.has(relation.id) || active?.has(relation.activityId)) ?? link.rel;
  const key = rel.id + ':' + width;
  if (!link.badgeLabels.has(key)) {
    const text = link.summary?.label ?? (rel.kind === 'formula'
      ? ({ '+': '+', '-': '−' })[rel.polarity] ?? ''
      : rel.shortLabel ?? [rel.label, rel.protocol].filter(Boolean).join(' '));
    const count = link.relations.length > 1 && !link.summary?.transfer ? ' +' + (link.relations.length - 1) : '';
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

function renderer(canvas, atlas, { kindNames, architecture, showContext = false, snapshot = false }) {
  canvas.replaceChildren();
  definitions(canvas);
  const scene = svg('g', {}, canvas);
  const outlines = svg('g', {}, scene);
  const containers = svg('g', {}, scene);
  const lines = svg('g', {}, scene);
  const peers = svg('g', {}, scene);
  const faces = svg('g', {}, scene);
  let frames = [], ownershipFrames = new Map(), groups;
  const cards = new Map();
  let peerGroups = new Map();
  let nodesOnMap = new Map();
  let links = [], placements = [], obstacles = [], area, signature, hovered, selected, activity, context;

  function use(next, contextEnabled) {
    atlas = next;
    showContext = contextEnabled;
    signature = undefined;
    hovered = undefined;
    activity = undefined;
    if (groups === atlas.groups) return;
    groups = atlas.groups;
    containers.replaceChildren();
    frames = groups.toReversed().map(n => boundary(containers, n, !n.ownership));
    ownershipFrames = new Map(frames.filter(frame => frame.node.ownership).map(frame => [frame.node.id, frame]));
  }
  use(atlas, showContext);

  function highlightPeers() {
    for (const { badge, branches } of peerGroups.values()) {
      const has = name => branches.some(({ link }) => link.group.classList.contains(name));
      badge.group.classList.toggle('lit', has('lit'));
      badge.group.classList.toggle('active-flow', has('active-flow'));
      badge.group.classList.toggle('quiet', branches.every(({ link }) => link.group.classList.contains('quiet')));
    }
  }

  function highlight() {
    const lit = new Set(activity?.nodes);
    const selectedRelations = selected?.relations && new Set(selected.relations);
    const overviewIds = new Set();
    if (selectedRelations) {
      for (const edge of atlas.edges) {
        for (const relation of edge.relations) {
          if (relation.variable && relation.relation && selectedRelations.has(relation.id)) overviewIds.add(relation.relation);
        }
      }
    }
    const targets = new Set(selected?.nodes ?? [selected?.node ?? context].filter(id => id != null));
    for (const id of [...targets]) {
      for (let node = atlas.nodes.get(id); node?.parent && !nodesOnMap.has(node.id); node = atlas.nodes.get(node.parent)) {
        if (nodesOnMap.has(node.parent)) targets.add(node.parent);
      }
    }
    const quietCards = !!activity?.isolate || selected?.isolated || !!context;
    const quietLinks = quietCards || !!selected || hovered != null;
    for (const link of links) {
      const activeFlow = !!activity && link.relations.some(r => activity.relations.has(r.id) || activity.relations.has(r.activityId));
      const selectedLink = selectedRelations && link.relations.some(r => selectedRelations.has(r.id) ||
        (r.variable ? selectedRelations.has(r.relation) : overviewIds.has(r.id)));
      const direct = selected?.isolated
        ? link.relations.some(r => targets.has(r.from) || targets.has(r.to))
        : targets.has(link.from) || targets.has(link.to);
      const active = activeFlow || (selected ? direct || selectedLink :
        hovered != null ? hovered === link || hovered === link.from || hovered === link.to : direct);
      link.group.classList.toggle('lit', !!active);
      link.group.classList.toggle('active-flow', activeFlow);
      link.group.classList.toggle('quiet', !active && quietLinks);
      if (active) {
        lit.add(link.from);
        lit.add(link.to);
      }
    }
    for (const [id, { face, frame }] of cards) {
      const picked = targets.has(id);
      face.group.classList.toggle('lit', lit.has(id));
      face.group.classList.toggle('picked', picked);
      face.group.classList.toggle('quiet', quietCards && !lit.has(id) && !picked);
      frame?.group.classList.toggle('picked', picked);
      frame?.group.classList.toggle('lit', lit.has(id));
      if (face.value) {
        const text = activity?.values?.get(face.node.variableId ?? id) ?? '';
        face.value.textContent = trimText(text, face.labelWidth, 14, 600);
        face.value.setAttribute('aria-label', text);
      }
    }
    const owner = selected?.owner ?? atlas.nodes.get(selected?.node)?.owner;
    for (const [id, frame] of ownershipFrames) frame.group.classList.toggle('picked', id === owner);
    if (owner && atlas.owners.has(owner)) cards.get(owner)?.frame?.group.classList.add('picked');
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
      traceLink(link, linkRoute(link, a, b, [], !anchor.side).d);
    }
  }

  function labels() {
    if (!area) return;
    const occupied = obstacles.slice();
    for (const id of ['inspector', 'simulation']) {
      const panel = document.getElementById(id);
      if (panel && !panel.hidden) occupied.push(panel.getBoundingClientRect());
    }
    const priority = ({ link, badge }) => {
      const { classList } = link?.group ?? badge.group;
      return (classList.contains('active-flow') ? 8 : 0) + (classList.contains('lit') ? 4 : 0) + (badge ? 2 : 0);
    };
    const sorted = [...placements, ...peerGroups.values()].sort((a, b) => priority(b) - priority(a));
    for (const placement of sorted) {
      const { link, path } = placement;
      if (!link) {
        placePeer(placement, occupied);
        continue;
      }
      if (link.pipe && !link.rel.shortLabel && !link.summary) {
        link.badge.place();
        continue;
      }
      let position;
      for (const max of [156, 96]) {
        const label = relationLabel(link, activity?.relations, max);
        if (!label) break;
        const width = link.badge.set(label);
        position = Atlas.placeLabel(path.labels, width + 6, 27, area, occupied);
        if (position) break;
      }
      link.badge.place(position);
    }
  }

  function draw(projection, camera, stage, beforeLabels) {
    const { boxes, point } = projection;
    nodesOnMap = boxes;
    const z = camera.z;
    const spacing = 24 * 2 ** ((Math.log2(z) % 1 + 1) % 1 - 0.5);
    const origin = point({ x: 0, y: 0 });
    canvas.style.backgroundSize = spacing + 'px ' + spacing + 'px';
    canvas.style.backgroundPosition = origin.x % spacing + 'px ' + origin.y % spacing + 'px';
    area = Atlas.rect(stage);
    obstacles = [];
    const captionObstacles = ownershipFrames.size ? [...boxes.values()].map(Atlas.rect).filter(box => Atlas.overlaps(box, area)) : [];
    for (const frame of frames) {
      const n = frame.node;
      const visible = !n.owner || boxes.get(n.owner)?.open;
      frame.group.style.display = visible ? '' : 'none';
      if (!visible) continue;
      const box = { ...point(n), width: n.width * z, height: n.height * z };
      const caption = placeBoundary(frame, box, { zoom: z, area, obstacles: captionObstacles });
      if (caption) obstacles.push(caption);
    }

    const screen = snapshot ? area : { left: 0, top: 64, right: innerWidth, bottom: innerHeight - 50 };
    const onScreen = box => Atlas.overlaps(Atlas.rect(box), screen);
    const nextContext = showContext && projection.level === 1 ? projection.focus.id : undefined;
    let changed = context !== nextContext;
    context = nextContext;
    for (const [id, box] of boxes) {
      const n = box.node;
      if (!cards.has(id) && onScreen(box)) {
        const wrapper = svg('g', { class: 'map-element' }, faces);
        const visual = n.mapChildren ? { ...n, children: n.mapChildren } : n;
        const face = n.variable ? variableNode(wrapper, n, kindNames, atlas.vertical) : card(wrapper, visual, kindNames);
        cards.set(id, { face });
        changed = true;
      }
    }
    for (const [id, item] of cards) {
      const { face } = item;
      const box = boxes.get(id);
      const visible = box && onScreen(box);
      const show = visible && !box.open;
      face.group.style.display = show ? '' : 'none';
      if (visible && box.open) {
        if (!item.frame) {
          item.frame = boundary(svg('g', { class: 'map-element' }, outlines), box.node);
          changed = true;
        }
        item.frame.node = box.node;
        item.frame.group.style.display = '';
        placeBoundary(item.frame, box);
        const r = Atlas.rect(box);
        obstacles.push({ left: r.left, right: Math.min(r.right, r.left + 260), top: r.top, bottom: r.top + 43 });
      } else if (item.frame) {
        item.frame.group.style.display = 'none';
      }
      if (!show) continue;
      obstacles.push(Atlas.rect(box));
      if (face.node.variable) placeVariable(face, box);
      else placeCard(face, box, atlas.layer);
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
        path = linkRoute(link, a, b, link.cross ? [] : link.points.map(point), atlas.vertical);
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
    beforeLabels?.();
    labels();
  }

  function nodeElement(id) {
    const owner = ownershipFrames.get(id);
    if (owner) return owner.caption;
    const card = cards.get(id);
    if (!card) return;
    if (card.face.group.style.display !== 'none') return card.face.group;
    if (card.frame?.group.style.display === '') return card.frame.caption;
  }

  function relationLinks(ids) {
    const selected = new Set(ids);
    return links.filter(link => link.group.style.display !== 'none' && link.line.hasAttribute('d') &&
      link.relations.some(relation => selected.has(relation.id)));
  }

  function positions() {
    const result = new Map();
    for (const [id, { face, frame }] of cards) {
      const element = face.group.style.display !== 'none' ? face.group :
        frame?.group.style.display === '' ? frame.group : undefined;
      const box = element?.getBoundingClientRect();
      if (!box?.width || !box.height || !Atlas.overlaps(box, area)) continue;
      // Display parents may be hosts or omitted altogether. Motion follows
      // the architecture identity even between a variable and an instance.
      const current = atlas.nodes.get(id);
      if (!current || element.parentNode.classList.contains('map-departing')) continue;
      const owner = current.owner ?? current.sourceId ?? current.parent;
      const parents = [];
      for (let key = owner; key; key = architecture?.get(key)?.parent) parents.push(key);
      result.set(id, { id, element, wrapper: element.parentNode, parents,
        x: box.x + box.width / 2, y: box.y + box.height / 2, width: box.width, height: box.height });
    }
    return result;
  }

  function transition(before) {
    const after = positions();
    function anchors(positions) {
      const index = new Map(positions);
      const members = new Map();
      for (const item of positions.values()) {
        for (const parent of item.parents) {
          if (positions.has(parent)) continue;
          if (!members.has(parent)) members.set(parent, []);
          members.get(parent).push(item);
        }
      }
      for (const [id, items] of members) {
        const mean = key => items.reduce((sum, item) => sum + item[key], 0) / items.length;
        index.set(id, { x: mean('x'), y: mean('y'), width: mean('width'), height: mean('height') });
      }
      return item => [item.id, ...item.parents].map(id => index.get(id)).find(Boolean);
    }
    const from = anchors(before), to = anchors(after);
    const motions = [], leaving = [];
    const timing = { duration: 320, easing: 'cubic-bezier(.22,.7,.28,1)', fill: 'both' };
    function move(item, anchor, entering, exiting) {
      const limit = entering || exiting ? 0.65 : Infinity;
      const sx = Math.min(anchor.width / item.width, limit), sy = Math.min(anchor.height / item.height, limit);
      const dx = anchor.x - item.x * sx, dy = anchor.y - item.y * sy;
      const transform = `matrix(${sx}, 0, 0, ${sy}, ${dx}, ${dy})`;
      if (!entering && !exiting && Math.abs(sx - 1) < 0.01 && Math.abs(sy - 1) < 0.01 && Math.hypot(dx, dy) < 1) return;
      const moved = { transform, opacity: entering || exiting ? 0 : 1 };
      const still = { transform: 'none', opacity: 1 };
      motions.push(item.wrapper.animate(exiting ? [still, moved] : [moved, still], timing));
    }
    for (const [id, item] of after) {
      const prior = before.get(id);
      const anchor = from(item);
      if (anchor) move(item, anchor, !prior, false);
    }
    for (const [id, item] of before) {
      if (after.has(id)) continue;
      const anchor = to(item);
      if (!anchor) continue;
      item.element.style.display = '';
      item.wrapper.classList.add('map-departing');
      leaving.push(item);
      move(item, anchor, false, true);
    }
    if (!motions.length) return;
    const connectors = lines.animate([{ opacity: 0.22 }, { opacity: 1 }], timing);
    function finish() {
      connectors.onfinish = null;
      connectors.cancel();
      for (const motion of motions) motion.cancel();
      for (const item of leaving) {
        item.element.style.display = 'none';
        item.wrapper.classList.remove('map-departing');
      }
    }
    connectors.onfinish = finish;
    return finish;
  }

  return {
    use, draw, positions, transition, edge: index => links[index],
    nodeBounds: id => nodeElement(id)?.getBoundingClientRect(),
    relationPoint(ids, fraction = 0.5) {
      const [link] = relationLinks(ids);
      if (link) return link.line.getPointAtLength(link.line.getTotalLength() * fraction);
    },
    hover(target) {
      if (hovered === target) return;
      hovered = target;
      highlight();
    },
    select(value) { selected = value; highlight(); labels(); },
    activity(value) { activity = value; highlight(); labels(); },
  };
}
