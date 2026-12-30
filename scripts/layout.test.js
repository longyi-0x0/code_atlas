'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { buildDiagrams } = require('../src/diagram');
const { C4Error } = require('../src/model');
const Atlas = require('../media/atlas');
const { frame } = require('./render-png');

const filename = require.resolve('../C4Explorer/Layout-0.3.c4');
const example = buildDiagrams(fs.readFileSync(filename, 'utf8'), { filename });

test('pins share coordinates across orientations and descendants use their parent scope', () => {
  assert.equal(example.atlas.wide, example.atlas.tall);
  const { nodes, edges } = example.atlas.wide;
  const byId = new Map(nodes.map(node => [node.id, node]));
  assert.equal(byId.get('customer').x, -400);
  const parent = byId.get('orders');
  const child = byId.get('orders.api');
  assert.equal(child.x, parent.x - 170 * child.scale);
  assert.equal(child.y, parent.y + 0.055 * parent.height);
  const edge = edges.find(edge => edge.relations.some(rel => rel.id === 'orders.save'));
  assert.deepEqual(edge.pathTransform, { x: parent.x, y: child.y, scale: child.scale });
  const path = edge.relations[0].path;
  assert.ok(path.bounds.y < 0);
  assert.match(Atlas.pathData(path.commands, edge.pathTransform), /^M-\d+\.[\d]+ .*C/);
});

test('unpinned cards avoid explicit positions and automatic edges discard old waypoints', () => {
  const { atlas } = buildDiagrams(`@pos(+1.01e2, 69.)
    person actor "Actor"
    @pos(101, 69)
    system worker "Worker"
    system third "Third"
    rel call actor -> worker "Call"
  `);
  const { nodes, edges } = atlas.wide;
  const [actor, worker, third] = nodes;
  assert.deepEqual(actor.local, { x: 101, y: 69 });
  assert.deepEqual(worker.local, actor.local);
  assert.equal(Atlas.overlaps(Atlas.rect(actor), Atlas.rect(third)), false);
  assert.deepEqual(edges[0].points, []);
});

test('view geometry overrides keep static positions and use local units in dynamic layouts and exports', () => {
  function diagrams(annotations = '', variable = '') {
    return buildDiagrams(`system orders "Orders" {
      @pos(-30, 0)
      @size(205, 120)
      ${annotations}
      container stock "Stock" {
        ${variable}
        stock onHand: item = 2 item
      }
    }`);
  }
  const standard = diagrams();
  const customized = diagrams('@viewPos(dynamic, 8, -4, 310, 176)\n      @viewPos(deployment, -8, 2)', '@viewPos(dynamic, 13, -9, 145, 91)');
  const base = customized.atlas.wide;
  const find = (scene, id) => scene.nodes.find(node => node.id === id);
  const ownerId = 'orders.stock', stockId = `${ownerId}.onHand`;
  const original = find(base, ownerId);
  assert.equal(original.width / original.scale, 205);
  assert.ok(Math.abs(original.height / original.scale - 120) < 1e-8);
  assert.deepEqual(original.local, { x: -30, y: 0 });
  assert.equal(original.x, find(standard.atlas.wide, ownerId).x);

  const view = customized.views.find(entry => entry.type === 'variables');
  const scene = Atlas.compose(base, view.scene.wide, view.type);
  const owner = find(scene, ownerId), stock = find(scene, stockId);
  assert.ok(Math.abs(owner.x - original.x - 8 * original.scale) < 1e-8);
  assert.ok(Math.abs(owner.y - original.y + 4 * original.scale) < 1e-8);
  assert.ok(Math.abs(owner.width / original.scale - 310) < 1e-8);
  assert.ok(Math.abs(owner.height / original.scale - 176) < 1e-8);
  assert.equal(stock.parent, ownerId);
  assert.ok(Math.abs(stock.width / stock.scale - 145) < 1e-8);
  assert.ok(Math.abs(stock.height / stock.scale - 91) < 1e-8);
  const target = frame(customized, { viewId: view.id, focusId: ownerId });
  assert.equal(find(target.geometry, ownerId).width, owner.width);
  assert.equal(find(target.geometry, stockId).x, stock.x);
  assert.equal(find(target.geometry, stockId).pinned, true);
});

test('path data supports relative commands, arc flags, and absolute screen projection', () => {
  const model = buildDiagrams(`person actor "Actor"
    system worker "Worker"
    @path("m0 0 h10 v10 a5 7 30 01 20 15 z")
    rel call actor -> worker "Call"
  `);
  const path = model.relations[0].path;
  assert.equal(Atlas.pathData(path.commands, { x: 20, y: 40, scale: 2 }), 'M20 40H40V60A10 14 30 0 1 80 90z');
});

test('a manual link keeps its own lane and returns to automatic routing when projected', () => {
  const model = buildDiagrams(`person actor "Actor"
    system worker "Worker" { container api "API" }
    @path('M0 0 L100 0')
    rel call actor -> worker.api "Call"
    rel query actor -> worker.api "Query"
  `);
  const atlas = Atlas.prepare(model.atlas.wide, { x: 500, y: 300, width: 1000, height: 600 });
  const overview = Atlas.visibleLinks(atlas, Atlas.project(atlas, atlas.home).boxes);
  assert.equal(overview.length, 1);
  assert.equal(overview[0].to, 'worker');
  assert.equal(overview[0].path, undefined);
  const focused = Atlas.visibleLinks(atlas, Atlas.project(atlas, Atlas.focusCamera(atlas.nodes.get('worker'))).boxes);
  assert.equal(focused.length, 2);
  assert.equal(focused.find(link => link.path).relations[0].id, 'call');
});

test('invalid drawing annotations point to the offending token', () => {
  for (const [declaration, token, diagnostic] of [
    ['@path(\'M0 0 L5 5\')\nperson a "A"', 'path', /不支持/],
    ['@pos(0,0)\n@pos(1,1)\nperson a "A"', '@pos(1', /只能使用一个/],
    ['@pos(1e999, 0)\nperson a "A"', '1e999', /坐标须/],
    ['@size(0, 120)\nsystem a "A"', '0', /宽度须至少为 1/],
    ['@viewPos(static, 0, 0)\nsystem a "A"', 'static', /dynamic 或 deployment/],
    ['@viewPos(dynamic, 0, 0, 120, -2)\nsystem a "A"', '-2', /高度须至少为 1/],
    ['@viewPos(dynamic, 0, 0)\n@viewPos(dynamic, 1, 1)\nsystem a "A"', '@viewPos(dynamic, 1', /只能使用一个/],
    ['system a "A" {\n@viewPos(deployment, 0, 0)\nstock held: item = 1 item\n}', 'viewPos', /变量.*dynamic/],
    ['@pos(0,0)\ncontainer layout of app', 'pos', /不支持/],
    ['person a "A" @pos(0,0)\nsystem b "B"', '@pos', /须从新的一行开始/],
    ['@path(\'L5 5\')\nrel call a -> a "Call"', "'L5 5'", /无效的 SVG 路径/],
    ['@path(\'M0 0 L4\')\nrel call a -> a "Call"', "'M0 0 L4'", /无效的 SVG 路径/],
    ['@path(\'M0 0 A5 5 0 2 0 4 4\')\nrel call a -> a "Call"', "'M0 0 A", /无效的 SVG 路径/],
  ]) {
    assert.throws(() => buildDiagrams(declaration), error => error instanceof C4Error &&
      error.offset === declaration.indexOf(token) && diagnostic.test(error.message));
  }
});

test('PNG regions keep the selected layer and map pixels back to canvas coordinates', () => {
  const { geometry } = frame(example, { focusId: 'orders', rect: '-160,-100,320,200', width: 640, height: 800 });
  assert.deepEqual([geometry.width, geometry.height, geometry.pixelsPerUnit], [640, 400, 2]);
  assert.deepEqual(geometry.world, { x: -160, y: -100, width: 320, height: 200 });
  assert.equal(geometry.nodes.find(node => node.id === 'orders.api').local.x, -170);
  assert.ok(geometry.paths.some(item => item.id === 'orders.save'));
  assert.ok(!frame(example, { rect: '-160,-100,320,200' }).geometry.nodes.some(node => node.id === 'orders.api'));
  assert.throws(() => frame(example, { rect: '0,0,-1,100' }), /--rect/);
});

test('anchored routes attach to nested card edges after a relative pin moves', () => {
  const source = x => `system orders "Orders" {
    @pos(rightOf(api, 64))
    container db "Database"
    @pos(${x}, -20)
    container api "API" { component handler "Handler" }
    @route(from.bottom(0.75), (25, 110), to.left(0.25))
    @label("Save")
    rel save api.handler -> db "Save the order" via "SQL"
  }
  @frame(orders)
  container internals of orders`;
  for (const x of [-125, -40]) {
    const model = buildDiagrams(source(x));
    const scene = model.atlas.wide;
    const byId = new Map(scene.nodes.map(node => [node.id, node]));
    const api = byId.get('orders.api');
    const db = byId.get('orders.db');
    const handler = byId.get('orders.api.handler');
    const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);
    close(db.local.x, x + (api.width + db.width) / (2 * db.scale) + 64);
    assert.equal(db.y, api.y);
    const edge = scene.edges.find(edge => edge.relations.some(rel => rel.id === 'orders.save'));
    const [start, bend, end] = edge.relations[0].path.commands.map(point => Atlas.pathPoint(edge.pathTransform, point));
    close(start.x, handler.x + handler.width / 4);
    close(start.y, handler.y + handler.height / 2);
    close(end.x, db.x - db.width / 2);
    close(end.y, db.y - db.height / 4);
    assert.deepEqual(bend, Atlas.pathPoint(edge.pathTransform, { x: 25, y: 110 }));
    const { geometry } = frame(model, { viewId: 'internals' });
    assert.deepEqual(geometry.pathStatuses, [{ id: 'orders.save', kind: 'route', status: 'projected' }]);
  }
});

test('saved framing preserves the selected scope and exports path decisions', () => {
  const model = buildDiagrams(`@pos(-1000, 0)
person customer "Customer"
system orders "Orders" {
  @pos(-180, 0)
  container api "API"
  @pos(rightOf(api, 64))
  container db "Database"
  @route(from.right, to.left)
  rel save api -> db "Save"
}
@path('M -900 0 H -100')
rel submit customer -> orders.api "Submit"
@frame(orders)
container internals of orders
context overview of orders
environment local "Local" {
  node host "Host" { instance api of orders.api instance db of orders.db }
}
deployment installed of orders in local`);
  const { geometry, camera } = frame(model, { viewId: 'internals' });
  assert.equal(geometry.frame, 'orders');
  assert.ok(geometry.nodes.some(node => node.id === 'customer'));
  assert.equal(camera.x, geometry.nodes.find(node => node.id === 'orders').x);
  assert.equal(frame(model, { viewId: 'internals', focusId: 'customer' }).geometry.frame, 'customer');
  assert.equal(frame(model, { viewId: 'internals', rect: '-100,-100,200,200' }).geometry.world.x, -100);
  const statuses = options => Object.fromEntries(frame(model, options).geometry.pathStatuses.map(({ id, status }) => [id, status]));
  assert.deepEqual(statuses({ viewId: 'internals' }), { submit: 'applied', 'orders.save': 'applied' });
  assert.deepEqual(statuses({ viewId: 'overview' }), { submit: 'projected', 'orders.save': 'outside-view' });
  assert.deepEqual(statuses({}), { submit: 'projected', 'orders.save': 'hidden-by-collapse' });
  assert.deepEqual(statuses({ viewId: 'installed' }), { submit: 'outside-view', 'orders.save': 'automatic-view' });
});

test('layout rejects cyclic pins, frames outside their scope, and ambiguous route syntax', () => {
  for (const [source, message] of [
    ['@pos(rightOf(b, 1))\nperson a "A"\n@pos(rightOf(a, 1))\nperson b "B"', /形成循环/],
    ['system s "S" {\n @pos(rightOf(a, 1))\n container b "B" }\nperson a "A"', /同一父级/],
    ['person a "A"\nsystem s "S"\n@frame(a)\ncontext v of s', /可见范围/],
    ['@route(from.right(1.2), to.left)\nrel call a -> b "Call"', /位置须在 0 到 1/],
    ["@path('M0 0 H15')\n@route(from.right, to.left)\nrel call a -> b \"Call\"", /一种走线/],
  ]) assert.throws(() => buildDiagrams(source), error => error instanceof C4Error && message.test(error.message));
});
