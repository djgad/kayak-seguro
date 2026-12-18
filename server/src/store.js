'use strict';
// Almacén mínimo en un archivo JSON. Escritura atómica (archivo temporal + rename) con debounce.
const fs = require('node:fs');
const path = require('node:path');

function emptyDb() {
  return { version: 1, users: {}, contacts: {}, trips: {}, catches: {} };
}

function readJson(file, fallback) {
  try {
    const raw = fs.readFileSync(file, 'utf8');
    if (!raw.trim()) return fallback;
    return JSON.parse(raw);
  } catch (err) {
    if (err.code === 'ENOENT') return fallback;
    // Archivo corrupto: se respalda y se parte de cero para no botar el servidor
    const backup = `${file}.corrupto-${Date.now()}`;
    try { fs.copyFileSync(file, backup); } catch { /* nada */ }
    console.error(`[datos] No se pudo leer ${file} (${err.message}). Copia de respaldo: ${backup}`);
    return fallback;
  }
}

function writeJsonAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  try {
    fs.renameSync(tmp, file);
  } catch (err) {
    // En Windows rename puede fallar si otro proceso tiene el archivo abierto (antivirus, etc.)
    try { fs.copyFileSync(tmp, file); fs.unlinkSync(tmp); } catch { throw err; }
  }
}

class JsonFile {
  constructor(file, initial, debounceMs = 200) {
    this.file = file;
    this.debounceMs = debounceMs;
    this.data = readJson(file, initial);
    this.timer = null;
  }
  save() {
    if (this.timer) return;
    this.timer = setTimeout(() => { this.timer = null; this.flush(); }, this.debounceMs);
    if (this.timer.unref) this.timer.unref();
  }
  flush() {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    try {
      writeJsonAtomic(this.file, this.data);
    } catch (err) {
      console.error(`[datos] Error guardando ${this.file}: ${err.message}`);
    }
  }
}

function createStore(dataFile, debounceMs) {
  const db = new JsonFile(dataFile, emptyDb(), debounceMs);
  const d = db.data;
  d.users ||= {}; d.contacts ||= {}; d.trips ||= {}; d.catches ||= {};

  return {
    file: dataFile,
    get data() { return d; },
    save: () => db.save(),
    flush: () => db.flush(),

    getUser: (id) => d.users[id] || null,
    findUserByEmail: (email) => Object.values(d.users).find((u) => u.email === String(email).toLowerCase()) || null,
    putUser(u) { d.users[u.id] = u; db.save(); return u; },

    getContacts: (userId) => d.contacts[userId] || [],
    setContacts(userId, list) { d.contacts[userId] = list; db.save(); return list; },

    getTrip: (id) => d.trips[id] || null,
    putTrip(t) { d.trips[t.id] = t; db.save(); return t; },
    allTrips: () => Object.values(d.trips),
    activeTripOf: (userId) => Object.values(d.trips).find((t) => t.userId === userId && t.status !== 'arrived') || null,
    tripsOf: (userId) => Object.values(d.trips).filter((t) => t.userId === userId),

    // Bitácora de pesca (privada del usuario)
    getCatch: (id) => d.catches[id] || null,
    putCatch(c) { d.catches[c.id] = c; db.save(); return c; },
    deleteCatch(id) { delete d.catches[id]; db.save(); },
    catchesOfTrip: (tripId) => Object.values(d.catches).filter((c) => c.tripId === tripId),
    catchesOfUser: (userId) => Object.values(d.catches).filter((c) => c.userId === userId),
    countCatches: (tripId) => { let n = 0; for (const c of Object.values(d.catches)) if (c.tripId === tripId) n++; return n; },
  };
}

module.exports = { createStore, JsonFile, writeJsonAtomic, readJson };
