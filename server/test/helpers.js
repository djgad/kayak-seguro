'use strict';
// Utilidades compartidas por las pruebas: servidor en puerto aleatorio, datos temporales, reloj falso.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { io: ioClient } = require('socket.io-client');
const { createApp } = require('../src/app');
const { loadConfig } = require('../src/config');

// En las pruebas nunca se llama a Open-Meteo: por defecto el clima responde como si no hubiera red.
async function noNetworkFetch(url) { throw new Error(`red deshabilitada en pruebas: ${url}`); }

async function startTestServer(overrides = {}, { weatherFetch = noNetworkFetch } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kayak-seguro-test-'));
  let t = Date.parse('2026-12-18T15:00:00Z');
  const clock = {
    now: () => t,
    set: (ms) => { t = ms; },
    advance: (ms) => { t += ms; },
    iso: (offsetMs = 0) => new Date(t + offsetMs).toISOString(),
  };
  const config = loadConfig({}, {
    port: 0, host: '127.0.0.1', dataFile: path.join(dir, 'db.json'),
    watchdogIntervalMs: 0, quiet: true, bcryptRounds: 4, kayakersThrottleMs: 0, saveDebounceMs: 20,
    ...overrides,
  });
  const srv = createApp({ config, now: clock.now, weatherFetch });
  const port = await srv.listen(0, '127.0.0.1');
  const base = `http://127.0.0.1:${port}`;
  const sockets = [];

  async function api(method, url, { token, body } = {}) {
    const res = await fetch(base + url, {
      method,
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* no JSON */ }
    return { status: res.status, body: json, text, headers: res.headers };
  }

  let n = 0;
  async function user(name = 'Kayakista') {
    n++;
    const r = await api('POST', '/api/auth/register', { body: { name, email: `user${n}_${Date.now()}@test.cl`, password: 'clave123' } });
    if (r.status !== 200) throw new Error(`registro falló: ${r.text}`);
    return r.body;
  }

  function connect(token) {
    return new Promise((resolve, reject) => {
      const s = ioClient(base, { auth: { token }, transports: ['websocket'], reconnection: false, forceNew: true });
      sockets.push(s);
      s.events = [];
      s.onAny((ev, payload) => s.events.push({ ev, payload }));
      s.once('connect', () => resolve(s));
      s.once('connect_error', reject);
    });
  }

  async function close() {
    for (const s of sockets) s.disconnect();
    await srv.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }

  return { srv, ctx: srv.ctx, base, port, clock, api, user, connect, close, dir };
}

function waitFor(predicate, timeoutMs = 2000, stepMs = 20) {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const iv = setInterval(() => {
      let v;
      try { v = predicate(); } catch { v = null; }
      if (v) { clearInterval(iv); resolve(v); } else if (Date.now() - start > timeoutMs) { clearInterval(iv); reject(new Error('timeout esperando condición')); }
    }, stepMs);
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Verificador mínimo de XML bien formado (no hay parser XML en Node): etiquetas balanceadas y entidades válidas.
function checkWellFormedXml(xml) {
  let s = xml.replace(/^\uFEFF?<\?xml[^?]*\?>\s*/, '');
  const stack = [];
  const counts = {};
  const re = /<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[\w:.-]+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>/g;
  let last = 0; let m; let roots = 0;
  const checkText = (txt) => {
    if (/</.test(txt)) throw new Error(`"<" suelto en texto: ${txt.slice(0, 40)}`);
    if (/&(?!(amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/.test(txt)) throw new Error(`"&" sin escapar: ${txt.slice(0, 40)}`);
  };
  while ((m = re.exec(s))) {
    checkText(s.slice(last, m.index));
    last = re.lastIndex;
    const [, close, name, attrs, selfClose] = m;
    if (attrs) checkText(attrs.replace(/"[^"]*"|'[^']*'/g, (q) => q.slice(1, -1)).replace(/[\w:.-]+\s*=\s*/g, ''));
    if (close) {
      const open = stack.pop();
      if (open !== name) throw new Error(`cierre </${name}> no coincide con <${open}>`);
    } else {
      if (!stack.length) roots++;
      counts[name] = (counts[name] || 0) + 1;
      if (!selfClose) stack.push(name);
    }
  }
  checkText(s.slice(last).trim());
  if (stack.length) throw new Error(`etiquetas sin cerrar: ${stack.join(',')}`);
  if (roots !== 1) throw new Error(`debe haber un único elemento raíz (hay ${roots})`);
  return counts;
}

module.exports = { startTestServer, waitFor, sleep, checkWellFormedXml };
