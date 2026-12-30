'use strict';

const AtlasNavigation = (() => {
  function mode(view) {
    return view?.scene ? view.type : 'structure';
  }

  function contains(nodes, ancestor, descendant) {
    for (let node = nodes.get(descendant); node; node = nodes.get(node.parent)) {
      if (node.id === ancestor) return true;
    }
    return false;
  }

  function landing(nodes, view, owner, variable) {
    if (!nodes.has(owner)) return;
    if (mode(view) === 'structure') {
      if (!view?.scope || view.scope.visible.includes(owner)) return { node: owner };
      return;
    }

    const items = view.scene.wide.nodes;
    if (mode(view) === 'variables') {
      if (variable && items.some(item => item.id === variable)) return { node: variable };
      const variables = items.filter(item => !item.variableId && contains(nodes, owner, item.owner));
      return select(variables, owner);
    }

    const exact = items.filter(item => item.sourceId === owner);
    if (exact.length) return select(exact, owner);
    const nested = items.filter(item => contains(nodes, owner, item.sourceId));
    if (nested.length) return select(nested, owner);

    const source = nodes.get(owner);
    if (!['component', 'class', 'interface'].includes(source.kind)) return;
    for (let parent = nodes.get(source.parent); parent; parent = nodes.get(parent.parent)) {
      const instances = items.filter(item => item.sourceId === parent.id);
      if (instances.length) return { ...select(instances, owner), owner, carrier: parent.id };
    }
  }

  function select(items, owner) {
    if (items.length === 1) return { node: items[0].id };
    if (items.length) return { nodes: items.map(item => item.id), owner };
  }

  function ids(selection) {
    return selection?.nodes ?? (selection?.node ? [selection.node] : []);
  }

  function relationKey(relation) {
    return relation.variable ? relation.relation : relation.id;
  }

  function relationKeys(relations) {
    return new Set(relations.map(relationKey).filter(Boolean));
  }

  function relationLanding(model, view, keys) {
    const relations = view?.scene?.wide.edges.flatMap(edge => edge.relations) ?? model.relations;
    const ids = [...new Set(relations.filter(relation => keys.has(relationKey(relation))).map(relation => relation.id))];
    if (ids.length) return { relations: ids };
  }

  function owner(atlas, selection, focus) {
    if (selection?.relations) return;
    const node = atlas.nodes.get(selection?.node) ?? (selection ? undefined : focus);
    return selection?.owner ?? node?.owner ?? node?.sourceId ?? node?.id;
  }

  return { mode, landing, ids, owner, relationKeys, relationLanding };
})();

if (typeof module !== 'undefined') module.exports = AtlasNavigation;
