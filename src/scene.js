'use strict';

const frame = { width: 1440, height: 900, framed: true };
const box = (x, y, width, height) => ({ x, y, width, height });

function isDatabase(node) {
  return /postgres|mysql|sql|mongo|redis|database|数据库/i.test([node.name, node.tech].join(' '));
}

function star(nodes, edges, preferred) {
  const unique = new Map(edges.map((edge) => [JSON.stringify([edge.from, edge.to]), edge]));
  const links = [...unique.values()];
  const hub = nodes.find((node) => node.id === preferred) ??
    nodes.find((node) => links.every((edge) => edge.from === node.id || edge.to === node.id));
  if (!hub || nodes.length < 4 || nodes.length > 6 || links.length !== nodes.length - 1) return;
  if (links.some((edge) => edge.from === edge.to || (edge.from !== hub.id && edge.to !== hub.id))) return;
  const incoming = links.filter((edge) => edge.to === hub.id);
  const outgoing = links.filter((edge) => edge.from === hub.id);
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const neighbors = new Set([...incoming.map((edge) => edge.from), ...outgoing.map((edge) => edge.to)]);
  if (neighbors.size !== nodes.length - 1 || incoming.length !== 1 || outgoing.length < 2) return;
  const bottom = outgoing.find((edge) => isDatabase(byId.get(edge.to)));
  const top = outgoing.find((edge) => edge !== bottom && !edge.async);
  if (!top) return;
  const right = outgoing.filter((edge) => edge !== top && edge !== bottom)
    .sort((a, b) => Number(a.async) - Number(b.async));
  if (right.length > 2) return;
  return {
    hub,
    slots: new Map([
      [incoming[0].from, 'left'], [hub.id, 'center'], [top.to, 'top'],
      ...(bottom ? [[bottom.to, 'bottom']] : []),
      ...right.map((edge, index) => [edge.to, index ? 'lowerRight' : 'upperRight']),
    ]),
  };
}

const flowPositions = {
  left: [350, 412], center: [705, 412], top: [705, 216],
  upperRight: [1060, 290], lowerRight: [1060, 551], bottom: [705, 608],
};

function sceneNode(node, x, y, extra = {}) {
  return { ...node, ...box(x, y, 108, 58), ...extra };
}

function line(edge, points, x, y, extra = {}) {
  return { ...edge, points: points.map(([x, y]) => ({ x, y })), x, y, ...extra };
}

function flowScene(diagram, type, model, view) {
  const core = type === 'dynamic' ? diagram.nodes : diagram.nodes.filter((node) => node.parent === '@scope');
  const coreIds = new Set(core.map((node) => node.id));
  const edges = diagram.edges.filter(({ from, to }) => coreIds.has(from) && coreIds.has(to));
  const pattern = star(core, edges);
  if (!pattern || edges.length !== core.length - 1) return;
  const surround = type === 'container' && systemPeers(model, view.focus, true);
  if (type === 'container' && (!surround || diagram.nodes.some((node) =>
    !coreIds.has(node.id) && !surround.nodes.some((peer) => peer.id === node.id)))) return;
  const visibleEdges = new Set([...edges, ...(surround?.edges ?? [])].map(({ id }) => id));
  if (diagram.edges.some(({ id }) => !visibleEdges.has(id))) return;
  const scale = type === 'container' ? 0.9 : 1;
  const point = (x, y) => [726 + (x - 710) * scale, 422 + (y - 412) * scale];
  const place = type === 'container' ? point : (x, y) => [x, y];
  const paths = {
    left: [[404, 412, 650, 412], [550, 395]],
    top: [[681, 394, 638, 336, 590, 331, 592, 263, 592, 232, 612, 216, 651, 216], [557, 294]],
    upperRight: [[759, 412, 864, 412, 873, 290, 1006, 290], [855, 323]],
    lowerRight: [[759, 421, 860, 421, 896, 551, 1006, 551], [854, 521]],
    bottom: [[682, 440, 615, 467, 592, 501, 592, 550, 592, 589, 610, 608, 651, 608], [553, 565]],
  };
  const labels = {
    left: [550, 406], top: [557, 316], upperRight: [842, 342], lowerRight: [842, 519], bottom: [557, 558],
  };
  const laidEdges = edges.map((edge) => {
    const slot = pattern.slots.get(edge.from === pattern.hub.id ? edge.to : edge.from);
    const [coords, label] = paths[slot];
    const [x, y] = type === 'container' ? labels[slot] : label;
    const points = [];
    for (let i = 0; i < coords.length; i += 2) points.push(place(coords[i], coords[i + 1]));
    return line(edge, points, x, y, { curve: points.length > 2 });
  });
  return {
    ...frame,
    groups: type === 'container' ? [{ ...diagram.groups[0], ...box(720, 462, 890, 660), style: 'platform' }] : [],
    nodes: [
      ...core.map((node) => sceneNode(node, ...place(...flowPositions[pattern.slots.get(node.id)]), {
        faceScale: scale, selected: node.id === pattern.hub.id,
      })),
      ...(surround?.nodes ?? []),
    ],
    edges: [...laidEdges, ...(surround?.edges ?? [])],
    legendAt: [type === 'container' ? 735 : 720, type === 'container' ? 724 : 748],
  };
}

function systemPeers(model, focus, perimeter, landscape = false) {
  const relations = model.relations.filter(({ from, to }) => from !== to && (from === focus || to === focus));
  if (relations.some(({ from, to }) => !['system', 'person'].includes(
    model.declarations.get(from === focus ? to : from).kind))) return;
  const incoming = [...new Set(relations.filter(({ to }) => to === focus).map(({ from }) => from))];
  const outgoing = [...new Set(relations.filter(({ from }) => from === focus).map(({ to }) => to))];
  if (incoming.length > 2 || outgoing.length > 2 || outgoing.some((id) => incoming.includes(id))) return;
  const node = (id, x, y) => {
    const item = model.declarations.get(id);
    const relation = relations.find(({ from, to }) => from === id || to === id);
    return sceneNode(item, x, y, {
      face: item.kind === 'person' ? 'person' : landscape ? 'card' : 'endpoint',
      faceScale: perimeter ? 0.8 : 1,
      caption: perimeter ? relation?.label : undefined,
    });
  };
  const row = (index, count) => count === 1 ? 450 : perimeter ? 287 + index * 332
    : landscape ? 298 + index * 299 : 278 + index * 301;
  const peers = [
    ...incoming.map((id, index) => node(id, perimeter ? 224 : landscape ? 554 : 364, row(index, incoming.length))),
    ...outgoing.map((id, index) => node(id, perimeter ? 1286 : landscape ? 1104 : 1076, row(index, outgoing.length))),
  ];
  const byId = new Map(peers.map((peer) => [peer.id, peer]));
  const spokes = relations.map((edge, index) => {
    const input = edge.to === focus;
    const peer = byId.get(input ? edge.from : edge.to);
    const y = peer.y + (relations.filter(({ from, to }) => from === edge.from && to === edge.to).length > 1
      ? index * 8 - 4 : 0);
    const left = peer.x + (landscape ? 84 : perimeter ? 30 : 37);
    const right = peer.x - (landscape ? 84 : perimeter ? 30 : 37);
    if (perimeter) return line(edge, input ? [[left, y], [275, y]] : [[1165, y], [right, y]], 0, 0, { quiet: true });
    const middle = y < 450 ? 397 : 461;
    if (landscape) {
      const targetY = y < 450 ? 376 : 458;
      return line(edge, input
        ? [[left, y], [left + 67, y], [721, targetY - 30], [736, targetY]]
        : [[868, 429], [986, 429], [986, y], [right, y]],
      input ? 705 : 939, input ? y - 14 : (429 + y) / 2 - 12, { curve: input });
    }
    return line(edge, input
      ? [[left, y], [590, y], [502, middle], [620, middle]]
      : [[820, middle], [938, middle], [850, y], [right, y]],
    input ? 466 : 974, y - 16, { curve: true });
  });
  if (!perimeter && !landscape) return { nodes: peers, edges: spokes };
  const actorEdges = model.relations.filter(({ from, to }) => incoming.includes(to) &&
    model.declarations.get(from).kind === 'person' && !byId.has(from));
  const actors = [...new Set(actorEdges.map(({ from }) => from))];
  if (actors.length > 1) return;
  const people = actors.map((id) => sceneNode(model.declarations.get(id), perimeter ? 110 : 324, perimeter ? 450 : 446, {
    face: 'person', faceScale: perimeter ? 1 : 1.25,
  }));
  const approaches = actorEdges.map((edge) => {
    const peer = byId.get(edge.to);
    return line(edge, perimeter
      ? [[144, 450], [176, 450], [176, peer.y], [194, peer.y]]
      : [[324, peer.y < 446 ? 403 : 489], [324, peer.y], [470, peer.y]],
    392, peer.y - 16, { quiet: perimeter });
  });
  return { nodes: [...peers, ...people], edges: [...spokes, ...approaches] };
}

function systemScene(diagram, type, model, view) {
  const landscape = type === 'landscape';
  const candidate = landscape
    ? diagram.nodes.find((node) => node.kind === 'system' && !node.external &&
      model.elements.some((child) => child.parent === node.id))
    : model.declarations.get(view.focus);
  if (!candidate || diagram.edges.some(({ from, to }) => from === to)) return;
  const peers = systemPeers(model, candidate.id, false, landscape);
  if (!peers || peers.nodes.length + 1 !== diagram.nodes.length || peers.edges.length !== diagram.edges.length) return;
  return {
    ...frame,
    groups: landscape ? [{ ...box(699.5, 450, 523, 528), name: model.workspace.name, subtitle: '自有软件系统', style: 'scope' }] : [],
    nodes: [
      ...peers.nodes,
      sceneNode(candidate, landscape ? 790 : 720, landscape ? 397 : 386, {
        face: 'stack', faceScale: landscape ? 0.75 : 1, selected: true, compact: landscape,
      }),
    ],
    edges: peers.edges,
    legendAt: landscape ? undefined : [720, 743],
  };
}

function componentScene(diagram, model, view) {
  const owner = model.declarations.get(view.focus);
  const siblings = model.elements.filter(({ parent }) => parent === owner.parent);
  const siblingIds = new Set(siblings.map(({ id }) => id));
  const outerEdges = model.relations.filter(({ from, to }) => siblingIds.has(from) && siblingIds.has(to));
  const outer = star(siblings, outerEdges, owner.id);
  const core = diagram.nodes.filter(({ parent }) => parent === '@scope');
  const focus = core.find((node) => model.elements.some((child) => child.parent === node.id));
  if (!outer || !focus || core.length !== 3 || diagram.nodes.length !== core.length ||
      outerEdges.length !== siblings.length - 1) return;
  const inbound = diagram.edges.find(({ to }) => to === focus.id);
  const outbound = diagram.edges.find(({ from }) => from === focus.id);
  if (diagram.edges.length !== 2 || !inbound || !outbound || inbound.from === outbound.to ||
      [inbound.from, outbound.to].includes(focus.id)) return;
  const slots = {
    left: [148, 445], top: [720, 140], upperRight: [1294, 346],
    lowerRight: [1294, 566], bottom: [720, 746],
  };
  const paths = {
    left: [[202, 445], [260, 445]], top: [[797, 238], [797, 140], [775, 140]],
    upperRight: [[1180, 346], [1240, 346]], lowerRight: [[1180, 566], [1240, 566]],
    bottom: [[720, 656], [720, 711]],
  };
  return {
    ...frame,
    groups: [
      { ...box(720, 465, 1324, 762), name: model.declarations.get(owner.parent).name, style: 'platform' },
      { ...diagram.groups[0], ...box(720, 447, 920, 418), style: 'scope' },
    ],
    nodes: [
      ...siblings.filter(({ id }) => id !== owner.id).map((node) =>
        sceneNode(node, ...slots[outer.slots.get(node.id)], { compact: true })),
      ...core.map((node) => sceneNode(node, node.id === focus.id ? 720 : node.id === inbound.from ? 375 : 1065,
        418, { selected: node.id === focus.id, faceScale: node.id === focus.id ? 2 : 1 })),
    ],
    edges: [
      ...outerEdges.map((edge) => line(edge, paths[outer.slots.get(edge.from === owner.id ? edge.to : edge.from)],
        0, 0, { quiet: true })),
      line(inbound, [[435, 418], [606, 418]], 518, 397),
      line(outbound, [[835, 418], [1006, 418]], 920, 397),
    ],
  };
}

function codeScene(diagram, model, view) {
  const focus = model.declarations.get(view.focus);
  const owner = model.declarations.get(focus.parent);
  const related = model.relations.filter(({ from, to }) => from === focus.id || to === focus.id);
  const left = related.find(({ from, to }) => to === focus.id && model.declarations.get(from).parent === owner.id);
  const right = related.find(({ from, to }) => from === focus.id && model.declarations.get(to).parent === owner.id);
  if (left && right && left.from === right.to) return;
  const { nodes, edges } = diagram;
  const entry = nodes.find(({ kind }) => kind === 'class');
  const targets = nodes.filter(({ kind }) => kind === 'interface');
  if (!entry || targets.length !== 3 || nodes.length !== 4 || edges.length !== 3 ||
      edges.some(({ from, to }) => from !== entry.id || !targets.some(({ id }) => id === to)) ||
      new Set(edges.map(({ to }) => to)).size !== 3 || nodes.some(({ methods }) => methods.length > 1)) return;
  const laidTargets = targets.map((node, index) => sceneNode(node, 954, 318 + index * 133, {
    width: 240, height: 108, face: 'uml',
  }));
  return {
    ...frame,
    groups: [
      { ...box(720, 461.5, 1292, 699), name: owner.name, style: 'platform' },
      { ...diagram.groups[0], ...box(720, 455, 826, 560), style: 'code-scope' },
    ],
    nodes: [
      sceneNode(entry, 517, 434, { width: 240, height: 108, face: 'uml', selected: true }),
      ...laidTargets,
      ...(left ? [sceneNode(model.declarations.get(left.from), 187, 450, { compact: true })] : []),
      ...(right ? [sceneNode(model.declarations.get(right.to), 1253, 450, { compact: true })] : []),
    ],
    edges: [
      ...edges.map((edge) => {
        const target = laidTargets.find(({ id }) => id === edge.to);
        return line(edge, [[637, 444], [727, 444], [727, target.y], [834, target.y]], 780, target.y - 16);
      }),
      ...(left ? [line(left, [[241, 450], [307, 450]], 0, 0, { quiet: true })] : []),
      ...(right ? [line(right, [[1133, 450], [1199, 450]], 0, 0, { quiet: true })] : []),
    ],
  };
}

function deploymentScene(diagram, model, view) {
  const { nodes, groups, edges } = diagram;
  const pattern = star(nodes, edges);
  const root = groups.find(({ parent }) => !parent);
  if (!root || !pattern || groups.length !== nodes.length + 1 ||
      edges.length !== nodes.length - 1 ||
      groups.some((group) => group !== root && group.parent !== root.id) ||
      new Set(nodes.map(({ parent }) => parent)).size !== nodes.length) return;
  const positions = {
    left: [399, 450], center: [720, 450], top: [720, 281],
    upperRight: [1041, 308], lowerRight: [1041, 592], bottom: [720, 619],
  };
  const paths = {
    left: [[[512, 450], [607, 450]], [559, 434]],
    top: [[[720, 384], [720, 347]], [764, 371]],
    upperRight: [[[833, 450], [885, 450], [885, 308], [928, 308]], [920, 395]],
    lowerRight: [[[833, 450], [885, 450], [885, 592], [928, 592]], [926, 523]],
    bottom: [[[720, 516], [720, 553]], [758, 540]],
  };
  return {
    ...frame,
    groups: [
      { ...root, ...box(720, 450, 936, 552), name: model.declarations.get(view.environment).name,
        subtitle: root.name, style: 'environment' },
      ...nodes.map((node) => ({
        ...groups.find(({ id }) => id === node.parent), ...box(...positions[pattern.slots.get(node.id)], 226, 132),
        style: 'host', selected: node.id === pattern.hub.id,
      })),
    ],
    nodes: nodes.map((node) => {
      const [x, y] = positions[pattern.slots.get(node.id)];
      return sceneNode(node, x, y + 16, { width: 196, height: 70, face: 'instance', selected: node.id === pattern.hub.id });
    }),
    edges: edges.map((edge) => {
      const [points, label] = paths[pattern.slots.get(edge.from === pattern.hub.id ? edge.to : edge.from)];
      return line(edge, points, ...label, { short: true });
    }),
  };
}

function composeScene(diagram, model, view) {
  switch (view.type) {
    case 'container':
    case 'dynamic':
      return flowScene(diagram, view.type, model, view);
    case 'context':
    case 'landscape':
      return systemScene(diagram, view.type, model, view);
    case 'component':
      return componentScene(diagram, model, view);
    case 'code':
      return codeScene(diagram, model, view);
    case 'deployment':
      return deploymentScene(diagram, model, view);
  }
}

module.exports = { composeScene, isDatabase };
