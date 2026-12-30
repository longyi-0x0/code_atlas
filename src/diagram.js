'use strict';

const { C4Error, parse, position } = require('./model');
const { createScene } = require('./scene');
const { compactFlow } = require('./flow-layout');

const viewNames = {
  landscape: '系统全景图',
  context: '系统上下文图',
  container: '容器图',
  component: '组件图',
  code: '代码图',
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
  cloud: '云朵',
  stock: '存量',
  state: '状态',
  constant: '常量',
  aux: '辅助量',
  flow: '流量',
};
const detailKinds = {
  container: ['container'],
  component: ['component'],
  code: ['class', 'interface'],
};

function staticScope(model, view) {
  const { type, focus } = view;
  const detail = detailKinds[type];
  const landscape = type === 'landscape';
  const subjects = new Set();
  const visible = new Set();
  const open = new Set();
  const relations = [];
  const find = id => model.declarations.get(id);

  function show(id) {
    visible.add(id);
    for (let parent = find(id).parent; parent; parent = find(parent).parent) {
      open.add(parent);
      visible.add(parent);
    }
  }

  if (detail) {
    for (const item of model.elements) {
      if (item.parent === focus && detail.includes(item.kind)) subjects.add(item.id);
    }
    if (!subjects.size) show(focus);
  } else if (!landscape) {
    subjects.add(focus);
  }

  function project(id) {
    for (let item = find(id); item; item = find(item.parent)) {
      if (subjects.has(item.id)) return item.id;
      if (type !== 'code' && ['person', 'system'].includes(item.kind)) return item.id;
      if (type === 'component' && item.kind === 'container' && item.id !== focus) return item.id;
    }
  }

  if (landscape) {
    for (const item of model.elements) {
      if (['person', 'system'].includes(item.kind)) show(item.id);
    }
  } else {
    for (const id of subjects) show(id);
  }

  for (const relation of model.relations) {
    const from = project(relation.from);
    const to = project(relation.to);
    if (!from || !to || (from === to && !relation.sameEndpoint)) continue;
    if (!landscape && !subjects.has(from) && !subjects.has(to)) continue;
    show(from);
    show(to);
    relations.push(relation.id);
  }

  return { visible: [...visible], open: [...open], relations };
}

function variableView(model) {
  const { variables, connections, transfers } = model.variableGraph;
  const ownership = new Map();
  function includeOwner(id) {
    if (ownership.has(id)) return;
    const { name, kind, parent, external, icon } = model.declarations.get(id);
    if (parent) includeOwner(parent);
    ownership.set(id, { id, name, kind, parent, external, icon, ownership: true });
  }
  for (const variable of variables) includeOwner(variable.owner);
  const nodes = variables.map(({ expression, initial, ...node }) => ({
    ...node, parent: node.owner, methods: [], variable: true, tech: ownership.get(node.owner).name,
  }));
  const byId = new Map(nodes.map(node => [node.id, node]));
  const byConnection = new Map(connections.map(edge => [edge.id, edge]));
  const uses = new Map();
  for (const transfer of transfers) uses.set(transfer.rate, (uses.get(transfer.rate) ?? 0) + 1);
  const edges = connections.filter(edge => !['transfer', 'inflow', 'outflow'].includes(edge.kind));
  for (const transfer of transfers) {
    const material = byConnection.get(transfer.edges[0]);
    const effects = transfer.edges.slice(1).map(id => byConnection.get(id));
    const shared = uses.get(transfer.rate) > 1;
    const valve = shared ? `valve:${material.id}` : transfer.rate;
    if (shared) {
      const node = { ...byId.get(transfer.rate), id: valve, name: material.label, variableId: transfer.rate, viewPos: undefined };
      byId.set(valve, node);
      nodes.push(node);
      edges.push({ ...material, id: `rate:${material.id}`, kind: 'formula', from: transfer.rate, to: valve,
        relation: undefined, label: '共用流率', polarity: '+', activityId: material.id });
    }
    for (const [side, from, to, kind] of [
      ['feed', transfer.from, valve, 'outflow'], ['exit', valve, transfer.to, 'inflow'],
    ]) {
      const effect = effects.find(edge => edge.kind === kind);
      edges.push({ ...material, kind: 'pipe', side, from, to, id: effect?.id ?? `${material.id}:${side}`,
        polarity: effect?.polarity, activityId: material.id });
    }
  }
  const connectionsForView = edges.map(edge => {
    const sign = ({ '+': '+', '-': '−' })[edge.polarity];
    return { ...edge, variable: true, fromPath: edge.from, toPath: edge.to,
      sameEndpoint: edge.from === edge.to, fromName: byId.get(edge.from).name, toName: byId.get(edge.to).name,
      shortLabel: sign && (edge.kind === 'pipe' ? sign : `${sign} ${edge.label}`) };
  });
  const groups = [...ownership.values()].reverse();
  const scene = createScene(nodes, connectionsForView, groups);
  // Keep every owner reachable and every declared loop intact. Only hide
  // parameters that can be read from a visible calculation in the same area.
  const activeOwners = new Set(nodes.filter(node => node.kind !== 'constant').map(node => node.owner));
  const linked = new Set(connectionsForView.map(edge => edge.from));
  const loopIds = new Set(model.variableGraph.loops.flatMap(loop => loop.variables));
  const parameters = new Set(nodes.filter(node => node.kind === 'constant' && linked.has(node.id) &&
    activeOwners.has(node.owner) && !loopIds.has(node.id)).map(node => node.id));
  const overview = parameters.size || transfers.length >= 5
    ? createScene(nodes.filter(node => !parameters.has(node.id)),
      connectionsForView.filter(edge => !parameters.has(edge.from) && !parameters.has(edge.to)), groups)
    : undefined;
  if (overview) {
    compactFlow(overview.wide);
    compactFlow(overview.tall);
  }
  return { id: ':variables', type: 'variables', title: '系统变量图', viewName: '变量图', scene, overview };
}

function deploymentView(model, view) {
  const environment = model.declarations.get(view.environment);
  const nodes = [];
  const groups = [];
  const instancesByTarget = new Map();

  function visit(node) {
    const group = { id: node.id, name: node.name, kind: node.kind, tech: node.tech, parent: node.parent };
    let visible = false;
    for (const instance of node.instances) {
      const { item, element, visibleId } = instance.target;
      if (view.focusKind !== 'workspace' && element.id !== view.focusId && element.parent !== view.focusId) continue;
      nodes.push({
        ...element, sourceId: visibleId, id: instance.id, instance: instance.name,
        instanceLocation: position(instance), parent: node.id, viewPos: undefined,
      });
      const candidates = instancesByTarget.get(item) ?? [];
      candidates.push(instance);
      instancesByTarget.set(item, candidates);
      visible = true;
    }
    for (const child of node.children) {
      if (visit(child)) visible = true;
    }
    if (visible) groups.push(group);
    return visible;
  }

  for (const node of environment.nodes) visit(node);
  const edges = [];
  for (const relation of model.relations) {
    const { from, to } = model.relationEndpoints.get(relation.id);
    const sources = instancesByTarget.get(from.item);
    const targets = instancesByTarget.get(to.item);
    if (!sources || !targets) continue;
    if (sources.length !== 1 || targets.length !== 1) {
      const names = list => list.map(instance => instance.id).join('、');
      const related = [...new Set([...sources, ...targets])].map(instance => ({ ...instance, label: '候选实例' }));
      throw new C4Error(
        `环境 ${environment.id} 中关系 ${relation.id} 的实例端点不唯一（${names(sources)} → ${names(targets)}）。请在选定范围内保留唯一的实例端点。`,
        view, [{ ...relation, label: '关系声明' }, ...related],
      );
    }
    edges.push({
      ...relation, from: sources[0].id, to: targets[0].id,
      fromPath: sources[0].id, toPath: targets[0].id,
    });
  }
  return { nodes, groups, edges };
}

function buildDiagrams(source, options) {
  const model = parse(source, options);
  const atlas = createScene(model.elements, model.relations);
  const views = model.views.map(view => {
    const environment = model.declarations.get(view.environment);
    const viewName = viewNames[view.type];
    const entry = {
      ...position(view), id: view.id, type: view.type, focus: view.focus, viewName,
      title: view.name ?? [view.focusName, viewName, environment?.name].filter(Boolean).join(' · '),
    };
    if (environment) entry.environmentName = environment.name;
    if (view.type === 'deployment') {
      const { nodes, edges, groups } = deploymentView(model, view);
      entry.scene = createScene(nodes, edges, groups, false);
    } else {
      entry.scope = staticScope(model, view);
      if (view.frame) {
        if (!entry.scope.visible.includes(view.frame.id)) {
          throw new C4Error(`@frame 的目标 ${view.frame.id} 须在视图 ${view.id} 的可见范围内。`, view.frame);
        }
        entry.frame = view.frame.id;
      }
    }
    return entry;
  });
  if (model.variableGraph.variables.length) views.push(variableView(model));
  const kinds = new Set(model.elements.filter(node => !node.parent && !node.external).map(node => node.kind));
  const rootKind = kinds.size === 1 ? kinds.values().next().value : undefined;
  const codeOnly = kinds.size > 0 && [...kinds].every(kind => kind === 'class' || kind === 'interface');
  const defaultViewType = codeOnly ? 'code'
    : ['container', 'component'].includes(rootKind) ? rootKind : 'landscape';
  const defaultView = defaultViewType === 'landscape' ? '系统全景' : viewNames[defaultViewType];
  return { workspace: model.workspace.name, defaultView, defaultViewType, atlas, views, relations: model.relations,
    kindNames, warnings: model.warnings, variableGraph: model.variableGraph };
}

module.exports = { buildDiagrams };
