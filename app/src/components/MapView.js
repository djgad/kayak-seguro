// Mapa en vivo: WebView con Leaflet 1.9.4 EMBEBIDO (sin unpkg). Sin API keys.
// v4: capas "Calles" (OpenStreetMap o app.json → expo.extra.tileUrl), "Satélite" (Esri World Imagery) y
// "Topográfico" (OpenTopoMap), más la capa opcional "Cartas náuticas" (OpenSeaMap). La elección se recuerda
// (src/mapPrefs.js) y vale para todos los mapas de la app.
// Teselas de zonas descargadas: se leen del teléfono ({documentDirectory}/tiles/<capa>/{z}/{x}/{y}.png; las zonas
// antiguas en tiles/{z}/{x}/{y}.png cuentan como "calles").
// El lado React Native envía actualizaciones con injectJavaScript; la página avisa con postMessage
// ('ready', 'userMoved' cuando el usuario arrastra el mapa y 'moved' con el centro actual).
import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { LEAFLET_CSS, LEAFLET_JS } from './leafletAssets';
import { DOC_DIR, TILE_DIR, tileConfig } from '../tiles';
import { MAP_LAYERS, MAP_OVERLAYS, layerById } from '../logic';
import { currentMapPrefs, subscribeMapPrefs, updateMapPrefs } from '../mapPrefs';
import { colors } from '../theme';

const MAP_CSS = `
  html, body, #map { height: 100%; margin: 0; padding: 0; background: #cfe0ef; }
  #offline { display: none; position: absolute; inset: 0; align-items: center; justify-content: center;
    font: 700 18px sans-serif; color: #0B2545; text-align: center; padding: 24px; }
  .blob { filter: url(#ksBlob); }
  .me { width: 34px; height: 34px; transition: transform .4s linear; filter: drop-shadow(0 1px 2px rgba(0,0,0,.55)); }
  .me svg { width: 34px; height: 34px; display: block; }
  .k { width: 20px; height: 20px; border-radius: 50%; border: 3px solid #fff; box-sizing: border-box;
    box-shadow: 0 0 0 2px #0B2545; }
  .k-active { background: #157A3A; } .k-returning { background: #1D4E89; }
  .k-alarm { background: #F4A100; } .k-emergency { background: #C1121F; animation: pulse 1s infinite; }
  .kb { width: 24px; height: 24px; filter: drop-shadow(0 1px 1px rgba(0,0,0,.5)); border-radius: 50%; }
  .kb svg { width: 24px; height: 24px; display: block; }
  .kb-em { animation: pulse 1s infinite; }
  @keyframes pulse { 0% { box-shadow: 0 0 0 0 rgba(193,18,31,.9); } 70% { box-shadow: 0 0 0 22px rgba(193,18,31,0); }
    100% { box-shadow: 0 0 0 0 rgba(193,18,31,0); } }
  .leaflet-tooltip.lbl { font: 700 13px sans-serif; color: #0B2545; padding: 2px 6px; }
  .leaflet-tooltip.lbl-emergency { background: #C1121F; color: #fff; border-color: #8E0D17; }
  .fish { width: 30px; height: 30px; border-radius: 50%; border: 3px solid #fff; box-sizing: border-box;
    font: 900 12px/24px sans-serif; color: #fff; text-align: center; box-shadow: 0 0 0 2px rgba(11,37,69,.85); }
  .fish-pending { border-style: dashed; opacity: 0.8; }
  .fishic { width: 44px; height: 28px; filter: drop-shadow(0 1px 2px rgba(0,0,0,.6)); }
  .fishic.fish-pending { opacity: .65; }
  .cpop { font: 14px sans-serif; color: #0B2545; min-width: 190px; }
  .cpop .ch { display: flex; align-items: center; gap: 6px; border-bottom: 3px solid; padding-bottom: 4px; margin-bottom: 6px; font-size: 16px; }
  .cpop table { border-collapse: collapse; width: 100%; }
  .cpop td { padding: 2px 4px; vertical-align: top; }
  .cpop td.k { color: #5F6E84; font-weight: 700; white-space: nowrap; }
  .cpop .priv { color: #5F6E84; font-size: 12px; font-style: italic; margin-top: 6px; }
  .legend { background: rgba(255,255,255,.92); border-radius: 10px; padding: 6px 8px; font: 700 13px sans-serif;
    color: #0B2545; box-shadow: 0 1px 4px rgba(0,0,0,.35); max-width: 150px; }
  .legend .row { display: flex; align-items: center; margin: 2px 0; white-space: nowrap; }
  .legend .dot { width: 14px; height: 14px; border-radius: 50%; border: 2px solid #fff; margin-right: 6px;
    box-shadow: 0 0 0 1px #0B2545; flex: none; }
  .pin { width: 34px; height: 34px; border-radius: 50%; border: 4px solid #fff; box-sizing: border-box;
    font: 900 14px/26px sans-serif; color: #fff; text-align: center; box-shadow: 0 0 0 2px #0B2545; }
  .pin-start { background: #157A3A; } .pin-end { background: #C1121F; }
  .star { width: 34px; height: 34px; font: 900 26px/34px sans-serif; text-align: center; color: #F4C20D;
    text-shadow: 0 0 2px #0B2545, 0 0 2px #0B2545, 0 0 4px #0B2545; }
  .star-pending { opacity: 0.6; }
`;

const MAP_SCRIPT = `(function () {
  function post(msg) { if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify(msg)); }
  if (typeof L === 'undefined') {
    document.getElementById('offline').style.display = 'flex'; // no debería pasar: Leaflet va embebido
    window.__ks = function () {};
    post({ type: 'offline' });
    return;
  }
  var map = L.map('map', { zoomControl: true, attributionControl: true, tapHold: true }).setView([-33.02, -71.63], 12);
  var CFG = window.__KS_CFG || {};
  var LAYERS = CFG.layers || {};
  // Capa de teselas: si la tesela está en una zona descargada (de la misma capa), se carga el archivo local;
  // si no existe (o falla), se pide por internet.
  var localBase = CFG.localBase || null, localRanges = [];
  function localDir(layerId, z, x, y) {
    for (var i = 0; i < localRanges.length; i++) {
      var r = localRanges[i];
      if ((r.layer || 'calles') === layerId && r.z === z && x >= r.xMin && x <= r.xMax && y >= r.yMin && y <= r.yMax) return r.dir || '';
    }
    return null;
  }
  var KsTiles = L.TileLayer.extend({
    createTile: function (coords, done) {
      var tile = document.createElement('img');
      tile.alt = ''; tile.setAttribute('role', 'presentation');
      var online = this.getTileUrl(coords);
      var dir = localBase && this.options.ksLocal ? localDir(this.options.ksId, coords.z, coords.x, coords.y) : null;
      var useLocal = dir !== null;
      var triedOnline = !useLocal;
      tile.onload = function () { done(null, tile); };
      tile.onerror = function (e) {
        if (!triedOnline) { triedOnline = true; tile.src = online; }
        else done(e, tile);
      };
      tile.src = useLocal ? (localBase + dir + coords.z + '/' + coords.x + '/' + coords.y + '.png') : online;
      return tile;
    }
  });
  function makeLayer(id, local, extra) {
    var d = LAYERS[id] || LAYERS.calles;
    var opts = { maxZoom: 19, maxNativeZoom: d.maxNativeZoom || 19, attribution: d.attribution, ksId: d.id, ksLocal: local };
    if (d.subdomains) opts.subdomains = d.subdomains;
    for (var k in (extra || {})) opts[k] = extra[k];
    return new KsTiles(d.url, opts);
  }
  var baseId = CFG.base || 'calles';
  var baseLayer = makeLayer(baseId, true).addTo(map);
  var overlayId = null, overlayLayer = null;
  function setBase(id) {
    if (!LAYERS[id] || id === baseId) return;
    map.removeLayer(baseLayer);
    baseId = id;
    baseLayer = makeLayer(id, true).addTo(map);
    baseLayer.bringToBack();
  }
  function setOverlay(id) {
    if (id === overlayId) return;
    if (overlayLayer) { map.removeLayer(overlayLayer); overlayLayer = null; }
    overlayId = id || null;
    if (overlayId && LAYERS[overlayId]) overlayLayer = makeLayer(overlayId, false, { opacity: 1, zIndex: 5 }).addTo(map);
  }
  if (CFG.overlay) setOverlay(CFG.overlay);

  var catchLayer = L.layerGroup().addTo(map);
  var pinLayer = L.layerGroup().addTo(map);
  var legend = L.control({ position: 'bottomright' });
  var legendDiv = null;
  legend.onAdd = function () { legendDiv = L.DomUtil.create('div', 'legend'); L.DomEvent.disableClickPropagation(legendDiv); return legendDiv; };
  var legendOn = false;
  var zoneCircle = null;
  function postMoved() {
    var c = map.getCenter(), b = map.getBounds();
    post({ type: 'moved', lat: c.lat, lon: c.lng, zoom: map.getZoom(),
      bounds: { south: b.getSouth(), west: b.getWest(), north: b.getNorth(), east: b.getEast() } });
  }
  map.on('moveend', postMoved);
  // v0.6: mantener presionado = guardar punto; tocar el mapa = cerrar la ficha de una zona
  var lastHold = 0;
  map.on('contextmenu', function (e) {
    var t = Date.now(); if (t - lastHold < 900) return; lastHold = t;
    post({ type: 'longPress', lat: e.latlng.lat, lon: e.latlng.lng });
  });
  map.on('click', function () { post({ type: 'mapTap' }); });
  var zoneLayer = L.layerGroup().addTo(map);
  var spotLayer = L.layerGroup().addTo(map);
  var meMarker = null, accCircle = null, lastHd = null;
  var BOAT_SVG = '<svg viewBox="0 0 34 34"><path d="M17 2 C22 8 24 14 24 21 L24 29 Q24 32 21 32 L13 32 Q10 32 10 29 L10 21 C10 14 12 8 17 2 Z" fill="#FF8A00" stroke="#fff" stroke-width="2.2" stroke-linejoin="round"/><path d="M17 7 C19.5 11 20.5 15 20.5 20 L13.5 20 C13.5 15 14.5 11 17 7 Z" fill="#0B2545" opacity=".85"/><rect x="13" y="23" width="8" height="5" rx="1.5" fill="#fff" opacity=".9"/></svg>';
  var track = L.polyline([], { color: '#FF8A00', weight: 5, opacity: 0.9 }).addTo(map);
  var others = {};
  var follow = true, firstFix = true, programmatic = false;

  function moveTo(lat, lon, zoom) {
    programmatic = true;
    if (zoom) map.setView([lat, lon], zoom); else map.panTo([lat, lon]);
    setTimeout(function () { programmatic = false; }, 600);
  }
  map.on('dragstart', function () { if (!programmatic && follow) { follow = false; post({ type: 'userMoved' }); } });

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function safeColor(c) { return /^#[0-9a-fA-F]{3,8}$/.test(String(c || '')) ? c : '#1D4E89'; }

  function setMe(me) {
    if (!me || typeof me.lat !== 'number') return;
    var ll = [me.lat, me.lon];
    if (!meMarker) {
      // v0.8: tu posición es un barco (vista desde arriba) que apunta hacia tu rumbo
      meMarker = L.marker(ll, { icon: L.divIcon({ className: '', html: '<div class="me" id="meBoat">' + BOAT_SVG + '</div>', iconSize: [34, 34], iconAnchor: [17, 17] }), zIndexOffset: 1000 }).addTo(map);
      meMarker.bindTooltip('Yo', { permanent: true, direction: 'top', offset: [0, -18], className: 'lbl' });
    } else meMarker.setLatLng(ll);
    var hd = typeof me.heading === 'number' && me.heading >= 0 && (me.speed == null || me.speed > 0.3) ? me.heading : (typeof me.lastHeading === 'number' ? me.lastHeading : null);
    if (hd !== null) { lastHd = hd; }
    var el = document.getElementById('meBoat');
    if (el && lastHd !== null) el.style.transform = 'rotate(' + Math.round(lastHd) + 'deg)';
    if (typeof me.accuracy === 'number') {
      if (!accCircle) accCircle = L.circle(ll, { radius: me.accuracy, color: '#FF8A00', weight: 1, fillOpacity: 0.12 }).addTo(map);
      else { accCircle.setLatLng(ll); accCircle.setRadius(me.accuracy); }
    }
    if (firstFix) { firstFix = false; if (follow) moveTo(me.lat, me.lon, 15); }
    else if (follow) moveTo(me.lat, me.lon);
  }

  function setKayakers(list) {
    var seen = {};
    (list || []).forEach(function (k) {
      if (typeof k.lat !== 'number') return;
      var id = String(k.userId); seen[id] = true;
      var st = ['active', 'returning', 'alarm', 'emergency'].indexOf(k.status) >= 0 ? k.status : 'active';
      var col = { active: '#157A3A', returning: '#1D4E89', alarm: '#F4A100', emergency: '#C1121F' }[st];
      var icon = L.divIcon({ className: '', html: '<div class="kb' + (st === 'emergency' ? ' kb-em' : '') + '">' + BOAT_SVG.replace('#FF8A00', col) + '</div>', iconSize: [24, 24], iconAnchor: [12, 12] });
      var label = esc(k.name || 'Kayakista') + (st === 'emergency' ? ' ⚠' : '');
      var o = others[id];
      if (!o) {
        o = { m: L.marker([k.lat, k.lon], { icon: icon }).addTo(map), st: st };
        o.m.on('click', function (ev) { L.DomEvent.stopPropagation(ev); post({ type: 'kayakerTap', id: id }); });
        o.m.bindTooltip(label, { permanent: true, direction: 'top', offset: [0, -10], className: 'lbl' + (st === 'emergency' ? ' lbl-emergency' : '') });
        others[id] = o;
      } else {
        o.m.setLatLng([k.lat, k.lon]);
        if (o.st !== st) {
          o.m.setIcon(icon); o.st = st;
          o.m.unbindTooltip();
          o.m.bindTooltip(label, { permanent: true, direction: 'top', offset: [0, -10], className: 'lbl' + (st === 'emergency' ? ' lbl-emergency' : '') });
        }
      }
    });
    Object.keys(others).forEach(function (id) { if (!seen[id]) { map.removeLayer(others[id].m); delete others[id]; } });
  }

  // Capturas (privadas) con color y sigla por especie + leyenda con las especies presentes.
  // v0.9: silueta de pez (vista de lado) según la especie
  function fishSvg(shape, col) {
    var body, tail, extra = '';
    if (shape === 'torpedo') { body = '<path d="M4 14 C10 7 26 7 34 14 C26 21 10 21 4 14 Z"/>'; tail = '<path d="M33 14 L43 6 L40 14 L43 22 Z"/>'; extra = '<path d="M16 8 L20 4 L23 8 Z"/>'; }
    else if (shape === 'slim') { body = '<path d="M3 14 C10 10 27 10 35 14 C27 18 10 18 3 14 Z"/>'; tail = '<path d="M34 14 L42 9 L42 19 Z"/>'; extra = '<rect x="8" y="13.3" width="22" height="1.4" fill="#fff" opacity=".7"/>'; }
    else if (shape === 'flat') { body = '<ellipse cx="19" cy="14" rx="15" ry="10"/>'; tail = '<path d="M33 14 L42 8 L42 20 Z"/>'; extra = '<path d="M6 7 Q19 1 32 7 M6 21 Q19 27 32 21" stroke="' + col + '" stroke-width="2" fill="none"/>'; }
    else if (shape === 'eel') { body = '<path d="M3 15 C8 9 13 19 19 13 C25 7 30 17 36 12 L42 10 L40 15 L42 19 L36 17 C30 22 25 12 19 18 C13 24 8 14 3 17 Z"/>'; tail = ''; }
    else if (shape === 'deep') { body = '<path d="M4 14 C8 3 26 3 32 14 C26 25 8 25 4 14 Z"/>'; tail = '<path d="M31 14 L42 6 L42 22 Z"/>'; extra = '<path d="M14 4 L20 1 L24 5 Z"/>'; }
    else { body = '<path d="M4 14 C9 5 25 5 33 14 C25 23 9 23 4 14 Z"/>'; tail = '<path d="M32 14 L42 7 L42 21 Z"/>'; extra = '<path d="M15 6 L19 2 L23 6 Z"/>'; }
    return '<svg viewBox="0 0 44 28" width="44" height="28"><g fill="' + col + '" stroke="#fff" stroke-width="1.6" stroke-linejoin="round">' + tail + body + '</g>' + extra +
      '<circle cx="9" cy="12.5" r="2.2" fill="#fff"/><circle cx="9" cy="12.5" r="1.1" fill="#0B2545"/></svg>';
  }

  function setCatches(list, leg) {
    catchLayer.clearLayers();
    (list || []).forEach(function (c) {
      if (typeof c.lat !== 'number') return;
      var col = safeColor(c.color);
      var html = '<div class="fishic' + (c.pending ? ' fish-pending' : '') + '">' + fishSvg(c.shape, col) + '</div>';
      var m = L.marker([c.lat, c.lon], { icon: L.divIcon({ className: '', html: html, iconSize: [44, 28], iconAnchor: [22, 14] }) });
      var rows = (c.details || []).map(function (d) { return '<tr><td class="k">' + esc(d[0]) + '</td><td>' + esc(d[1]) + '</td></tr>'; }).join('');
      m.bindPopup('<div class="cpop"><div class="ch" style="border-color:' + col + '">' + fishSvg(c.shape, col) + '<b>' + esc(c.species || c.label || 'Captura') + '</b></div>' +
        (rows ? '<table>' + rows + '</table>' : (c.sub ? esc(c.sub) : '')) + '<div class="priv">Privado: sólo lo ves tú</div></div>', { maxWidth: 260 });
      catchLayer.addLayer(m);
    });
    if (leg && leg.length) {
      if (!legendOn) { legend.addTo(map); legendOn = true; }
      legendDiv.innerHTML = leg.map(function (l) {
        return '<div class="row"><span class="dot" style="background:' + safeColor(l.color) + '"></span>' + esc(l.emoji || '') + ' ' + esc(l.label) + (l.count ? ' (' + Number(l.count) + ')' : '') + '</div>';
      }).join('');
    } else if (legendOn) { map.removeControl(legend); legendOn = false; }
  }

  // Marcadores de inicio y fin de una ruta (visor de zarpes)
  function setPins(list) {
    pinLayer.clearLayers();
    (list || []).forEach(function (p) {
      if (typeof p.lat !== 'number') return;
      var cls = p.kind === 'end' ? 'pin-end' : 'pin-start';
      var m = L.marker([p.lat, p.lon], { icon: L.divIcon({ className: '', html: '<div class="pin ' + cls + '">' + esc(p.short || '') + '</div>', iconSize: [34, 34], iconAnchor: [17, 17] }), zIndexOffset: 900 });
      if (p.label) m.bindTooltip(esc(p.label), { permanent: true, direction: 'top', offset: [0, -16], className: 'lbl' });
      pinLayer.addLayer(m);
    });
  }

  // v0.6: zonas del mapa de pique. v0.9.2: manchas difusas tipo cardumen (z.parts con capas de borde suave);
  // se aceptan aún rectángulos (z.s/w/n/e) por compatibilidad.
  var blobFilterReady = false;
  function ensureBlobFilter() {
    if (blobFilterReady) return;
    var svg = map.getPanes().overlayPane.querySelector('svg');
    if (!svg) return;
    var ns = 'http://www.w3.org/2000/svg';
    var defs = document.createElementNS(ns, 'defs');
    var f = document.createElementNS(ns, 'filter');
    f.setAttribute('id', 'ksBlob'); f.setAttribute('x', '-50%'); f.setAttribute('y', '-50%');
    f.setAttribute('width', '200%'); f.setAttribute('height', '200%');
    var g = document.createElementNS(ns, 'feGaussianBlur'); g.setAttribute('stdDeviation', '5');
    f.appendChild(g); defs.appendChild(f); svg.insertBefore(defs, svg.firstChild);
    blobFilterReady = true;
  }
  function setZones(list) {
    zoneLayer.clearLayers();
    (list || []).forEach(function (z) {
      var col = safeColor(z.color);
      var tap = function (ev) { L.DomEvent.stopPropagation(ev); post({ type: 'zoneTap', id: z.id }); };
      if (Array.isArray(z.parts) && z.parts.length) {
        z.parts.forEach(function (part, pi) {
          (part.layers || []).forEach(function (ly, li) {
            if (!Array.isArray(ly.pts) || ly.pts.length < 3) return;
            var sel = z.sel && pi === 0 && li === 0;
            var poly = L.polygon(ly.pts, { stroke: sel, color: '#0B2545', weight: 3, dashArray: sel ? '6 6' : null,
              fillColor: col, fillOpacity: Math.max(0.03, Math.min(0.9, Number(ly.fill) || 0.2)),
              smoothFactor: 0.5, className: sel ? 'blob-sel' : 'blob' });
            poly.on('click', tap);
            zoneLayer.addLayer(poly);
          });
        });
        return;
      }
      if (typeof z.s !== 'number') return;
      var r = L.rectangle([[z.s, z.w], [z.n, z.e]], { color: z.sel ? '#0B2545' : col, weight: z.sel ? 4 : 1, opacity: 0.9,
        fillColor: col, fillOpacity: Math.max(0.05, Math.min(0.9, Number(z.fill) || 0.3)) });
      r.on('click', tap);
      zoneLayer.addLayer(r);
    });
    ensureBlobFilter();
  }

  // v0.6: puntos de pesca favoritos (estrellas, sólo los del dueño)
  function setSpots(list) {
    spotLayer.clearLayers();
    (list || []).forEach(function (p) {
      if (typeof p.lat !== 'number') return;
      var m = L.marker([p.lat, p.lon], { icon: L.divIcon({ className: '', html: '<div class="star' + (p.pending ? ' star-pending' : '') + '">★</div>', iconSize: [34, 34], iconAnchor: [17, 17] }), zIndexOffset: 800 });
      m.bindTooltip(esc(p.name || 'Punto'), { permanent: true, direction: 'top', offset: [0, -14], className: 'lbl' });
      m.on('click', function (ev) { L.DomEvent.stopPropagation(ev); post({ type: 'spotTap', id: String(p.id) }); });
      spotLayer.addLayer(m);
    });
  }

  function fitAll() {
    var b = L.latLngBounds([]);
    track.getLatLngs().forEach(function (ll) { b.extend(ll); });
    pinLayer.eachLayer(function (l) { b.extend(l.getLatLng()); });
    catchLayer.eachLayer(function (l) { b.extend(l.getLatLng()); });
    Object.keys(others).forEach(function (id) { b.extend(others[id].m.getLatLng()); }); // v0.5: modo administrador
    if (!b.isValid()) return;
    programmatic = true; follow = false;
    if (b.getNorthEast().equals(b.getSouthWest())) map.setView(b.getCenter(), 15);
    else map.fitBounds(b, { padding: [30, 30], maxZoom: 16 });
    setTimeout(function () { programmatic = false; }, 600);
  }

  function setZone(z) {
    if (zoneCircle) { map.removeLayer(zoneCircle); zoneCircle = null; }
    if (z && typeof z.lat === 'number') {
      zoneCircle = L.circle([z.lat, z.lon], { radius: z.radiusKm * 1000, color: '#1D4E89', weight: 2, dashArray: '6 6', fillOpacity: 0.06 }).addTo(map);
    }
  }

  window.__ks = function (msg) {
    try {
      if (msg.type === 'offlineTiles') { localRanges = msg.ranges || []; if (msg.localBase !== undefined) localBase = msg.localBase; baseLayer.redraw(); return; }
      if (msg.type === 'layers') { setBase(msg.base); setOverlay(msg.overlay); return; }
      if (msg.type === 'catches') { setCatches(msg.catches, msg.legend); return; }
      if (msg.type === 'pins') { setPins(msg.pins); return; }
      if (msg.type === 'zones') { setZones(msg.zones); return; }
      if (msg.type === 'spots') { setSpots(msg.spots); return; }
      if (msg.type === 'fitAll') { fitAll(); return; }
      if (msg.type === 'zone') { setZone(msg.zone); return; }
      if (msg.type === 'fitZone' && msg.zone) { setZone(msg.zone); programmatic = true; map.fitBounds(zoneCircle.getBounds(), { padding: [10, 10] }); setTimeout(function () { programmatic = false; }, 600); return; }
      if (msg.type === 'me') setMe(msg.me);
      else if (msg.type === 'trackReset') track.setLatLngs(msg.points || []);
      else if (msg.type === 'trackAppend') (msg.points || []).forEach(function (p) { track.addLatLng(p); });
      else if (msg.type === 'kayakers') setKayakers(msg.kayakers);
      else if (msg.type === 'follow') { follow = !!msg.value; if (follow && meMarker) { var ll = meMarker.getLatLng(); moveTo(ll.lat, ll.lng); } }
      else if (msg.type === 'center') { moveTo(msg.lat, msg.lon, msg.zoom || 15); }
      else if (msg.type === 'focus') {
        follow = false; post({ type: 'userMoved' });
        moveTo(msg.lat, msg.lon, 15);
        L.popup().setLatLng([msg.lat, msg.lon]).setContent(esc(msg.label || 'Última posición')).openOn(map);
      }
    } catch (e) { post({ type: 'error', message: String(e) }); }
  };
  post({ type: 'ready' });
  postMoved();
})();
`;

function buildHtml(cfg) {
  return (
    '<!DOCTYPE html><html lang="es"><head><meta charset="utf-8" />' +
    '<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no" />' +
    '<style>' + LEAFLET_CSS + '</style><style>' + MAP_CSS + '</style></head><body>' +
    '<div id="map"></div>' +
    '<div id="offline">No se pudo iniciar el mapa.<br/>Tu ruta se sigue registrando.</div>' +
    '<script>' + LEAFLET_JS + '</script>' +
    '<script>window.__KS_CFG = ' + JSON.stringify(cfg).replace(/</g, '\\u003c') + ';</script>' +
    '<script>' + MAP_SCRIPT + '</script>' +
    '</body></html>'
  );
}

// Definición de capas para la página: "Calles" usa la plantilla de app.json (expo.extra.tileUrl) si existe.
const TILE_CFG = tileConfig();
const LAYER_DEFS = {};
[...MAP_LAYERS, ...MAP_OVERLAYS].forEach((l) => {
  LAYER_DEFS[l.id] = { id: l.id, url: l.url, attribution: l.attribution, subdomains: l.subdomains || '', maxNativeZoom: l.maxNativeZoom };
});
LAYER_DEFS.calles = { ...LAYER_DEFS.calles, url: TILE_CFG.url, attribution: TILE_CFG.attribution };
const htmlCache = {};
function htmlFor(base, overlay) {
  const key = `${base}|${overlay || ''}`;
  if (!htmlCache[key]) htmlCache[key] = buildHtml({ layers: LAYER_DEFS, base, overlay, localBase: TILE_DIR });
  return htmlCache[key];
}

// Botón y panel para elegir la capa del mapa (grande, para usar con las manos mojadas).
function LayerSwitcher({ prefs, compact }) {
  const [open, setOpen] = useState(false);
  const cur = layerById(prefs.base);
  return (
    <View style={[styles.switcher, compact && styles.switcherCompact]} pointerEvents="box-none">
      {open ? (
        <View style={styles.panel}>
          {MAP_LAYERS.map((l) => {
            const on = prefs.base === l.id;
            return (
              <Pressable
                key={l.id}
                onPress={() => {
                  updateMapPrefs({ base: l.id });
                  setOpen(false);
                }}
                style={[styles.opt, on && styles.optOn]}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
              >
                <Text style={[styles.optText, on && styles.optTextOn]}>{on ? '● ' : '○ '}{l.label}</Text>
              </Pressable>
            );
          })}
          <Pressable
            onPress={() => updateMapPrefs({ overlay: prefs.overlay ? null : 'nautico' })}
            style={[styles.opt, prefs.overlay && styles.optOn]}
            accessibilityRole="switch"
            accessibilityState={{ checked: !!prefs.overlay }}
          >
            <Text style={[styles.optText, prefs.overlay && styles.optTextOn]}>{prefs.overlay ? '☑ ' : '☐ '}Cartas náuticas</Text>
          </Pressable>
        </View>
      ) : null}
      <Pressable
        onPress={() => setOpen((o) => !o)}
        style={styles.layerBtn}
        accessibilityRole="button"
        accessibilityLabel={`Capa del mapa: ${cur.label}. Cambiar capa`}
      >
        <Text style={styles.layerBtnText}>{open ? '✕ Cerrar' : `🗺 ${cur.label}${prefs.overlay ? ' + náutica' : ''}`}</Text>
      </Pressable>
    </View>
  );
}

// Props: me {lat, lon, accuracy}, track [{lat, lon}], kayakers [...], follow, onUserMoved, baseUrl,
//   catches [{lat, lon, label, sub, pending, color, short}] (privadas, sólo del dueño), catchLegend [{label, color, emoji, count}],
//   offlineRanges [{z,xMin,xMax,yMin,yMax, layer, dir}], zone {lat, lon, radiusKm} (vista previa de descarga),
//   pins [{lat, lon, kind: 'start'|'end', label, short}], fitKey (cambia => encuadra ruta+pines+capturas),
//   onCenterChange({lat, lon, zoom, bounds: {south, west, north, east}}), showLayerButton (por defecto sí), compactLayerButton
//   v0.6: zones [{id, color, sel, parts:[{layers:[{pts,fill}]}]}] (v0.9.2 manchas; aún acepta {s,w,n,e,fill}) + onZoneTap(id) (mapa de pique), spots [{id, lat, lon, name, pending}] +
//   onSpotTap(id) (puntos favoritos), onKayakerTap(id) (bote de otro kayakista, v1.3.1), onLongPress({lat, lon}) (mantener presionado), onMapTap()
const KayakMap = forwardRef(function KayakMap(
  {
    me,
    track,
    kayakers,
    follow,
    onUserMoved,
    baseUrl,
    catches,
    catchLegend,
    offlineRanges,
    zone,
    pins,
    fitKey,
    onCenterChange,
    showLayerButton = true,
    compactLayerButton,
    zones,
    onZoneTap,
    spots,
    onSpotTap,
    onKayakerTap,
    onLongPress,
    onMapTap,
  },
  ref,
) {
  const web = useRef(null);
  const ready = useRef(false);
  const sentTrack = useRef(0);
  const hasOffline = !!(offlineRanges && offlineRanges.length && DOC_DIR);
  const [prefs, setPrefs] = useState(currentMapPrefs);
  const startPrefs = useRef(currentMapPrefs()).current; // la página arranca con esta capa; después se cambia sin recargar

  useEffect(() => subscribeMapPrefs(setPrefs), []);

  const send = useCallback((msg) => {
    if (!web.current || !ready.current) return;
    web.current.injectJavaScript(`window.__ks && window.__ks(${JSON.stringify(msg)}); true;`);
  }, []);

  const syncTrack = useCallback(
    (full) => {
      const pts = track || [];
      if (full || pts.length < sentTrack.current) {
        send({ type: 'trackReset', points: pts.map((p) => [p.lat, p.lon]) });
      } else if (pts.length > sentTrack.current) {
        send({ type: 'trackAppend', points: pts.slice(sentTrack.current).map((p) => [p.lat, p.lon]) });
      }
      sentTrack.current = pts.length;
    },
    [track, send],
  );

  useImperativeHandle(
    ref,
    () => ({
      center: (lat, lon, zoom) => send({ type: 'center', lat, lon, zoom }),
      focus: (lat, lon, label) => send({ type: 'focus', lat, lon, label }),
      fitZone: (z) => send({ type: 'fitZone', zone: z }),
      fitAll: () => send({ type: 'fitAll' }),
    }),
    [send],
  );

  const sendOffline = useCallback(() => send({ type: 'offlineTiles', ranges: offlineRanges || [] }), [offlineRanges, send]);
  const sendCatches = useCallback(() => send({ type: 'catches', catches: catches || [], legend: catchLegend || [] }), [catches, catchLegend, send]);

  useEffect(() => {
    if (me) send({ type: 'me', me });
  }, [me, send]);
  useEffect(() => {
    syncTrack(false);
  }, [syncTrack]);
  useEffect(() => {
    send({ type: 'kayakers', kayakers: kayakers || [] });
  }, [kayakers, send]);
  useEffect(() => {
    send({ type: 'follow', value: !!follow });
  }, [follow, send]);
  useEffect(() => {
    sendCatches();
  }, [sendCatches]);
  useEffect(() => {
    send({ type: 'pins', pins: pins || [] });
  }, [pins, send]);
  useEffect(() => {
    send({ type: 'zones', zones: zones || [] });
  }, [zones, send]);
  useEffect(() => {
    send({ type: 'spots', spots: spots || [] });
  }, [spots, send]);
  useEffect(() => {
    sendOffline();
  }, [sendOffline]);
  useEffect(() => {
    send({ type: 'zone', zone: zone || null });
  }, [zone, send]);
  useEffect(() => {
    send({ type: 'layers', base: prefs.base, overlay: prefs.overlay });
  }, [prefs, send]);
  useEffect(() => {
    if (fitKey) {
      const t = setTimeout(() => send({ type: 'fitAll' }), 300);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [fitKey, send]);

  const onMessage = useCallback(
    (e) => {
      let msg;
      try {
        msg = JSON.parse(e.nativeEvent.data);
      } catch {
        return;
      }
      if (msg.type === 'ready') {
        ready.current = true;
        sendOffline();
        send({ type: 'layers', base: prefs.base, overlay: prefs.overlay });
        if (me) send({ type: 'me', me });
        syncTrack(true);
        send({ type: 'kayakers', kayakers: kayakers || [] });
        send({ type: 'follow', value: !!follow });
        sendCatches();
        send({ type: 'pins', pins: pins || [] });
        send({ type: 'zones', zones: zones || [] });
        send({ type: 'spots', spots: spots || [] });
        if (zone) send({ type: 'zone', zone });
        if (fitKey) setTimeout(() => send({ type: 'fitAll' }), 300);
      } else if (msg.type === 'userMoved') {
        onUserMoved && onUserMoved();
      } else if (msg.type === 'moved') {
        onCenterChange && onCenterChange({ lat: msg.lat, lon: msg.lon, zoom: msg.zoom, bounds: msg.bounds || null });
      } else if (msg.type === 'zoneTap') {
        onZoneTap && onZoneTap(msg.id);
      } else if (msg.type === 'spotTap') {
        onSpotTap && onSpotTap(msg.id);
      } else if (msg.type === 'kayakerTap') {
        onKayakerTap && onKayakerTap(msg.id);
      } else if (msg.type === 'longPress') {
        if (onLongPress && typeof msg.lat === 'number') onLongPress({ lat: msg.lat, lon: msg.lon });
      } else if (msg.type === 'mapTap') {
        onMapTap && onMapTap();
      }
    },
    [me, kayakers, follow, zone, pins, zones, spots, fitKey, prefs, send, sendOffline, sendCatches, syncTrack, onUserMoved, onCenterChange, onZoneTap, onSpotTap, onKayakerTap, onLongPress, onMapTap],
  );

  // Con zonas descargadas la página necesita un origen file:// para poder leer las teselas locales.
  // Sin zonas se usa la URL del proyecto de Supabase como base (las teselas en línea van con Referer).
  const source = useMemo(
    () => ({ html: htmlFor(startPrefs.base, startPrefs.overlay), baseUrl: hasOffline ? DOC_DIR : baseUrl || undefined }),
    [baseUrl, hasOffline, startPrefs],
  );

  return (
    <View style={styles.wrap}>
      <WebView
        ref={web}
        originWhitelist={hasOffline ? ['file://*', 'https://*'] : ['https://*', 'about:blank']}
        source={source}
        // v0.7 (seguridad): el mapa nunca navega fuera de su página; los enlaces externos se abren en el navegador
        onShouldStartLoadWithRequest={(req) => {
          const u = req && req.url ? String(req.url) : '';
          if (!req.isTopFrame || u.startsWith('about:') || u.startsWith('data:') || (hasOffline && u.startsWith('file://')) || u === source.baseUrl || (source.baseUrl && u.startsWith(source.baseUrl))) return true;
          return false;
        }}
        onMessage={onMessage}
        onLoadStart={() => {
          ready.current = false;
          sentTrack.current = 0;
        }}
        javaScriptEnabled
        domStorageEnabled
        allowFileAccess={hasOffline}
        allowFileAccessFromFileURLs={hasOffline}
        allowUniversalAccessFromFileURLs={false}
        mixedContentMode="never"
        applicationNameForUserAgent="KayakSeguro/1.0"
        setSupportMultipleWindows={false}
        style={styles.web}
      />
      {showLayerButton ? <LayerSwitcher prefs={prefs} compact={compactLayerButton} /> : null}
    </View>
  );
});

export default KayakMap;

const styles = StyleSheet.create({
  wrap: { flex: 1, overflow: 'hidden', backgroundColor: '#cfe0ef' },
  web: { flex: 1, backgroundColor: '#cfe0ef' },
  switcher: { position: 'absolute', left: 8, bottom: 22, alignItems: 'flex-start' },
  switcherCompact: { bottom: 18 },
  layerBtn: {
    minHeight: 48,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: colors.card,
    borderWidth: 2,
    borderColor: colors.navy,
    justifyContent: 'center',
    elevation: 4,
  },
  layerBtnText: { fontSize: 15, fontWeight: '700', color: colors.text },
  panel: {
    backgroundColor: colors.card,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: colors.navy,
    padding: 4,
    marginBottom: 6,
    elevation: 5,
  },
  opt: { minHeight: 44, paddingHorizontal: 12, borderRadius: 8, justifyContent: 'center', marginVertical: 1 },
  optOn: { backgroundColor: colors.navy },
  optText: { fontSize: 16, fontWeight: '600', color: colors.text },
  optTextOn: { color: colors.white },
});
