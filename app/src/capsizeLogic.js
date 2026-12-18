// Detección de vuelco — lógica pura (sin React Native) para poder probarla con `node --test`.
// Entrada: muestras del acelerómetro en g ({x, y, z, t} con t en milisegundos), ~10 por segundo.
// Detecta:
//   - 'impacto': un golpe fuerte (magnitud > impactG).
//   - 'vuelco':  la orientación del teléfono se da vuelta (ángulo contra la orientación habitual > flipDeg)
//                y se mantiene así más de holdMs.
//   - 'tumbo':   movimiento violento sostenido (sacudidas fuertes o giros rápidos) durante holdMs.
// El oleaje normal (balanceo de ±30°, subidas y bajadas de ±0,4 g) y el teléfono quieto no disparan nada.
'use strict';

const SENSITIVITY = {
  baja: { impactG: 3.5, flipDeg: 150, holdMs: 3000, violentDevG: 1.0, violentRateDps: 300, violentFraction: 0.7 },
  media: { impactG: 2.5, flipDeg: 135, holdMs: 2000, violentDevG: 0.8, violentRateDps: 250, violentFraction: 0.6 },
  alta: { impactG: 2.0, flipDeg: 115, holdMs: 1500, violentDevG: 0.6, violentRateDps: 200, violentFraction: 0.5 },
};

const SENSITIVITY_LABELS = { baja: 'Baja', media: 'Media', alta: 'Alta' };

const FAST_TAU_MS = 300; // filtro rápido de la dirección de la gravedad
const RATE_TAU_MS = 100; // filtro liviano para medir la velocidad de giro
const BASE_TAU_MS = 20000; // orientación "habitual" (se adapta lento)
const WARMUP_MS = 1500;

function norm(v) {
  const m = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
  return m > 1e-6 ? { x: v.x / m, y: v.y / m, z: v.z / m } : null;
}

function angleDeg(a, b) {
  const d = Math.max(-1, Math.min(1, a.x * b.x + a.y * b.y + a.z * b.z));
  return (Math.acos(d) * 180) / Math.PI;
}

function ema(prev, next, dt, tau) {
  const a = 1 - Math.exp(-Math.max(0, dt) / tau);
  return { x: prev.x + (next.x - prev.x) * a, y: prev.y + (next.y - prev.y) * a, z: prev.z + (next.z - prev.z) * a };
}

function createCapsizeDetector({ sensitivity = 'media' } = {}) {
  const cfg = SENSITIVITY[sensitivity] || SENSITIVITY.media;
  let startT = null;
  let lastT = null;
  let fast = null; // vector unitario filtrado
  let rv = null; // vector para la velocidad de giro
  let base = null; // vector unitario de referencia
  let flipSince = null;
  let win = []; // [{t, violent}]
  let triggered = null;

  function reset() {
    startT = null;
    lastT = null;
    fast = null;
    rv = null;
    base = null;
    flipSince = null;
    win = [];
    triggered = null;
  }

  function fire(type, t, extra) {
    triggered = { type, t, ...extra };
    return triggered;
  }

  // Devuelve null o { type: 'impacto'|'vuelco'|'tumbo', t, ... }. Tras disparar queda en silencio hasta reset().
  function push(s) {
    if (triggered || !s) return null;
    const { x, y, z } = s;
    if (![x, y, z].every((v) => typeof v === 'number' && isFinite(v))) return null;
    const t = typeof s.t === 'number' ? s.t : (lastT || 0) + 100;
    const mag = Math.sqrt(x * x + y * y + z * z);
    if (startT === null) startT = t;
    const dt = lastT === null ? 0 : Math.min(1000, t - lastT);
    lastT = t;

    // 1) Golpe fuerte
    if (mag > cfg.impactG) return fire('impacto', t, { g: mag });

    const unit = norm(s);
    if (!unit) return null;
    const prevRv = rv;
    rv = rv ? norm(ema(rv, unit, dt, RATE_TAU_MS)) || unit : unit;
    fast = fast ? norm(ema(fast, unit, dt, FAST_TAU_MS)) || unit : unit;

    // Orientación habitual: se actualiza lento y sólo con muestras tranquilas (cerca de 1 g).
    if (!base) base = fast;
    else if (Math.abs(mag - 1) < 0.3) base = norm(ema(base, fast, dt, BASE_TAU_MS)) || base;

    // 2) Movimiento violento sostenido
    const rate = prevRv && dt > 0 ? (angleDeg(prevRv, rv) * 1000) / dt : 0;
    const violent = Math.abs(mag - 1) > cfg.violentDevG || rate > cfg.violentRateDps;
    win.push({ t, violent });
    while (win.length && t - win[0].t > cfg.holdMs) win.shift();
    if (t - startT >= cfg.holdMs && win.length >= 5 && t - win[0].t >= cfg.holdMs * 0.9) {
      const frac = win.filter((w) => w.violent).length / win.length;
      if (frac >= cfg.violentFraction) return fire('tumbo', t, { fraction: frac });
    }

    // 3) Teléfono dado vuelta y quieto así
    if (t - startT >= WARMUP_MS) {
      const ang = angleDeg(fast, base);
      if (ang > cfg.flipDeg) {
        if (flipSince === null) flipSince = t;
        if (t - flipSince >= cfg.holdMs) return fire('vuelco', t, { angle: ang });
      } else {
        flipSince = null;
      }
    }
    return null;
  }

  return { push, reset, config: cfg, get triggered() { return triggered; } };
}

const CAPSIZE_TEXT = {
  impacto: 'Se detectó un golpe fuerte.',
  vuelco: 'El teléfono se dio vuelta y siguió así.',
  tumbo: 'Se detectó un movimiento violento.',
};

module.exports = { SENSITIVITY, SENSITIVITY_LABELS, CAPSIZE_TEXT, createCapsizeDetector, angleDeg };
