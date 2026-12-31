'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');

test('index.html 引用的脚本和样式都存在，且按依赖顺序加载', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const srcs = [...html.matchAll(/src="\.\/(js\/[^"]+)"/g)].map((m) => m[1]);
  srcs.forEach((s) => assert.ok(fs.existsSync(path.join(root, s)), s));
  const order = ['config', 'util', 'weather', 'observe', 'forecast', 'game', 'extras', 'scene', 'ui', 'audio', 'main'];
  assert.deepStrictEqual(srcs.map((s) => path.basename(s, '.js')), order);
  assert.ok(fs.existsSync(path.join(root, 'styles.css')));
  assert.ok(html.includes('不构成现实气象预报或防灾指导'));
});
