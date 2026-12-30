'use strict';

// All geometry lives in one world coordinate system. Only screen projections
// and the amount of detail change during a gesture.
const Atlas = (() => {
  const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
  const ease = t => t * t * (3 - 2 * t);
  const fit = (box, stage) => Math.min(stage.width / box.width, stage.height / box.height);

  function rect(box) {
    return {
      left: box.x - box.width / 2, right: box.x + box.width / 2,
      top: box.y - box.height / 2, bottom: box.y + box.height / 2,
    };
  }

  function overlaps(a, b) {
    return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
  }

  function prepare(scene, stage, scope, frameId) {
    const nodes = new Map();
    const owners = new Map(scene.groups.filter(group => group.ownership).map(group => [group.id, group]));
    const byId = new Map(scene.nodes.map(node => [node.id, node]));
    let bounds = scene.bounds;
    let home = { x: bounds.x, y: bounds.y, z: Math.min(1.22, fit(bounds, stage) * 0.96) };
    let max = home.z * 6;
    for (const node of scene.nodes) {
      const parent = nodes.get(node.parent);
      // Even a lone system should initially show its summary, and a lone
      // child should have a distinct, reachable level of its own.
      const base = parent?.focusZ ?? home.z;
      let focusZ = Math.max(base, Math.min(fit(node, stage) * 0.6, 1.65 / node.scale));
      if (node.children.length) {
        const children = node.children.map(id => rect(byId.get(id)));
        // Fit what readers came to see, allowing some of the surrounding
        // boundary to leave the viewport in a narrow editor column.
        const width = Math.max(...children.map(r => r.right)) - Math.min(...children.map(r => r.left));
        const height = Math.max(...children.map(r => r.bottom)) - Math.min(...children.map(r => r.top));
        const fill = fit(node, stage);
        focusZ = Math.max(base * 1.9, fill * 0.97, Math.min(fill * 1.28, fit({ width, height }, stage) * 0.92));
      }
      const threshold = Math.max(base * 1.35, Math.min(focusZ * 0.64, 548 / node.width));
      const contextZ = Math.min(base * 1.33, Math.sqrt(base * threshold));
      nodes.set(node.id, { ...node, focusZ, contextZ, threshold });
      max = Math.max(max, focusZ * 2);
    }
    let visible, expanded, edges = scene.edges;
    if (scope) {
      visible = new Set(scope.visible);
      expanded = new Set(scope.open);
      const relations = new Set(scope.relations);
      edges = edges.map(edge => ({
        ...edge, relations: edge.relations.filter(rel => relations.has(rel.id)),
      })).filter(edge => edge.relations.length);
      const boxes = scope.visible.filter(id => !expanded.has(id)).map(id => rect(nodes.get(id)));
      if (scene.manual) {
        for (const link of visibleLinks({ nodes, edges }, visible)) {
          if (link.path) boxes.push(rect(pathBounds(link)));
        }
      }
      if (boxes.length) {
        const left = Math.min(...boxes.map(box => box.left));
        const right = Math.max(...boxes.map(box => box.right));
        const top = Math.min(...boxes.map(box => box.top));
        const bottom = Math.max(...boxes.map(box => box.bottom));
        bounds = { x: (left + right) / 2, y: (top + bottom) / 2, width: right - left, height: bottom - top };
        home = { x: bounds.x, y: bounds.y, z: fit(bounds, stage) * 0.90 };
        max = Math.max(max, home.z * 6);
      }
    }
    const overviewZoom = home.z;
    const frame = nodes.get(frameId);
    if (frame) {
      home = { x: frame.x, y: frame.y, z: fit(frame, stage) * 0.90 };
      max = Math.max(max, home.z * 6);
    }
    return { ...scene, bounds, edges, home, stage, min: Math.min(overviewZoom, home.z) * 0.28,
      max, nodes, owners, visible, expanded };
  }

  function focusCamera(node, context = false) {
    return { x: node.x, y: node.y, z: context ? node.contextZ : node.focusZ };
  }

  function fitCamera(node, stage, context = false) {
    if (context) return focusCamera(node, true);
    // Leave room around the boundary for incoming and outgoing links.
    return { x: node.x, y: node.y, z: Math.max(node.threshold, fit(node, stage) * 0.71) };
  }

  function fitTargets(atlas, ids) {
    const targets = ids.map(id => atlas.nodes.get(id));
    const boxes = targets.map(rect);
    const left = Math.min(...boxes.map(box => box.left));
    const right = Math.max(...boxes.map(box => box.right));
    const top = Math.min(...boxes.map(box => box.top));
    const bottom = Math.max(...boxes.map(box => box.bottom));
    const bounds = { width: right - left, height: bottom - top };
    let minimum = atlas.min;
    if (!atlas.expanded) {
      for (const target of targets) {
        for (let parent = atlas.nodes.get(target.parent); parent; parent = atlas.nodes.get(parent.parent)) {
          minimum = Math.max(minimum, parent.threshold * 1.02);
        }
      }
    }
    const single = targets.length === 1;
    const node = targets[0];
    const preferred = single ? (node.children.length ? node.contextZ : node.focusZ) : Math.max(atlas.home.z, 1.35);
    return {
      x: (left + right) / 2, y: (top + bottom) / 2,
      z: clamp(fit(bounds, atlas.stage) * (single ? 0.55 : 0.82), minimum, Math.min(atlas.max, Math.max(minimum, preferred))),
    };
  }

  function fitOwner(atlas, id) {
    const group = atlas.owners.get(id);
    return { x: group.x, y: group.y, z: clamp(fit(group, atlas.stage) * 0.85, atlas.min, Math.min(atlas.max, 1.35)) };
  }

  function fitRelations(atlas, relations) {
    const selected = new Set(relations.map(relation => relation.id));
    const endpoints = links => [...new Set(links.flatMap(link => [link.from, link.to]))];
    const target = fitTargets(atlas, endpoints(relations));
    const area = rect(atlas.stage);
    const projection = project(atlas, target);
    const shows = link => link.relations.some(relation => selected.has(relation.id));
    const visible = visibleLinks(atlas, projection.boxes).filter(shows);
    const framed = visible.filter(link => endpoints([link]).every(id => overlaps(rect(projection.boxes.get(id)), area)));
    const inside = new Set(framed.flatMap(link => link.relations.map(relation => relation.id)));
    if ([...selected].every(id => inside.has(id))) return target;

    // A relation on the architecture overview can terminate at a collapsed ancestor.
    const overview = visibleLinks(atlas, project(atlas, atlas.home).boxes).filter(shows);
    return overview.length ? fitTargets(atlas, endpoints(overview)) : target;
  }

  function captureCamera(atlas, camera, projection) {
    const stage = rect(atlas.stage);
    // Outside a focused scope, a zoomed-in view can still be anchored to a
    // visible card. At overview scale the scene itself is a better anchor.
    let anchor = projection.focus;
    if (!anchor && camera.z > atlas.home.z * 1.4) {
      let closest = Infinity;
      for (const box of projection.boxes.values()) {
        const distance = Math.hypot(box.x - atlas.stage.x, box.y - atlas.stage.y);
        if (distance >= closest || !overlaps(rect(box), stage)) continue;
        closest = distance;
        anchor = box.node;
      }
    }
    const context = projection.level === 1;
    const origin = anchor ? focusCamera(anchor, context) : atlas.home;
    const { width, height } = anchor ?? atlas.bounds;
    return {
      anchor: anchor?.id, context,
      open: !atlas.expanded && Boolean(projection.boxes.get(projection.focus?.id)?.open),
      x: (camera.x - origin.x) / width,
      y: (camera.y - origin.y) / height,
      z: camera.z / origin.z,
    };
  }

  function restoreCamera(atlas, saved) {
    if (!saved || ![saved.x, saved.y, saved.z].every(Number.isFinite) || saved.z <= 0) return atlas.home;
    const anchor = atlas.nodes.get(saved.anchor);
    if (saved.anchor && !anchor) return atlas.home;
    const origin = anchor ? focusCamera(anchor, saved.context) : atlas.home;
    const { width, height } = anchor ?? atlas.bounds;
    const minZoom = saved.open && anchor && !atlas.expanded ? anchor.threshold : atlas.min;
    const camera = {
      x: origin.x + saved.x * width, y: origin.y + saved.y * height,
      z: clamp(origin.z * saved.z, minZoom, atlas.max),
    };
    const stage = rect(atlas.stage);
    const { boxes } = project(atlas, camera);
    if (anchor) {
      const box = boxes.get(anchor.id);
      if (box && overlaps(rect(box), stage)) return camera;
      return origin;
    }
    return [...boxes.values()].some(box => overlaps(rect(box), stage)) ? camera : atlas.home;
  }

  function placeLabel(points, width, height, area, occupied) {
    for (const point of points) {
      const box = rect({ ...point, width, height });
      if (box.left < area.left || box.right > area.right || box.top < area.top || box.bottom > area.bottom) continue;
      if (occupied.some(other => overlaps(box, other))) continue;
      occupied.push(box);
      return point;
    }
  }

  function placePopover(anchor, width, height, area) {
    const gap = 12;
    const left = clamp(anchor.left, area.left, area.right);
    const right = clamp(anchor.right, area.left, area.right);
    const top = clamp(anchor.top, area.top, area.bottom);
    const bottom = clamp(anchor.bottom, area.top, area.bottom);
    const x = (left + right - width) / 2;
    const y = (top + bottom - height) / 2;
    const below = area.bottom - bottom - gap;
    const above = top - area.top - gap;
    const positions = [
      { x: right + gap, y, room: area.right - right - gap - width },
      { x: left - gap - width, y, room: left - area.left - gap - width },
      { x, y: bottom + gap, room: below - height },
      { x, y: top - gap - height, room: above - height },
    ];
    const fit = positions.find(option => option.room >= 0);
    const verticalRoom = Math.max(below, above);
    if (!fit && verticalRoom >= 120) {
      return {
        x: clamp(x, area.left, area.right - width),
        y: below >= above ? bottom + gap : area.top,
        maxHeight: verticalRoom,
      };
    }
    const position = fit ?? positions.reduce((best, option) => option.room > best.room ? option : best);
    return {
      x: clamp(position.x, area.left, area.right - width),
      y: clamp(position.y, area.top, area.bottom - height),
    };
  }

  function zoomAt(atlas, camera, z, x, y) {
    z = clamp(z, atlas.min, atlas.max);
    const k = 1 / camera.z - 1 / z;
    return { x: camera.x + (x - atlas.stage.x) * k, y: camera.y + (y - atlas.stage.y) * k, z };
  }

  function tween(a, b, t) {
    const z = a.z * Math.pow(b.z / a.z, t);
    // Keep the destination in sight during long jumps down the tree.
    const p = Math.abs(b.z - a.z) < 1e-6 ? t : (1 / z - 1 / a.z) / (1 / b.z - 1 / a.z);
    return { x: a.x + (b.x - a.x) * p, y: a.y + (b.y - a.y) * p, z };
  }

  function project(atlas, camera, previous) {
    const { stage, nodes, home, visible, expanded } = atlas;
    const point = p => ({
      x: stage.x + (p.x - camera.x) * camera.z,
      y: stage.y + (p.y - camera.y) * camera.z,
    });
    const boxes = new Map();
    let focus, context;
    let nearest = Infinity;
    for (const node of nodes.values()) {
      if (visible && !visible.has(node.id)) continue;
      const parent = boxes.get(node.parent);
      if (node.level > 1 && !parent?.open) continue;
      // Hysteresis avoids flicker on a trackpad. A gesture can stop at any
      // zoom, so the crossfade is timed in CSS, never frozen halfway.
      const threshold = node.threshold * (previous?.boxes.get(node.id)?.open ? 0.91 : 1);
      const open = expanded ? expanded.has(node.id) : node.children.length > 0 && camera.z >= threshold;
      const scale = atlas.manual || node.children.length ? camera.z : Math.min(camera.z, 1.65 / node.scale);
      const box = { ...point(node), node, width: node.width * scale, height: node.height * scale, open };
      boxes.set(node.id, box);
      const dx = Math.abs(box.x - stage.x), dy = Math.abs(box.y - stage.y);
      if (open && dx <= box.width / 2 && dy <= box.height / 2) focus = node;
      if (node.kind === 'system' && node.level === 1 && camera.z > home.z * 1.035 &&
          dx < Math.max(box.width / 2, stage.width / 3) && dy < Math.max(box.height / 2, stage.height / 3)) {
        const d = Math.hypot(dx, dy);
        if (d < nearest) {
          context = node;
          nearest = d;
        }
      }
    }
    const level = focus ? ({ system: 2, container: 3, component: 4 })[focus.kind] ?? 0 : context ? 1 : 0;
    return { boxes, level, focus: focus ?? context, point };
  }

  function visibleLinks(atlas, boxes) {
    function endpoint(id) {
      let node = atlas.nodes.get(id);
      while (node && !boxes.has(node.id)) node = atlas.nodes.get(node.parent);
      return node?.id;
    }
    const links = [];
    for (const edge of atlas.edges) {
      if (!boxes.has(edge.from) || !boxes.has(edge.to)) continue;
      const grouped = new Map();
      for (const rel of edge.relations) {
        const from = endpoint(rel.from);
        const to = endpoint(rel.to);
        if (!from || !to || (from === to &&
          (!(rel.sameEndpoint ?? rel.from === rel.to) || (rel.fromPath ?? rel.from) !== from))) continue;
        const exact = rel.fromPath === from && rel.toPath === to;
        const path = edge.pathTransform && exact ? rel.path : undefined;
        const separate = path || (exact && (rel.shortLabel != null || rel.kind === 'pipe'));
        const key = from + ':' + to + ':' + Boolean(rel.async) + ':' + (separate ? rel.id : '');
        if (!grouped.has(key)) grouped.set(key, { from, to, relations: [], points: edge.points,
          cross: from !== edge.from || to !== edge.to, path, pathTransform: path && edge.pathTransform });
        grouped.get(key).relations.push(rel);
      }
      links.push(...grouped.values());
    }
    return links;
  }

  function pathPoint(transform, point) {
    return { x: transform.x + point.x * transform.scale, y: transform.y + point.y * transform.scale };
  }

  function pathBounds({ path, pathTransform }) {
    const box = path.bounds;
    return { ...pathPoint(pathTransform, box), width: box.width * pathTransform.scale, height: box.height * pathTransform.scale };
  }

  const pathFields = {
    M: ['x', 'y'], L: ['x', 'y'], H: ['x'], V: ['y'], Q: ['x1', 'y1', 'x', 'y'],
    T: ['x', 'y'], C: ['x1', 'y1', 'x2', 'y2', 'x', 'y'], S: ['x2', 'y2', 'x', 'y'],
    A: ['rX', 'rY', 'xRot', 'lArcFlag', 'sweepFlag', 'x', 'y'], z: [],
  };

  function pathData(commands, { x, y, scale }) {
    return commands.map(command => command.type + pathFields[command.type].map(field => {
      if (/^x[12]?$/.test(field)) return x + command[field] * scale;
      if (/^y[12]?$/.test(field)) return y + command[field] * scale;
      if (field === 'rX' || field === 'rY') return command[field] * scale;
      return command[field];
    }).join(' ')).join('');
  }

  function ruler(z) {
    const exact = 112 / z;
    const decade = 10 ** Math.floor(Math.log10(exact));
    const units = [1, 2, 5, 10].map(n => n * decade).find(n => n * z >= 64);
    return { width: units * z, units: Number(units.toPrecision(4)) };
  }

  return {
    clamp, ease, rect, overlaps, prepare, focusCamera, fitCamera, fitTargets, fitRelations, fitOwner, captureCamera, restoreCamera,
    placeLabel, placePopover, zoomAt, tween, project, visibleLinks, pathPoint, pathBounds, pathData, ruler,
  };
})();

if (typeof module !== 'undefined') module.exports = Atlas;
