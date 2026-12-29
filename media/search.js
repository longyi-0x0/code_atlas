'use strict';

const AtlasSearch = (() => {
  function path(nodes, parent) {
    const names = [];
    for (let item = nodes.get(parent); item; item = nodes.get(item.parent)) names.unshift(item.name);
    return names;
  }

  function index(model) {
    const nodes = new Map(model.atlas.wide.nodes.map(n => [n.id, n]));
    const entries = [];
    for (const node of nodes.values()) {
      const kind = node.external ? '外部系统' : model.kindNames[node.kind];
      entries.push({
        type: 'node', id: node.id, name: node.name, kind, node,
        path: path(nodes, node.parent), terms: [node.description, node.tech, ...node.methods],
      });
    }
    for (const view of model.views) {
      const node = nodes.get(view.focus);
      const scope = node ? [...path(nodes, node.parent), node.name] : [model.workspace];
      entries.push({
        type: 'view', id: view.id, name: view.title, kind: view.viewName,
        path: view.environmentName ? [view.environmentName, ...scope] : scope,
        terms: [],
      });
      if (view.type === 'variables') {
        for (const node of view.scene.wide.nodes) {
          if (node.variableId) continue;
          const owner = nodes.get(node.owner);
          entries.push({ type: 'variable', id: node.id, viewId: view.id, name: node.name,
            kind: model.kindNames[node.kind], node, path: [...path(nodes, owner.parent), owner.name], terms: [node.unit] });
        }
      }
      if (view.type !== 'deployment') continue;
      const hosts = new Map(view.scene.wide.groups.map(n => [n.id, n]));
      for (const node of view.scene.wide.nodes) {
        const hostsPath = path(hosts, node.parent);
        const host = hosts.get(node.parent);
        entries.push({
          type: 'instance', id: node.id, viewId: view.id, name: node.name + ' · ' + node.instance,
          kind: '部署实例', node, path: [view.environmentName, ...hostsPath],
          terms: [view.title, node.tech, host?.tech, node.description],
        });
      }
    }
    for (const relation of model.relations) {
      entries.push({
        type: 'relation', id: relation.id, name: relation.label,
        kind: relation.async ? '异步消息' : '同步调用', protocol: relation.protocol,
        path: [relation.fromName + ' → ' + relation.toName],
        terms: [relation.protocol, relation.fromPath, relation.toPath],
      });
    }
    return entries;
  }

  function lower(text) {
    return (text ?? '').toLowerCase();
  }

  function find(entries, query, limit = 60) {
    const words = lower(query).trim().split(/\s+/).filter(Boolean);
    if (!words.length) return { entries: [], count: 0, words };
    const matches = [];
    for (const entry of entries) {
      const name = lower(entry.name), id = lower(entry.id);
      const description = [entry.kind, ...entry.path, ...entry.terms].map(lower);
      let score = 0;
      for (const word of words) {
        if (name === word || id === word) score += 8;
        else if (name.startsWith(word) || id.startsWith(word)) score += 5;
        else if (name.includes(word) || id.includes(word)) score += 3;
        else if (description.some(term => term.includes(word))) score += 1;
        else {
          score = 0;
          break;
        }
      }
      if (score) matches.push({ entry, score });
    }
    matches.sort((a, b) => b.score - a.score);
    return { entries: matches.slice(0, limit).map(match => match.entry), count: matches.length, words };
  }

  return { index, find };
})();

if (typeof module !== 'undefined') module.exports = AtlasSearch;
