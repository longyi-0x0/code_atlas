'use strict';

const dagre = require('@dagrejs/dagre');
const { C4Error, parse } = require('./model');
const { composeScene } = require('./scene');

const viewNames = {
  landscape: '系统全景图',
  context: '系统上下文图',
  container: '容器图',
  component: '组件图',
  code: '代码图',
  dynamic: '动态图',
  deployment: '部署图',
};
const kindNames = {
  person: '人员',
  system: '软件系统',
  container: '容器',
  component: '组件',
  class: '类',
  interface: '接口',
  node: '部署节点',
};

function staticView(model, view) {
  const { elements, relations } = model;
  let core;
  let neighbor;
  switch (view.type) {
    case 'landscape':
      core = elements.filter(({ kind }) => kind === 'person' || kind === 'system');
      break;
    case 'context':
      core = elements.filter(({ id }) => id === view.focus);
      neighbor = ({ kind }) => kind === 'person' || kind === 'system';
      break;
    case 'container':
      core = elements.filter(({ parent }) => parent === view.focus);
      neighbor = ({ kind, id }) => kind === 'person' || (kind === 'system' && id !== view.focus);
      break;
    case 'component': {
      const system = model.declarations.get(view.focus).parent;
      core = elements.filter(({ parent }) => parent === view.focus);
      neighbor = ({ kind, id }) => kind === 'person' ||
        (kind === 'container' && id !== view.focus) || (kind === 'system' && id !== system);
      break;
    }
    case 'code':
      core = elements.filter(({ parent }) => parent === view.focus);
      break;
  }
  const coreIds = new Set(core.map(({ id }) => id));
  const connected = new Set();
  for (const { from, to } of relations) {
    if (coreIds.has(from)) connected.add(to);
    if (coreIds.has(to)) connected.add(from);
  }
  const neighbors = neighbor ? elements.filter((item) => connected.has(item.id) && neighbor(item)) : [];
  const focus = model.declarations.get(view.focus);
  const group = ['container', 'component', 'code'].includes(view.type) && core.length > 0
    ? { id: '@scope', kind: focus.kind, name: focus.name, tech: focus.tech ?? (view.type === 'code' ? model.declarations.get(focus.parent).tech : undefined) }
    : null;
  const nodes = [...core.map((item) => ({ ...item, parent: group?.id })), ...neighbors];
  const visible = new Set(nodes.map(({ id }) => id));
  return {
    nodes,
    groups: group ? [group] : [],
    edges: relations.filter(({ from, to }) => visible.has(from) && visible.has(to)),
  };
}

function dynamicView(model, view) {
  const focus = model.declarations.get(view.focus);
  const system = focus.kind === 'container' ? focus.parent : focus.id;
  function inScope(id) {
    const item = model.declarations.get(id);
    if (item.kind === 'person') return true;
    if (item.kind === 'system') return item.id !== system;
    if (focus.kind === 'workspace') return false;
    if (focus.kind === 'system') return item.kind === 'container' && item.parent === focus.id;
    if (item.kind === 'container') return item.id !== focus.id;
    return item.kind === 'component' && item.parent === focus.id;
  }

  const visible = new Set();
  const edges = view.steps.map((step, index) => {
    const relation = model.declarations.get(step.target);
    if (!inScope(relation.from) || !inScope(relation.to)) {
      throw new C4Error(`步骤 ${index + 1} 的关系 ${relation.id} 超出 ${focus.id} 的取景范围。`, step.offset);
    }
    visible.add(relation.from);
    visible.add(relation.to);
    return { ...relation, id: `step-${index + 1}`, step: index + 1, label: step.label ?? relation.label };
  });
  return { nodes: [...visible].map((id) => model.declarations.get(id)), groups: [], edges };
}

function deploymentView(model, view) {
  const focus = model.declarations.get(view.focus);
  const environment = model.declarations.get(view.environment);
  const nodes = [];
  const groups = [];
  const instancesByTarget = new Map();

  function visit(node, parent) {
    const group = { id: node.id, name: node.name, kind: node.kind, tech: node.tech, parent };
    let visible = false;
    for (const instance of node.instances) {
      const target = model.declarations.get(instance.target);
      if (focus.kind !== 'workspace' && target.id !== focus.id && target.parent !== focus.id) continue;
      nodes.push({ ...target, id: instance.id, instance: instance.id, parent: node.id });
      const candidates = instancesByTarget.get(target.id) ?? [];
      candidates.push(instance.id);
      instancesByTarget.set(target.id, candidates);
      visible = true;
    }
    for (const child of node.children) {
      if (visit(child, node.id)) visible = true;
    }
    if (visible) groups.push(group);
    return visible;
  }

  for (const node of environment.nodes) visit(node);
  const edges = [];
  for (const relation of model.relations) {
    const sources = instancesByTarget.get(relation.from);
    const targets = instancesByTarget.get(relation.to);
    if (!sources || !targets) continue;
    if (sources.length !== 1 || targets.length !== 1) {
      throw new C4Error(
        `环境 ${environment.id} 中关系 ${relation.id} 的实例端点不唯一（${sources.join('、')} → ${targets.join('、')}）。`,
        view.offset,
      );
    }
    edges.push({ ...relation, from: sources[0], to: targets[0] });
  }
  return { nodes, groups, edges };
}

function wrap(text, maxWidth) {
  const result = [];
  for (const paragraph of text.split('\n')) {
    let line = '';
    let width = 0;
    for (const character of paragraph) {
      const size = /^[\x00-\x7f]$/.test(character) ? 1 : 2;
      if (width + size > maxWidth) {
        result.push(line.trimEnd());
        line = '';
        width = 0;
      }
      if (line || character !== ' ') {
        line += character;
        width += size;
      }
    }
    result.push(line);
  }
  return result;
}

function layout({ nodes, groups, edges }) {
  if (!nodes.length) return { nodes: [], groups: [], edges: [], width: 1, height: 1 };

  // Dagre uses object keys internally. A prefix keeps model IDs like __proto__ safe.
  const graphId = (id) => `c4:${id}`;
  const graph = new dagre.graphlib.Graph({ compound: true, multigraph: true })
    .setGraph({ rankdir: 'LR', nodesep: 52, ranksep: 88, edgesep: 28, marginx: 44, marginy: 44 })
    .setDefaultEdgeLabel(() => ({}));

  const groupIds = new Set(groups.map(({ id }) => id));
  const names = new Map(nodes.map(({ id, name }) => [id, name]));
  for (const group of groups) graph.setNode(graphId(group.id), { label: group.name });
  for (const node of nodes) {
    const methodCard = node.kind === 'class' || node.kind === 'interface';
    const width = methodCard ? 256 : 190;
    node.titleLines = wrap(node.name, methodCard ? 26 : 22);
    node.details = [
      ...wrap([node.instance, node.tech].filter(Boolean).join(' · '), 27).filter(Boolean),
      ...wrap(node.description ?? '', 27).filter(Boolean),
      ...node.methods.flatMap((method) => wrap(method, 29)),
    ];
    const height = methodCard ? 108 + Math.max(0, node.details.length - 1) * 17
      : (node.instance ? 44 : 88) + 21 * node.titleLines.length + 17 * node.details.length;
    graph.setNode(graphId(node.id), { width, height });
  }
  for (const item of [...groups, ...nodes]) {
    if (groupIds.has(item.parent)) graph.setParent(graphId(item.id), graphId(item.parent));
  }
  for (const edge of edges) {
    const action = edge.step ? `${edge.step}. ${edge.label}` : edge.label;
    edge.lines = [
      ...wrap(action, 25),
      ...(edge.protocol ? wrap(edge.protocol, 25) : []),
    ];
    const labelWidth = Math.max(...edge.lines.map((line) =>
      [...line].reduce((width, char) => width + (/^[\x00-\x7f]$/.test(char) ? 8 : 13), 0)));
    graph.setEdge(graphId(edge.from), graphId(edge.to), {
      width: labelWidth + 18,
      height: 16 * edge.lines.length + 8,
      labelpos: 'c',
    }, graphId(edge.id));
  }
  dagre.layout(graph);
  const dimensions = graph.graph();
  return {
    width: dimensions.width,
    height: dimensions.height,
    nodes: nodes.map((item) => ({ ...item, ...graph.node(graphId(item.id)) })),
    groups: groups.map((item) => ({ ...item, ...graph.node(graphId(item.id)) })),
    edges: edges.map((edge) => ({
      ...edge,
      ...graph.edge(graphId(edge.from), graphId(edge.to), graphId(edge.id)),
      fromName: names.get(edge.from),
      toName: names.get(edge.to),
    })),
  };
}

function buildDiagrams(source) {
  const model = parse(source);
  const views = model.views.length ? model.views : [
    { id: '@landscape', type: 'landscape', focus: model.workspace.id },
  ];
  const diagrams = views.map((view) => {
    let diagram;
    if (view.type === 'dynamic') diagram = dynamicView(model, view);
    else if (view.type === 'deployment') diagram = deploymentView(model, view);
    else diagram = staticView(model, view);
    const focus = model.declarations.get(view.environment ?? view.focus);
    const scene = composeScene(diagram, model, view) ?? layout(diagram);
    const nodeNames = new Map(scene.nodes.map(({ id, name }) => [id, name]));
    const trail = [];
    for (let item = focus; item && item.kind !== 'workspace'; item = model.declarations.get(item.parent)) {
      trail.unshift(item.name);
    }
    const nextType = { landscape: 'context', context: 'container', container: 'component', component: 'code',
      dynamic: 'component' }[view.type];
    return {
      id: view.id,
      type: view.type,
      focus: view.focus,
      parent: model.declarations.get(view.focus).parent,
      trail: ['dynamic', 'deployment'].includes(view.type) ? [viewNames[view.type], view.name ?? focus.name]
        : trail.length ? trail : [focus.name],
      title: view.name ?? focus.name,
      viewName: viewNames[view.type],
      label: `${viewNames[view.type]} · ${view.name ?? focus.name}`,
      ...scene,
      nodes: scene.nodes.map((node) => ({
        ...node,
        target: views.find((candidate) => candidate.type === nextType && candidate.focus === node.id)?.id ??
          (view.type === 'deployment' && node.instance
            ? views.find((candidate) => candidate.type === 'container' && candidate.focus === view.focus)?.id : undefined),
      })),
      edges: scene.edges.map((edge) => ({
        ...edge,
        fromName: edge.fromName ?? nodeNames.get(edge.from) ?? model.declarations.get(edge.from)?.name,
        toName: edge.toName ?? nodeNames.get(edge.to) ?? model.declarations.get(edge.to)?.name,
        caller: views.find((candidate) => candidate.type === 'component' && candidate.focus === edge.from)?.id,
      })),
    };
  });
  const initialView = diagrams.find(({ type }) => type === 'container') ?? diagrams[0];
  return { workspace: model.workspace.name, diagrams, initialView: initialView.id, kindNames };
}

module.exports = { buildDiagrams };
