'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { buildDiagrams } = require('../src/diagram');
const { C4Error } = require('../src/model');
const { prepare, project, visibleLinks } = require('../media/atlas');

const retail = `workspace retail "零售业务平台"
import { orders } from "./orders/orders.system.c4"
import { inventory, payment } from "./services.c4"
person customer "顾客"
rel submit customer -> orders.api "提交订单" via "HTTPS"
context orderContext "订单平台的上下游" of orders
`;

const orders = `import external { inventory as stock, payment } from "../services.c4"
system orders "订单履约平台" {
  import { api, orchestrator } from "./backends.container.c4"
  container db "订单数据库" tech "PostgreSQL"
  rel accept api -> orchestrator "提交请求" via "gRPC"
  rel reserve orchestrator -> stock "预留库存" via "gRPC"
  rel charge orchestrator -> payment "发起扣款" via "HTTPS"
  rel persist orchestrator -> db "读写订单" via "SQL"
}
dynamic checkout "提交订单" of orders {
  step orders.accept
  step orders.reserve
  step orders.charge
  step orders.persist "保存订单"
}
`;

const backends = `container api "订单 API" tech "Go"
container orchestrator "订单编排服务" tech "Java" {
  component handler "订单处理器"
  component workflow "订单工作流" {
    class submitOrder "SubmitOrder" { method "+ execute(orderId) : void" }
    interface inventoryPort "InventoryPort" { method "+ reserve(orderId) : void" }
    rel call submitOrder -> inventoryPort "调用"
  }
  component policy "订单策略"
  rel dispatch handler -> workflow "提交指令"
  rel validate workflow -> policy "校验规则"
}
`;

const services = `system inventory "库存系统" {
  container api "库存 API"
  container db "库存数据库"
  rel reserve api -> db "锁定可用库存" via "SQL"
}
external system bank "银行支付网关"
system payment "支付系统" {
  container api "支付 API"
  rel debit api -> bank "申请扣款" via "HTTPS"
}
system returns "退货系统"
`;

const production = `
environment prod "生产环境" {
  node east "华东一区" {
    node apiPod "api-01" tech "Pod" { instance copy of orders.api }
    node appPod "app-01" tech "Pod" { instance copy of orders.orchestrator }
    node dbHost "db-01" tech "PostgreSQL" { instance copy of orders.db }
  }
}
deployment production of orders in prod
`;

function compile(entry = 'retail.c4', changes = {}) {
  const files = {
    'retail.c4': retail, 'orders/orders.system.c4': orders,
    'orders/backends.container.c4': backends, 'services.c4': services, ...changes,
  };
  const root = path.resolve('model-fixtures');
  return buildDiagrams(files[entry], {
    filename: path.join(root, entry),
    readFile(filename) {
      const key = path.relative(root, filename).split(path.sep).join('/');
      if (!Object.hasOwn(files, key)) throw Object.assign(new Error(key), { code: 'ENOENT' });
      return files[key];
    },
  });
}

const roots = model => model.atlas.wide.nodes.filter(item => !item.parent);
const boundaryNames = model => roots(model).filter(item => item.external).map(item => item.name).sort();
const stage = { x: 600, y: 400, width: 1100, height: 750 };

test('imported icon paths follow the declaration and unreadable assets leave a navigable model', () => {
  const orderFile = 'orders/orders.system.c4';
  const iconFile = 'orders/icons/db.svg';
  const declarations = orders.replace('  container db', '  @icon("./icons/db.svg")\n  container db');
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 10"><path d="M0 0h20"/></svg>';
  const entry = retail.replace('person customer', '@icon("terminal")\nperson customer');
  const changes = { [orderFile]: declarations, 'retail.c4': entry };
  const valid = compile('retail.c4', { ...changes, [iconFile]: svg });
  const find = (model, id) => model.atlas.wide.nodes.find(node => node.id === id);
  assert.deepEqual(find(valid, 'customer').icon, { glyph: 'terminal' });
  assert.equal(find(valid, 'orders.db').icon.image, 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64'));
  assert.deepEqual(valid.warnings, []);

  for (const assets of [{}, { [iconFile]: '<svg xmlns="http://www.w3.org/2000/svg"><path></svg>' }]) {
    const invalid = compile('retail.c4', { ...changes, ...assets });
    assert.equal(find(invalid, 'orders.db').icon, undefined);
    assert.equal(invalid.warnings.length, 1);
    assert.ok(invalid.warnings[0].filename.endsWith(path.normalize(orderFile)));
    assert.equal(invalid.warnings[0].offset, declarations.indexOf('@icon'));
  }
});

test('an entry selects named roots, while local source entries keep their own scope', () => {
  const model = compile();
  assert.equal(model.workspace, '零售业务平台');
  assert.deepEqual(roots(model).filter(item => !item.external).map(item => item.id).sort(),
    ['customer', 'inventory', 'orders', 'payment']);
  assert.deepEqual(boundaryNames(model), ['银行支付网关']);
  assert.deepEqual(model.views.map(v => v.id), ['orderContext']);
  assert.equal(model.relations.find(r => r.id === 'orders.reserve').to, 'inventory');
  assert.deepEqual(model.relations.filter(r => r.id.endsWith('.reserve')).map(r => r.id),
    ['orders.reserve', 'inventory.reserve']);

  const untitled = compile('retail.c4', { 'retail.c4': retail.slice(retail.indexOf('\n') + 1) });
  assert.equal(untitled.workspace, 'retail');
  assert.deepEqual(untitled.views[0].scope.visible.sort(), ['customer', 'inventory', 'orders', 'payment']);

  const orderEntry = compile('orders/orders.system.c4');
  assert.equal(orderEntry.workspace, '订单履约平台');
  assert.deepEqual(boundaryNames(orderEntry), ['库存系统', '支付系统']);
  const stock = roots(orderEntry).find(item => item.id === 'stock');
  assert.equal(stock.sourcePath, 'inventory');
  assert.equal(stock.filename, path.resolve('model-fixtures/services.c4'));
  assert.ok(stock.hasSourceModel);
  assert.equal(orderEntry.atlas.wide.nodes.find(item => item.id === 'orders.orchestrator.workflow').tech, 'Java');

  const backend = compile('orders/backends.container.c4');
  assert.equal(backend.workspace, 'backends.container');
  assert.equal(backend.defaultView, '容器图');
  assert.deepEqual(roots(backend).map(n => n.id), ['api', 'orchestrator']);
  assert.deepEqual(compile('services.c4').atlas.wide.nodes.filter(n => !n.parent && !n.external).map(n => n.id),
    ['inventory', 'payment', 'returns']);
});

test('changing selections promotes or collapses the same object without loading sibling roots', () => {
  const selection = 'import { inventory, payment } from "./services.c4"';
  const none = compile('retail.c4', { 'retail.c4': retail.replace(selection, '') });
  assert.deepEqual(boundaryNames(none), ['库存系统', '支付系统']);
  assert.equal(none.relations.find(r => r.id === 'orders.reserve').to, 'inventory');
  assert.ok(!none.relations.some(r => r.id === 'payment.debit'));

  const one = compile('retail.c4', {
    'retail.c4': retail.replace(selection, 'import { inventory as supply } from "./orders/../services.c4"'),
    'services.c4': services + 'system audit "审计系统"',
    'orders/orders.system.c4': orders.replaceAll('stock', 'warehouse'),
  });
  assert.deepEqual(boundaryNames(one), ['支付系统']);
  assert.equal(one.relations.find(r => r.id === 'orders.reserve').to, 'supply');
  assert.ok(one.atlas.wide.nodes.some(n => n.id === 'supply.api'));
  assert.ok(!one.atlas.wide.nodes.some(n => n.id === 'audit' || n.id === 'returns'));
});

test('inlining a container preserves logical paths and dynamic steps', () => {
  const original = compile('orders/orders.system.c4');
  const inline = compile('orders/orders.system.c4', {
    'orders/orders.system.c4': orders.replace('{ api, orchestrator }', '{ api }')
      .replace('  container db', backends.slice(backends.indexOf('\n')).trimEnd() + '\n  container db'),
  });
  assert.deepEqual(inline.atlas.wide.nodes.map(n => n.id).sort(), original.atlas.wide.nodes.map(n => n.id).sort());
  assert.deepEqual(inline.views[0].steps.map(s => s.label), ['提交请求', '预留库存', '发起扣款', '保存订单']);
  assert.equal(inline.relations.find(r => r.id === 'orders.persist').label, '读写订单');
  assert.equal(inline.relations.find(r => r.id === 'orders.orchestrator.workflow.call').from,
    'orders.orchestrator.workflow.submitOrder');
});

test('external references can be reciprocal, and member paths retain real endpoints', () => {
  const model = compile('a.c4', {
    'a.c4': `import external { b } from "./b.c4"
      system a "A" {
        container api "A API"
        rel exchange api -> b.api "Exchange" async
        rel check api -> b.api.handler "Check" async
      }`,
    'b.c4': `import external { a } from "./a.c4"
      system b "B" { container api "B API" { component handler "Handler" } rel reply api -> a.api "Reply" }`,
  });
  const [relation] = model.relations;
  assert.equal(relation.toPath, 'b.api');
  assert.equal(relation.toName, 'B API');
  assert.equal(relation.to, 'b');
  assert.equal(model.relations[1].toPath, 'b.api.handler');
  assert.ok(!model.atlas.wide.nodes.some(n => n.id === 'b.api'));
  const atlas = prepare(model.atlas.wide, stage);
  const [edge] = visibleLinks(atlas, project(atlas, atlas.home).boxes);
  assert.equal(edge.to, 'b');
  assert.equal(edge.from, 'a');
  assert.equal(edge.relations[0].id, 'a.exchange');
});

test('ordinary imports preserve lexical scope and detect missing dependencies and multiple parents', () => {
  const files = {
    'a.c4': 'import { a } from "./b.c4"',
    'b.c4': 'system a "A" { container local "Local" rel read local -> b.api "Read" } system b "B" { container api "API" }',
  };
  assert.throws(() => compile('a.c4', files), error =>
    error instanceof C4Error && /未纳入.*b.api/.test(error.message) &&
    error.filename.endsWith('b.c4') && error.related.some(item => item.filename.endsWith('a.c4')));
  const imported = compile('a.c4', { ...files, 'a.c4': 'import { a, b as sibling } from "./b.c4"' });
  assert.equal(imported.relations[0].to, 'sibling.api');
  const external = compile('a.c4', {
    ...files, 'a.c4': 'import { a } from "./b.c4" import external { b as sibling } from "./b.c4"',
  });
  assert.equal(external.relations[0].to, 'sibling');
  assert.equal(external.relations[0].toPath, 'sibling.api');

  assert.throws(() => compile('a.c4', {
    'a.c4': `system a "A" { import { api } from "./b.c4" }
             system b "B" { import { api } from "./b.c4" }`,
    'b.c4': 'container api "API"',
  }), error => /同时归属于 a 和 b/.test(error.message) && error.related.length === 2);

  const cycle = compile('a.c4', {
    'a.c4': 'system a "A" { import { y } from "./b.c4" } container x "X"',
    'b.c4': 'system b "B" { import { x } from "./a.c4" } container y "Y"',
  });
  assert.ok(cycle.atlas.wide.nodes.some(n => n.id === 'a.y'));
  assert.throws(() => compile('a.c4', {
    'a.c4': 'system a "A" { import { y } from "./b.c4" }',
    'b.c4': 'container y "Y" { import { a } from "./a.c4" }',
  }), error => /a 循环包含自身/.test(error.message) && error.related.length === 2);
});

test('named views use the shared scene with the expected visible nodes and endpoints', () => {
  const model = compile('retail.c4', { 'retail.c4': retail + `
    landscape business of retail
    container services of orders
    component orchestration of orders.orchestrator
    code implementation of orders.orchestrator.workflow`,
  });
  const expected = {
    orderContext: ['customer', 'inventory', 'orders', 'payment'],
    business: ['bank', 'customer', 'inventory', 'orders', 'payment'],
    services: ['customer', 'inventory', 'orders.api', 'orders.db', 'orders.orchestrator', 'payment'],
    orchestration: ['orders.orchestrator.handler', 'orders.orchestrator.policy', 'orders.orchestrator.workflow'],
    implementation: ['orders.orchestrator.workflow.inventoryPort', 'orders.orchestrator.workflow.submitOrder'],
  };
  for (const view of model.views) {
    assert.equal(view.scene, undefined);
    const atlas = prepare(model.atlas.wide, stage, view.scope);
    const boxes = project(atlas, atlas.home).boxes;
    assert.deepEqual([...boxes.values()].filter(box => !box.open).map(box => box.node.id).sort(), expected[view.id]);
    if (view.id === 'services') {
      const link = visibleLinks(atlas, boxes).find(link => link.from === 'customer');
      assert.equal(link.to, 'orders.api');
      assert.deepEqual(link.relations.map(r => r.id), ['submit']);
    }
  }
});

test('deployment IDs are scoped to hosts, and ambiguous candidates are diagnosed', () => {
  const entry = 'orders/orders.system.c4';
  const model = compile(entry, { [entry]: orders + production });
  const view = model.views.find(v => v.id === 'production');
  assert.equal(view.title, '订单履约平台 · 部署图 · 生产环境');
  assert.equal(view.scene.wide.nodes.length, 3);
  assert.equal(new Set(view.scene.wide.nodes.map(n => n.id)).size, 3);
  assert.deepEqual(view.scene.wide.edges.flatMap(e => e.relations.map(r => r.id)).sort(),
    ['orders.accept', 'orders.persist']);
  assert.throws(() => compile(entry, {
    [entry]: orders + production.replace('instance copy of orders.db', 'instance copy of orders.db instance replica of orders.db'),
  }), error => /orders.persist.*端点不唯一/.test(error.message) &&
    error.related.some(item => item.label === '候选实例'));
});

test('0.2 rejects legacy syntax, invalid references and malformed imports with source positions', () => {
  for (const [source, expected] of [
    ['workspace w "W" { model {} }', /文件头无需花括号/],
    ['model {}', /不能声明 model/],
    ['import "./services.c4"', /命名导入列表/],
    ['import { api, } from "./services.c4"', /标识符/],
    ['import { x } from "https://example.org/x.c4"', /相对路径/],
    ['import { warehouse } from "./services.c4"', /inventory、payment、returns/],
    ['import { api } from "./services.c4"', /没有可导入的顶层声明 api/],
    ['import external { api } from "./orders/backends.container.c4"', /container.*需要 system/],
    ['system a "A" { import { inventory } from "./services.c4" }', /system.*需要 container/],
    ['import { inventory as stock } from "./services.c4" rel read stock -> inventory.api "Read"', /本地别名 stock.api/],
    ['import { api } from "./orders/backends.container.c4" import { inventory as api } from "./services.c4"', /backends.*services/],
    ['system s "S" { container api "API" } component bad of s', /system.*需要 container/],
    ['system s "S" { container api "API" } dynamic bad of s { step s.api }', /container.*需要 rel/],
    ['system s "S" dynamic bad of s {}', /至少需要一个 step/],
    ['system s "S" { container api "API" { component ui "UI" } } environment prod "Prod" { node h "Host" { instance i of s.api.ui } }', /component.*需要 system 或 container/],
    ['workspace w "W" person p "P" system s "S" { container api "API" } rel read p -> s.api "Read" dynamic bad of w { step read }', /超出 w 的取景范围/],
    ['system s "S" { } system t "T" { container s "Shadow" rel read s.api -> s "Read" }', /container s 没有直属成员 api/],
  ]) {
    assert.throws(() => compile('broken.c4', { 'broken.c4': source }), error =>
      error instanceof C4Error && expected.test(error.message) &&
      path.isAbsolute(error.filename) && Number.isInteger(error.offset) && error.end >= error.offset, source);
  }
});

test('filesystem loading reports imported syntax errors and observes canonical files', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'code-atlas-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'child'));
  const lib = path.join(dir, 'source.c4');
  const filename = path.join(dir, 'main.c4');
  const source = `import { a } from "./child/../source.c4"
    import { a as alias, b } from "./source.c4"
    rel compare alias -> b "Compare"`;
  const observed = [];
  const options = { filename, onDependency: (request, canonical) => observed.push([request, canonical]) };
  fs.writeFileSync(lib, 'system a "A" system b "B"');
  const model = buildDiagrams(source, options);
  assert.deepEqual(roots(model).map(n => n.id), ['a', 'b']);
  assert.equal(model.relations[0].from, 'a');
  assert.ok(observed.every(([request, canonical]) => request === lib && canonical === fs.realpathSync.native(lib)));

  fs.writeFileSync(lib, 'system a "A" { workspace invalid "Invalid" }');
  assert.throws(() => buildDiagrams(source, options), error =>
    error instanceof C4Error && error.filename === fs.realpathSync.native(lib) &&
    error.related.some(item => path.basename(item.filename) === 'main.c4'));
});
