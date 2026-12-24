/**
 * tools/build.mjs — bundle the game into one self-contained HTML file.
 *
 * No dependencies: it is a ~60-line module registry. Each ES module is turned
 * into a factory that receives (exports, require), which is enough for the
 * subset of module syntax this project uses (named imports, named exports).
 * The output inlines the CSS too, so dist/wasl.html runs from a double-click,
 * from a USB stick, or pasted into any static host.
 *
 *   node tools/build.mjs
 */

import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { join, dirname, basename } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const JS_DIR = join(ROOT, 'js');
const OUT = join(ROOT, 'dist', 'wasl.html');

const IMPORT_NAMED = /^import\s*\{([^}]+)\}\s*from\s*['"]\.\/(.+?\.js)['"];?\s*$/gm;
const IMPORT_NS = /^import\s*\*\s*as\s+([A-Za-z_$][\w$]*)\s*from\s*['"]\.\/(.+?\.js)['"];?\s*$/gm;
const EXPORT_DECL = /^export\s+(const|let|var|function|class|async\s+function)\s+([A-Za-z_$][\w$]*)/gm;

/** module id = file name without extension */
const id = (file) => basename(file).replace(/\.js$/, '');

function transform(source, self) {
  const exported = [];

  let code = source
    .replace(IMPORT_NS, (_, ns, from) => `const ${ns} = __require(${JSON.stringify(id(from))});`)
    .replace(IMPORT_NAMED, (_, names, from) => `const {${names}} = __require(${JSON.stringify(id(from))});`)
    .replace(EXPORT_DECL, (_, kind, name) => {
      exported.push(name);
      return `${kind} ${name}`;
    });

  if (/^\s*export\s/m.test(code)) {
    throw new Error(`${self}: unsupported export syntax left in module`);
  }

  const tail = exported.map((name) => `  __exports.${name} = ${name};`).join('\n');
  return `__define(${JSON.stringify(self)}, function (__exports, __require) {\n${code}\n${tail}\n});`;
}

function collectOrder(entry) {
  const order = [];
  const seen = new Set();
  const visit = (file) => {
    const key = id(file);
    if (seen.has(key)) return;
    seen.add(key);
    const source = readFileSync(join(JS_DIR, file), 'utf8');
    for (const m of source.matchAll(/^import\s*(?:\{[^}]*\}|\*\s*as\s+\w+)\s*from\s*['"]\.\/(.+?\.js)['"]/gm)) {
      visit(m[1]);
    }
    order.push({ key, source });
  };
  visit(entry);
  return order;
}

/* ------------------------------------------------------------------ */

const modules = collectOrder('main.js');
const bundle = modules.map(({ key, source }) => transform(source, key)).join('\n\n');

const registry = `(function () {
  var defs = {}, cache = {};
  function __define(id, factory) { defs[id] = factory; }
  function __require(id) {
    if (cache[id]) return cache[id];
    var mod = { exports: {} };
    cache[id] = mod.exports;
    defs[id](mod.exports, __require);
    return mod.exports;
  }
${bundle}
  __require('main');
})();`;

let html = readFileSync(join(ROOT, 'index.html'), 'utf8');

const css = ['css/base.css', 'css/ui.css']
  .map((f) => `/* ${f} */\n${readFileSync(join(ROOT, f), 'utf8')}`)
  .join('\n\n');

html = html
  .replace(
    /[ \t]*<link rel="stylesheet" href="css\/base\.css">\n[ \t]*<link rel="stylesheet" href="css\/ui\.css">\n/,
    `<style>\n${css}\n</style>\n`
  )
  .replace(/[ \t]*<script type="module" src="js\/main\.js"><\/script>/, `<script>\n${registry}\n</script>`);

if (html.includes('src="js/main.js"') || html.includes('href="css/')) {
  throw new Error('build: could not inline every asset — check index.html tags');
}

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, html);

const kb = (n) => `${(n / 1024).toFixed(1)} kB`;
console.log(`bundled ${modules.length} modules`);
console.log(`  js  ${kb(bundle.length)}`);
console.log(`  css ${kb(css.length)}`);
console.log(`  ->  ${OUT} (${kb(html.length)})`);
