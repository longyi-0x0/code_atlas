'use strict';

const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const hook = 'reference-transaction';
const marker = '# Code Atlas local installer';
const target = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-path', `hooks/${hook}`], {
  encoding: 'utf8',
}).trim();

if (fs.existsSync(target) && !fs.readFileSync(target, 'utf8').split(/\r?\n/).includes(marker)) {
  throw new Error(`An existing Git hook is installed at ${target}`);
}

const source = fs.readFileSync(path.join(__dirname, '..', '.githooks', hook), 'utf8');
fs.mkdirSync(path.dirname(target), { recursive: true });
fs.writeFileSync(target, source.replace(/\r\n/g, '\n'), { mode: 0o755 });
fs.chmodSync(target, 0o755);
console.log(`Installed Code Atlas Git hook at ${target}`);
