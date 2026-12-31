'use strict';
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const dir = path.join(__dirname, '..', 'js');
let bad = 0;
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.js'))) {
  try { execFileSync(process.execPath, ['--check', path.join(dir, f)], { stdio: 'pipe' }); }
  catch (e) { bad++; console.error(f, e.stderr.toString()); }
}
console.log(bad ? bad + ' 个文件有语法错误' : '语法检查通过');
process.exit(bad ? 1 : 0);
