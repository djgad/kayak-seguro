// Revisa las "reglas de los hooks" de React en app/: un hook (useX) nunca después de un return condicional,
// ni dentro de if / bucles / callbacks / && / ?: de un componente. Uso: node tools/check_hooks.js
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..', 'app');
const parser = require(path.join(root, 'node_modules/@babel/parser'));
const traverse = require(path.join(root, 'node_modules/@babel/traverse')).default;

const files = [];
(function walk(d) {
  for (const f of fs.readdirSync(d)) {
    const p = path.join(d, f);
    if (f === 'node_modules' || f.startsWith('.') || f === 'android' || f === 'ios' || f === 'dist' || f === 'test') continue;
    const st = fs.statSync(p);
    if (st.isDirectory()) walk(p);
    else if (/\.(js|jsx)$/.test(f)) files.push(p);
  }
})(root);

const isHook = (n) => /^use[A-Z0-9]/.test(n);
const isComponentOrHook = (n) => !!n && (/^[A-Z]/.test(n) || isHook(n));
let problems = 0;

function fnName(p) {
  const n = p.node;
  if (n.id && n.id.name) return n.id.name;
  const par = p.parentPath;
  if (par && par.isVariableDeclarator() && par.node.id.name) return par.node.id.name;
  // forwardRef(function X(...)) / memo(...)
  if (par && par.isCallExpression()) {
    const gp = par.parentPath;
    if (gp && gp.isVariableDeclarator()) return gp.node.id.name;
  }
  return null;
}

for (const file of files) {
  const code = fs.readFileSync(file, 'utf8');
  let ast;
  try {
    ast = parser.parse(code, { sourceType: 'module', plugins: ['jsx'] });
  } catch (e) {
    continue;
  }
  traverse(ast, {
    CallExpression(p) {
      const callee = p.node.callee;
      const name = callee.type === 'Identifier' ? callee.name : callee.type === 'MemberExpression' && callee.property.type === 'Identifier' ? callee.property.name : null;
      if (!name || !isHook(name)) return;
      // función que contiene el hook
      const fn = p.getFunctionParent();
      if (!fn) return;
      const fname = fnName(fn);
      const where = `${path.relative(root, file)}:${p.node.loc.start.line}`;
      if (!isComponentOrHook(fname)) {
        // hook dentro de un callback de un componente → error
        let up = fn.parentPath ? fn.parentPath.getFunctionParent() : null;
        while (up && !isComponentOrHook(fnName(up))) up = up.parentPath ? up.parentPath.getFunctionParent() : null;
        if (up) { problems++; console.log(`✗ ${where} ${name} dentro de una función anidada de ${fnName(up)}`); }
        return;
      }
      // ¿condicional entre el hook y el cuerpo de la función?
      let q = p.parentPath;
      while (q && q !== fn) {
        if (q.isIfStatement() || q.isConditionalExpression() || q.isLogicalExpression() || q.isLoop() || q.isSwitchCase() || q.isTryStatement()) {
          problems++; console.log(`✗ ${where} ${name} dentro de una condición o bucle en ${fname}`); return;
        }
        q = q.parentPath;
      }
      // ¿hay un return antes (en el mismo cuerpo) que pueda saltarse este hook?
      const hookStart = p.node.start;
      let early = null;
      fn.traverse({
        Function(inner) { inner.skip(); },
        ReturnStatement(r) { if (r.node.start < hookStart && r.node.end < hookStart && !early) early = r.node.loc.start.line; },
      });
      if (early) { problems++; console.log(`✗ ${where} ${name} después de un return (línea ${early}) en ${fname}`); }
    },
  });
}
console.log(problems ? `${problems} problema(s)` : `OK: ${files.length} archivos sin hooks condicionales`);
process.exit(problems ? 1 : 0);
