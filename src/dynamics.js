'use strict';

const { C4Error, position, variableKinds } = require('./syntax');
const { evaluate } = require('../media/simulation');

const hour = new Map([['ms', 1 / 3600000], ['s', 1 / 3600], ['min', 1 / 60], ['h', 1], ['d', 24]]);
const number = { kind: 'number', dimensions: [], scale: 1 };
const bool = { kind: 'boolean' };
const string = { kind: 'string' };

function product(a, b, direction) {
  const dimensions = new Map(a.dimensions);
  for (const [key, exponent] of b.dimensions) dimensions.set(key, (dimensions.get(key) ?? 0) + direction * exponent);
  return { kind: 'number', dimensions: [...dimensions].filter(([, power]) => power).sort(), scale: 1 };
}

const duration = { ...number, dimensions: [[':time', 1]] };

function quantity(name) {
  if (name === 'Bool') return bool;
  if (name === 'Text') return string;
  if (!name || name === 'Ratio') return number;
  const [base, per] = name.split('/');
  const unit = hour.has(base) ? { ...duration, scale: hour.get(base) } :
    { ...number, dimensions: [[base, 1]] };
  return per ? { ...product(unit, duration, -1), scale: unit.scale / hour.get(per) } : unit;
}

function requireType(actual, expected, location, message) {
  if (actual.kind !== expected.kind || JSON.stringify(actual.dimensions) !== JSON.stringify(expected.dimensions)) {
    throw new C4Error(message, location);
  }
}

function numeric(type, location) {
  if (type.kind !== 'number') throw new C4Error('此处需要数值。', location);
}

function compileExpression(node, reference) {
  const { op } = node;
  if (op === 'literal') {
    const type = typeof node.value === 'boolean' ? bool : typeof node.value === 'string' ? string : quantity(node.unit?.value);
    if (node.unit) numeric(type, node.unit);
    const value = type.kind === 'number' ? node.value * type.scale : node.value;
    if (type.kind === 'number' && !Number.isFinite(value)) throw new C4Error('换算后的数值须为有限数。', node);
    return { type, expression: { op, value } };
  }
  if (op === 'ref') {
    const variable = reference(node.ref);
    return { type: variable.type, expression: { op, id: variable.id } };
  }
  if (node.arg) {
    const { type, expression: arg } = compileExpression(node.arg, reference);
    if (op === '!') requireType(type, bool, node, '逻辑运算需要 Bool。');
    else numeric(type, node);
    return { type, expression: { op, arg } };
  }
  if (node.args) {
    const args = node.args.map(arg => compileExpression(arg, reference));
    const type = args[0].type;
    numeric(type, node);
    for (const arg of args) requireType(arg.type, type, node, 'min/max 的参数须具有相同量纲。');
    return { type, expression: { op, args: args.map(arg => arg.expression) } };
  }
  const left = compileExpression(node.left, reference);
  const right = compileExpression(node.right, reference);
  const expression = { op, left: left.expression, right: right.expression };
  if (['&&', '||'].includes(op)) {
    requireType(left.type, bool, node, '逻辑运算需要 Bool。');
    requireType(right.type, bool, node, '逻辑运算需要 Bool。');
    return { type: bool, expression };
  }
  if (op === '*' || op === '/') {
    numeric(left.type, node);
    numeric(right.type, node);
    return { type: product(left.type, right.type, op === '*' ? 1 : -1), expression };
  }
  requireType(left.type, right.type, node, '运算两侧的类型和量纲须一致。');
  if (!['==', '!='].includes(op)) numeric(left.type, node);
  return { type: ['+', '-'].includes(op) ? left.type : bool, expression };
}

function fixedValue(node, expected, message) {
  const result = compileExpression(node, ref => {
    throw new C4Error('这里使用字面量或只含字面量的算式。', ref);
  });
  requireType(result.type, expected, node, message);
  const value = evaluate(result.expression, new Map());
  if (expected.kind === 'number' && !Number.isFinite(value)) throw new C4Error('数值须为有限数。', node);
  return value;
}

// A missing dependency is neutral. An ambiguous sign propagates as unknown.
function polarity(expression, id, constants) {
  function sign(node) {
    if (node.op === 'ref') return node.id === id ? '+' : undefined;
    if (node.op === 'literal') return undefined;
    if (node.arg) {
      const inner = sign(node.arg);
      return node.op === '-' ? flip(inner) : node.op === '!' && inner ? '?' : inner;
    }
    if (node.args) return combine(node.args.map(sign));
    const left = sign(node.left), right = sign(node.right);
    if (node.op === '+') return combine([left, right]);
    if (node.op === '-') return combine([left, flip(right)]);
    if (node.op === '*' || node.op === '/') {
      if (left && !right) return scaled(left, node.right);
      if (right && !left && node.op === '*') return scaled(right, node.left);
    }
    return left || right ? '?' : undefined;
  }
  function flip(value) {
    return value === '+' ? '-' : value === '-' ? '+' : value;
  }
  function combine(values) {
    const signs = new Set(values.filter(Boolean));
    return signs.size > 1 ? '?' : signs.values().next().value;
  }
  function scaled(value, node) {
    const factor = evaluate(node, constants);
    return Number.isFinite(factor) && factor !== 0 ? (factor < 0 ? flip(value) : value) : '?';
  }
  return sign(expression) ?? '?';
}

function compileDynamics(items, links, resolveVariable, resolveRelation, matchesRelation) {
  const variables = new Map();
  const connections = [];
  const transfers = [];
  const updates = [];
  const constants = new Map();
  const calculated = new Map();
  const order = [];

  function variable(item) {
    if (variables.has(item)) return variables.get(item);
    const placement = items.get(item);
    const type = quantity(item.unit.value);
    if (['stock', 'flow'].includes(item.kind) || ['source', 'sink'].includes(item.role)) numeric(type, item.unit);
    if (item.kind === 'flow' && !item.unit.value.includes('/')) {
      throw new C4Error('流量需要数量/时间单位，例如 item/h。', item.unit);
    }
    const value = {
      ...position(item), ...placement, name: item.name, kind: item.kind, role: item.role,
      viewPos: item.viewPos,
      unit: item.unit.value, scale: type.scale, valueType: type.kind, type,
    };
    variables.set(item, value);
    if (item.expression && !['aux', 'flow'].includes(item.kind)) {
      value.initial = fixedValue(item.expression, type, `初始值需要 ${value.unit}。`);
      if (item.kind === 'constant') constants.set(value.id, value.initial);
    }
    return value;
  }

  function ref(reference, owner, kinds = variableKinds) {
    return variable(resolveVariable(reference, owner, kinds));
  }

  function readable(reference, owner) {
    const result = ref(reference, owner);
    if (result.role === 'source' || result.role === 'sink') {
      throw new C4Error('数量来源和去向用作 transfer 端点。公式可读取 cloud input。', reference);
    }
    return result;
  }

  function connect(from, to, id, kind, label, source, sign, relation) {
    const connection = {
      ...position(source), id, kind, label, from: from.id, to: to.id, polarity: sign, relation: relation?.id,
    };
    connections.push(connection);
    return id;
  }

  function mappedRelation(from, to, relation) {
    return relation && matchesRelation(relation, from.owner, to.owner) ? relation : undefined;
  }

  for (const item of items.keys()) variable(item);
  for (const [item, target] of variables) {
    if (!['flow', 'aux'].includes(item.kind)) continue;
    const inputs = new Set();
    const result = compileExpression(item.expression, reference => {
      const source = readable(reference, item);
      inputs.add(source);
      return source;
    });
    requireType(result.type, target.type, item.expression, `公式结果需要 ${target.unit}。`);
    target.expression = result.expression;
    calculated.set(target, [...inputs]);
    const relation = item.relation && resolveRelation(item);
    let mapped = false;
    for (const source of inputs) {
      const match = mappedRelation(source, target, relation);
      mapped ||= !!match;
      const sign = polarity(result.expression, source.id, constants);
      connect(source, target, `formula:${source.id}:${target.id}`, 'formula', '计算依赖', item, sign, match);
    }
    if (relation && !mapped) throw new C4Error('via 关系的方向和端点须覆盖至少一条公式依赖。', item.relation);
  }

  const visiting = new Set(), visited = new Set();
  function visit(target) {
    if (!calculated.has(target) || visited.has(target)) return;
    if (visiting.has(target)) throw new C4Error(`公式 ${target.id} 形成即时计算循环。反馈可以通过存量随时间累积。`, target);
    visiting.add(target);
    for (const input of calculated.get(target)) visit(input);
    visiting.delete(target);
    visited.add(target);
    order.push(target.id);
  }
  for (const target of calculated.keys()) visit(target);
  const byId = new Map([...variables.values()].map(target => [target.id, target]));
  const initial = new Map([...variables.values()].filter(target => target.initial !== undefined)
    .map(target => [target.id, target.initial]));
  for (const id of order) {
    const target = byId.get(id);
    const value = evaluate(target.expression, initial);
    if (target.valueType === 'number' && !Number.isFinite(value)) throw new C4Error('公式的初始结果须为有限数。', target);
    if (target.kind === 'flow' && value < 0) throw new C4Error('流量的初始结果须为非负数。', target);
    initial.set(id, value);
  }

  const loops = [];
  for (const [item, id] of links) {
    if (item.kind !== 'transfer' && item.kind !== 'update') continue;
    const relation = item.relation && resolveRelation(item);
    if (item.kind === 'transfer') {
      const from = ref(item.from, item, ['stock', 'cloud']);
      const to = ref(item.to, item, ['stock', 'cloud']);
      const rate = ref(item.rate, item, ['flow']);
      if (from.kind !== 'stock' && from.role !== 'source') throw new C4Error('转移来源须为存量或 cloud source。', item.from);
      if (to.kind !== 'stock' && to.role !== 'sink') throw new C4Error('转移去向须为存量或 cloud sink。', item.to);
      if (from === to || (from.kind !== 'stock' && to.kind !== 'stock')) {
        throw new C4Error('转移需要不同端点，至少一端为存量。', item);
      }
      requireType(to.type, from.type, item.to, '转移两端的数量单位须具有相同量纲。');
      requireType(rate.type, product(from.type, duration, -1), item.rate, '流量单位须为端点的数量除以时间。');
      if (relation && !mappedRelation(from, to, relation)) {
        throw new C4Error('via 关系的方向和端点须覆盖数量流动的两端。', item.relation);
      }
      const edges = [connect(from, to, `transfer:${id}`, 'transfer', item.name, item, undefined, relation)];
      if (from.kind === 'stock') edges.push(connect(rate, from, `outflow:${id}`, 'outflow', '流出', item, '-'));
      if (to.kind === 'stock') edges.push(connect(rate, to, `inflow:${id}`, 'inflow', '流入', item, '+'));
      transfers.push({ from: from.id, to: to.id, rate: rate.id, edges });
    } else {
      const from = readable(item.from, item);
      const to = ref(item.to, item, ['state']);
      const read = reference => readable(reference, item);
      const result = compileExpression(item.expression, read);
      const guard = item.guard && compileExpression(item.guard, read);
      requireType(result.type, to.type, item.expression, `更新结果需要 ${to.unit}。`);
      if (guard) requireType(guard.type, bool, item.guard, 'when 条件需要 Bool。');
      if (relation && !mappedRelation(from, to, relation)) {
        throw new C4Error('via 关系的方向和端点须覆盖状态更新。', item.relation);
      }
      const edge = connect(from, to, `update:${id}`, 'update', item.name, item, undefined, relation);
      updates.push({ from: from.id, to: to.id, expression: result.expression, guard: guard?.expression, edge });
    }
  }

  for (const [item, id] of links) {
    if (item.kind !== 'loop') continue;
    const chain = item.variables.map(reference => ref(reference, item));
    if (chain.length < 2 || chain[0] !== chain.at(-1) || new Set(chain.slice(0, -1)).size !== chain.length - 1) {
      throw new C4Error('回路须沿有向连接闭合，中间变量须各出现一次。', item);
    }
    const edges = chain.slice(1).map((to, i) => {
      const candidates = connections.filter(edge => edge.from === chain[i].id && edge.to === to.id && edge.kind !== 'transfer');
      if (candidates.length !== 1) throw new C4Error('回路中的相邻变量须有唯一的有向影响连接。', item.variables[i + 1]);
      return candidates[0];
    });
    const verified = edges.every(edge => edge.polarity === '+' || edge.polarity === '-');
    if (verified && (edges.filter(edge => edge.polarity === '-').length % 2 === 1) !== (item.type === 'balancing')) {
      throw new C4Error('回路类型与连接极性不符。负向连接为奇数时是平衡回路，为偶数时是增强回路。', item);
    }
    loops.push({ ...position(item), id, name: item.name, type: item.type,
      verified, variables: chain.map(value => value.id), connections: edges.map(edge => edge.id) });
  }

  const actions = [];
  for (const [item, id] of links) {
    if (item.kind !== 'action') continue;
    const input = ref(item.target, item, ['cloud']);
    if (input.role !== 'input') throw new C4Error('动作须指向 cloud input。', item.target);
    const value = fixedValue(item.expression, input.type, `动作的输入值需要 ${input.unit}。`);
    const hours = fixedValue(item.duration, duration, '动作的播放范围需要时间单位。');
    if (hours <= 0) throw new C4Error('动作的播放范围须为正数。', item.duration);
    actions.push({ id, name: item.name, input: input.id, value, hours });
  }
  return { variables: [...variables.values()].map(({ type, ...value }) => value), connections, transfers, updates, order, loops, actions };
}

module.exports = { compileDynamics };
