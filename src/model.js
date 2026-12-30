'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { SaxesParser } = require('saxes');
const glyphs = require('../media/glyphs');
const { C4Error, position, parseFile, childKinds, elementKinds, variableKinds, viewKinds } = require('./syntax');
const { compileDynamics } = require('./dynamics');

function svgImage(source) {
  let root;
  const parser = new SaxesParser({ xmlns: true });
  parser.on('opentag', tag => { root ??= tag; });
  parser.write(source).close();
  if (root?.local !== 'svg' || root.uri !== 'http://www.w3.org/2000/svg') {
    throw new Error('根元素须为 SVG 命名空间中的 <svg>');
  }
  const viewBox = root.attributes.viewBox?.value.trim().split(/[\s,]+/).map(Number);
  if (viewBox && (viewBox.length !== 4 || !viewBox.every(Number.isFinite) || viewBox[2] <= 0 || viewBox[3] <= 0)) {
    throw new Error('SVG 的 viewBox 须包含四个有限数值，且宽高为正数');
  }
  return 'data:image/svg+xml;base64,' + Buffer.from(source, 'utf8').toString('base64');
}

function canonicalPath(filename) {
  const absolute = path.resolve(filename);
  try {
    return fs.realpathSync.native(absolute);
  } catch {
    return absolute;
  }
}

function parse(source, {
  filename = 'model.c4',
  readFile = filename => fs.readFileSync(filename, 'utf8'),
  onDependency = () => {},
  canonicalize = canonicalPath,
} = {}) {
  const entry = parseFile(source, canonicalize(filename));
  const files = new Map([[entry.filename, entry]]);
  const imports = new Map();
  const placements = new Map();
  const boundaries = new Map();
  const relationIds = new Map();
  const variableItems = new Map();
  const variableLinks = new Map();
  const declarations = new Map();
  const warnings = [];
  const icons = new Map();
  const iconFiles = new Map();

  function readIcon(annotation) {
    if (!annotation) return;
    if (icons.has(annotation)) return icons.get(annotation);
    const { value } = annotation;
    let icon;
    try {
      if (Object.hasOwn(glyphs, value)) {
        icon = { glyph: value };
      } else {
        if (!/\.svg$/i.test(value) || /[\\:\u0000-\u001f*?]/.test(value) || value.startsWith('/')) {
          throw new Error('请使用内置图标名称或本地 SVG 的相对路径');
        }
        const requested = path.resolve(path.dirname(annotation.filename), value);
        const target = canonicalize(requested);
        onDependency(requested, target);
        if (!iconFiles.has(target)) {
          try {
            iconFiles.set(target, { image: svgImage(readFile(target)) });
          } catch (error) {
            iconFiles.set(target, { error });
          }
        }
        const result = iconFiles.get(target);
        if (result.error) throw result.error;
        icon = result;
      }
    } catch (error) {
      warnings.push({ ...position(annotation),
        message: `无法使用图标「${value}」（${error.code ?? error.message}），已使用默认图标。` });
    }
    icons.set(annotation, icon);
    return icon;
  }

  function importTarget(binding, parent) {
    if (imports.has(binding)) return imports.get(binding);
    const requested = path.resolve(path.dirname(binding.filename), binding.target.value);
    const filename = canonicalize(requested);
    onDependency(requested, filename);
    let file = files.get(filename);
    if (!file) {
      let contents;
      try {
        contents = readFile(filename);
      } catch (error) {
        throw new C4Error(
          `无法读取导入文件「${binding.target.value}」（${error.code ?? error.message}）。请检查相对路径与文件是否可读。`,
          binding.target,
        );
      }
      try {
        file = parseFile(contents, filename);
      } catch (error) {
        if (error instanceof C4Error) error.addRelated(binding, '导入位置');
        throw error;
      }
      files.set(filename, file);
    }
    const item = file.exports.get(binding.name);
    if (!item) {
      const available = [...file.exports.keys()].join('、') || '无';
      const local = file.scope.names.get(binding.name) ?? file.scope.names.values().next().value;
      throw new C4Error(
        `「${binding.target.value}」没有可导入的顶层声明 ${binding.name}。请从这些顶层 ID 中选择：${available}。`,
        binding, [{ ...(local ?? { filename, offset: 0, end: 0 }), label: '源文件' }],
      );
    }
    for (let ancestor = parent; ancestor; ancestor = ancestor.parent) {
      if (ancestor.item === item) {
        throw new C4Error(
          `${item.sourcePath} 循环包含自身。请移除形成环的导入。`,
          binding, [{ ...item, label: '目标声明' }],
        );
      }
    }
    const allowed = binding.external ? ['system'] : childKinds[binding.scope.owner?.kind] ?? elementKinds;
    if (!allowed.includes(item.kind)) {
      const hint = binding.external
        ? '请导入所属系统，再按成员路径引用。'
        : '请选择允许的子元素。若要引用外部系统，请在文件顶层使用 import external。';
      throw new C4Error(
        `导入 ${item.id} 的类型为 ${item.kind}，此处需要 ${allowed.join(' 或 ')}。${hint}`,
        binding, [{ ...item, label: '目标声明' }],
      );
    }
    imports.set(binding, item);
    return item;
  }

  function resolve(reference, inScope, kinds) {
    const [first, ...members] = reference.parts;
    let binding;
    let alias;
    for (let scope = inScope; scope; scope = scope.parent) {
      binding = scope.names.get(first);
      if (binding) break;
      alias ??= [...scope.names.values()].find(item => item.kind === 'import' && item.name === first);
    }
    if (!binding) {
      const hint = alias ? `请使用本地别名 ${[alias.id, ...members].join('.')}。`
        : '请检查路径，声明该 ID 或补充命名导入。';
      throw new C4Error(`找不到 ${reference.value}，需要 ${kinds.join(' 或 ')}。${hint}`, reference);
    }
    let item;
    let external;
    let externalBinding;
    const lineage = [];
    for (const member of [undefined, ...members]) {
      if (member !== undefined) {
        binding = item.members?.names.get(member);
        if (!binding) {
          throw new C4Error(
            `${reference.value} 中的 ${item.kind} ${item.id} 没有直属成员 ${member}。请改用其直属成员 ID。`,
            reference, [{ ...item, label: '已匹配的声明' }],
          );
        }
      }
      item = binding.kind === 'import' ? importTarget(binding) : binding;
      lineage.push(item);
      if (binding.external && !external) {
        external = item;
        externalBinding = binding;
      }
    }
    if (!kinds.includes(item.kind)) {
      throw new C4Error(
        `${reference.value} 的类型为 ${item.kind}，需要 ${kinds.join(' 或 ')}。请更换为对应类型的引用。`,
        reference, [{ ...item, label: '引用的声明' }],
      );
    }
    return { item, external, externalBinding, lineage, reference };
  }

  function relatedChain(error, placement) {
    if (error instanceof C4Error) {
      for (const item of placement?.chain ?? []) error.addRelated(item, '包含导入');
    }
    throw error;
  }

  const pendingBoundaries = [];
  function include(inScope, parent) {
    for (const binding of inScope.names.values()) {
      try {
        const item = binding.kind === 'import' ? importTarget(binding, parent) : binding;
        if (elementKinds.includes(item.kind)) {
          if (binding.external) pendingBoundaries.push([item, binding]);
          else place(item, binding, parent);
        } else if (item.kind === 'rel') {
          relationIds.set(item, [parent?.id, item.id].filter(Boolean).join('.'));
        } else if (variableKinds.includes(item.kind)) {
          variableItems.set(item, { id: `${parent.id}.${item.id}`, owner: parent.id });
        } else if (['transfer', 'update', 'loop', 'action'].includes(item.kind)) {
          variableLinks.set(item, [parent?.id, item.id].filter(Boolean).join('.'));
        }
      } catch (error) {
        relatedChain(error, parent);
      }
    }
  }

  function place(item, binding, parent) {
    const previous = placements.get(item);
    const chain = parent?.chain?.slice() ?? [];
    if (binding.kind === 'import') chain.push(binding);
    if (previous) {
      if (previous.parent === parent) return;
      const name = placement => placement?.id ?? '文件顶层';
      const error = new C4Error(
        `${item.sourcePath} 同时归属于 ${name(previous.parent)} 和 ${name(parent)}。请保留一个结构父级，部署副本可用 instance。`,
        binding, [{ ...item, label: '目标声明' }],
      );
      for (const link of [...previous.chain, ...chain]) error.addRelated(link, '包含导入');
      throw error;
    }

    const placement = {
      item, parent, chain, id: [parent?.id, binding.id].filter(Boolean).join('.'),
    };
    placements.set(item, placement);
    if (item.members) include(item.members, placement);
  }

  include(entry.scope);
  const usedRootIds = new Set(entry.scope.names.keys());
  function boundary(item, binding, implicit = false) {
    if (placements.has(item)) return placements.get(item);
    if (boundaries.has(item)) return boundaries.get(item);
    let id = binding.id;
    if (implicit) {
      // Implicit dependencies have no local binding. Reserve explicit names first.
      id = item.id;
      for (let suffix = 2; usedRootIds.has(id); suffix++) id = `${item.id}_${suffix}`;
    }
    usedRootIds.add(id);
    const placement = { id, item, external: true };
    boundaries.set(item, placement);
    for (const member of item.members?.names.values() ?? []) {
      if (member.kind === 'cloud') variableItems.set(member, { id: `${id}.${member.id}`, owner: id });
    }
    return placement;
  }

  for (const [item, binding] of pendingBoundaries) boundary(item, binding);

  function registerExternal(ref) {
    if (ref.external) boundary(ref.external, ref.externalBinding, true);
  }

  function elementData({ item, id, parent, external = false }) {
    return {
      ...position(item), id, sourcePath: item.sourcePath, name: item.name, kind: item.kind,
      description: item.description, methods: item.methods, external: external || item.external, parent: parent?.id,
      icon: readIcon(item.icon),
      size: item.size,
      viewPos: item.viewPos,
      tech: item.tech ?? (item.kind === 'component' ? parent?.item?.tech : undefined),
      hasSourceModel: external && !item.external,
    };
  }

  const positions = new Map();
  const resolvingPositions = new Set();
  function layoutPosition(placement) {
    const { item } = placement;
    const pos = item.pos;
    if (!pos?.rightOf) return pos;
    if (positions.has(placement)) return positions.get(placement);
    resolvingPositions.add(placement);
    const ref = resolve(pos.rightOf, item.scope, elementKinds);
    const sibling = placements.get(ref.item) ?? boundaries.get(ref.item);
    if (!sibling || sibling.parent !== placement.parent) {
      throw new C4Error('rightOf 须引用当前画布中同一父级下的卡片。', pos.rightOf);
    }
    if (resolvingPositions.has(sibling)) {
      throw new C4Error('rightOf 的相对位置形成循环。请为其中一张卡片指定独立位置。', pos.rightOf,
        [{ ...sibling.item, label: '循环中的卡片' }]);
    }
    layoutPosition(sibling);
    const resolved = { rightOf: sibling.id, gap: pos.gap };
    resolvingPositions.delete(placement);
    positions.set(placement, resolved);
    return resolved;
  }

  function endpoint(ref, owner) {
    const placed = placements.get(ref.item) ?? boundaries.get(ref.item);
    if (placed) return { element: elementData(placed), item: ref.item, visibleId: placed.id };
    const index = ref.lineage.findIndex(item => boundaries.has(item));
    if (index !== -1) {
      const host = boundaries.get(ref.lineage[index]);
      const tail = ref.reference.parts.slice(index + 1);
      const id = [host.id, ...tail].join('.');
      const parent = { id: [host.id, ...tail.slice(0, -1)].join('.'), item: ref.lineage.at(-2) };
      return { element: elementData({ item: ref.item, id, parent }), item: ref.item, visibleId: host.id };
    }
    const error = new C4Error(
      `${owner.id} 依赖未纳入当前入口的 ${ref.reference.value}。请补充命名导入，或把跨根关系移到聚合入口。`,
      ref.reference, [{ ...ref.item, label: '缺失对象的声明' }],
    );
    relatedChain(error, placements.get(owner.scope.owner));
  }

  const relationRefs = new Map();
  for (const [item] of relationIds) {
    try {
      const from = resolve(item.from, item.scope, elementKinds);
      const to = resolve(item.to, item.scope, elementKinds);
      registerExternal(from);
      registerExternal(to);
      relationRefs.set(item, { from, to });
    } catch (error) {
      relatedChain(error, placements.get(item.scope.owner));
    }
  }

  const relationEndpoints = new Map();
  const relations = [];
  for (const [item, id] of relationIds) {
    const refs = relationRefs.get(item);
    const from = endpoint(refs.from, item);
    const to = endpoint(refs.to, item);
    const relation = {
      ...position(item), id, kind: 'rel', from: from.visibleId, to: to.visibleId,
      fromPath: from.element.id, toPath: to.element.id,
      fromName: from.element.name, toName: to.element.name,
      sameEndpoint: from.item === to.item,
      label: item.label, protocol: item.protocol, async: item.async, shortLabel: item.shortLabel,
      path: item.path, route: item.route,
    };
    relations.push(relation);
    declarations.set(id, relation);
    relationEndpoints.set(id, { from, to });
  }

  function environmentNode(node, parent) {
    const group = {
      ...position(node), id: node.sourcePath, name: node.name, kind: node.kind, tech: node.tech,
      parent, children: [], instances: [],
    };
    for (const item of node.members.names.values()) {
      if (item.kind === 'node') {
        group.children.push(environmentNode(item, group.id));
      } else {
        const ref = resolve(item.target, entry.scope, ['system', 'container']);
        registerExternal(ref);
        group.instances.push({
          ...position(item), id: item.sourcePath, name: item.id, target: endpoint(ref, item),
        });
      }
    }
    return group;
  }

  const environments = [];
  const views = [];
  for (const item of entry.scope.names.values()) {
    if (item.kind === 'environment') {
      const environment = {
        ...position(item), id: item.id, name: item.name, kind: item.kind,
        nodes: [...item.members.names.values()].map(node => environmentNode(node)),
      };
      environments.push(environment);
      declarations.set(environment.id, environment);
    }
    if (item.kind !== 'view') continue;
    const ref = resolve(item.focus, entry.scope, viewKinds[item.type]);
    registerExternal(ref);
    const focus = ref.item.kind === 'workspace' ? undefined : endpoint(ref, item);
    const view = {
      ...position(item), id: item.id, type: item.type, name: item.name,
      focus: focus?.visibleId ?? ref.item.id, focusId: focus?.element.id ?? ref.item.id,
      focusKind: ref.item.kind, focusName: ref.item.name, focusParent: focus?.element.parent,
    };
    if (item.frame) {
      const frame = endpoint(resolve(item.frame, entry.scope, elementKinds), item);
      view.frame = { ...position(item.frame), id: frame.element.id };
    }
    if (item.environment) view.environment = resolve(item.environment, entry.scope, ['environment']).item.id;
    views.push(view);
  }

  const variableGraph = compileDynamics(variableItems, variableLinks, (reference, owner, kinds) => {
    try {
      const ref = resolve(reference, owner.scope, kinds);
      registerExternal(ref);
      if (!variableItems.has(ref.item)) {
        throw new C4Error(`变量 ${reference.value} 未纳入当前入口。请普通导入其所属要素，或引用外部系统直接声明的云朵。`,
          reference, [{ ...ref.item, label: '变量声明' }]);
      }
      return ref.item;
    } catch (error) {
      relatedChain(error, placements.get(owner.scope.owner));
    }
  }, owner => {
    const ref = resolve(owner.relation, owner.scope, ['rel']);
    const id = relationIds.get(ref.item);
    if (!id) throw new C4Error('via 须引用已纳入当前入口的关系。', owner.relation);
    return declarations.get(id);
  }, (relation, from, to) => {
    const covers = (ancestor, id) => id === ancestor || id.startsWith(ancestor + '.');
    return covers(relation.fromPath, from) && covers(relation.toPath, to);
  });

  const elements = [...placements.values(), ...boundaries.values()].map(placement => {
    try {
      return { ...elementData(placement), pos: layoutPosition(placement) };
    } catch (error) {
      relatedChain(error, placement);
    }
  });
  for (const element of elements) declarations.set(element.id, element);
  const roots = elements.filter(item => !item.parent && !item.external);
  const workspace = {
    id: entry.workspace?.id,
    name: entry.workspace?.name ?? (roots.length === 1 ? roots[0].name : path.basename(entry.filename, '.c4')),
  };
  return { workspace, elements, relations, views, environments, declarations, relationEndpoints, warnings, variableGraph };
}

module.exports = { C4Error, canonicalPath, parse, position };
