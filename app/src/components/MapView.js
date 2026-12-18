// Mapa en vivo: WebView con Leaflet 1.9.4 EMBEBIDO (sin unpkg) + teselas (OpenStreetMap por defecto,
// configurable en app.json → expo.extra.tileUrl). Sin API keys.
// Teselas de zonas descargadas: se leen del teléfono ({documentDirectory}/tiles/{z}/{x}/{y}.png).
// El lado React Native envía actualizaciones con injectJavaScript; la página avisa con postMessage
// ('ready', 'userMoved' cuando el usuario arrastra el mapa y 'moved' con el centro actual).
import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { LEAFLET_CSS, LEAFLET_JS } from './leafletAssets';
import { DOC_DIR, TILE_DIR, tileConfig } from '../tiles';

// HTML del mapa. Leaflet va embebido (./leafletAssets.js, generado por scripts/build-leaflet-inline.js):
// el mapa se dibuja aunque no haya internet; las teselas salen de las zonas descargadas o de internet.
const MAP_CSS = `
  html, body, #map { height: 100%; margin: 0; padding: 0; background: #cfe0ef; }
  #offline { display: none; position: absolute; inset: 0; align-items: center; justify-content: center;
    font: 700 18px sans-serif; color: #0B2545; text-align: center; padding: 24px; }
  .me { width: 26px; height: 26px; border-radius: 50%; background: #FF8A00; border: 4px solid #fff;
    box-shadow: 0 0 0 3px #0B2545; box-sizing: border-box; }
  .k { width: 20px; height: 20px; border-radius: 50%; border: 3px solid #fff; box-sizing: border-box;
    box-shadow: 0 0 0 2px #0B2545; }
  .k-active { background: #157A3A; } .k-returning { background: #1D4E89; }
  .k-alarm { background: #F4A100; } .k-emergency { background: #C1121F; animation: pulse 1s infinite; }
  @keyframes pulse { 0% { box-shadow: 0 0 0 0 rgba(193,18,31,.9); } 70% { box-shadow: 0 0 0 22px rgba(193,18,31,0); }
    100% { box-shadow: 0 0 0 0 rgba(193,18,31,0); } }
  .leaflet-tooltip.lbl { font: 700 13px sans-serif; color: #0B2545; padding: 2px 6px; }
  .leaflet-tooltip.lbl-emergency { background: #C1121F; color: #fff; border-color: #8E0D17; }
  .fish { width: 28px; height: 28px; border-radius: 50%; background: #FFFFFF; border: 3px solid #1D4E89;
    box-sizing: border-box; font-size: 15px; line-height: 22px; text-align: center; }
  .fish-pending { border-style: dashed; opacity: 0.8; }
`;

const MAP_SCRIPT = `(function () {
  function post(msg) { if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify(msg)); }
  if (typeof L === 'undefined') {
    document.getElementById('offline').style.display = 'flex'; // no debería pasar: Leaflet va embebido
    window.__ks = function () {};
    post({ type: 'offline' });
    return;
  }
  var map = L.map('map', { zoomControl: true, attributionControl: true }).setView([-33.02, -71.63], 12);
  var CFG = window.__KS_CFG || {};
  // Capa de teselas: si la tesela está en una zona descargada, se carga el archivo local;
  // si no existe (o falla), se pide por internet.
  var localBase = CFG.localBase || null, localRanges = [];
  function inLocal(z, x, y) {
    for (var i = 0; i < localRanges.length; i++) {
      var r = localRanges[i];
      if (r.z === z && x >= r.xMin && x <= r.xMax && y >= r.yMin && y <= r.yMax) return true;
    }
    return false;
  }
  var KsTiles = L.TileLayer.extend({
    createTile: function (coords, done) {
      var tile = document.createElement('img');
      tile.alt = ''; tile.setAttribute('role', 'presentation');
      var online = this.getTileUrl(coords);
      var useLocal = !!localBase && inLocal(coords.z, coords.x, coords.y);
      var triedOnline = !useLocal;
      tile.onload = function () { done(null, tile); };
      tile.onerror = function (e) {
        if (!triedOnline) { triedOnline = true; tile.src = online; }
        else done(e, tile);
      };
      tile.src = useLocal ? (localBase + coords.z + '/' + coords.x + '/' + coords.y + '.png') : online;
      return tile;
    }
  });
  var tiles = new KsTiles(CFG.tileUrl || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19, attribution: CFG.attribution || '&copy; OpenStreetMap'
  }).addTo(map);
  var catchLayer = L.layerGroup().addTo(map);
  var zoneCircle = null;
  map.on('moveend', function () { var c = map.getCenter(); post({ type: 'moved', lat: c.lat, lon: c.lng, zoom: map.getZoom() }); });
  var meMarker = null, accCircle = null;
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

  function setMe(me) {
    if (!me || typeof me.lat !== 'number') return;
    var ll = [me.lat, me.lon];
    if (!meMarker) {
      meMarker = L.marker(ll, { icon: L.divIcon({ className: '', html: '<div class="me"></div>', iconSize: [26, 26], iconAnchor: [13, 13] }), zIndexOffset: 1000 }).addTo(map);
      meMarker.bindTooltip('Yo', { permanent: true, direction: 'top', offset: [0, -14], className: 'lbl' });
    } else meMarker.setLatLng(ll);
    if (typeof me.accuracy === 'number') {
      if (!accCircle) accCircle = L.circle(ll, { radius: me.accuracy, color: '#FF8A00', weight: 1, fillOpacity: 0.12 }).addTo(map);
      else { accCircle.setLatLng(ll); accCircle.setRadius(me.accuracy); }
    }
    if (firstFix) { firstFix = false; moveTo(me.lat, me.lon, 15); }
    else if (follow) moveTo(me.lat, me.lon);
  }

  function setKayakers(list) {
    var seen = {};
    (list || []).forEach(function (k) {
      if (typeof k.lat !== 'number') return;
      var id = String(k.userId); seen[id] = true;
      var st = ['active', 'returning', 'alarm', 'emergency'].indexOf(k.status) >= 0 ? k.status : 'active';
      var icon = L.divIcon({ className: '', html: '<div class="k k-' + st + '"></div>', iconSize: [20, 20], iconAnchor: [10, 10] });
      var label = esc(k.name || 'Kayakista') + (st === 'emergency' ? ' ⚠' : '');
      var o = others[id];
      if (!o) {
        o = { m: L.marker([k.lat, k.lon], { icon: icon }).addTo(map), st: st };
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

  function setCatches(list) {
    catchLayer.clearLayers();
    (list || []).forEach(function (c) {
      if (typeof c.lat !== 'number') return;
      var m = L.marker([c.lat, c.lon], { icon: L.divIcon({ className: '', html: '<div class="fish' + (c.pending ? ' fish-pending' : '') + '">🐟</div>', iconSize: [28, 28], iconAnchor: [14, 14] }) });
      m.bindPopup('<b>' + esc(c.label || 'Captura') + '</b>' + (c.sub ? '<br/>' + esc(c.sub) : '') + '<br/><i>Privado: sólo lo ves tú</i>');
      catchLayer.addLayer(m);
    });
  }

  function setZone(z) {
    if (zoneCircle) { map.removeLayer(zoneCircle); zoneCircle = null; }
    if (z && typeof z.lat === 'number') {
      zoneCircle = L.circle([z.lat, z.lon], { radius: z.radiusKm * 1000, color: '#1D4E89', weight: 2, dashArray: '6 6', fillOpacity: 0.06 }).addTo(map);
    }
  }

  window.__ks = function (msg) {
    try {
      if (msg.type === 'offlineTiles') { localRanges = msg.ranges || []; if (msg.localBase !== undefined) localBase = msg.localBase; tiles.redraw(); return; }
      if (msg.type === 'catches') { setCatches(msg.catches); return; }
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

const TILE_CFG = tileConfig();
const HTML = buildHtml({ tileUrl: TILE_CFG.url, attribution: TILE_CFG.attribution, localBase: TILE_DIR });

// Props: me {lat, lon, accuracy}, track [{lat, lon}], kayakers [...], follow, onUserMoved, baseUrl,
//   catches [{lat, lon, label, sub, pending}] (privadas, sólo del dueño), offlineRanges [{z,xMin,xMax,yMin,yMax}],
//   zone {lat, lon, radiusKm} (vista previa de descarga), onCenterChange({lat, lon, zoom})
const KayakMap = forwardRef(function KayakMap(
  { me, track, kayakers, follow, onUserMoved, baseUrl, catches, offlineRanges, zone, onCenterChange },
  ref,
) {
  const web = useRef(null);
  const ready = useRef(false);
  const sentTrack = useRef(0);
  const hasOffline = !!(offlineRanges && offlineRanges.length && DOC_DIR);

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
    }),
    [send],
  );

  const sendOffline = useCallback(() => send({ type: 'offlineTiles', ranges: offlineRanges || [] }), [offlineRanges, send]);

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
    send({ type: 'catches', catches: catches || [] });
  }, [catches, send]);
  useEffect(() => {
    sendOffline();
  }, [sendOffline]);
  useEffect(() => {
    send({ type: 'zone', zone: zone || null });
  }, [zone, send]);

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
        if (me) send({ type: 'me', me });
        syncTrack(true);
        send({ type: 'kayakers', kayakers: kayakers || [] });
        send({ type: 'follow', value: !!follow });
        send({ type: 'catches', catches: catches || [] });
        if (zone) send({ type: 'zone', zone });
      } else if (msg.type === 'userMoved') {
        onUserMoved && onUserMoved();
      } else if (msg.type === 'moved') {
        onCenterChange && onCenterChange({ lat: msg.lat, lon: msg.lon, zoom: msg.zoom });
      }
    },
    [me, kayakers, follow, catches, zone, send, sendOffline, syncTrack, onUserMoved, onCenterChange],
  );

  // Con zonas descargadas la página necesita un origen file:// para poder leer las teselas locales.
  // Sin zonas se usa la URL del proyecto de Supabase como base (las teselas en línea van con Referer).
  const source = useMemo(
    () => ({ html: HTML, baseUrl: hasOffline ? DOC_DIR : baseUrl || undefined }),
    [baseUrl, hasOffline],
  );

  return (
    <View style={styles.wrap}>
      <WebView
        ref={web}
        originWhitelist={['*']}
        source={source}
        onMessage={onMessage}
        onLoadStart={() => {
          ready.current = false;
          sentTrack.current = 0;
        }}
        javaScriptEnabled
        domStorageEnabled
        allowFileAccess
        allowFileAccessFromFileURLs
        allowUniversalAccessFromFileURLs
        mixedContentMode="always"
        applicationNameForUserAgent="KayakSeguro/1.0"
        setSupportMultipleWindows={false}
        style={styles.web}
      />
    </View>
  );
});

export default KayakMap;

const styles = StyleSheet.create({
  wrap: { flex: 1, overflow: 'hidden', backgroundColor: '#cfe0ef' },
  web: { flex: 1, backgroundColor: '#cfe0ef' },
});
