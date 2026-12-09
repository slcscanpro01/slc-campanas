// Base de datos local (un solo archivo: data/slc.db). Usa SQLite que ya viene con Node.
process.removeAllListeners('warning');
process.on('warning', (w) => { if (w.name !== 'ExperimentalWarning') console.warn(w); });

const { DatabaseSync } = require('node:sqlite');
const fs = require('fs');
const path = require('path');

// En internet (Railway) los datos van en el "Volume" (disco que no se borra al actualizar).
const CLOUD = Boolean(process.env.RAILWAY_ENVIRONMENT || process.env.SLC_CLOUD);
const DIR = process.env.SLC_DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH || path.join(__dirname, 'data');
const NO_VOLUME = CLOUD && !process.env.SLC_DATA_DIR && !process.env.RAILWAY_VOLUME_MOUNT_PATH;
fs.mkdirSync(DIR, { recursive: true });
const db = new DatabaseSync(path.join(DIR, 'slc.db'));

db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);

CREATE TABLE IF NOT EXISTS lists (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS contacts (
  id INTEGER PRIMARY KEY,
  list_id INTEGER NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
  mobile TEXT NOT NULL,
  first_name TEXT DEFAULT '', last_name TEXT DEFAULT '', organization TEXT DEFAULT '',
  email TEXT DEFAULT '', fax TEXT DEFAULT '',
  cf1 TEXT DEFAULT '', cf2 TEXT DEFAULT '', cf3 TEXT DEFAULT '', cf4 TEXT DEFAULT '',
  address TEXT DEFAULT '', city TEXT DEFAULT '', state TEXT DEFAULT '', zip TEXT DEFAULT '',
  updated_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(list_id, mobile)
);
CREATE INDEX IF NOT EXISTS ix_contacts_mobile ON contacts(mobile);

-- Lista de bajas (STOP). Un número aquí NUNCA recibe mensajes ni se puede guardar en listas.
CREATE TABLE IF NOT EXISTS optouts (
  mobile TEXT PRIMARY KEY,
  first_name TEXT DEFAULT '', last_name TEXT DEFAULT '',
  keyword TEXT DEFAULT '', source TEXT DEFAULT '', campaign_id INTEGER,
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS optout_log (
  id INTEGER PRIMARY KEY, mobile TEXT, action TEXT, keyword TEXT, source TEXT,
  campaign_id INTEGER, created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS templates (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, body TEXT NOT NULL,
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS campaigns (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'borrador', -- borrador | programada | enviando | enviada | cancelada
  list_ids TEXT NOT NULL DEFAULT '[]',
  body TEXT NOT NULL DEFAULT '',
  add_stop INTEGER NOT NULL DEFAULT 1,
  strip_accents INTEGER NOT NULL DEFAULT 1,
  contact_ids TEXT NOT NULL DEFAULT '[]',
  last_error TEXT,
  scheduled_at TEXT,           -- ISO UTC
  started_at TEXT, finished_at TEXT,
  recipients INTEGER DEFAULT 0,
  skipped_optout INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY,
  campaign_id INTEGER,
  sid TEXT UNIQUE,
  direction TEXT NOT NULL,  -- out | in
  mobile TEXT NOT NULL,     -- el número del cliente
  body TEXT,
  status TEXT,              -- queued, sent, delivered, failed, undelivered, received, test, error
  error TEXT,
  segments INTEGER DEFAULT 1,
  price REAL,               -- costo real reportado por Twilio (positivo, USD)
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS ix_messages_campaign ON messages(campaign_id);
CREATE INDEX IF NOT EXISTS ix_messages_created ON messages(created_at);
`);

const getSetting = (k, d = '') => {
  const r = db.prepare('SELECT value FROM settings WHERE key = ?').get(k);
  return r ? r.value : d;
};
const setSetting = (k, v) =>
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(k, String(v ?? ''));

function tx(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}

// Plantillas iniciales (en inglés: los mensajes a clientes van en inglés)
const EN_TEMPLATES = [
  ['Closes today', 'SLC Auctions: Hi {first_name}! Our auction closes today at 7pm. Bid here: '],
  ['Last hours', 'SLC Auctions: {first_name}, only a few hours left! The auction ends today. Check your bids: '],
  ['Last call', 'SLC Auctions: LAST CALL {first_name}! The auction closes in 1 hour: '],
];
if (!db.prepare('SELECT COUNT(*) n FROM templates').get().n) {
  const ins = db.prepare('INSERT INTO templates (name, body) VALUES (?, ?)');
  for (const [n, b] of EN_TEMPLATES) ins.run(n, b);
}
// Si todavía están las plantillas de ejemplo en español (sin cambiar), pasarlas a inglés.
const ES_SEED = {
  'Cierra hoy': 'SLC Auctions: Hola {nombre}! Nuestra subasta cierra hoy a las 7pm. Puja aqui: ',
  'Ultimas horas': 'SLC Auctions: {nombre}, quedan pocas horas! La subasta termina hoy. Revisa tus pujas: ',
  'Ultima llamada': 'SLC Auctions: ULTIMA LLAMADA {nombre}! La subasta cierra en 1 hora: ',
};
Object.entries(ES_SEED).forEach(([name, body], i) => {
  db.prepare('UPDATE templates SET name = ?, body = ? WHERE name = ? AND TRIM(body) = TRIM(?)').run(EN_TEMPLATES[i][0], EN_TEMPLATES[i][1], name, body);
});

module.exports = { db, getSetting, setSetting, tx, CLOUD, NO_VOLUME, DB_FILE: path.join(DIR, 'slc.db') };
