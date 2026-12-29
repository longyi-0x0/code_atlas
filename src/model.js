'use strict';

const childKinds = {
  model: ['person', 'system'],
  system: ['container'],
  container: ['component'],
  component: ['class', 'interface'],
};
const viewKinds = {
  landscape: ['workspace'],
  context: ['system'],
  container: ['system'],
  component: ['container'],
  code: ['component'],
  dynamic: ['workspace', 'system', 'container'],
  deployment: ['workspace', 'system'],
};

class C4Error extends Error {
  constructor(message, offset) {
    super(message);
    this.offset = offset;
  }
}

function tokenize(source) {
  const pattern = /\s+|\/\/[^\r\n]*|->|[{}]|[A-Za-z_][A-Za-z0-9_]*|"(?:[^"\\\u0000-\u001f]|\\[^\r\n])*"|[\s\S]/g;
  const tokens = [];
  for (const match of source.matchAll(pattern)) {
    const [raw] = match;
    if (raw.startsWith('//') || /^\s/.test(raw)) continue;
    const offset = match.index;
    if (raw.startsWith('"')) {
      try {
        tokens.push({ type: 'string', value: JSON.parse(raw), offset });
      } catch {
        throw new C4Error('字符串缺少结束引号或包含无效的 JSON 转义。', offset);
      }
    } else if (/^[A-Za-z_]/.test(raw)) {
      tokens.push({ type: 'word', value: raw, offset });
    } else if (['{', '}', '->'].includes(raw)) {
      tokens.push({ type: raw, value: raw, offset });
    } else {
      throw new C4Error(`无法识别字符 ${raw}。`, offset);
    }
  }
  tokens.push({ type: 'eof', offset: source.length });
  return tokens;
}

function parse(source) {
  const tokens = tokenize(source);
  const declarations = new Map();
  const elements = [];
  const relations = [];
  const views = [];
  const environments = [];
  let index = 0;
  const peek = () => tokens[index];
  const matches = (value) => peek().type !== 'string' && peek().value === value;

  function take(type, description = type) {
    const token = peek();
    if (token.type !== type) throw new C4Error(`需要${description}。`, token.offset);
    index++;
    return token;
  }

  function accept(value) {
    if (!matches(value)) return false;
    index++;
    return true;
  }

  function expect(value) {
    if (!accept(value)) throw new C4Error(`需要「${value}」。`, peek().offset);
  }

  const identifier = () => take('word', '标识符');
  const string = () => take('string', '双引号字符串').value;
  const optionalString = () => peek().type === 'string' ? string() : undefined;

  function block(read) {
    expect('{');
    while (!accept('}')) {
      if (peek().type === 'eof') throw new C4Error('需要闭合花括号「}」。', peek().offset);
      read();
    }
  }

  function declare(kind, properties = {}) {
    const { value: id, offset } = identifier();
    if (declarations.has(id)) throw new C4Error(`标识符 ${id} 已声明。`, offset);
    const declaration = { id, kind, offset, ...properties };
    declarations.set(id, declaration);
    return declaration;
  }

  function element(parent) {
    const external = accept('external');
    const kind = identifier();
    if (!childKinds[parent.kind].includes(kind.value) || (external && kind.value !== 'system')) {
      throw new C4Error(`不能在 ${parent.kind} 中声明 ${external ? 'external ' : ''}${kind.value}。`, kind.offset);
    }
    const item = declare(kind.value, { parent: parent.id, external, methods: [] });
    item.name = string();
    item.description = optionalString();
    if (['container', 'component'].includes(item.kind) && accept('tech')) item.tech = string();
    item.tech ??= item.kind === 'component' ? parent.tech : undefined;
    elements.push(item);
    if (!matches('{')) return;
    if (item.kind === 'class' || item.kind === 'interface') {
      block(() => {
        expect('method');
        item.methods.push(string());
      });
    } else if (Object.hasOwn(childKinds, item.kind)) {
      block(() => element(item));
    }
  }

  function relation() {
    const item = declare('rel');
    item.from = identifier();
    expect('->');
    item.to = identifier();
    item.label = string();
    if (accept('via')) item.protocol = string();
    item.async = accept('async');
    relations.push(item);
  }

  function node(parent) {
    expect('node');
    const item = declare('node', { parent, children: [], instances: [] });
    item.name = string();
    if (accept('tech')) item.tech = string();
    block(() => {
      if (!accept('instance')) {
        item.children.push(node(item.id));
        return;
      }
      const instance = declare('instance', { parent: item.id });
      expect('of');
      instance.target = identifier();
      item.instances.push(instance);
    });
    return item;
  }

  function view() {
    const { value, offset } = identifier();
    if (!Object.hasOwn(viewKinds, value)) throw new C4Error(`未知视图类型 ${value}。`, offset);
    const item = declare('view', { type: value, steps: [] });
    item.name = optionalString();
    expect('of');
    item.focus = identifier();
    if (item.type === 'deployment') {
      expect('in');
      item.environment = identifier();
    }
    if (item.type === 'dynamic') {
      block(() => {
        expect('step');
        item.steps.push({ target: identifier(), label: optionalString() });
      });
    }
    views.push(item);
  }

  expect('workspace');
  const workspace = declare('workspace');
  workspace.name = string();
  let hasModel = false;
  let hasViews = false;
  block(() => {
    const section = identifier();
    switch (section.value) {
      case 'model':
        if (hasModel) throw new C4Error('只能声明一个 model 块。', section.offset);
        hasModel = true;
        block(() => {
          if (accept('rel')) relation();
          else element({ id: workspace.id, kind: 'model' });
        });
        break;
      case 'environment': {
        const environment = declare('environment', { nodes: [] });
        environment.name = string();
        block(() => environment.nodes.push(node(environment.id)));
        environments.push(environment);
        break;
      }
      case 'views':
        if (hasViews) throw new C4Error('只能声明一个 views 块。', section.offset);
        hasViews = true;
        block(view);
        break;
      default:
        throw new C4Error(`未知工作区声明 ${section.value}。`, section.offset);
    }
  });
  take('eof', '文件结束');

  function resolve(reference, kinds) {
    const item = declarations.get(reference.value);
    if (!item) throw new C4Error(`找不到 ${reference.value}，需要 ${kinds.join(' 或 ')}。`, reference.offset);
    if (!kinds.includes(item.kind)) {
      throw new C4Error(`${item.id} 是 ${item.kind}，需要 ${kinds.join(' 或 ')}。`, reference.offset);
    }
    return item;
  }

  const elementKinds = ['person', 'system', 'container', 'component', 'class', 'interface'];
  for (const item of relations) {
    item.from = resolve(item.from, elementKinds).id;
    item.to = resolve(item.to, elementKinds).id;
  }
  for (const item of declarations.values()) {
    if (item.kind === 'instance') item.target = resolve(item.target, ['system', 'container']).id;
  }
  for (const item of views) {
    item.focus = resolve(item.focus, viewKinds[item.type]).id;
    if (item.environment) item.environment = resolve(item.environment, ['environment']).id;
    for (const step of item.steps) {
      step.offset = step.target.offset;
      step.target = resolve(step.target, ['rel']).id;
    }
  }
  return { workspace, elements, relations, views, environments, declarations };
}

module.exports = { C4Error, parse };
