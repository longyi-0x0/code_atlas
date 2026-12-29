'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { buildDiagrams } = require('../src/diagram');
const { standalonePage } = require('../src/page');

test('standalone HTML embeds the interactive model and SVG assets safely', async () => {
  const filename = require.resolve('../C4Explorer/Layout-0.4.c4');
  const workspace = '订单系统 </script> <布局>';
  const source = fs.readFileSync(filename, 'utf8').replace(/workspace shop "[^"]+"/, `workspace shop "${workspace}"`);
  const model = buildDiagrams(source, { filename });
  const html = await standalonePage(model, path.join(__dirname, '..', 'media'));

  assert.doesNotMatch(html, /<link\b|<script\b[^>]*\bsrc=/i);
  assert.doesNotMatch(html, /\bid="source"/);
  const [, payload] = html.match(/<script type="application\/json" id="diagram-data">([^<]+)<\/script>/);
  const data = JSON.parse(payload);
  assert.equal(data.workspace, workspace);
  assert.equal(data.views.find(view => view.id === 'internals').frame, 'orders');
  const database = data.atlas.wide.nodes.find(node => node.id === 'orders.database');
  assert.match(database.icon.image, /^data:image\/svg\+xml;base64,/);
  assert.equal(Object.hasOwn(database, 'filename'), false);
});
