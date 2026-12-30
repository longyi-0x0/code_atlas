'use strict';

// Material runs along one axis. Dependencies sit on the other side of the
// valves from their labels. Fall back to the compound layout for networks
// with branches, cycles in the material path or intersecting owner regions.
function arrangeFlow(boxes, edges, groups, vertical, bounds) {
  const pipes = edges.filter(edge => edge.relations.some(r => r.kind === 'pipe'));
  if (!pipes.length) return false;
  const next = new Map(pipes.map(edge => [edge.from, edge.to]));
  const incoming = new Set(next.values());
  if (next.size !== pipes.length || incoming.size !== pipes.length) return false;
  const starts = [...next.keys()].filter(id => !incoming.has(id));
  if (starts.length !== 1) return false;

  const byId = new Map(boxes.map(box => [box.id, { ...box }]));
  const axis = vertical ? 'y' : 'x', cross = vertical ? 'x' : 'y';
  const extent = vertical ? 'height' : 'width';
  const tracks = new Map();
  const path = [];
  for (let id = starts[0]; id; id = next.get(id)) {
    const item = byId.get(id);
    const previous = path.at(-1);
    item[axis] = previous ? previous[axis] + (previous[extent] + item[extent]) / 2 + (vertical ? 104 : 88) : 0;
    item[cross] = 0;
    path.push(item);
    tracks.set(id, 0);
  }
  if (path.length !== pipes.length + 1) return false;

  const neighbours = new Map(boxes.map(box => [box.id, new Set()]));
  for (const { from, to } of edges) {
    neighbours.get(from).add(to);
    neighbours.get(to).add(from);
  }
  const spaced = (a, b) => Math.abs(a[axis] - b[axis]) >= (a[extent] + b[extent]) / 2 + 60;
  const pitch = Math.max(...boxes.map(item => vertical ? item.width : item.height)) + 80;
  const spine = path.slice();
  const priority = item => item.kind !== 'constant' ? 0 :
    [...neighbours.get(item.id)].some(id => tracks.has(id)) ? 1 : 2;
  const remaining = [...byId.values()].filter(item => !tracks.has(item.id))
    .sort((a, b) => priority(a) - priority(b));
  while (remaining.length) {
    const count = remaining.length;
    for (const item of remaining.slice()) {
      const adjacent = [...neighbours.get(item.id)].filter(id => tracks.has(id)).map(id => byId.get(id));
      if (!adjacent.length) continue;
      const local = spine.filter(other => other.parent === item.parent);
      const anchors = local.length === 1 ? local : adjacent;
      item[axis] = anchors.reduce((sum, other) => sum + other[axis], 0) / anchors.length;
      let track = 1 + Math.min(...adjacent.map(other => tracks.get(other.id)));
      if (item.kind === 'constant' && local.length > 1) {
        // Reserve the inner lane for the feedback path.
        track = Math.max(2, track);
        const slots = local.slice().sort((a, b) => Math.abs(a[axis] - item[axis]) - Math.abs(b[axis] - item[axis]));
        const slot = slots.find(slot => path.every(other => tracks.get(other.id) !== track || spaced(slot, other)));
        if (slot) item[axis] = slot[axis];
      }
      while (path.some(other => tracks.get(other.id) === track && !spaced(item, other))) track++;
      item[cross] = -track * pitch;
      tracks.set(item.id, track);
      path.push(item);
      remaining.splice(remaining.indexOf(item), 1);
    }
    if (remaining.length === count) return false;
  }

  const siblings = new Map();
  function add(box) {
    const list = siblings.get(box.parent) ?? [];
    if (list.some(other => Math.abs(box.x - other.x) < (box.width + other.width) / 2 + 8 &&
        Math.abs(box.y - other.y) < (box.height + other.height) / 2 + 8)) return false;
    list.push(box);
    siblings.set(box.parent, list);
    return true;
  }
  for (const item of path) if (!add(item)) return false;
  // Groups are in child-first order. A chain of single children can use
  // one visible boundary while keeping every ancestor available for lookup.
  const frames = [];
  for (const group of groups) {
    const children = siblings.get(group.id);
    if (!children) return false;
    const area = bounds(children);
    const pad = children.length === 1 && children[0].ownership ? 2 : 18;
    const frame = { ...group, ...area, width: area.width + 2 * pad,
      height: area.height + 4 * pad, y: area.y - pad };
    if (!add(frame)) return false;
    frames.push(frame);
  }
  for (const box of boxes) Object.assign(box, byId.get(box.id));
  groups.forEach((group, i) => Object.assign(group, frames[i]));
  return true;
}

function compactFlow(scene) {
  const pipes = scene.edges.filter(edge => edge.relations.some(relation => relation.kind === 'pipe'));
  const next = new Map(pipes.map(edge => [edge.from, edge.to]));
  const incoming = new Set(next.values());
  const starts = [...next.keys()].filter(id => !incoming.has(id));
  if (next.size !== pipes.length || incoming.size !== pipes.length || starts.length !== 1) return false;
  const nodes = new Map(scene.nodes.map(node => [node.id, { ...node }]));
  const path = [];
  for (let id = starts[0]; id; id = next.get(id)) {
    if (!nodes.has(id) || path.includes(id)) return false;
    path.push(id);
  }
  const extras = [...nodes.values()].filter(node => !path.includes(node.id));
  if (path.length < 11 || path.length !== pipes.length + 1 || extras.length > 2) return false;
  const positions = new Map(path.map((id, index) => [id, index]));
  const anchors = extras.map(node => {
    const links = scene.edges.filter(edge => edge.from === node.id || edge.to === node.id);
    if (node.role !== 'input' || links.length !== 1 || links[0].from !== node.id) return;
    const anchor = nodes.get(links[0].to);
    if (anchor?.kind === 'flow' && positions.has(anchor.id)) return anchor;
  });
  if (anchors.some(anchor => !anchor) || scene.edges.some(edge =>
    positions.has(edge.from) && positions.has(edge.to) &&
    Math.abs(positions.get(edge.from) - positions.get(edge.to)) !== 1)) return false;

  const perRow = Math.ceil(path.length / 2);
  const axis = scene.vertical ? 'y' : 'x';
  const cross = scene.vertical ? 'x' : 'y';
  path.forEach((id, index) => {
    const row = Math.floor(index / perRow);
    const column = index % perRow;
    const node = nodes.get(id);
    node[axis] = (row ? perRow - 1 - column : column) * (scene.vertical ? 230 : 260);
    node[cross] = row * 360;
  });
  extras.forEach((node, index) => {
    const adjacent = anchors[index];
    node[axis] = adjacent[axis];
    node[cross] = adjacent[cross] - (scene.vertical ? 230 : 165);
  });
  const placed = [...nodes.values()];
  if (placed.some((node, i) => placed.slice(i + 1).some(other =>
    Math.abs(node.x - other.x) < (node.width + other.width) / 2 + 12 &&
    Math.abs(node.y - other.y) < (node.height + other.height) / 2 + 12))) return false;
  for (const node of scene.nodes) Object.assign(node, nodes.get(node.id));
  const bounds = items => {
    const left = Math.min(...items.map(item => item.x - item.width / 2));
    const right = Math.max(...items.map(item => item.x + item.width / 2));
    const top = Math.min(...items.map(item => item.y - item.height / 2));
    const bottom = Math.max(...items.map(item => item.y + item.height / 2));
    return { x: (left + right) / 2, y: (top + bottom) / 2, width: right - left, height: bottom - top };
  };
  const owners = new Map(scene.groups.map(group => [group.id, group]));
  for (const group of scene.groups) {
    const members = scene.nodes.filter(node => {
      for (let owner = owners.get(node.owner); owner; owner = owners.get(owner.parent)) {
        if (owner.id === group.id) return true;
      }
      return false;
    });
    if (!members.length) continue;
    const area = bounds(members);
    Object.assign(group, area, { width: area.width + 80, height: area.height + 100 });
  }
  for (const node of scene.nodes) {
    node.local = { x: node.x, y: node.y };
    node.compactOwner = true;
  }
  for (const edge of scene.edges) edge.points = [];
  const area = bounds(scene.nodes);
  scene.bounds = { ...area, width: area.width + 100, height: area.height + 130 };
  scene.owners = scene.groups;
  scene.groups = [];
  return true;
}

module.exports = { arrangeFlow, compactFlow };
