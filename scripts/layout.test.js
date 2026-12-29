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
