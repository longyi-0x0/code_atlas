'use strict';

const dagre = require('@dagrejs/dagre');
const { arrangeFlow } = require('./flow-layout');

// Lay out siblings once, then embed their coordinates in the parent's rectangle.
// The camera can visit any depth without re-running Dagre or moving a sibling.
function sizeOf(item, branch, vertical) {
  if (item.size) return [item.size.width, item.size.height];
  if (branch) return vertical ? [218, 256] : [264, 174];
  if (item.variable) {
    if (item.kind === 'cloud') return [177, 103];
    if (item.kind === 'stock') return [154, 86];
    if (item.kind === 'flow') return vertical ? [213, 78] : [144, 96];
    return [155, 72];
  }
  if (item.kind === 'class' || item.kind === 'interface') {
    return [268, 124 + Math.min(3, item.methods.length) * 22];
  }
  return [202, 138];
}

function bounds(boxes) {
  if (!boxes.length) return { x: 0, y: 0, width: 1, height: 1 };
  const left = Math.min(...boxes.map(n => n.x - n.width / 2));
  const right = Math.max(...boxes.map(n => n.x + n.width / 2));
  const top = Math.min(...boxes.map(n => n.y - n.height / 2));
  const bottom = Math.max(...boxes.map(n => n.y + n.height / 2));
  return { x: (left + right) / 2, y: (top + bottom) / 2, width: right - left, height: bottom - top };
}

function groupBy(items, key) {
  const groups = new Map();
  for (const item of items) {
    const id = key(item);
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(item);
  }
  return groups;
}

// Route at the lowest common scope. Keep the original endpoints for when
// either side expands, including calls crossing more than one boundary.
function connections(nodes, relations) {
  const byId = new Map(nodes.map(n => [n.id, n]));
  function path(id) {
    const chain = [];
    for (let n = byId.get(id); n; n = byId.get(n.parent)) chain.unshift(n.id);
    return chain;
  }
  const links = new Map();
  for (const rel of relations) {
    const a = path(rel.from);
    const b = path(rel.to);
    let i = 0;
    while (i < a.length - 1 && i < b.length - 1 && a[i] === b[i]) i++;
    const from = a[i], to = b[i];
    const key = from + ':' + to;
    if (!links.has(key)) links.set(key, { from, to, parent: a[i - 1], relations: [] });
    links.get(key).relations.push(rel);
  }
  return groupBy([...links.values()], edge => edge.parent);
}

// Balance a service with many direct dependencies around its four ports.
function fanOut(boxes, edges, vertical, hosts) {
  if (boxes.length < 5 || boxes.length > 6 || edges.length !== boxes.length - 1) return false;
  const hub = boxes.find(n => edges.every(e => e.from === n.id || e.to === n.id));
  if (!hub || edges.filter(e => e.to === hub.id).length !== 1 ||
      new Set(edges.flatMap(e => [e.from, e.to])).size !== boxes.length) return false;
  const byId = id => boxes.find(n => n.id === id);
  const incoming = byId(edges.find(e => e.to === hub.id).from);
  const out = edges.filter(e => e.from === hub.id).map(e => byId(e.to));
  const bottom = out.find(n => /sql|database|数据库/i.test(n.name + n.tech)) ?? out.at(-1);
  const rest = out.filter(n => n !== bottom);
  const top = rest.shift();
  function place(n, x, y) {
    n.x = (vertical ? y : x) * (vertical ? 370 : 410) * (hosts ? 1.16 : 1);
    n.y = (vertical ? x : y) * (vertical ? 316 : 265) * (hosts ? 1.28 : 1);
  }
  place(hub, 0, 0);
  place(incoming, -1, 0);
  place(top, 0, -1);
  place(bottom, 0, 1);
  rest.forEach((n, i) => place(n, 1, (i - (rest.length - 1) / 2) * 1.18));
  return true;
}

function arrange(items, edges, children, vertical, groups = []) {
  const code = items.every(n => n.kind === 'class' || n.kind === 'interface');
  const variables = items.some(n => n.variable);
  const ownership = groups.some(group => group.ownership);
  const longLabels = edges.some(e => e.relations.some(r => r.label.length > 8));
  const graph = new dagre.graphlib.Graph({ compound: !!groups.length })
    .setGraph({
      rankdir: vertical ? 'TB' : 'LR',
      ...(variables ? { acyclicer: 'greedy' } : {}),
      nodesep: groups.length ? 76 : vertical || code ? 56 : items.length <= 6 ? 144 : 60,
      ranksep: ownership && vertical ? 104 : groups.length ? 38 : vertical ? 100 : longLabels ? 188 : 140, edgesep: 60,
    }).setDefaultEdgeLabel(() => ({}));
  // Model IDs can coincide with keys inherited by Dagre's internal objects.
  const key = id => 'c4:' + id;
  for (const group of groups) graph.setNode(key(group.id), {});
  for (const item of items) {
    const [width, height] = sizeOf(item, children.has(item.id), vertical);
    graph.setNode(key(item.id), { width, height });
  }
  if (groups.length) {
    for (const item of [...groups, ...items]) {
      if (item.parent) graph.setParent(key(item.id), key(item.parent));
    }
  }

  for (const { from, to, relations } of edges) {
    const weight = relations.some(relation => relation.kind === 'pipe') ? 6 : 1;
    graph.setEdge(key(from), key(to), { weight });
  }
  dagre.layout(graph);
  const boxes = items.map(item => ({ ...item, ...graph.node(key(item.id)) }));
  for (const group of groups) Object.assign(group, graph.node(key(group.id)));

  // Disconnected models would otherwise become one very long row/column.
  if (!edges.length && !groups.length && items.length > 1) {
    const cols = Math.max(1, Math.ceil(Math.sqrt(items.length * (vertical ? 0.48 : 1.25))));
    const stepY = Math.max(...boxes.map(n => n.height)) + 66;
    boxes.forEach((node, i) => {
      const row = Math.floor(i / cols);
      node.x = (i % cols - (Math.min(cols, items.length - row * cols) - 1) / 2) * 334;
      node.y = row * stepY;
    });
  }
  const root = groups.find(g => !g.parent);
  // A deployment of independent replicas has no edges to set the rank
  // direction. Pack complete hosts, keeping each instance inside its host.
  if (!edges.length && !ownership && groups.length > 1 && groups.every(group => !group.parent)) {
    const members = groupBy(boxes, node => node.parent);
    const cols = Math.ceil(Math.sqrt(groups.length * (vertical ? 0.5 : 1.5)));
    const stepX = Math.max(...groups.map(group => group.width)) + 54;
    const stepY = Math.max(...groups.map(group => group.height)) + 54;
    groups.forEach((group, index) => {
      const x = index % cols * stepX, y = Math.floor(index / cols) * stepY;
      for (const node of members.get(group.id)) {
        node.x += x - group.x;
        node.y += y - group.y;
      }
      Object.assign(group, { x, y });
    });
  }
  const hosts = root && !root.ownership && groups.length === items.length + 1 &&
    groups.every(g => g === root || g.parent === root.id) &&
    new Set(items.map(n => n.parent)).size === items.length && !items.some(n => n.parent === root.id);
  const fan = (!groups.length || hosts) && fanOut(boxes, edges, vertical, hosts);
  if (fan && hosts) {
    for (const n of boxes) {
      Object.assign(groups.find(g => g.id === n.parent), {
        x: n.x, y: n.y - 13, width: n.width + 46, height: n.height + 70,
      });
    }
    const area = bounds(groups.filter(g => g !== root));
    Object.assign(root, area, { y: area.y - 10, width: area.width + 80, height: area.height + 92 });
  }
  const flow = ownership && arrangeFlow(boxes, edges, groups, vertical, bounds);
  const routes = edges.map(edge => ({
    ...edge, points: fan || flow ? [] : graph.edge(key(edge.from), key(edge.to)).points,
  }));
  return { boxes, routes, bounds: bounds([...boxes, ...groups]) };
}

function placePinned(boxes) {
  const byId = new Map(boxes.map(box => [box.id, box]));
  const used = new Set();
  function place(box) {
    if (used.has(box)) return;
    if (box.pos?.rightOf) {
      const reference = byId.get(box.pos.rightOf);
      place(reference);
      box.x = reference.x + (reference.width + box.width) / 2 + box.pos.gap;
      box.y = reference.y;
    } else if (box.pos) {
      Object.assign(box, box.pos);
    }
    used.add(box);
  }
  for (const box of boxes) if (box.pos) place(box);
  // Keep Dagre's ranks and shift only automatic cards that collide with a pin
  // or with a card that was already shifted out of the way.
  const gap = 24;
  for (const box of boxes) {
    if (used.has(box)) continue;
    const blockers = [...used].filter(other => Math.abs(box.x - other.x) < (box.width + other.width) / 2 + gap)
      .sort((a, b) => a.y - a.height / 2 - (b.y - b.height / 2));
    for (const other of blockers) {
      const distance = (box.height + other.height) / 2 + gap;
      if (Math.abs(box.y - other.y) < distance) box.y = other.y + distance;
    }
    used.add(box);
  }
}

function routePath(route, from, to, transform) {
  function anchor(box, { side, fraction }) {
    const horizontal = side === 'top' || side === 'bottom';
    const x = box.x + box.width * (horizontal ? fraction - 0.5 : side === 'left' ? -0.5 : 0.5);
    const y = box.y + box.height * (horizontal ? side === 'top' ? -0.5 : 0.5 : fraction - 0.5);
    return { x: (x - transform.x) / transform.scale, y: (y - transform.y) / transform.scale };
  }
  const points = [anchor(from, route.from), ...route.points, anchor(to, route.to)];
  return {
    commands: points.map((point, index) => ({ ...point, type: index === 0 ? 'M' : 'L' })),
    bounds: bounds(points.map(point => ({ ...point, width: 0, height: 0 }))),
  };
}

function layout(nodes, relations, vertical, groups = [], manual = false) {
  const children = groupBy(nodes, n => groups.length ? undefined : n.parent);
  const scopes = connections(groups.length ? nodes.map(n => ({ id: n.id })) : nodes, relations);
  const result = { nodes: [], edges: [], groups, vertical, manual };

  function visit(parent) {
    const id = parent?.id;
    const { boxes, routes, bounds: automatic } = arrange(children.get(id), scopes.get(id) ?? [], children, vertical,
      parent ? [] : groups);
    const pinned = manual && boxes.some(box => box.pos);
    const origin = parent ? automatic : { x: 0, y: 0 };
    const local = point => ({ x: point.x - origin.x, y: point.y - origin.y });
    for (const box of boxes) Object.assign(box, local(box));
    if (pinned) placePinned(boxes);

    const pathBoxes = manual ? routes.flatMap(edge => edge.relations.flatMap(rel => {
      if (rel.fromPath !== rel.from || rel.toPath !== rel.to ||
          !parent && (rel.from !== edge.from || rel.to !== edge.to)) return [];
      if (rel.path) return [rel.path.bounds];
      return rel.route?.points.map(point => ({ ...point, width: 0, height: 0 })) ?? [];
    })) : [];
    const changed = pinned || pathBoxes.length > 0;
    const area = changed ? bounds([...boxes, ...pathBoxes]) : automatic;
    if (!parent) result.bounds = area;
    // The local origin stays at the center of the parent's content area.
    const width = area.width + (changed ? 2 * Math.abs(area.x) : 0);
    const height = area.height + (changed ? 2 * Math.abs(area.y) : 0);
    const scale = parent ? Math.min(parent.width * 0.9 / width, parent.height * 0.78 / height,
      parent.scale * 0.48) : 1;
    function project(point) {
      return parent ? {
        x: parent.x + point.x * scale,
        y: parent.y + parent.height * 0.055 + point.y * scale,
      } : { x: point.x, y: point.y };
    }
    for (const edge of routes) {
      result.edges.push({
        ...edge, points: pinned ? [] : edge.points.map(point => project(local(point))),
        pathTransform: manual && edge.relations.some(rel => rel.path || rel.route)
          ? { ...project({ x: 0, y: 0 }), scale } : undefined,
      });
    }
    for (const box of boxes) {
      const childIds = children.get(box.id)?.map(n => n.id) ?? [];
      const item = {
        ...box, ...project(box), width: box.width * scale, height: box.height * scale, scale,
        local: { x: box.x, y: box.y }, children: childIds, level: (parent?.level ?? 0) + 1,
      };
      result.nodes.push(item);
      if (childIds.length) visit(item);
    }
  }
  if (nodes.length) visit();
  else result.bounds = bounds([]);
  if (manual && relations.some(rel => rel.route)) {
    const byId = new Map(result.nodes.map(node => [node.id, node]));
    for (const edge of result.edges) {
      edge.relations = edge.relations.map(rel => {
        if (!rel.route || rel.from !== rel.fromPath || rel.to !== rel.toPath) return rel;
        return { ...rel, path: routePath(rel.route, byId.get(rel.from), byId.get(rel.to), edge.pathTransform) };
      });
    }
  }
  return result;
}

function createScene(nodes, relations, groups, annotations = true) {
  const manual = annotations && (nodes.some(node => node.pos) || relations.some(rel => rel.path || rel.route));
  if (!annotations) relations = relations.map(({ shortLabel, ...relation }) => relation);
  const wide = layout(nodes, relations, false, groups?.map(group => ({ ...group })), manual);
  const tall = manual ? wide : layout(nodes, relations, true, groups?.map(group => ({ ...group })));
  return { wide, tall };
}

module.exports = { createScene };
