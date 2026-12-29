'use strict';

const { C4Error, parse } = require('./model');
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
    return { ...relation, relation: relation.id, id: `step-${index + 1}`, step: index + 1, label: step.label ?? relation.label };
  });
  return { nodes: [...visible].map((id) => ({ ...model.declarations.get(id), parent: undefined })), groups: [], edges };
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
      nodes.push({
        ...target, sourceId: target.id, id: instance.id, instance: instance.id,
        instanceOffset: instance.offset, parent: node.id,
      });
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

function buildDiagrams(source) {
  const model = parse(source);
  const nodes = model.elements.map(item => ({
    ...item, parent: item.parent === model.workspace.id ? undefined : item.parent,
  }));
  const atlas = createScene(nodes, model.relations);
  const views = model.views.map(view => {
    const focus = model.declarations.get(view.environment ?? view.focus);
    const entry = {
      id: view.id, type: view.type, focus: view.focus, title: view.name ?? focus.name,
      viewName: viewNames[view.type], offset: view.offset,
    };
    if (view.environment) entry.environmentName = focus.name;
    if (view.type === 'dynamic' || view.type === 'deployment') {
      const { nodes, edges, groups } = view.type === 'dynamic'
        ? dynamicView(model, view) : deploymentView(model, view);
      entry.scene = createScene(nodes, edges, groups);
      if (view.type === 'dynamic') entry.steps = edges;
    }
    return entry;
  });
  return { workspace: model.workspace.name, atlas, views, relations: model.relations, kindNames };
}

module.exports = { buildDiagrams };
