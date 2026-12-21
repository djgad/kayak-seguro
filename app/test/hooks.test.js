// Reglas de los hooks de React en toda la app (evita el cierre "Rendered more hooks than during the previous render").
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { execFileSync } = require('node:child_process');
const path = require('node:path');

test('ningún componente llama hooks después de un return o dentro de condiciones', () => {
  const out = execFileSync(process.execPath, [path.join(__dirname, '..', '..', 'tools', 'check_hooks.js')], { encoding: 'utf8' });
  assert.match(out, /^OK:/m);
});
