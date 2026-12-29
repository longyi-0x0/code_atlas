'use strict';

const { C4Error, parse, position } = require('./model');
const { createScene } = require('./scene');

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

function dynamicView(model, view) {
  const { focusId, focusKind } = view;
  const system = focusKind === 'container' ? view.focusParent : focusId;

  function inScope({ element: item }) {
    if (item.kind === 'person') return true;
    if (item.kind === 'system') return item.id !== system;
    if (focusKind === 'workspace') return false;
    if (focusKind === 'system') return item.kind === 'container' && item.parent === focusId;
    if (item.kind === 'container') return item.id !== focusId;
    return item.kind === 'component' && item.parent === focusId;
  }

  const visible = new Set();
  const edges = view.steps.map((step, index) => {
    const relation = model.declarations.get(step.target);
    const { from, to } = model.relationEndpoints.get(step.target);
    if (!inScope(from) || !inScope(to)) {
      throw new C4Error(
        `步骤 ${index + 1} 的关系 ${relation.id}（${from.element.kind} → ${to.element.kind}）超出 ${focusId} 的取景范围。请选择符合焦点层级的关系。`,
        step, [{ ...relation, label: '关系声明' }],
      );
    }
    visible.add(relation.from);
    visible.add(relation.to);
    return { ...relation, relation: relation.id, id: `step-${index + 1}`, step: index + 1, label: step.label ?? relation.label };
  });
  return { nodes: [...visible].map(id => ({ ...model.declarations.get(id), parent: undefined })), groups: [], edges };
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
        instanceLocation: position(instance), parent: node.id,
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
    if (view.type === 'dynamic' || view.type === 'deployment') {
      const { nodes, edges, groups } = view.type === 'dynamic'
        ? dynamicView(model, view) : deploymentView(model, view);
      entry.scene = createScene(nodes, edges, groups, false);
      if (view.type === 'dynamic') entry.steps = edges;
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
  const kinds = new Set(model.elements.filter(node => !node.parent && !node.external).map(node => node.kind));
  const rootKind = kinds.size === 1 ? kinds.values().next().value : undefined;
  const codeOnly = kinds.size > 0 && [...kinds].every(kind => kind === 'class' || kind === 'interface');
  const defaultView = codeOnly ? '代码图' : ({
    container: '容器图', component: '组件图',
  })[rootKind] ?? '系统全景';
  return { workspace: model.workspace.name, defaultView, atlas, views, relations: model.relations,
    kindNames, warnings: model.warnings };
}

module.exports = { buildDiagrams };
