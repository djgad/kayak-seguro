#!/usr/bin/env node
// Genera src/components/leafletAssets.js con Leaflet (JS y CSS) como texto, para que el mapa
// funcione sin internet (el WebView ya no lo descarga desde unpkg).
// Uso (desde la carpeta app/):  node scripts/build-leaflet-inline.js
// Vuelve a ejecutarlo si cambias la versión del paquete "leaflet".
'use strict';
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const dist = path.join(root, 'node_modules', 'leaflet', 'dist');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'node_modules', 'leaflet', 'package.json'), 'utf8'));
// "</script" dentro del JS cerraría la etiqueta <script> del HTML: se escapa por si acaso.
const js = fs.readFileSync(path.join(dist, 'leaflet.js'), 'utf8').replace(/<\/script/gi, '<\\/script');
// Las imágenes del CSS (marcadores por defecto, control de capas) no se usan: el mapa sólo usa divIcon y círculos.
const css = fs.readFileSync(path.join(dist, 'leaflet.css'), 'utf8').replace(/<\/style/gi, '<\\/style');

const out = `// ARCHIVO GENERADO — no editar a mano.
// Leaflet ${pkg.version} embebido (JS + CSS) para que el mapa funcione sin internet.
// Para regenerarlo (desde la carpeta app/):  node scripts/build-leaflet-inline.js
// Leaflet © Volodymyr Agafonkin y colaboradores, licencia BSD-2-Clause.
/* eslint-disable */
export const LEAFLET_VERSION = ${JSON.stringify(pkg.version)};
export const LEAFLET_CSS = ${JSON.stringify(css)};
export const LEAFLET_JS = ${JSON.stringify(js)};
`;
const target = path.join(root, 'src', 'components', 'leafletAssets.js');
fs.writeFileSync(target, out);
console.log(`Escrito ${path.relative(root, target)} (Leaflet ${pkg.version}, ${Math.round(out.length / 1024)} KB)`);
