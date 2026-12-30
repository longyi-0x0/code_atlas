'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { buildDiagrams } = require('../src/diagram');
const { C4Error } = require('../src/model');
const { create } = require('../media/simulation');
const { prepare, project, visibleLinks, rect } = require('../media/atlas');

const filename = require.resolve('../C4Explorer/Inventory.c4');
const inventory = fs.readFileSync(filename, 'utf8');

test('cloud inputs share the same stock and the balancing loop maps into both graphs', () => {
  const model = buildDiagrams(inventory, { filename });
  const graph = model.variableGraph;
  const view = model.views.find(view => view.type === 'variables');
  assert.equal(view.scene.wide.nodes.length, graph.variables.length);
  assert.equal(model.atlas.wide.nodes.some(node => node.kind === 'stock'), false);
  const pipes = view.scene.wide.edges.flatMap(edge => edge.relations).filter(edge => edge.kind === 'pipe');
  assert.deepEqual(pipes.map(edge => [edge.from, edge.to]).sort(), [
    ['orders.stock.onHand', 'orders.stock.shipping'],
    ['orders.stock.restocking', 'orders.stock.onHand'],
    ['orders.stock.shipping', 'market.delivered'],
    ['supplier.goods', 'orders.stock.restocking'],
  ]);
  const [loop] = graph.loops;
  assert.equal(loop.verified, true);
  assert.deepEqual(loop.connections.map(id => graph.connections.find(edge => edge.id === id).polarity), ['-', '+', '+']);

  const simulation = create(graph);
  const start = simulation.initial();
  const demand = simulation.input(start, 'market.demand', 10);
  assert.equal(demand.time, 0);
  assert.equal(demand.values.get('orders.stock.onHand'), 100);
  assert.deepEqual([...demand.relations], ['request', 'deliver']);
  const firstHour = simulation.advance(demand, 1);
  assert.ok(Math.abs(firstHour.values.get('orders.stock.onHand') - 92.13) < 0.02);
  assert.ok(firstHour.relations.has('restock'));
  assert.ok(loop.connections.every(id => firstHour.activeConnections.has(id)));
  const nextDemand = simulation.input(firstHour, 'market.demand', 20);
  assert.equal(nextDemand.values.get('orders.stock.onHand'), firstHour.values.get('orders.stock.onHand'));
  assert.ok(simulation.advance(nextDemand, 1).values.get('orders.stock.onHand') < firstHour.values.get('orders.stock.onHand'));
  const recovery = simulation.input(nextDemand, 'market.demand', 0);
  assert.ok(simulation.advance(recovery, 1).values.get('orders.stock.onHand') > firstHour.values.get('orders.stock.onHand'));
  assert.deepEqual(simulation.advance(demand, 1), firstHour);
  assert.equal(start.values.get('market.demand'), 0);
});

test('a shared flow variable places a distinct valve on each material pipe', () => {
  const model = buildDiagrams(`system systemModel "Model" {
    cloud source supply: L
    stock left: L = 1 L
    stock right: L = 2 L
    flow valveRate: L/h = 1 L/h
    transfer a supply -> left at valveRate
    transfer b supply -> right at valveRate
  }`);
  const scene = model.views.find(view => view.type === 'variables').scene.wide;
  const valves = scene.nodes.filter(node => node.variableId === 'systemModel.valveRate');
  assert.equal(valves.length, 2);
  const pipes = scene.edges.flatMap(edge => edge.relations).filter(edge => edge.kind === 'pipe');
  for (const valve of valves) {
    assert.equal(valve.parent, 'systemModel');
    assert.equal(pipes.filter(edge => edge.from === valve.id).length, 1);
    assert.equal(pipes.filter(edge => edge.to === valve.id).length, 1);
  }
});

test('variables and flows keep their architecture owners and ancestor boundaries in both layouts', () => {
  const model = buildDiagrams(`
    external system market "Market" { cloud input demand: item/h = 0 item/h }
    system orders "Orders" {
      stock backlog: item = 5 item
      container stock "Inventory" {
        stock available: item = 100 item
        component picking "Picking" { flow dispatch: item/h = market.demand }
        component receiving "Receiving"
      }
    }
    transfer shipment orders.stock.available -> orders.backlog at orders.stock.picking.dispatch
  `);
  const view = model.views.find(view => view.type === 'variables');
  for (const scene of Object.values(view.scene)) {
    const groups = new Map(scene.groups.map(group => [group.id, group]));
    assert.deepEqual([...groups.keys()].sort(), ['market', 'orders', 'orders.stock', 'orders.stock.picking']);
    assert.equal(groups.get('orders.stock').parent, 'orders');
    assert.equal(groups.get('orders.stock.picking').parent, 'orders.stock');
    for (const item of [...scene.groups.filter(group => group.parent), ...scene.nodes]) {
      const outer = rect(groups.get(item.parent));
      const inner = rect(item);
      assert.ok(inner.left > outer.left && inner.right < outer.right, item.id);
      assert.ok(inner.top > outer.top && inner.bottom < outer.bottom, item.id);
      if (item.variable) assert.equal(item.parent, item.owner);
    }
    const atlas = prepare(scene, { x: 600, y: 400, width: 1200, height: 800 });
    const links = visibleLinks(atlas, project(atlas, atlas.home).boxes);
    assert.ok(links.some(link => link.from === 'market.demand' && link.to === 'orders.stock.picking.dispatch'));
    assert.ok(links.some(link => link.from === 'orders.stock.picking.dispatch' && link.to === 'orders.backlog'));
  }
});

test('an action sets its declared input and continues from the existing stock', () => {
  const simulation = buildDiagrams(inventory, { filename }).variableGraph;
  const runner = create(simulation);
  const [demand, surge, stop] = simulation.actions;
  assert.deepEqual(simulation.actions.map(action => action.hours), [4, 4, 6]);
  const afterDemand = runner.advance(runner.start(runner.initial(), demand), 1);
  const afterSurge = runner.start(afterDemand, surge);
  assert.equal(afterSurge.time, 1);
  assert.equal(afterSurge.values.get('market.demand'), 20);
  assert.equal(afterSurge.values.get('orders.stock.onHand'), afterDemand.values.get('orders.stock.onHand'));
  const afterStop = runner.start(afterSurge, stop);
  assert.equal(afterStop.values.get('orders.stock.shipping'), 0);
  assert.ok(afterStop.values.get('orders.stock.restocking') > 0);
});

test('order submissions accumulate during a payment outage and drain after recovery', () => {
  const filename = require.resolve('../C4Explorer/Orders.c4');
  const graph = buildDiagrams(fs.readFileSync(filename, 'utf8'), { filename }).variableGraph;
  const simulation = create(graph);
  const actions = new Map(graph.actions.map(action => [action.id, action]));
  const play = (frame, id) => {
    const action = actions.get(id);
    let current = simulation.start(frame, action);
    for (let elapsed = 0; elapsed < action.hours * 10; elapsed++) {
      current = simulation.advance(current, 0.1);
    }
    return current;
  };

  const normal = play(simulation.initial(), 'normalOrders');
  assert.ok(normal.values.get('orders.payment.charging') > 0);
  assert.ok(normal.values.get('orders.events.notifying') > 0);
  const outage = play(normal, 'paymentOutage');
  assert.equal(outage.values.get('orders.payment.charging'), 0);
  assert.ok(outage.values.get('orders.order.awaitingPayment') > normal.values.get('orders.order.awaitingPayment') + 30);
  const stopped = simulation.start(outage, actions.get('stopOrders'));
  const recovered = play(stopped, 'paymentRecovery');
  assert.ok(recovered.values.get('orders.order.awaitingPayment') < outage.values.get('orders.order.awaitingPayment'));
  assert.ok(recovered.values.get('orders.events.notifying') > 0);
  assert.ok(recovered.relations.has('orders.charge'));
  assert.ok(recovered.relations.has('orders.notify'));
});

test('a named external import exposes clouds and rates conserve quantity with converted time units', () => {
  const graph = buildDiagrams(`
    import external { source as upstream } from "./source.c4"
    system tanks "Tanks" {
      stock a: L = 24 L
      stock b: L = 5 L
      flow pump: L/h = upstream.speed
      transfer pipe a -> b at pump
    }
  `, { readFile: () => 'system source "Source" { cloud input speed: L/min = 0 L/min stock hidden: L = 0 L }' }).variableGraph;
  assert.ok(!graph.variables.some(variable => variable.id === 'upstream.hidden'));
  const simulation = create(graph);
  const start = simulation.input(simulation.initial(), 'upstream.speed', 0.25);
  const next = simulation.advance(start, 20 / 60);
  assert.equal(next.values.get('tanks.pump'), 15);
  assert.equal(next.values.get('tanks.a'), 19);
  assert.equal(next.values.get('tanks.b'), 10);
});

test('a variable connection updates discrete state and rejects conflicting updates atomically', () => {
  const source = `system orders "Orders" {
    cloud input paid: Bool = false
    state status: Text = "pending"
    aux ready: Bool = status == "paid"
    update accept paid -> status = "paid" when paid
  }`;
  const simulation = create(buildDiagrams(source).variableGraph);
  const start = simulation.initial();
  const next = simulation.input(start, 'orders.paid', true);
  assert.equal(next.values.get('orders.status'), 'paid');
  assert.equal(next.values.get('orders.ready'), true);
  assert.ok(next.activeConnections.has('update:orders.accept'));
  const conflicting = create(buildDiagrams(source.replace('update accept',
    'update reject paid -> status = "rejected" when paid\n    update accept')).variableGraph);
  const previous = conflicting.initial();
  assert.throws(() => conflicting.input(previous, 'orders.paid', true), /同时收到不同的状态值/);
  assert.equal(previous.values.get('orders.status'), 'pending');
});

test('reinforcing feedback through a stock is valid while inconsistent graphs have diagnostics', () => {
  const graph = buildDiagrams(`system bank "Bank" {
    cloud source interest: yuan
    stock balance: yuan = 100 yuan
    constant term: h = 10 h
    flow yield: yuan/h = balance / term
    transfer accrue interest -> balance at yield
    loop growth reinforcing { balance -> yield -> balance }
  }`).variableGraph;
  assert.equal(graph.loops[0].verified, true);
  for (const [source, pattern] of [
    [inventory.replace('balancing', 'reinforcing'), /极性不符/],
    [inventory.replace('restocking -> orders.stock.onHand', 'restocking -> orders.stock.target'), /闭合/],
    [inventory.replace('at orders.stock.shipping', 'at orders.stock.responseTime'), /需要 flow/],
    [inventory.replace('shortage / responseTime', 'shortage'), /公式结果需要 item\/h/],
    ['system x "X" { aux a: Ratio = b aux b: Ratio = a }', /即时计算循环/],
    ['system x "X" { aux a: Ratio = 1 / 0 }', /初始结果须为有限数/],
    [inventory.replace('10 item/h for 4 h', '10 item/h for 0 h'), /播放范围须为正数/],
    [inventory.replace('market.demand = 10 item/h for 4 h', 'market.delivered = 10 item for 4 h'), /须指向 cloud input/],
  ]) {
    assert.throws(() => buildDiagrams(source), error => error instanceof C4Error && pattern.test(error.message));
  }
});
