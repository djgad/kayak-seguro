// Mapa sin conexión: descarga de teselas por zona y su registro.
// v4: cada zona guarda su capa (calles / satelite / topo) y sus teselas van en
// {documentDirectory}/tiles/<capa>/{z}/{x}/{y}.png. Las zonas antiguas (sin capa) quedaron en
// tiles/{z}/{x}/{y}.png y se siguen usando como capa "calles". El mapa (WebView) lee el archivo local cuando existe.
//
// OJO: los servidores públicos de OpenStreetMap NO permiten descargas masivas para una app publicada.
// Esto es sólo para pruebas; la versión final necesita un proveedor de teselas que permita uso sin conexión.
import * as FS from 'expo-file-system/legacy';
import Constants from 'expo-constants';
import { getTileZones, setTileZones } from './storage';
import { DEFAULT_LAYER, isLayerId, layerTileUrl, listTiles, localTilePath, rangesOfZonesByLayer, tileInRanges, zoneLayer, zoneTileDir } from './logic';

export const USER_AGENT = 'KayakSeguro/1.0 (prototipo)';
export const DEFAULT_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
export const DEFAULT_TILE_ATTRIBUTION = '© OpenStreetMap';
export { zoneLayer };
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

const tilePath = (dir, z, x, y) => localTilePath(TILE_DIR, dir, z, x, y);

export async function listZones() {
  return getTileZones();
}

// Rangos de todas las zonas guardadas, cada uno con { layer, dir } (para que el mapa sepa qué teselas
// buscar en el teléfono y en qué carpeta).
export function rangesOfZones(zones) {
  return rangesOfZonesByLayer(zones);
}

// Descarga secuencial con máx. 2 pedidos simultáneos. Devuelve { promise, cancel }.
// onProgress({ done, total, saved, skipped, failed, bytes })
// layer: 'calles' | 'satelite' | 'topo' (por defecto calles).
export function downloadZone(plan, { onProgress, layer = DEFAULT_LAYER } = {}) {
  let cancelled = false;
  const layerId = isLayerId(layer) ? layer : DEFAULT_LAYER;
  const dir = `${layerId}/`;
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
      const dest = tilePath(dir, t.z, t.x, t.y);
      const info = await FS.getInfoAsync(dest).catch(() => ({ exists: false }));
      if (info.exists) {
        st.skipped += 1;
        st.bytes += info.size || 0;
        return;
      }
      await ensureDir(`${TILE_DIR}${dir}${t.z}/${t.x}/`);
      const tmp = `${dest}.part`;
      try {
        const src = layerTileUrl(layerId, t.z, t.x, t.y, { callesUrl: url });
        const r = await FS.downloadAsync(src, tmp, { headers: { 'User-Agent': USER_AGENT } });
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
      layer: layerId,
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

// Borra una zona. Las teselas que también usa otra zona guardada (misma capa y carpeta) se conservan.
export async function deleteZone(id) {
  const zones = await getTileZones();
  const zone = zones.find((z) => z.id === id);
  const rest = zones.filter((z) => z.id !== id);
  if (zone && TILE_DIR) {
    const dir = zoneTileDir(zone);
    const others = rangesOfZones(rest).filter((r) => r.dir === dir);
    for (const t of listTiles(zone.ranges || [])) {
      if (tileInRanges(others, t.z, t.x, t.y)) continue;
      await FS.deleteAsync(tilePath(dir, t.z, t.x, t.y), { idempotent: true }).catch(() => {});
    }
  }
  await setTileZones(rest);
  return rest;
}
