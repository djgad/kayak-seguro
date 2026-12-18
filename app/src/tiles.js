// Mapa sin conexión: descarga de teselas por zona y su registro.
// Las teselas se guardan como {documentDirectory}/tiles/{z}/{x}/{y}.png y el mapa (WebView) las lee
// desde el archivo local cuando existen.
//
// OJO: los servidores públicos de OpenStreetMap NO permiten descargas masivas para una app publicada.
// Esto es sólo para pruebas; la versión final necesita un proveedor de teselas que permita uso sin conexión.
import * as FS from 'expo-file-system/legacy';
import Constants from 'expo-constants';
import { getTileZones, setTileZones } from './storage';
import { listTiles, tileInRanges, tileUrl } from './logic';

export const USER_AGENT = 'KayakSeguro/1.0 (prototipo)';
export const DEFAULT_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
export const DEFAULT_TILE_ATTRIBUTION = '© OpenStreetMap';
const MAX_CONCURRENT = 2;

export const DOC_DIR = FS.documentDirectory || null;
export const TILE_DIR = DOC_DIR ? `${DOC_DIR}tiles/` : null;

export function tileConfig() {
  const extra = (Constants.expoConfig && Constants.expoConfig.extra) || {};
  return {
    url: extra.tileUrl || DEFAULT_TILE_URL,
    attribution: extra.tileAttribution || DEFAULT_TILE_ATTRIBUTION,
  };
}

const tilePath = (z, x, y) => `${TILE_DIR}${z}/${x}/${y}.png`;

export async function listZones() {
  return getTileZones();
}

// Rangos de todas las zonas guardadas (para que el mapa sepa qué teselas buscar en el teléfono).
export function rangesOfZones(zones) {
  const out = [];
  (zones || []).forEach((zn) => (zn.ranges || []).forEach((r) => out.push(r)));
  return out;
}

// Descarga secuencial con máx. 2 pedidos simultáneos. Devuelve { promise, cancel }.
// onProgress({ done, total, saved, skipped, failed, bytes })
export function downloadZone(plan, { onProgress } = {}) {
  let cancelled = false;
  const promise = (async () => {
    if (!TILE_DIR) throw new Error('Este dispositivo no tiene carpeta de documentos disponible.');
    const { url } = tileConfig();
    const tiles = listTiles(plan.ranges);
    const st = { done: 0, total: tiles.length, saved: 0, skipped: 0, failed: 0, bytes: 0 };
    const madeDirs = new Set();
    let idx = 0;
    const report = () => onProgress && onProgress({ ...st });

    async function ensureDir(dir) {
      if (madeDirs.has(dir)) return;
      try {
        await FS.makeDirectoryAsync(dir, { intermediates: true });
      } catch {}
      madeDirs.add(dir);
    }

    async function one(t) {
      const dest = tilePath(t.z, t.x, t.y);
      const info = await FS.getInfoAsync(dest).catch(() => ({ exists: false }));
      if (info.exists) {
        st.skipped += 1;
        st.bytes += info.size || 0;
        return;
      }
      await ensureDir(`${TILE_DIR}${t.z}/${t.x}/`);
      const tmp = `${dest}.part`;
      try {
        const r = await FS.downloadAsync(tileUrl(url, t.z, t.x, t.y), tmp, { headers: { 'User-Agent': USER_AGENT } });
        if (r.status === 200) {
          await FS.moveAsync({ from: tmp, to: dest });
          const i2 = await FS.getInfoAsync(dest).catch(() => ({}));
          st.saved += 1;
          st.bytes += i2.size || 0;
        } else {
          st.failed += 1;
          await FS.deleteAsync(tmp, { idempotent: true }).catch(() => {});
          // 403/429: el servidor de teselas está bloqueando la descarga masiva; no insistir.
          if (r.status === 403 || r.status === 429) {
            cancelled = true;
            st.blocked = r.status;
          }
        }
      } catch {
        st.failed += 1;
        await FS.deleteAsync(tmp, { idempotent: true }).catch(() => {});
      }
    }

    async function worker() {
      while (!cancelled && idx < tiles.length) {
        const t = tiles[idx++];
        await one(t);
        st.done += 1;
        report();
      }
    }

    report();
    await Promise.all(Array.from({ length: MAX_CONCURRENT }, worker));

    const zone = {
      id: `z${Date.now()}`,
      lat: plan.lat,
      lon: plan.lon,
      radiusKm: plan.radiusKm,
      minZ: plan.minZ,
      maxZ: plan.maxZ,
      ranges: plan.ranges,
      tiles: st.saved + st.skipped,
      totalTiles: st.total,
      bytes: st.bytes,
      complete: st.done === st.total && st.failed === 0,
      createdAt: new Date().toISOString(),
    };
    if (zone.tiles > 0) {
      const zones = await getTileZones();
      zones.unshift(zone);
      await setTileZones(zones);
    }
    return { ...st, cancelled, zone: zone.tiles > 0 ? zone : null };
  })();
  return {
    promise,
    cancel: () => {
      cancelled = true;
    },
  };
}

// Borra una zona. Las teselas que también usa otra zona guardada se conservan.
export async function deleteZone(id) {
  const zones = await getTileZones();
  const zone = zones.find((z) => z.id === id);
  const rest = zones.filter((z) => z.id !== id);
  if (zone && TILE_DIR) {
    const others = rangesOfZones(rest);
    for (const t of listTiles(zone.ranges || [])) {
      if (tileInRanges(others, t.z, t.x, t.y)) continue;
      await FS.deleteAsync(tilePath(t.z, t.x, t.y), { idempotent: true }).catch(() => {});
    }
  }
  await setTileZones(rest);
  return rest;
}
