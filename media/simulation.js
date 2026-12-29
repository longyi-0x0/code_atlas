'use strict';

const AtlasSimulation = (() => {
  const formatter = new Intl.NumberFormat('zh-CN', { maximumSignificantDigits: 6 });

  function display(variable, value) {
    if (value === undefined) return variable.unit;
    if (typeof value !== 'number') return String(value);
    const formatted = formatter.format(value / variable.scale);
    return variable.unit === 'Ratio' ? formatted : formatted + ' ' + variable.unit;
  }

  function evaluate(expression, values) {
    const { op } = expression;
    if (op === 'literal') return expression.value;
    if (op === 'ref') return values.get(expression.id);
    if (expression.arg) {
      const value = evaluate(expression.arg, values);
      if (op === '!') return !value;
      return op === '-' ? -value : value;
    }
    if (expression.args) return Math[op](...expression.args.map(arg => evaluate(arg, values)));
    const left = evaluate(expression.left, values);
    if (op === '&&') return left && evaluate(expression.right, values);
    if (op === '||') return left || evaluate(expression.right, values);
    const right = evaluate(expression.right, values);
    switch (op) {
      case '+': return left + right;
      case '-': return left - right;
      case '*': return left * right;
      case '/': return left / right;
      case '==': return left === right;
      case '!=': return left !== right;
      case '<': return left < right;
      case '>': return left > right;
      case '<=': return left <= right;
      case '>=': return left >= right;
    }
  }

  function create(model) {
    const declarations = new Map(model.variables.map(variable => [variable.id, variable]));
    const stocks = model.variables.filter(variable => variable.kind === 'stock');
    const formulas = model.order.map(id => declarations.get(id));
    const influences = model.connections.filter(edge => edge.kind === 'formula');
    const connections = new Map(model.connections.map(edge => [edge.id, edge]));

    function check(variable, value) {
      if (variable.valueType === 'number') {
        if (!Number.isFinite(value)) throw new Error(`${variable.id} 的值须为有限数。`);
        if (variable.kind === 'flow' && value < 0) throw new Error(`${variable.id} 的流量为负值。请检查公式和方向。`);
      } else if (typeof value !== variable.valueType) {
        throw new Error(`${variable.id} 需要 ${variable.unit} 值。`);
      }
      return value;
    }

    function calculate(values) {
      for (const variable of formulas) values.set(variable.id, check(variable, evaluate(variable.expression, values)));
    }

    function settle(before, values, activeVariables, activeConnections) {
      let previous = before;
      for (let round = 0; round <= 1000; round++) {
        calculate(values);
        const changed = new Set([...values].filter(([id, value]) => value !== previous.get(id)).map(([id]) => id));
        for (const id of changed) activeVariables.add(id);
        for (const edge of influences) {
          if (changed.has(edge.from) && changed.has(edge.to)) activeConnections.add(edge.id);
        }
        const writes = new Map();
        for (const update of model.updates) {
          if (!changed.has(update.from) || (update.guard && !evaluate(update.guard, values))) continue;
          const target = declarations.get(update.to);
          const value = check(target, evaluate(update.expression, values));
          if (writes.has(update.to) && writes.get(update.to) !== value) {
            throw new Error(`${update.to} 同时收到不同的状态值。请检查更新条件。`);
          }
          writes.set(update.to, value);
          activeConnections.add(update.edge);
          activeVariables.add(update.to);
        }
        if (![...writes].some(([id, value]) => value !== values.get(id))) return;
        previous = new Map(values);
        for (const [id, value] of writes) values.set(id, value);
      }
      throw new Error('状态更新在同一时刻反复触发。请检查更新回路。');
    }

    function result(time, values, activeVariables, activeConnections) {
      const owners = new Set([...activeVariables].map(id => declarations.get(id).owner));
      const relations = new Set();
      for (const id of activeConnections) {
        const edge = connections.get(id);
        owners.add(declarations.get(edge.from).owner);
        owners.add(declarations.get(edge.to).owner);
        if (edge.relation) relations.add(edge.relation);
      }
      return { time, values, activeVariables, activeConnections, owners, relations };
    }

    function initial() {
      const values = new Map(model.variables.filter(variable => variable.initial !== undefined)
        .map(variable => [variable.id, variable.initial]));
      calculate(values);
      return result(0, values, new Set(), new Set());
    }

    function lightTransfers(values, activeVariables, activeConnections) {
      for (const transfer of model.transfers) {
        if (values.get(transfer.rate) === 0) continue;
        for (const id of [transfer.from, transfer.rate, transfer.to]) activeVariables.add(id);
        for (const id of transfer.edges) activeConnections.add(id);
      }
    }

    function input(frame, id, value) {
      const cloud = declarations.get(id);
      if (cloud?.role !== 'input') throw new Error('请选择一个输入云朵。');
      return setInput(frame, cloud, cloud.valueType === 'number' ? value * cloud.scale : value);
    }

    function setInput(frame, cloud, value) {
      const id = cloud.id;
      const values = new Map(frame.values);
      values.set(id, check(cloud, value));
      const activeVariables = new Set([id]), activeConnections = new Set();
      settle(frame.values, values, activeVariables, activeConnections);
      lightTransfers(values, activeVariables, activeConnections);
      return result(frame.time, values, activeVariables, activeConnections);
    }

    function derivative(values, activeVariables, activeConnections) {
      calculate(values);
      lightTransfers(values, activeVariables, activeConnections);
      const net = new Map(stocks.map(({ id }) => [id, 0]));
      for (const { from, to, rate } of model.transfers) {
        const amount = values.get(rate);
        if (net.has(from)) net.set(from, net.get(from) - amount);
        if (net.has(to)) net.set(to, net.get(to) + amount);
      }
      return net;
    }

    function advance(frame, hours) {
      if (!Number.isFinite(hours) || hours <= 0 || !Number.isFinite(frame.time + hours) || frame.time + hours === frame.time) {
        throw new Error('模拟步长须为可推进时钟的正数。');
      }
      const activeVariables = new Set(), activeConnections = new Set();
      function offset(net, fraction) {
        const values = new Map(frame.values);
        for (const stock of stocks) {
          const value = frame.values.get(stock.id) + fraction * hours * net.get(stock.id);
          values.set(stock.id, check(stock, value));
        }
        return values;
      }
      // Fourth-order Runge–Kutta integrates all stocks against the same state.
      const a = derivative(new Map(frame.values), activeVariables, activeConnections);
      const b = derivative(offset(a, 0.5), activeVariables, activeConnections);
      const c = derivative(offset(b, 0.5), activeVariables, activeConnections);
      const d = derivative(offset(c, 1), activeVariables, activeConnections);
      const average = new Map(stocks.map(({ id }) => [id, (a.get(id) + 2 * b.get(id) + 2 * c.get(id) + d.get(id)) / 6]));
      const values = offset(average, 1);
      settle(frame.values, values, activeVariables, activeConnections);
      lightTransfers(values, activeVariables, activeConnections);
      return result(frame.time + hours, values, activeVariables, activeConnections);
    }

    function start(frame, action) {
      return setInput(frame, declarations.get(action.input), action.value);
    }

    return { initial, input, advance, start };
  }

  return { create, display, evaluate };
})();

if (typeof module !== 'undefined') module.exports = AtlasSimulation;
