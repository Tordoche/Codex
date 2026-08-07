/**
 * Bundles the game into a single self-contained HTML file — no modules, no
 * separate CSS, no network. That makes it openable straight from a phone's
 * Files app, hostable on any static server, and publishable as an artifact.
 *
 *   node tools/build-standalone.js
 *
 * Produces:
 *   dist/apex-rivals.html        complete document
 *   dist/apex-rivals.embed.html  body-only fragment for embedded hosts
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');

/** Dependency order: a module may only use names defined above it. */
const MODULES = [
  'src/core/math.js',
  'src/game/setup.js',
  'src/game/cars.js',
  'src/game/track.js',
  'src/game/vehicle.js',
  'src/game/ghost.js',
  'src/game/ai.js',
  'src/game/race.js',
  'src/core/loop.js',
  'src/core/input.js',
  'src/core/storage.js',
  'src/data/tracks.js',
  'src/render/minimap.js',
  'src/render/renderer.js',
  'src/ui/dom.js',
  'src/ui/hud.js',
  'src/ui/screens.js',
  'src/editor/editor.js',
  'src/screens/race.js',
  'src/main.js',
];

const IMPORT_RE = /^[ \t]*import[\s\S]*?from\s*['"][^'"]*['"];?[ \t]*$/gm;
const EXPORT_RE = /^([ \t]*)export\s+(?=(?:const|let|var|function|class|async)\b)/gm;

/** Top-level declarations, so we can refuse to emit a bundle with collisions. */
function topLevelNames(source) {
  const names = new Set();
  const re = /^(?:const|let|var|function|class)\s+([A-Za-z_$][\w$]*)/gm;
  for (const m of source.matchAll(re)) names.add(m[1]);
  return names;
}

function bundleScript() {
  const seen = new Map();
  const parts = [];

  for (const file of MODULES) {
    const raw = read(file);
    if (/^\s*export\s*\{/m.test(raw) || /export\s+default/.test(raw)) {
      throw new Error(`${file}: el empaquetador sólo entiende "export <declaración>"`);
    }
    const body = raw.replace(IMPORT_RE, '').replace(EXPORT_RE, '$1').trim();

    for (const name of topLevelNames(body)) {
      if (seen.has(name)) {
        throw new Error(`Nombre duplicado "${name}" en ${file} y ${seen.get(name)}`);
      }
      seen.set(name, file);
    }
    parts.push(`/* ---- ${file} ---- */\n${body}`);
  }

  // Modules are strict by default; keep that once they're plain script text.
  return `(function () {\n'use strict';\n\n${parts.join('\n\n')}\n})();`;
}

/** The page ships as one document, so grab whatever index.html has in <body>. */
function pageMarkup() {
  const html = read('index.html');
  const body = html.match(/<body[^>]*>([\s\S]*)<\/body>/i);
  if (!body) throw new Error('index.html sin <body>');
  return body[1].replace(/<script[\s\S]*?<\/script>/gi, '').trim();
}

/**
 * Embedded hosts size the frame themselves, and `height: 100%` collapses when
 * the ancestor has no fixed height. Pin the app to the visual viewport.
 */
const EMBED_CSS = `
/* --- ajustes para páginas empotradas --- */
html, body { height: 100dvh; min-height: 100dvh; overflow: hidden; }
`;

/**
 * The embed has no <head> of its own. Without a viewport meta the phone lays
 * the page out at 980 px and then scales it down: everything is tiny and the
 * canvas is rendering four times the pixels it needs. Add one if the host
 * hasn't already — and leave the host's alone if it has.
 */
const EMBED_BOOT = `<script>
(function () {
  if (document.querySelector('meta[name="viewport"]')) return;
  var m = document.createElement('meta');
  m.name = 'viewport';
  m.content = 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover';
  (document.head || document.documentElement).appendChild(m);
}());
</script>`;

const css = read('styles.css');
const script = bundleScript();
const markup = pageMarkup();
const title = 'Apex Rivals';

mkdirSync(join(ROOT, 'dist'), { recursive: true });

writeFileSync(join(ROOT, 'dist/apex-rivals.html'), `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover">
<meta name="theme-color" content="#12141a">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<title>${title}</title>
<style>
${css}
</style>
</head>
<body>
${markup}
<script>
${script}
</script>
</body>
</html>
`);

writeFileSync(join(ROOT, 'dist/apex-rivals.embed.html'), `<title>${title}</title>
${EMBED_BOOT}
<style>
${css}
${EMBED_CSS}
</style>
${markup}
<script>
${script}
</script>
`);

const kb = (s) => `${(Buffer.byteLength(s) / 1024).toFixed(0)} KB`;
console.log(`dist/apex-rivals.html        ${kb(css + script + markup)} (aprox.)`);
console.log(`dist/apex-rivals.embed.html  mismo contenido, sin <html>/<head>`);
console.log(`${MODULES.length} módulos empaquetados, sin nombres duplicados.`);
