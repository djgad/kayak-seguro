// Revisión estática de las Edge Functions sin Deno: analiza cada index.ts con Babel (preset TypeScript,
// tomado de app/node_modules) y verifica que lo que importa de ../_shared/*.mjs exista.
// No es un chequeo de tipos (eso requiere Deno / tsc).
'use strict';
const path = require('node:path');
const fs = require('node:fs');
const ROOT = path.resolve(__dirname, '../..');
const babel = require(require.resolve('@babel/core', { paths: [path.join(ROOT, 'app')] }));
const presetTs = require.resolve('@babel/preset-typescript', { paths: [path.join(ROOT, 'app')] });

(async () => {
  const dir = path.join(ROOT, 'supabase/functions');
  let bad = 0;
  for (const name of fs.readdirSync(dir).filter((d) => !d.startsWith('_'))) {
    const file = path.join(dir, name, 'index.ts');
    const code = fs.readFileSync(file, 'utf8');
    let ast;
    try {
      ast = babel.parseSync(code, { filename: file, presets: [presetTs], sourceType: 'module', babelrc: false, configFile: false });
    } catch (e) {
      console.error(`  ✗ ${name}/index.ts no compila: ${e.message}`);
      bad++;
      continue;
    }
    for (const node of ast.program.body.filter((n) => n.type === 'ImportDeclaration')) {
      const src = node.source.value;
      if (src.startsWith('npm:')) {
        if (!/^npm:@supabase\/supabase-js@2$/.test(src)) { console.error(`  ✗ ${name}: dependencia no permitida ${src}`); bad++; }
        continue;
      }
      const mod = await import(path.join(path.dirname(file), src));
      for (const s of node.specifiers) {
        if (!(s.imported.name in mod)) { console.error(`  ✗ ${name}: ${src} no exporta ${s.imported.name}`); bad++; }
      }
    }
    if (!/Deno\.serve\(/.test(code)) { console.error(`  ✗ ${name}: falta Deno.serve`); bad++; }
  }
  if (bad) process.exit(1);
  console.log('  index.ts de report, weather, send-whatsapp y send-email: sintaxis e importaciones correctas');
})();
