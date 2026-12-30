'use strict';

// Each perspective has stable world coordinates during a gesture.
// Cross-view transitions use model identities and screen positions.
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

  function boundsOf(items) {
    const boxes = items.map(rect);
    const left = Math.min(...boxes.map(box => box.left));
    const right = Math.max(...boxes.map(box => box.right));
    const top = Math.min(...boxes.map(box => box.top));
    const bottom = Math.max(...boxes.map(box => box.bottom));
    return { x: (left + right) / 2, y: (top + bottom) / 2, width: right - left, height: bottom - top };
  }

  function align(items, frame, inset = 1) {
    const bounds = boundsOf(items);
    const scale = fit(bounds, frame) * inset;
    return { x: frame.x - bounds.x * scale, y: frame.y - bounds.y * scale, scale };
  }

  function position(node, transform) {
    const { scale, x, y } = transform;
    return { ...node, x: x + node.x * scale, y: y + node.y * scale,
      width: node.width * scale, height: node.height * scale, scale: node.scale * scale };
  }

  function applyViewPosition(node, mode) {
    const placement = node.viewPos?.[mode];
    if (!placement) return;
    const { x, y, width, height } = placement;
    node.x += x * node.scale;
    node.y += y * node.scale;
    if (width != null) {
      node.width = width * node.scale;
      node.height = height * node.scale;
    }
  }

  function arrangeLayer(inherited, anchors, vertical, root) {
    const choices = inherited.filter(item => anchors.has(item.id));
    if (choices.length < 2) return inherited;
    const frame = boundsOf(inherited);
    const tallest = Math.max(...inherited.map(item => item.height));
    const widest = Math.max(...inherited.map(item => item.width));
    const target = {
      x: Math.max(0, frame.width - widest) + (root && vertical ? widest * 0.25 : 0),
      y: Math.max(0, frame.height - tallest) + (root && !vertical ? tallest * 0.72 : 0),
    };
    const requested = choices.map(item => ({ ...anchors.get(item.id), width: 0, height: 0 }));
    const range = boundsOf(requested);
    function place(item, amount) {
      const anchor = anchors.get(item.id);
      if (!anchor) return item;
      return { ...item,
        x: range.width > 1e-6 ? item.x + (frame.x + (anchor.x - range.x) / range.width * target.x - item.x) * amount : item.x,
        y: range.height > 1e-6 ? item.y + (frame.y + (anchor.y - range.y) / range.height * target.y - item.y) * amount : item.y };
    }
    for (const amount of [1, 0.75, 0.5, 0.25]) {
      const positioned = inherited.map(item => place(item, amount));
      const boxes = positioned.map(item => rect({ ...item, width: item.width * 1.05, height: item.height * 1.05 }));
      if (boxes.every((box, index) => boxes.slice(index + 1).every(other => !overlaps(box, other)))) return positioned;
    }
    return inherited;
  }

  function compose(base, details, type) {
    const mode = type === 'variables' ? 'dynamic' : type;
    const original = new Map(base.nodes.map(node => [node.id, node]));
    const childrenByOwner = new Map();
    const members = new Map();
    for (const detail of details.nodes) {
      const id = detail.owner ?? detail.sourceId;
      if (!childrenByOwner.has(id)) childrenByOwner.set(id, []);
      childrenByOwner.get(id).push(detail);
      if (detail.variableId) continue;
      for (let node = original.get(id); node; node = original.get(node.parent)) {
        if (!members.has(node.id)) members.set(node.id, []);
        members.get(node.id).push(detail);
      }
    }
    const rawHosts = new Map(details.groups.map(group => [group.id, group]));
    const anchors = type === 'variables' ? rawHosts : new Map([...members].map(([id, instances]) => [id, boundsOf(instances)]));
    const nodes = [], groups = [], owners = [];

    function visitSiblings(siblings, transform, parent) {
      if (!siblings.length) return [];
      const inherited = siblings.map(item => position(item, transform));
      const arranged = arrangeLayer(inherited, anchors, base.vertical, !parent);
      return siblings.map((source, index) => {
        const before = inherited[index], after = arranged[index];
        const placed = { ...transform, x: transform.x + after.x - before.x, y: transform.y + after.y - before.y };
        return visit(source, placed, parent, siblings.length === 1);
      });
    }

    function visit(source, transform, parent, onlyChild) {
      const inherited = position(source, transform);
      const node = { ...inherited };
      const items = childrenByOwner.get(node.id) ?? [];
      const branches = source.children.map(id => original.get(id));
      applyViewPosition(node, mode);
      if (!node.viewPos?.[mode] && type === 'variables' && items.length > 2 && parent && onlyChild) {
        const width = parent.width * 0.9 - 2 * Math.abs(node.x - parent.x);
        const height = parent.height * 0.82 - 2 * Math.abs(node.y - parent.y);
        node.width = Math.max(node.width, Math.min(width, node.width * 1.4));
        node.height = Math.max(node.height, Math.min(height, node.height * 1.28));
      }
      node.children = [...source.children, ...items.map(item => item.id)];
      node.mapChildren = source.children;
      node.inset = items.length > 0;
      const contained = members.get(node.id) ?? [];
      node.mapCount = contained.length;
      if (type === 'variables') {
        const stocks = contained.filter(item => item.kind === 'stock').length;
        const flows = contained.filter(item => item.kind === 'flow').length;
        node.mapCaption = [stocks && `${stocks} 存量`, flows && `${flows} 流量`].filter(Boolean).join(' · ') ||
          contained.slice(0, 2).map(item => item.name).join(' · ');
      } else {
        const hosts = [...new Set(contained.map(item => item.parent))];
        node.mapCaption = hosts.length > 2 ? `${hosts.length} 个部署节点` : hosts.map(id => rawHosts.get(id)?.name).filter(Boolean).join(' · ');
      }
      nodes.push(node);

      const split = branches.length > 0 && items.length > 0;
      // Keep structural children in their parent's coordinate system as its boundary changes.
      const scale = Math.min(node.width / inherited.width, node.height / inherited.height);
      const childTransform = {
        x: node.x + (transform.x - inherited.x) * scale,
        y: node.y + (transform.y - inherited.y) * scale,
        scale: transform.scale * scale,
      };
      const lower = { x: node.x, y: node.y + node.height * 0.211,
        width: node.width * 0.85, height: node.height * 0.45 };
      const branchTransform = split ? align(branches, lower) : childTransform;
      const children = visitSiblings(branches, branchTransform, node);
      if (!items.length) {
        enclose(node, children);
        return node;
      }

      const slot = { x: node.x, y: node.y + node.height * (split ? -0.17 : 0.06),
        width: node.width * 0.85, height: node.height * (split ? 0.32 : 0.73) };

      const layout = align(items, slot, type === 'deployment' ? 0.78 : 1);
      const layerNodes = items.map(item => {
        const detail = position(item, layout);
        applyViewPosition(detail, mode);
        return { ...detail, parent: node.id, level: node.level + 1, children: [],
          detailZoom: Math.max((item.variable ? 44 : 62) / detail.width, 23 / detail.height) };
      });
      node.insetZoom = Math.min(...layerNodes.map(item => item.detailZoom));
      nodes.push(...layerNodes);
      enclose(node, [...children, ...layerNodes]);
      if (type === 'deployment') {
        const hosts = new Map();
        for (const [index, item] of items.entries()) {
          for (let host = rawHosts.get(item.parent); host; host = rawHosts.get(host.parent)) {
            if (!hosts.has(host.id)) hosts.set(host.id, []);
            hosts.get(host.id).push(layerNodes[index]);
          }
        }
        for (const host of rawHosts.values()) {
          const hosted = hosts.get(host.id);
          if (!hosted) continue;
          const area = boundsOf(hosted);
          const frame = { ...area, id: `${node.id}:${host.id}`, name: host.name, tech: host.tech, kind: host.kind, owner: node.id,
            y: area.y - node.height * 0.026, width: area.width + node.width * 0.044, height: area.height + node.height * 0.094 };
          groups.push(frame);
          hosts.get(host.parent)?.push(frame);
        }
      }
      return node;
    }

    function enclose(node, children) {
      if (!children.length) return;
      const area = boundsOf(children);
      const width = area.width + 2 * Math.abs(area.x - node.x);
      const height = area.height + 2 * Math.abs(area.y - node.y);
      if (width > node.width) node.width = width * 1.06;
      if (height > node.height) node.height = height * 1.1;
    }

    const roots = visitSiblings(base.nodes.filter(node => !node.parent), { x: 0, y: 0, scale: 1 });
    const positioned = new Map(nodes.map(node => [node.id, node]));
    for (const group of details.groups.filter(group => group.ownership)) {
      const node = positioned.get(group.id);
      if (node) owners.push({ ...group, ...node });
    }
    return { ...base, nodes, edges: details.edges, groups, owners, layer: type,
      layerBounds: roots.length ? boundsOf(roots) : base.bounds };
  }

  // The ownership tree identifies the same object across perspectives.
  // Only the explicit architecture overlay uses it as a visibility tree.
  function perspective(base, view, layout = 'overview') {
    if (!view?.scene) return base;
    const orientation = base.vertical ? 'tall' : 'wide';
    if (layout === 'overlay') return compose(base, view.scene[orientation], view.type);
    const source = layout === 'overview' ? view.overview ?? view.scene : view.scene;
    const scene = source[orientation];
    if (view.type !== 'variables') return scene;
    const owners = scene.owners ?? scene.groups;
    const counts = new Map();
    for (const item of [...owners, ...scene.nodes]) counts.set(item.parent, (counts.get(item.parent) ?? 0) + 1);
    const byId = new Map(owners.map(group => [group.id, group]));
    const hidden = new Set();
    const groups = scene.owners ? scene.groups : owners.map(group => {
      const names = [group.name];
      for (let parent = byId.get(group.parent); parent && counts.get(parent.id) === 1; parent = byId.get(parent.parent)) {
        names.unshift(parent.name);
        hidden.add(parent.id);
      }
      return { ...group, name: names.join(' › ') };
    }).filter(group => !hidden.has(group.id));
    return { ...scene, owners, groups };
  }

  function prepare(scene, stage, scope, frameId, shared) {
    const nodes = new Map();
    const owners = new Map((scene.owners ?? scene.groups.filter(group => group.ownership)).map(group => [group.id, group]));
    const byId = new Map(scene.nodes.map(node => [node.id, node]));
    let bounds = scene.bounds;
    let home = shared?.home ?? { x: bounds.x, y: bounds.y, z: Math.min(1.22, fit(bounds, stage) * 0.96) };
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
      const counterpart = shared?.nodes.get(node.id);
      let threshold = counterpart?.threshold ?? Math.max(base * 1.35, Math.min(focusZ * 0.64, 548 / node.width));
      if (node.inset && !node.mapChildren.length) threshold = Math.max(home.z * 1.35, node.insetZoom);
      if (counterpart) focusZ = node.inset ? Math.max(counterpart.focusZ, threshold * 1.35) : counterpart.focusZ;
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
    return { ...scene, bounds, edges, home, stage, min: shared?.min ?? Math.min(overviewZoom, home.z) * 0.28,
      max: shared?.max ?? max, nodes, owners, visible, expanded };
  }

  function sharedMap(scene, stage, layers = []) {
    const atlas = prepare(scene, stage);
    const smallest = Math.min(...scene.nodes.map(node => node.width));
    const detail = Math.max(0, ...layers.flatMap(layer => layer.nodes.map(node => node.detailZoom ?? 0)));
    atlas.max = Math.max(atlas.max, 410 / smallest, detail * 1.5);
    atlas.min = Math.min(atlas.min, ...layers.map(layer => fit(layer.layerBounds, stage) * 0.28));
    return atlas;
  }

  function fitMap(atlas) {
    if (!atlas.layerBounds) return atlas.home;
    const area = atlas.layerBounds;
    return { x: area.x, y: area.y, z: Math.min(atlas.home.z, fit(area, atlas.stage) * 0.9) };
  }

  function focusCamera(node, context = false) {
    return { x: node.x, y: node.y, z: context ? node.contextZ : node.focusZ };
  }

  function fitCamera(node, stage, context = false) {
    if (context) return focusCamera(node, true);
    // Leave room around the boundary for incoming and outgoing links.
    return { x: node.x, y: node.y, z: Math.max(node.threshold, fit(node, stage) * 0.71) };
  }

  function fitTargets(atlas, ids, open = false) {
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
        if (open) {
          const details = target.children.map(id => atlas.nodes.get(id).detailZoom ?? 0);
          minimum = Math.max(minimum, target.threshold * 1.02, ...details);
        }
        if (target.detailZoom) minimum = Math.max(minimum, target.detailZoom);
        for (let parent = atlas.nodes.get(target.parent); parent; parent = atlas.nodes.get(parent.parent)) {
          minimum = Math.max(minimum, parent.threshold * 1.02);
        }
      }
    }
    const single = targets.length === 1;
    const node = targets[0];
    const preferred = single ? (node.children.length && !open ? node.contextZ : node.focusZ) : Math.max(atlas.home.z, 1.35);
    return {
      x: (left + right) / 2, y: (top + bottom) / 2,
      z: clamp(fit(bounds, atlas.stage) * (single && !open ? 0.55 : 0.82), minimum, Math.min(atlas.max, Math.max(minimum, preferred))),
    };
  }

  function fitOwner(atlas, id) {
    const group = atlas.owners.get(id);
    if (atlas.layer) return fitTargets(atlas, [id], true);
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
      if (!expanded && node.detailZoom && camera.z < node.detailZoom * (previous?.boxes.has(node.id) ? 0.91 : 1)) continue;
      // Hysteresis avoids flicker on a trackpad. A gesture can stop at any
      // zoom, so the crossfade is timed in CSS, never frozen halfway.
      const threshold = node.threshold * (previous?.boxes.get(node.id)?.open ? 0.91 : 1);
      const open = expanded ? expanded.has(node.id) : node.children.length > 0 && camera.z >= threshold;
      const structuralBranch = (node.mapChildren ?? node.children).length > 0;
      const scale = atlas.manual || open || structuralBranch ? camera.z : Math.min(camera.z, 1.65 / node.scale);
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
    const endpoints = new Map();
    function endpoint(id) {
      if (endpoints.has(id)) return endpoints.get(id);
      let node = atlas.nodes.get(id);
      while (node && !boxes.has(node.id)) node = atlas.nodes.get(node.parent);
      endpoints.set(id, node?.id);
      return node?.id;
    }
    if (atlas.layer) return layerLinks(atlas, endpoint);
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

  function layerLinks(atlas, endpoint) {
    const parts = new Map(), links = new Map();
    const relations = atlas.edges.flatMap(edge => edge.relations);
    function add(source, target, members, summary) {
      const from = endpoint(source), to = endpoint(target);
      if (!from || !to || (from === to && (source !== target || from !== source))) return;
      const relation = members[0];
      const distinct = relation.kind === 'pipe' || (!summary && relation.shortLabel != null) ? relation.id : relation.kind;
      const key = JSON.stringify([from, to, distinct, Boolean(relation.async), Boolean(summary)]);
      if (!links.has(key)) links.set(key, { from, to, relations: [], points: [], cross: true, summary });
      links.get(key).relations.push(...members);
    }
    for (const relation of relations) {
      if (relation.kind === 'pipe') {
        if (!parts.has(relation.activityId)) parts.set(relation.activityId, []);
        parts.get(relation.activityId).push(relation);
      } else {
        const folded = endpoint(relation.from) !== relation.from || endpoint(relation.to) !== relation.to;
        const label = relation.kind === 'formula' ? atlas.nodes.get(relation.from).name : relation.shortLabel ?? relation.label;
        add(relation.from, relation.to, [relation], folded ? { label } : undefined);
      }
    }
    for (const pipes of parts.values()) {
      const feed = pipes.find(relation => relation.side === 'feed');
      const exit = pipes.find(relation => relation.side === 'exit');
      const folded = pipes.some(relation => endpoint(relation.from) !== relation.from || endpoint(relation.to) !== relation.to);
      if (feed && exit && folded && endpoint(feed.from) !== endpoint(exit.to)) {
        add(feed.from, exit.to, [feed, exit], { label: feed.label, transfer: true });
      } else {
        for (const pipe of pipes) add(pipe.from, pipe.to, [pipe]);
      }
    }
    return [...links.values()];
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
    clamp, ease, rect, overlaps, compose, perspective, sharedMap, prepare, focusCamera, fitCamera, fitTargets, fitRelations, fitOwner, fitMap, captureCamera, restoreCamera,
    placeLabel, placePopover, zoomAt, tween, project, visibleLinks, pathPoint, pathBounds, pathData, ruler,
  };
})();

if (typeof module !== 'undefined') module.exports = Atlas;
