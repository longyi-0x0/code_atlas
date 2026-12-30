'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { buildDiagrams } = require('../src/diagram');
const {
  compose, sharedMap, prepare, project, visibleLinks, zoomAt, ruler, rect, focusCamera, fitCamera, fitTargets, fitRelations, captureCamera, restoreCamera,
  placeLabel, placePopover,
} = require('../media/atlas');
const { landing, ids, owner, relationKeys, relationLanding } = require('../media/navigation');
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

test('view changes follow variable owners and deployed instances by identity', () => {
  const model = buildDiagrams(`workspace w "Workspace"
    system shop "Shop" {
      container stock "Service" {
        stock available "Available": item = 100 item
        component shipping "Shipping" { constant capacity: item = 20 item }
      }
      container billing "Service"
    }
    context context of shop
    environment prod "Production" {
      node a "Primary" { instance replica of shop.stock }
      node b "Backup" { instance replica of shop.stock }
    }
    deployment production of shop in prod
  `);
  const architecture = prepare(model.atlas.wide, wide);
  const [context, production, variables] = model.views;
  const selection = landing(architecture.nodes, variables, 'shop.stock');
  assert.deepEqual(ids(selection), ['shop.stock.available', 'shop.stock.shipping.capacity']);
  assert.deepEqual(landing(architecture.nodes, variables, 'shop.stock', 'shop.stock.available'), { node: 'shop.stock.available' });
  const dynamic = prepare(variables.scene.wide, wide);
  assert.equal(owner(dynamic, { node: 'shop.stock.available' }), 'shop.stock');
  assert.equal(landing(architecture.nodes, context, 'shop.stock'), undefined);
  assert.deepEqual(landing(architecture.nodes, undefined, 'shop.stock'), { node: 'shop.stock' });
  const instances = landing(architecture.nodes, production, 'shop.stock');
  assert.deepEqual(ids(instances).sort(), ['prod.a.replica', 'prod.b.replica']);
  assert.equal(landing(architecture.nodes, production, 'shop.billing'), undefined);
  const component = landing(architecture.nodes, production, 'shop.stock.shipping');
  assert.equal(component.carrier, 'shop.stock');
  assert.equal(component.owner, 'shop.stock.shipping');
  const deployed = prepare(production.scene.wide, wide);
  assert.equal(owner(deployed, { node: 'prod.a.replica' }), 'shop.stock');
});

test('cross-view framing reveals nested cards and fits groups on both orientations', () => {
  for (const [orientation, stage] of Object.entries({ wide, tall })) {
    const architecture = prepare(orders.atlas[orientation], stage);
    const deep = 'orders.order.workflow.submit';
    const nested = project(architecture, fitTargets(architecture, [deep]));
    assert.ok(nested.boxes.has(deep));

    const deployment = orders.views.find(view => view.type === 'deployment');
    const atlas = prepare(deployment.scene[orientation], stage);
    const members = [...atlas.nodes.keys()];
    const group = project(atlas, fitTargets(atlas, members));
    const viewport = rect(stage);
    for (const id of members) {
      const box = rect(group.boxes.get(id));
      assert.ok(box.left >= viewport.left && box.right <= viewport.right);
      assert.ok(box.top >= viewport.top && box.bottom <= viewport.bottom);
    }
  }
});

test('one map keeps the same camera while layers follow architecture zoom and owner positions', () => {
  const filename = require.resolve('../C4Explorer/Inventory.c4');
  const model = buildDiagrams(fs.readFileSync(filename, 'utf8'), { filename });
  const stock = 'orders.stock';
  for (const [orientation, stage] of Object.entries({ wide, tall })) {
    const base = model.atlas[orientation];
    const shared = sharedMap(base, stage);
    const reference = project(shared, shared.home);
    for (const view of model.views.filter(entry => entry.scene)) {
      const scene = compose(base, view.scene[orientation], view.type);
      const layer = prepare(scene, stage, undefined, undefined, shared);
      assert.equal(layer.home, shared.home);
      assert.equal(layer.min, shared.min);
      assert.equal(layer.max, shared.max);
      const overview = project(layer, shared.home);
      assert.deepEqual([...overview.boxes.keys()], [...reference.boxes.keys()]);
      const screen = rect(stage);
      for (const [id, box] of overview.boxes) {
        assert.equal(box.width, reference.boxes.get(id).width);
        assert.ok(rect(box).right > screen.left && rect(box).left < screen.right);
        assert.ok(box.node.mapCount || view.type === 'deployment');
      }

      const camera = fitTargets(layer, [stock], true);
      const detail = project(layer, camera);
      const parent = detail.boxes.get(stock);
      const layerItems = layer.nodes.get(stock).children;
      assert.ok(parent.open);
      const landmark = project(shared, camera).boxes.get(stock);
      const offset = view.type === 'variables' ? landmark.node.viewPos.dynamic : landmark.node.viewPos.deployment;
      const factor = landmark.node.scale * camera.z;
      const host = detail.boxes.get('orders');
      const baselineHost = project(shared, camera).boxes.get('orders');
      assert.ok(Math.abs(parent.x - (landmark.x + host.x - baselineHost.x + offset.x * factor)) < 1e-8);
      assert.ok(Math.abs(parent.y - (landmark.y + host.y - baselineHost.y + offset.y * factor)) < 1e-8);
      assert.ok(Math.abs(parent.width - offset.width * factor) < 1e-8);
      for (const id of layerItems) {
        const inner = rect(detail.boxes.get(id));
        const outer = rect(parent);
        assert.ok(inner.left >= outer.left && inner.right <= outer.right);
        assert.ok(inner.top >= outer.top && inner.bottom <= outer.bottom);
        assert.equal(overview.boxes.has(id), false);
      }
      if (view.type === 'variables') {
        assert.ok(visibleLinks(layer, detail.boxes).some(link => link.relations.some(rel => rel.kind === 'pipe')));
        assert.notDeepEqual(rect(overview.boxes.get('market')), rect(reference.boxes.get('market')));
        assert.deepEqual(visibleLinks(layer, overview.boxes).map(link => [link.from, link.to, link.summary.label]), [
          ['market', 'orders', '需求速率'], ['orders', 'market', '出库'], ['supplier', 'orders', '补货'],
        ]);
        assert.equal(overview.boxes.get('orders').node.mapCaption, '1 存量 · 2 流量');
      } else {
        assert.equal(overview.boxes.get('orders').node.mapCaption, '主节点 · 备用节点');
      }
    }
  }
});

test('overview edges show actual behavior even when the architecture has no declared relation', () => {
  const model = buildDiagrams(`
    external system supplier "Supplier" { cloud source inbound: item }
    system service "Service" { stock inventory: item = 4 item flow intake: item/h = 2 item/h }
    transfer delivery "Delivery" supplier.inbound -> service.inventory at service.intake
  `);
  assert.equal(model.relations.length, 0);
  const base = model.atlas.wide;
  const variables = model.views.find(view => view.type === 'variables');
  const scene = compose(base, variables.scene.wide, variables.type);
  const atlas = prepare(scene, wide, undefined, undefined, sharedMap(base, wide, [scene]));
  const [summary] = visibleLinks(atlas, project(atlas, atlas.home).boxes);
  assert.deepEqual([summary.from, summary.to, summary.summary.label], ['supplier', 'service', 'Delivery']);
  assert.equal(summary.relations.length, 2);
  const expanded = project(atlas, { ...atlas.home, z: atlas.max });
  const pipes = visibleLinks(atlas, expanded.boxes);
  assert.equal(pipes.length, 2);
  assert.ok(pipes.every(pipe => !pipe.summary && pipe.relations.every(relation => relation.kind === 'pipe')));
});

test('the dynamic layer moves an existing child to make room for variables on its parent', () => {
  const model = buildDiagrams(`system orders "Orders" {
    stock backlog: item = 5 item
    container picking "Picking" { stock ready: item = 10 item }
  }`);
  const base = model.atlas.wide;
  const variables = model.views.find(view => view.type === 'variables');
  const scene = compose(base, variables.scene.wide, 'variables');
  const shared = sharedMap(base, wide, [scene]);
  const layer = prepare(scene, wide, undefined, undefined, shared);
  const camera = fitTargets(layer, ['orders'], true);
  const before = project(shared, camera);
  const after = project(layer, camera);
  assert.deepEqual(rect(before.boxes.get('orders')), rect(after.boxes.get('orders')));
  assert.notEqual(before.boxes.get('orders.picking').y, after.boxes.get('orders.picking').y);
  assert.equal(after.boxes.get('orders.backlog').node.parent, 'orders');
});

test('relation navigation selects both sections of a transfer and returns to its call or deployed link', () => {
  const model = buildDiagrams(`workspace w "Workspace"
    system supply "Supply" { container goods "Supplier" { cloud source products: item } }
    system shop "Shop" {
      container stock "Inventory" {
        stock available: item = 100 item
        constant target: item/h = 3 item/h
        flow delivery: item/h = target
      }
    }
    rel restock supply.goods -> shop.stock "Restock"
    transfer replenishment supply.goods.products -> shop.stock.available at shop.stock.delivery via restock
    environment prod "Production" {
      node a "Supply host" { instance supplier of supply.goods }
      node b "Inventory host" { instance inventory of shop.stock }
    }
    deployment live of w in prod
  `);
  const [deployed, dynamic] = model.views;
  const staticKeys = relationKeys(model.relations);
  const dynamics = dynamic.scene.wide.edges.flatMap(edge => edge.relations);
  const transfer = dynamics.filter(relation => relation.kind === 'pipe');
  assert.equal(transfer.length, 2);
  assert.deepEqual(relationLanding(model, dynamic, staticKeys), { relations: transfer.map(relation => relation.id) });
  assert.deepEqual(relationLanding(model, deployed, relationKeys(transfer)), { relations: ['restock'] });
  assert.deepEqual(relationLanding(model, undefined, relationKeys(transfer)), { relations: ['restock'] });
  assert.equal(relationLanding(model, undefined, relationKeys(dynamics.filter(r => r.kind === 'formula'))), undefined);

  for (const [orientation, stage] of Object.entries({ wide, tall })) {
    const atlas = prepare(model.atlas[orientation], stage);
    const focus = project(atlas, fitRelations(atlas, model.relations));
    const link = visibleLinks(atlas, focus.boxes).find(link => link.relations.some(relation => relation.id === 'restock'));
    assert.ok(link);
    for (const id of [link.from, link.to]) {
      const box = rect(focus.boxes.get(id));
      const viewport = rect(stage);
      assert.ok(box.left >= viewport.left && box.right <= viewport.right);
      assert.ok(box.top >= viewport.top && box.bottom <= viewport.bottom);
    }
  }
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
