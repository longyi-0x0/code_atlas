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

module.exports = { arrangeFlow };
