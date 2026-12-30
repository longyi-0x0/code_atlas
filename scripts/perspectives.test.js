'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { buildDiagrams } = require('../src/diagram');
const Atlas = require('../media/atlas');
const Navigation = require('../media/navigation');
const { frame } = require('./render-png');

const filename = require.resolve('../C4Explorer/Inventory.c4');
const inventory = fs.readFileSync(filename, 'utf8');
const model = buildDiagrams(inventory, { filename });
const variables = model.views.find(view => view.type === 'variables');
const deployment = model.views.find(view => view.type === 'deployment');
const stages = {
  wide: { x: 600, y: 360, width: 1200, height: 720 },
  tall: { x: 200, y: 340, width: 400, height: 680 },
};

function checkFrame(atlas) {
  const { boxes } = Atlas.project(atlas, atlas.home);
  const screen = Atlas.rect(atlas.stage);
  for (const item of boxes.values()) {
    const box = Atlas.rect(item);
    assert.ok(box.left >= screen.left && box.right <= screen.right && box.top >= screen.top && box.bottom <= screen.bottom, item.node.id);
    for (const other of boxes.values()) if (other !== item) {
      assert.ok(!Atlas.overlaps(box, Atlas.rect(other)), item.node.id + ' and ' + other.node.id);
    }
  }
  return boxes;
}

for (const [orientation, stage] of Object.entries(stages)) {
  const base = model.atlas[orientation];
  test(orientation + ' shows the whole feedback path before opening any owner', () => {
    const scene = Atlas.perspective(base, variables);
    const atlas = Atlas.prepare(scene, stage);
    const boxes = checkFrame(atlas);
    assert.equal(boxes.size, 7);
    assert.ok(!boxes.has('orders.stock.target'));
    assert.ok(!boxes.has('orders'));
    assert.equal(atlas.owners.get('orders.stock').parent, 'orders');
    assert.equal(scene.groups.find(group => group.id === 'orders.stock').name, '订单系统 › 库存服务');
    const links = Atlas.visibleLinks(atlas, boxes);
    const connected = new Set(links.flatMap(link => link.relations.map(r => r.id)));
    const [loop] = model.variableGraph.loops;
    for (const id of loop.variables) assert.ok(boxes.has(id), id);
    for (const id of loop.connections) assert.ok(connected.has(id), id);
    const context = Navigation.neighbourhood(atlas, { node: 'orders.stock.shortage' }, [loop]);
    assert.ok(loop.variables.every(id => context.includes(id)));
    const path = ['supplier.goods', 'orders.stock.restocking', 'orders.stock.onHand', 'orders.stock.shipping', 'market.delivered'];
    const axis = scene.vertical ? 'y' : 'x';
    for (let i = 1; i < path.length; i++) assert.ok(boxes.get(path[i])[axis] > boxes.get(path[i - 1])[axis]);
    const full = Atlas.prepare(Atlas.perspective(base, variables, 'details'), stage);
    assert.equal(checkFrame(full).size, 9);
    assert.equal(full.nodes.get('orders.stock.onHand').x, atlas.nodes.get('orders.stock.onHand').x);
    assert.equal(full.nodes.get('orders.stock.onHand').y, atlas.nodes.get('orders.stock.onHand').y);
  });

  test(orientation + ' deployment starts at hosts and replicas without unrelated systems', () => {
    const scene = Atlas.perspective(base, deployment);
    const boxes = checkFrame(Atlas.prepare(scene, stage));
    assert.equal(boxes.size, 2);
    assert.deepEqual(scene.groups.map(group => group.name).sort(), ['主节点', '备用节点']);
    for (const { node } of boxes.values()) {
      assert.equal(node.sourceId, 'orders.stock');
      const host = scene.groups.find(group => group.id === node.parent);
      assert.ok(Atlas.overlaps(Atlas.rect(host), Atlas.rect(node)));
    }
  });
}

test('a specific variable or replica survives intervening many-to-one projections', () => {
  const structure = Atlas.prepare(model.atlas.wide, stages.wide);
  const dynamic = Atlas.prepare(variables.scene.wide, stages.wide);
  const deployed = Atlas.prepare(deployment.scene.wide, stages.wide);
  const map = (view, subject) => Navigation.landing(structure.nodes, view, subject.owner, subject.variable, subject.instance);
  const original = { node: 'orders.stock.target' };
  const origin = Navigation.subject(dynamic, original);
  const group = map(deployment, origin);
  assert.equal(group.nodes.length, 2);
  const service = map(undefined, Navigation.subject(deployed, { ...group, origin }));
  assert.deepEqual(service, { node: 'orders.stock' });
  const restored = map(variables, Navigation.subject(structure, { ...service, origin }));
  assert.deepEqual(restored, original);
  assert.equal(Navigation.layoutFor(variables, restored), 'details');
  assert.equal(Navigation.layoutFor(variables, { node: 'orders.stock.shortage' }), 'overview');
  const chosen = { node: group.nodes[1] };
  const replica = Navigation.subject(deployed, chosen);
  assert.deepEqual(map(deployment, Navigation.subject(dynamic, { ...map(variables, replica), origin: replica })), chosen);
  assert.equal(map(deployment, { owner: 'market' }), undefined);
});

test('an additional structural level does not change what the dynamic overview exposes', () => {
  const nested = buildDiagrams(inventory.replace('    stock onHand', '    component core "Core" {\n    stock onHand')
    .replace('  }\n}\n\nrel request', '    }\n  }\n}\n\nrel request').replaceAll('orders.stock.', 'orders.stock.core.'));
  const view = nested.views.find(item => item.type === 'variables');
  const scene = Atlas.perspective(nested.atlas.wide, view);
  const boxes = checkFrame(Atlas.prepare(scene, stages.wide));
  for (const id of nested.variableGraph.loops[0].variables) assert.ok(boxes.has(id));
  assert.ok(scene.groups.some(group => group.name === '订单系统 › 库存服务 › Core'));
});

test('branched transfers keep distinct valves and all endpoints in the fallback layout', () => {
  const branched = buildDiagrams(`system s "Reservoirs" {
    stock supply: L = 50 L
    stock one: L = 0 L
    stock two: L = 0 L
    flow rate: L/h = 1 L/h
    transfer left supply -> one at rate
    transfer right supply -> two at rate
  }`);
  const view = branched.views.find(item => item.type === 'variables');
  for (const [orientation, stage] of Object.entries(stages)) {
    const atlas = Atlas.prepare(Atlas.perspective(branched.atlas[orientation], view), stage);
    const links = Atlas.visibleLinks(atlas, checkFrame(atlas));
    assert.equal(links.filter(link => link.relations[0].kind === 'pipe').length, 4);
    assert.equal([...atlas.nodes.values()].filter(node => node.variableId === 's.rate').length, 2);
  }
});

test('long order flows fold into a readable overview without losing ownership or links', () => {
  const filename = require.resolve('../C4Explorer/Orders.c4');
  const orders = buildDiagrams(fs.readFileSync(filename, 'utf8'), { filename });
  const view = orders.views.find(item => item.type === 'variables');
  for (const [orientation, stage] of Object.entries(stages)) {
    const scene = Atlas.perspective(orders.atlas[orientation], view);
    const atlas = Atlas.prepare(scene, stage);
    const boxes = checkFrame(atlas);
    const full = Atlas.prepare(view.scene[orientation], stage);
    assert.ok(atlas.home.z > full.home.z * 1.5);
    assert.equal(scene.groups.length, 0);
    assert.equal(atlas.owners.get('orders.payment').name, '支付服务');
    assert.equal(atlas.nodes.get('orders.payment.charging').owner, 'orders.payment');
    const ownerFrame = Atlas.fitOwner(atlas, 'orders.payment');
    assert.equal(ownerFrame.x, atlas.nodes.get('orders.payment.charging').x);
    assert.equal(ownerFrame.y, atlas.nodes.get('orders.payment.charging').y);
    const relations = new Set(Atlas.visibleLinks(atlas, boxes).flatMap(link => link.relations.map(rel => rel.id)));
    for (const edge of scene.edges) for (const relation of edge.relations) assert.ok(relations.has(relation.id));
    const axis = orientation === 'wide' ? 'y' : 'x';
    const rows = new Set(scene.nodes.filter(node => node.kind === 'stock').map(node => node[axis]));
    assert.equal(rows.size, 2);
    assert.ok(Atlas.perspective(orders.atlas[orientation], view, 'details').groups.length > 0);
  }
});

test('long flows with extra cross-links retain the grouped layout', () => {
  const filename = require.resolve('../C4Explorer/Orders.c4');
  const source = fs.readFileSync(filename, 'utf8').replace('gateway.capacity) via charge',
    'gateway.capacity, web.submissionRate) via charge');
  const model = buildDiagrams(source, { filename });
  const view = model.views.find(item => item.type === 'variables');
  for (const [orientation, stage] of Object.entries(stages)) {
    const scene = Atlas.perspective(model.atlas[orientation], view);
    assert.ok(scene.groups.length > 0);
    assert.ok(scene.nodes.every(node => !node.compactOwner));
    checkFrame(Atlas.prepare(scene, stage));
  }
});

test('PNG and canvas use the same default perspective, with explicit details and overlay exports', () => {
  for (const view of [variables, deployment]) {
    for (const layout of [undefined, 'details', 'overlay']) {
      const scene = Atlas.perspective(model.atlas.wide, view, layout);
      const { geometry } = frame(model, { viewId: view.id, layout });
      assert.deepEqual(geometry.nodes.map(item => item.id), scene.nodes.map(item => item.id));
    }
  }
  assert.throws(() => frame(model, { layout: 'invalid' }), /--layout/);
});
