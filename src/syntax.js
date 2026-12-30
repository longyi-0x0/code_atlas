'use strict';

const { SVGPathData } = require('svg-pathdata');

const elementKinds = ['person', 'system', 'container', 'component', 'class', 'interface'];
const variableKinds = ['cloud', 'stock', 'state', 'aux', 'constant', 'flow'];
const timeUnits = ['ms', 's', 'min', 'h', 'd'];
const expressionStops = new Set([...elementKinds, ...variableKinds, 'rel', 'import', 'external',
  'workspace', 'method', 'landscape', 'context', 'code', 'deployment', 'environment', 'dynamic',
  'transfer', 'update', 'loop', 'action', 'via', 'at', 'when', 'for']);
const childKinds = {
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
  deployment: ['workspace', 'system'],
};
const annotationNames = ['pos', 'size', 'viewPos', 'path', 'route', 'label', 'frame', 'icon'];

class C4Error extends Error {
  constructor(message, location, related = []) {
    super(message);
    Object.assign(this, position(location));
    this.related = related.map(item => ({ ...position(item), label: item.label }));
  }

  addRelated(location, label) {
    if (this.filename === location.filename && this.offset === location.offset) return;
    if (!this.related.some(item => item.filename === location.filename && item.offset === location.offset)) {
      this.related.push({ ...position(location), label });
    }
  }
}

function position({ filename, offset, end }) {
  return { filename, offset, end };
}

function tokenize(source, filename) {
  const pattern = /[ \t\r\n]+|\/\/[^\r\n]*|->|==|!=|<=|>=|&&|\|\||(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|[{},.@():=+*/!<>-]|[A-Za-z_][A-Za-z0-9_]*|"(?:[^"\\\u0000-\u001f]|\\[^\r\n])*"|'[^'\r\n]*'|[\s\S]/g;
  const tokens = [];
  for (const match of source.matchAll(pattern)) {
    const [raw] = match;
    if (raw.startsWith('//') || /^[ \t\r\n]/.test(raw) || (match.index === 0 && raw === '\uFEFF')) continue;
    const location = { filename, offset: match.index, end: match.index + raw.length };
    if (raw.startsWith('"')) {
      try {
        tokens.push({ ...location, type: 'string', value: JSON.parse(raw) });
      } catch {
        throw new C4Error('字符串缺少结束引号或包含无效的 JSON 转义。请使用双引号和 JSON 转义。', location);
      }
    } else if (raw.startsWith("'") && raw.length >= 2) {
      tokens.push({ ...location, type: 'path-string', value: raw.slice(1, -1) });
    } else if (/^(?:\d|\.\d)/.test(raw)) {
      tokens.push({ ...location, type: 'number', value: raw });
    } else if (/^[A-Za-z_]/.test(raw)) {
      tokens.push({ ...location, type: 'word', value: raw });
    } else if ('{},.@():=+*/!<>-'.includes(raw) || ['->', '==', '!=', '<=', '>=', '&&', '||'].includes(raw)) {
      tokens.push({ ...location, type: raw, value: raw });
    } else {
      throw new C4Error(`无法识别字符「${raw}」。请检查声明语法或将文本放入双引号。`, location);
    }
  }
  tokens.push({ filename, type: 'eof', offset: source.length, end: source.length });
  return tokens;
}

function scope(owner, parent) {
  return { owner, parent, names: new Map() };
}

function parseFile(source, filename) {
  const file = { filename, scope: scope(), exports: new Map() };
  const tokens = tokenize(source, filename);
  let index = 0;
  const peek = () => tokens[index];

  function accept(value) {
    if (['string', 'path-string'].includes(peek().type) || peek().value !== value) return false;
    index++;
    return true;
  }

  function expected(description, token = peek()) {
    const actual = token.type === 'eof' ? '文件结束' : JSON.stringify(token.value);
    throw new C4Error(`需要${description}，实际为 ${actual}。`, token);
  }

  function expect(value, description = `「${value}」`) {
    if (!accept(value)) expected(description);
  }

  function take(type, description) {
    if (peek().type !== type) expected(description);
    return tokens[index++];
  }

  const identifier = () => take('word', '标识符');
  const string = () => take('string', '双引号字符串').value;
  const optionalString = () => peek().type === 'string' ? string() : undefined;

  function coordinate() {
    const negative = accept('-');
    if (!negative) accept('+');
    const token = take('number', '坐标数值');
    const value = negative ? -Number(token.value) : Number(token.value);
    if (Math.abs(value) > 1e6) throw new C4Error('坐标须在 -1000000 到 1000000 之间。', token);
    return value;
  }

  function drawingPath() {
    const token = peek();
    if (!['path-string', 'string'].includes(token.type)) expected('SVG 路径字符串');
    index++;
    try {
      const svgPath = new SVGPathData(token.value).toAbs();
      const { commands } = svgPath;
      if (commands.length < 2 || commands[0].type !== SVGPathData.MOVE_TO ||
          commands.slice(1).every(cmd => cmd.type === SVGPathData.MOVE_TO || cmd.type === SVGPathData.CLOSE_PATH) ||
          commands.some(cmd => Object.values(cmd).some(value => typeof value === 'number' &&
            (!Number.isFinite(value) || Math.abs(value) > 1e6)))) throw new Error();
      const { minX, minY, maxX, maxY } = svgPath.getBounds();
      if (![minX, minY, maxX, maxY].every(Number.isFinite)) throw new Error();
      return {
        commands: commands.map(cmd => ({ ...cmd, type: SVGPathData.encode([cmd])[0] })),
        bounds: { x: (minX + maxX) / 2, y: (minY + maxY) / 2, width: maxX - minX, height: maxY - minY },
      };
    } catch {
      throw new C4Error('无效的 SVG 路径。请以 M 或 m 开始，提供绘制指令，并将坐标和半径限制在 ±1000000 以内。', token);
    }
  }

  function coordinates() {
    const x = coordinate();
    expect(',');
    return { x, y: coordinate() };
  }

  function nodePosition() {
    if (!accept('rightOf')) return coordinates();
    expect('(');
    const rightOf = path();
    expect(',');
    const token = peek();
    const gap = coordinate();
    if (gap < 0) throw new C4Error('rightOf 的间距须大于或等于 0。', token);
    expect(')');
    return { rightOf, gap };
  }

  function viewPosition() {
    const view = identifier();
    if (!['dynamic', 'deployment'].includes(view.value)) {
      throw new C4Error('@viewPos 的视角须为 dynamic 或 deployment。', view);
    }
    expect(',');
    const x = coordinate();
    expect(',');
    const y = coordinate();
    return { view: view.value, x, y, ...(accept(',') ? dimensions() : {}) };
  }

  function dimensions() {
    const first = peek();
    const width = coordinate();
    if (width < 1) throw new C4Error('布局宽度须至少为 1。', first);
    expect(',');
    const second = peek();
    const height = coordinate();
    if (height < 1) throw new C4Error('布局高度须至少为 1。', second);
    return { width, height };
  }

  function anchor(endpoint) {
    expect(endpoint);
    expect('.');
    const side = identifier();
    if (!['top', 'right', 'bottom', 'left'].includes(side.value)) {
      throw new C4Error('端点边须为 top、right、bottom 或 left。', side);
    }
    let fraction = 0.5;
    if (accept('(')) {
      const token = peek();
      fraction = coordinate();
      if (fraction < 0 || fraction > 1) throw new C4Error('端点沿边的位置须在 0 到 1 之间。', token);
      expect(')');
    }
    return { side: side.value, fraction };
  }

  function anchoredRoute() {
    const from = anchor('from');
    expect(',');
    const points = [];
    while (accept('(')) {
      points.push(coordinates());
      expect(')');
      expect(',');
    }
    return { from, points, to: anchor('to') };
  }

  function readAnnotation() {
    const start = peek();
    const previous = tokens[index - 1];
    expect('@');
    if (previous && !/[\r\n]/.test(source.slice(previous.end, start.offset))) {
      throw new C4Error('布局注解须从新的一行开始，写在对应声明的关键字前。', start);
    }
    const name = identifier();
    if (!annotationNames.includes(name.value)) {
      throw new C4Error(`未知的注解 @${name.value}。可用注解为 ${annotationNames.map(name => '@' + name).join('、')}。`, name);
    }
    expect('(');
    let value;
    switch (name.value) {
      case 'pos': value = nodePosition(); break;
      case 'size': value = dimensions(); break;
      case 'viewPos': value = viewPosition(); break;
      case 'path': value = drawingPath(); break;
      case 'route': value = anchoredRoute(); break;
      case 'frame': value = path(); break;
      default: {
        const token = peek();
        value = string();
        if (name.value === 'label' && !value.trim()) throw new C4Error('@label 须提供短标签文字。', token);
      }
    }
    expect(')');
    return { ...position(start), end: tokens[index - 1].end, name, value };
  }

  function readAnnotations() {
    const annotations = new Map();
    while (peek().type === '@') {
      const start = peek();
      const annotation = readAnnotation();
      const name = annotation.name.value;
      const key = name === 'viewPos' ? `${name}:${annotation.value.view}` : name;
      if (annotations.has(key)) throw new C4Error(name === 'viewPos'
        ? `每条声明在 ${annotation.value.view} 视角只能使用一个 @viewPos 注解。`
        : `每条声明只能使用一个 @${name} 注解。`, start);
      annotations.set(key, annotation);
    }
    return annotations;
  }

  function applyAnnotations(item, annotations, supported = []) {
    for (const annotation of annotations.values()) {
      const name = annotation.name.value;
      if (!supported.includes(name)) {
        throw new C4Error(`${item.type ?? item.kind} 声明不支持 @${name}。`, annotation.name);
      }
      if (name === 'icon') item.icon = annotation;
      else if (name === 'viewPos') {
        const { view, ...position } = annotation.value;
        if (view !== 'dynamic' && variableKinds.includes(item.kind)) {
          throw new C4Error('变量的 @viewPos 须使用 dynamic 视角。', annotation.name);
        }
        item.viewPos ??= {};
        item.viewPos[view] = position;
      }
      else item[name === 'label' ? 'shortLabel' : name] = annotation.value;
      item.offset = Math.min(item.offset, annotation.offset);
    }
  }

  function path() {
    const first = identifier();
    const parts = [first.value];
    let end = first.end;
    while (accept('.')) {
      const segment = identifier();
      parts.push(segment.value);
      end = segment.end;
    }
    return { ...position(first), end, value: parts.join('.'), parts };
  }

  function unit() {
    const token = identifier();
    let value = token.value;
    if (peek().type === '/' && peek().offset === token.end &&
        tokens[index + 1].offset === peek().end && timeUnits.includes(tokens[index + 1].value)) {
      if (['Bool', 'Text'].includes(value)) throw new C4Error('时间分母只能用于数量单位。', token);
      expect('/');
      value += '/' + identifier().value;
    }
    return { ...position(token), end: tokens[index - 1].end, value };
  }

  const precedence = new Map([
    ['||', 1], ['&&', 2], ['==', 3], ['!=', 3], ['<', 4], ['>', 4], ['<=', 4], ['>=', 4],
    ['+', 5], ['-', 5], ['*', 6], ['/', 6],
  ]);

  function operand() {
    const token = peek();
    const at = position(token);
    if (accept('(')) {
      const inner = expression();
      expect(')');
      return inner;
    }
    if (accept('-') || accept('+') || accept('!')) return { ...at, op: token.value, arg: operand() };
    if (token.type === 'number') {
      index++;
      const number = Number(token.value);
      if (!Number.isFinite(number)) throw new C4Error('数值须为有限数。', token);
      const suffix = peek().type === 'word' && !expressionStops.has(peek().value) &&
        !/[\r\n]/.test(source.slice(token.end, peek().offset)) ? unit() : undefined;
      return { ...at, op: 'literal', value: number, unit: suffix };
    }
    if (token.type === 'string') return { ...at, op: 'literal', value: string() };
    if (accept('true') || accept('false')) return { ...at, op: 'literal', value: token.value === 'true' };
    const ref = path();
    if (!accept('(')) return { ...at, op: 'ref', ref };
    if (!['min', 'max'].includes(ref.value)) throw new C4Error('公式只支持 min(...) 和 max(...) 函数。', ref);
    const args = [expression()];
    while (accept(',')) args.push(expression());
    expect(')');
    return { ...at, op: ref.value, args };
  }

  function expression(minimum = 1) {
    let left = operand();
    while (peek().type === peek().value && precedence.get(peek().value) >= minimum) {
      const operator = tokens[index++];
      const right = expression(precedence.get(operator.value) + 1);
      left = { ...position(operator), op: operator.value, left, right };
    }
    return left;
  }

  function readVariable(start, inScope, annotations) {
    const role = start.value === 'cloud' ? identifier() : undefined;
    if (role && !['input', 'source', 'sink'].includes(role.value)) {
      throw new C4Error('云朵类型须为 input、source 或 sink。', role);
    }
    const item = declare(start, identifier(), start.value, inScope);
    applyAnnotations(item, annotations, ['viewPos']);
    item.name = optionalString() ?? item.id;
    item.role = role?.value;
    expect(':');
    item.unit = unit();
    if (!role || role.value === 'input') {
      expect('=');
      item.expression = expression();
    }
    if (['aux', 'flow'].includes(item.kind) && accept('via')) item.relation = path();
    item.end = tokens[index - 1].end;
  }

  function readVariableConnection(start, inScope) {
    const item = declare(start, identifier(), start.value, inScope);
    item.name = optionalString() ?? item.id;
    item.from = path();
    expect('->');
    item.to = path();
    if (item.kind === 'transfer') {
      expect('at');
      item.rate = path();
    } else {
      expect('=');
      item.expression = expression();
      if (accept('when')) item.guard = expression();
    }
    if (accept('via')) item.relation = path();
    item.end = tokens[index - 1].end;
  }

  function readLoop(start, inScope) {
    const item = declare(start, identifier(), 'loop', inScope);
    item.name = optionalString() ?? item.id;
    const type = identifier();
    if (!['balancing', 'reinforcing'].includes(type.value)) expected('balancing 或 reinforcing', type);
    item.type = type.value;
    expect('{');
    item.variables = [path()];
    while (accept('->')) item.variables.push(path());
    expect('}');
    item.end = tokens[index - 1].end;
  }

  function readAction(start, inScope) {
    const item = declare(start, identifier(), 'action', inScope);
    item.name = optionalString() ?? item.id;
    item.target = path();
    expect('=');
    item.expression = expression();
    expect('for');
    item.duration = expression();
    item.end = tokens[index - 1].end;
  }

  function block(read) {
    expect('{');
    while (!accept('}')) {
      if (peek().type === 'eof') expected('闭合花括号「}」');
      read();
    }
  }

  function bind(inScope, item) {
    const previous = inScope.names.get(item.id);
    if (previous) {
      const describe = binding => binding.kind === 'import'
        ? `${binding.target.value} 中的 ${binding.name}` : `${binding.kind} ${binding.id}`;
      throw new C4Error(
        `当前作用域中的 ID ${item.id} 同时绑定到 ${describe(previous)} 和 ${describe(item)}。请更换 ID 或给导入项添加 as 别名。`,
        item, [{ ...previous, label: '首次绑定' }],
      );
    }
    inScope.names.set(item.id, item);
    return item;
  }

  function declaration(start, id, kind, inScope) {
    return {
      ...position(start), end: id.end, id: id.value, kind, scope: inScope,
      sourcePath: [inScope.owner?.sourcePath, id.value].filter(Boolean).join('.'),
    };
  }

  function declare(start, id, kind, inScope) {
    return bind(inScope, declaration(start, id, kind, inScope));
  }

  function readImport(start, inScope) {
    const external = accept('external');
    if (external && inScope !== file.scope) {
      throw new C4Error('import external 只允许在文件顶层导入系统。请把该导入移到文件顶层。', start);
    }
    expect('{', '命名导入列表，例如 import { inventory } from "./services.c4"');
    const bindings = [];
    do {
      const name = identifier();
      const alias = accept('as') ? identifier() : name;
      bindings.push({ ...position(name), end: alias.end, id: alias.value, name: name.value, kind: 'import', external });
    } while (accept(','));
    expect('}');
    expect('from');
    const target = take('string', '相对 .c4 文件路径');
    if (!target.value.endsWith('.c4') || /[\\:\u0000-\u001f*?]/.test(target.value) || target.value.startsWith('/')) {
      throw new C4Error(`导入路径 ${JSON.stringify(target.value)} 无效。请使用以 .c4 结尾、以 / 分隔的相对路径。`, target);
    }
    for (const item of bindings) bind(inScope, { ...item, target, scope: inScope });
  }

  function readElement(start, kind, id, title, inScope, external, annotations) {
    const allowed = inScope === file.scope ? elementKinds : childKinds[inScope.owner.kind];
    if (!allowed?.includes(kind) || (external && (inScope !== file.scope || kind !== 'system'))) {
      throw new C4Error(
        `${inScope.owner?.kind ?? '文件顶层'} 中不能声明 ${external ? 'external ' : ''}${kind}。请将它移到允许该类型的作用域。`,
        start,
      );
    }
    const item = declare(start, id, kind, inScope);
    applyAnnotations(item, annotations, ['pos', 'size', 'viewPos', 'icon']);
    item.name = title ?? string();
    item.description = optionalString();
    item.external = external;
    item.methods = [];
    if (['container', 'component'].includes(kind) && accept('tech')) item.tech = string();
    if (!external && inScope === file.scope) file.exports.set(item.id, item);
    if (peek().type === '{') {
      item.members = scope(item, inScope);
      block(() => readStatement(item.members));
    }
    item.end = tokens[index - 1].end;
  }

  function readRelation(start, inScope, annotations) {
    const item = declare(start, identifier(), 'rel', inScope);
    applyAnnotations(item, annotations, ['path', 'route', 'label']);
    if (item.path && item.route) {
      const last = [...annotations.values()].filter(annotation => ['path', 'route'].includes(annotation.name.value)).at(-1);
      throw new C4Error('同一关系只能选择 @path 或 @route 中的一种走线。', last.name);
    }
    item.from = path();
    expect('->');
    item.to = path();
    item.label = string();
    if (accept('via')) item.protocol = string();
    item.async = accept('async');
    item.end = tokens[index - 1].end;
  }

  function readNode(inScope) {
    const start = peek();
    expect('node');
    const item = declare(start, identifier(), 'node', inScope);
    item.name = string();
    if (accept('tech')) item.tech = string();
    item.members = scope(item, inScope);
    block(() => {
      const entry = peek();
      if (!accept('instance')) return readNode(item.members);
      const instance = declare(entry, identifier(), 'instance', item.members);
      expect('of');
      instance.target = path();
      instance.end = instance.target.end;
    });
    item.end = tokens[index - 1].end;
  }

  function readView(start, id, title, inScope, annotations) {
    const item = declare(start, id, 'view', inScope);
    item.type = start.value;
    applyAnnotations(item, annotations, item.type === 'deployment' ? [] : ['frame']);
    item.name = title;
    expect('of');
    item.focus = path();
    if (item.type === 'deployment') {
      expect('in');
      const environment = identifier();
      item.environment = { ...position(environment), value: environment.value, parts: [environment.value] };
    }
    item.end = tokens[index - 1].end;
  }

  function readStatement(inScope) {
    const annotations = readAnnotations();
    const start = identifier();
    const kind = start.value;
    const top = inScope === file.scope;
    if (kind !== 'rel' && !variableKinds.includes(kind) && kind !== 'external' && !elementKinds.includes(kind) &&
        !(top && Object.hasOwn(viewKinds, kind))) applyAnnotations({ kind }, annotations);
    if (kind === 'dynamic') throw new C4Error('dynamic 步骤图已移除。使用要素下的变量与连接生成系统动态。', start);
    if (variableKinds.includes(kind) && !top && (!inScope.owner.external || kind === 'cloud')) return readVariable(start, inScope, annotations);
    if (kind === 'method' && ['class', 'interface'].includes(inScope.owner?.kind)) {
      inScope.owner.methods.push(string());
      return;
    }
    if (inScope.owner?.external || (!top && !Object.hasOwn(childKinds, inScope.owner.kind) &&
        !['transfer', 'update', 'loop', 'action'].includes(kind))) {
      throw new C4Error(`${inScope.owner.kind} ${inScope.owner.id} 中不能声明 ${kind}。`, start);
    }
    if (kind === 'transfer' || kind === 'update') return readVariableConnection(start, inScope);
    if (kind === 'loop') return readLoop(start, inScope);
    if (kind === 'action') return readAction(start, inScope);
    if (kind === 'import') return readImport(start, inScope);
    if (kind === 'rel') return readRelation(start, inScope, annotations);
    if (kind === 'environment' && top) {
      const item = declare(start, identifier(), kind, inScope);
      item.name = string();
      item.members = scope(item, inScope);
      block(() => readNode(item.members));
      item.end = tokens[index - 1].end;
      return;
    }
    if (kind === 'external') {
      expect('system');
      return readElement(start, 'system', identifier(), undefined, inScope, true, annotations);
    }
    if (elementKinds.includes(kind) || (top && Object.hasOwn(viewKinds, kind))) {
      const id = identifier();
      const title = optionalString();
      if (top && Object.hasOwn(viewKinds, kind) && (!elementKinds.includes(kind) || peek().type === 'word' && peek().value === 'of')) {
        return readView(start, id, title, inScope, annotations);
      }
      return readElement(start, kind, id, title, inScope, false, annotations);
    }
    throw new C4Error(`此处不能声明 ${kind}。workspace 文件头写在第一条且无需花括号。`, start);
  }

  if (accept('workspace')) {
    file.workspace = declare(tokens[0], identifier(), 'workspace', file.scope);
    file.workspace.name = string();
    file.workspace.end = tokens[index - 1].end;
    if (peek().type === '{') expected('文件顶层声明，workspace 文件头无需花括号');
  }
  while (peek().type !== 'eof') readStatement(file.scope);
  return file;
}

module.exports = { C4Error, position, parseFile, childKinds, elementKinds, variableKinds, timeUnits, viewKinds };
