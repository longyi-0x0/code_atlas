'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { buildDiagrams } = require('../src/diagram');
const {
  prepare, project, visibleLinks, zoomAt, ruler, rect, focusCamera, fitCamera, captureCamera, restoreCamera,
  placeLabel, placePopover,
} = require('../media/atlas');
const { index, find } = require('../media/search');

const filename = require.resolve('../C4Explorer/Orders.c4');
const orders = buildDiagrams(fs.readFileSync(filename, 'utf8'), { filename });
const wide = { width: 1200, height: 720, x: 628, y: 450 };
const tall = { width: 430, height: 760, x: 233, y: 425 };

for (const [name, stage] of Object.entries({ wide, tall })) {
  test(name + ' overview, context, containers, components, code and back', () => {
    const atlas = prepare(orders.atlas[name], stage);
    let frame = project(atlas, atlas.home);
    assert.equal(frame.level, 0);
    assert.equal(frame.boxes.size, 6);
    for (const [level, id, child] of [
      [1, 'orders', 'orders'], [2, 'orders', 'orders.order'],
      [3, 'orders.order', 'orders.order.workflow'],
      [4, 'orders.order.workflow', 'orders.order.workflow.submit'],
    ]) {
      const n = atlas.nodes.get(id);
      const target = fitCamera(n, stage, level === 1);
      if (level === 1) assert.equal(target.z, n.contextZ);
      frame = project(atlas, target, frame);
      assert.equal(frame.level, level);
      assert.equal(frame.focus.id, id);
      assert.equal(frame.boxes.get(child).open, false);
    }
    assert.equal(project(atlas, atlas.home, frame).boxes.size, 6);
  });

  test(name + ' fitting the component scope leaves room on all sides', () => {
    const atlas = prepare(orders.atlas[name], stage);
    const id = 'orders.order';
    const node = atlas.nodes.get(id);
    const camera = fitCamera(node, stage);
    const frame = project(atlas, camera);
    const boundary = frame.boxes.get(id);
    const fill = Math.max(boundary.width / stage.width, boundary.height / stage.height);
    assert.ok(fill < 0.9, `boundary fills ${(fill * 100).toFixed(1)}% of the stage`);
    if (name === 'wide') assert.ok(fill >= 0.68 && fill <= 0.74);
    else assert.equal(camera.z, node.threshold);
    assert.equal(frame.level, 3);
    assert.equal(frame.focus.id, id);
    assert.equal(frame.boxes.get('orders.order.workflow').open, false);
  });
}

test('wheel and pinch preserve the world point under the cursor', () => {
  const atlas = prepare(orders.atlas.wide, wide);
  const p = { x: 40, y: 75 };
  const cursor = project(atlas, atlas.home).point(p);
  const camera = zoomAt(atlas, atlas.home, 5, cursor.x, cursor.y);
  const actual = project(atlas, camera).point(p);
  assert.ok(Math.hypot(actual.x - cursor.x, actual.y - cursor.y) < 1e-8);
  assert.equal(ruler(camera.z).width, ruler(camera.z).units * camera.z);
});

test('cross-scope links follow the visible ancestor without explicit views', () => {
  const { atlas } = buildDiagrams(`workspace w "Model"
    person reader "Person"
    system s "System" { container c "Container" { component ui "UI" } }
    rel read reader -> s.c.ui "Read" async
  `);
  const world = prepare(atlas.wide, wide);
  for (const [focus, target] of [[null, 's'], ['s', 's.c'], ['s.c', 's.c.ui']]) {
    const n = world.nodes.get(focus);
    const frame = project(world, n ? { x: n.x, y: n.y, z: n.focusZ } : world.home);
    const links = visibleLinks(world, frame.boxes);
    assert.equal(links.length, 1);
    assert.equal(links[0].to, target);
    assert.equal(links[0].relations[0].async, true);
  }
});

test('returning to a code scope survives a portrait to landscape resize', () => {
  const portrait = prepare(orders.atlas.tall, tall);
  const landscape = prepare(orders.atlas.wide, wide);
  const camera = focusCamera(portrait.nodes.get('orders.order.workflow'));
  const saved = captureCamera(portrait, camera, project(portrait, camera));
  const restored = project(landscape, restoreCamera(landscape, saved));
  assert.equal(restored.level, 4);
  assert.equal(restored.focus.id, 'orders.order.workflow');
  assert.ok(restored.boxes.has('orders.order.workflow.submit'));
  assert.deepEqual(restoreCamera(landscape, { ...saved, anchor: 'deleted' }), landscape.home);
});

test('a fitted component scope stays open when the viewport narrows', () => {
  const landscape = prepare(orders.atlas.wide, wide);
  const portrait = prepare(orders.atlas.tall, tall);
  const id = 'orders.order';
  const camera = fitCamera(landscape.nodes.get(id), wide);
  const saved = captureCamera(landscape, camera, project(landscape, camera));
  const restored = project(portrait, restoreCamera(portrait, saved));
  assert.equal(restored.focus.id, id);
  assert.equal(restored.level, 3);
});

test('parallel labels can move along the paths without covering cards or each other', () => {
  const area = { left: 0, right: 380, top: 0, bottom: 300 };
  const occupied = [{ left: 70, right: 310, top: 0, bottom: 90 }];
  const points = [{ x: 195, y: 75 }, { x: 191, y: 125 }, { x: 191, y: 155 }];
  assert.deepEqual(placeLabel(points, 140, 26, area, occupied), points[1]);
  assert.deepEqual(placeLabel(points, 140, 26, area, occupied), points[2]);
  assert.equal(placeLabel(points, 140, 26, area, occupied), undefined);
});

test('details flip to an open side and scroll if vertical space is limited', () => {
  const area = { left: 0, top: 0, right: 900, bottom: 640 };
  const anchor = (x, y) => rect({ x, y, width: 120, height: 80 });
  assert.deepEqual(placePopover(anchor(450, 300), 300, 320, area), { x: 522, y: 140 });
  assert.deepEqual(placePopover(anchor(810, 300), 300, 320, area), { x: 438, y: 140 });
  const narrow = { ...area, right: 400 };
  assert.deepEqual(placePopover(anchor(200, 180), 300, 320, narrow), { x: 50, y: 232 });
  assert.deepEqual(placePopover(anchor(200, 490), 300, 320, narrow), { x: 50, y: 118 });
  assert.deepEqual(placePopover(anchor(200, 300), 300, 320, narrow), { x: 50, y: 352, maxHeight: 288 });
});

test('search ranks names before descriptions and finds protocols and deployment instances', () => {
  const entries = index(orders);
  const nodes = find(entries, '支付').entries.filter(entry => entry.type === 'node');
  assert.deepEqual(nodes.map(entry => entry.id), ['orders.payment', 'gateway', 'orders.order.workflow']);
  assert.deepEqual(find(entries, 'gRPC').entries.map(entry => entry.id), ['orders.accept', 'orders.reserve', 'orders.charge']);
  const [instance] = find(entries, 'order01 华东一区').entries;
  assert.equal(instance.type, 'instance');
  assert.equal(instance.viewId, 'production');
  assert.deepEqual(instance.path, ['生产环境', '华东一区', 'order-01']);
  assert.notEqual(instance.node.instanceLocation.offset, instance.node.offset);
  assert.equal(instance.node.instanceLocation.filename, filename);
});
