'use strict';

// All geometry lives in one world coordinate system. Only screen projections
// and the amount of detail change during a gesture.
const Atlas = (() => {
  const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
  const ease = t => t * t * (3 - 2 * t);
  const fit = (box, stage) => Math.min(stage.width / box.width, stage.height / box.height);

  function prepare(scene, stage) {
    const nodes = new Map();
    const home = { x: scene.bounds.x, y: scene.bounds.y, z: Math.min(1.22, fit(scene.bounds, stage) * 0.96) };
    let max = home.z * 6;
    for (const node of scene.nodes) {
      const parent = nodes.get(node.parent);
      // Even a lone system should initially show its summary, and a lone
      // child should have a distinct, reachable level of its own.
      const base = parent?.focusZ ?? home.z;
      const focusZ = node.children.length
        ? Math.max(base * 1.9, fit(node, stage) * 0.97)
        : Math.max(base, Math.min(fit(node, stage) * 0.6, 1.65 / node.scale));
      const threshold = Math.max(base * 1.35, Math.min(focusZ * 0.64, 548 / node.width));
      const contextZ = Math.min(base * 1.33, Math.sqrt(base * threshold));
      nodes.set(node.id, { ...node, focusZ, contextZ, threshold });
      max = Math.max(max, focusZ * 2);
    }
    return { ...scene, home, stage, min: home.z * 0.28, max, nodes };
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
    const { stage, nodes, home } = atlas;
    const point = p => ({
      x: stage.x + (p.x - camera.x) * camera.z,
      y: stage.y + (p.y - camera.y) * camera.z,
    });
    const boxes = new Map();
    let focus, context;
    let nearest = Infinity;
    for (const node of nodes.values()) {
      const parent = boxes.get(node.parent);
      if (node.level > 1 && !parent?.open) continue;
      // Hysteresis avoids flicker on a trackpad. A gesture can stop at any
      // zoom, so the crossfade is timed in CSS, never frozen halfway.
      const threshold = node.threshold * (previous?.boxes.get(node.id)?.open ? 0.91 : 1);
      const open = node.children.length > 0 && camera.z >= threshold;
      const scale = node.children.length ? camera.z : Math.min(camera.z, 1.65 / node.scale);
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
    const level = focus ? focus.level + 1 : context ? 1 : 0;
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
        if (!from || !to || (from === to && rel.from !== rel.to)) continue;
        const key = from + ':' + to + ':' + Boolean(rel.async);
        if (!grouped.has(key)) grouped.set(key, { from, to, relations: [], points: edge.points,
          cross: from !== edge.from || to !== edge.to });
        grouped.get(key).relations.push(rel);
      }
      links.push(...grouped.values());
    }
    return links;
  }

  function ruler(z) {
    const exact = 112 / z;
    const decade = 10 ** Math.floor(Math.log10(exact));
    const units = [1, 2, 5, 10].map(n => n * decade).find(n => n * z >= 64);
    return { width: units * z, units: Number(units.toPrecision(4)) };
  }

  return { clamp, ease, prepare, zoomAt, tween, project, visibleLinks, ruler };
})();

if (typeof module !== 'undefined') module.exports = Atlas;
