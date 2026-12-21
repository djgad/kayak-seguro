// v0.8 — Lógica pura de actualizaciones (versión APK desde GitHub). Probada en test/v8.test.js.

// "v0.8.0-8" o "0.8.0" → [0, 8, 0]; null si no es una versión.
export function parseVersion(s) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)/.exec(String(s || '').trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

// Número de compilación al final de la etiqueta "v0.8.0-8" → 8 (o null).
export function buildOfTag(tag) {
  const m = /-(\d+)\s*$/.exec(String(tag || ''));
  return m ? Number(m[1]) : null;
}

// >0 si a es más nueva que b.
export function compareVersions(a, b) {
  const x = parseVersion(a);
  const y = parseVersion(b);
  if (!x || !y) return 0;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}

// De la respuesta de la API de GitHub (releases/latest) saca lo que la app necesita, o null.
// Sólo acepta el APK publicado en el repositorio de la app (github.com/<repo>/releases/download/...).
export function pickRelease(json, repo) {
  if (!json || typeof json !== 'object' || json.draft || json.prerelease) return null;
  const version = parseVersion(json.tag_name);
  if (!version) return null;
  const assets = Array.isArray(json.assets) ? json.assets : [];
  const prefix = `https://github.com/${repo}/releases/download/`;
  const apk = assets.find((a) => a && /\.apk$/i.test(a.name || '') && String(a.browser_download_url || '').startsWith(prefix));
  if (!apk) return null;
  return {
    tag: String(json.tag_name),
    version: version.join('.'),
    build: buildOfTag(json.tag_name),
    url: apk.browser_download_url,
    size: typeof apk.size === 'number' ? apk.size : null,
    notes: String(json.body || '').slice(0, 600),
    publishedAt: json.published_at || null,
  };
}

// ¿Hay que ofrecer la actualización? (versión mayor, o misma versión con compilación mayor)
export function isNewer(release, currentVersion, currentBuild) {
  if (!release) return false;
  const c = compareVersions(release.version, currentVersion);
  if (c > 0) return true;
  if (c < 0) return false;
  return typeof release.build === 'number' && typeof currentBuild === 'number' && release.build > currentBuild;
}

export function formatMB(bytes) {
  return typeof bytes === 'number' && bytes > 0 ? `${(bytes / 1048576).toFixed(0)} MB` : '';
}

// v0.9.4: ¿se muestra el aviso de la cabecera? Sólo si hay versión nueva y no se descartó ESA versión.
export function showUpdateBadge(check, dismissedTag) {
  if (!check || !check.available || !check.release) return false;
  return !dismissedTag || dismissedTag !== check.release.tag;
}
