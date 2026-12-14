// SLC Campañas SMS — servidor
const express = require('express');
const path = require('path');
const crypto = require('crypto');
const { db, getSetting, setSetting, tx, CLOUD, NO_VOLUME } = require('./db');
const M = require('./messaging');
const { parseFile, guessMapping } = require('./files');
const { normPhone, fmtPhone, renderMessage, segmentInfo, keywordOf } = require('./public/shared');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || (CLOUD ? '0.0.0.0' : '127.0.0.1');
const nowIso = () => new Date().toISOString();

const app = express();
app.set('trust proxy', CLOUD ? 1 : false);
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Frame-Options', 'DENY'); res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'no-referrer');
  if (CLOUD) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  next();
});
app.use(express.json({ limit: '5mb' }));

// En internet: máximo 10 contraseñas equivocadas cada 15 minutos por conexión (contra adivinadores).
const fails = new Map();
const tooMany = (req) => { const f = fails.get(req.ip); return f && f.n >= 10 && Date.now() - f.at < 15 * 60e3; };
const failed = (req) => { const f = fails.get(req.ip); if (!f || Date.now() - f.at > 15 * 60e3) fails.set(req.ip, { n: 1, at: Date.now() }); else f.n++; };

// ---------------- Idioma ----------------
const isEn = (req) => String(req.headers['x-lang'] || req.query.lang || getSetting('lang', 'en')) !== 'es';
const tr = (req, es, en) => (isEn(req) ? en : es);

// ---------------- Contraseña ----------------
const hashPw = (pw, salt) => crypto.scryptSync(pw, salt, 32).toString('hex');
const sessionToken = () => crypto.createHmac('sha256', getSetting('secret')).update(getSetting('pw_hash')).digest('hex');
if (!getSetting('secret')) setSetting('secret', crypto.randomBytes(32).toString('hex'));

app.get('/api/auth', (req, res) => res.json({ needsSetup: !getSetting('pw_hash'), needsCode: CLOUD && !getSetting('pw_hash'), noVolume: NO_VOLUME, cloud: CLOUD }));
// Idioma del programa (lo usa también el ícono junto al reloj)
app.post('/api/lang', (req, res) => { setSetting('lang', req.body.lang === 'es' ? 'es' : 'en'); res.json({ ok: true }); });
app.post('/api/setup', (req, res) => {
  if (getSetting('pw_hash')) return res.status(400).json({ error: tr(req, 'Ya hay contraseña', 'A password already exists') });
  // En internet, para crear la contraseña la primera vez se necesita el código secreto (variable SLC_SETUP_CODE en Railway).
  if (CLOUD) {
    if (tooMany(req)) return res.status(429).json({ error: tr(req, 'Demasiados intentos. Espera 15 minutos.', 'Too many attempts. Wait 15 minutes.') });
    const code = String(process.env.SLC_SETUP_CODE || '');
    if (code.length < 6) return res.status(400).json({ error: tr(req, 'Falta la variable SLC_SETUP_CODE en Railway (mínimo 6 caracteres).', 'The SLC_SETUP_CODE variable is missing in Railway (at least 6 characters).') });
    const given = String(req.body.code || '');
    if (given.length !== code.length || !crypto.timingSafeEqual(Buffer.from(given), Buffer.from(code))) { failed(req); return res.status(401).json({ error: tr(req, 'Código incorrecto', 'Wrong code') }); }
  }
  const pw = String(req.body.password || '');
  if (pw.length < 6) return res.status(400).json({ error: tr(req, 'Mínimo 6 caracteres', 'At least 6 characters') });
  const salt = crypto.randomBytes(16).toString('hex');
  setSetting('pw_salt', salt); setSetting('pw_hash', hashPw(pw, salt));
  res.json({ token: sessionToken() });
});
app.post('/api/login', (req, res) => {
  if (tooMany(req)) return res.status(429).json({ error: tr(req, 'Demasiados intentos. Espera 15 minutos.', 'Too many attempts. Wait 15 minutes.') });
  const h = hashPw(String(req.body.password || ''), getSetting('pw_salt'));
  const ok = getSetting('pw_hash') && crypto.timingSafeEqual(Buffer.from(h), Buffer.from(getSetting('pw_hash')));
  if (!ok) { failed(req); return res.status(401).json({ error: tr(req, 'Contraseña incorrecta', 'Wrong password') }); }
  fails.delete(req.ip);
  res.json({ token: sessionToken() });
});
app.use('/api', (req, res, next) => {
  const t = String(req.headers.authorization || '').replace('Bearer ', '') || String(req.query.t || '');
  if (!getSetting('pw_hash') || t.length !== 64 || !crypto.timingSafeEqual(Buffer.from(t), Buffer.from(sessionToken())))
    return res.status(401).json({ error: tr(req, 'Inicia sesión', 'Please sign in') });
  next();
});

const wrap = (fn) => (req, res) => Promise.resolve().then(() => fn(req, res)).catch((e) => {
  console.error(e); res.status(e.status || 500).json({ error: (isEn(req) && e.en) || e.message || 'Error' });
});
const fail = (status, message, en) => Object.assign(new Error(message), { status, en });
const csvCell = (v) => { const s = String(v ?? ''); return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
function sendCsv(res, filename, header, rows) {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send('﻿' + [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n'));
}

// ---------------- Estado general ----------------
app.get('/api/status', wrap(async (req, res) => {
  const c = M.twilioConfig();
  let balance = null;
  if (M.isLive()) { try { const u = await M.twilioUsage(); balance = u ? u.balance : null; } catch { /* sin saldo */ } }
  res.json({ cloud: CLOUD, live: M.isLive(), from: c.from, balance, ...M.syncStatus(), optouts: db.prepare('SELECT COUNT(*) n FROM optouts').get().n });
}));

// ---------------- Inicio (tablero y contabilidad) ----------------
function monthKey(iso) { const d = new Date(iso); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; }
function dayKey(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }

function buildStats() {
  const rate = M.pricePerSegment(), fee = M.carrierFee();
  const rows = db.prepare("SELECT direction, created_at, segments, price, status, campaign_id FROM messages WHERE status NOT IN ('prueba','error','bloqueado (baja)')").all();
  // Precio del mensaje (real de Twilio o estimado) + tarifas de las compañías telefónicas.
  const cost = (r) => (r.price != null ? r.price : (r.direction === 'out' ? r.segments * rate : 0)) + (r.direction === 'out' ? (r.segments || 1) * fee : 0);
  const est = (r) => r.price == null && r.direction === 'out';
  const now = new Date();
  const thisM = monthKey(now.toISOString());
  const lastM = monthKey(new Date(now.getFullYear(), now.getMonth() - 1, 15).toISOString());
  const since30 = Date.now() - 30 * 864e5;

  const days = [];
  for (let i = 29; i >= 0; i--) { const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i); days.push({ day: dayKey(d), out: 0, in: 0 }); }
  const dayIdx = Object.fromEntries(days.map((d, i) => [d.day, i]));

  const months = {};
  const tot = { out30: 0, in30: 0, spentAll: 0, spentThis: 0, spentLast: 0, estimated: 0, outAll: 0 };
  for (const r of rows) {
    const m = monthKey(r.created_at);
    const mm = (months[m] ||= { month: m, campaigns: new Set(), out: 0, segments: 0, in: 0, spend: 0, delivered: 0, failed: 0 });
    const c = cost(r);
    mm.spend += c; tot.spentAll += c;
    if (m === thisM) tot.spentThis += c;
    if (m === lastM) tot.spentLast += c;
    if (est(r)) tot.estimated += c;
    if (r.direction === 'out') {
      mm.out++; mm.segments += r.segments; tot.outAll++;
      if (r.campaign_id) mm.campaigns.add(r.campaign_id);
      if (r.status === 'delivered') mm.delivered++;
      if (r.status === 'failed' || r.status === 'undelivered') mm.failed++;
    } else mm.in++;
    const t = new Date(r.created_at).getTime();
    if (t >= since30) {
      if (r.direction === 'out') tot.out30++; else tot.in30++;
      const k = dayKey(new Date(r.created_at));
      if (dayIdx[k] != null) days[dayIdx[k]][r.direction === 'out' ? 'out' : 'in']++;
    }
  }
  const monthList = Object.values(months).sort((a, b) => b.month.localeCompare(a.month))
    .map((m) => ({ ...m, campaigns: m.campaigns.size, spend: +m.spend.toFixed(4) }));
  return { ...tot, days, months: monthList, rate, live: M.isLive() };
}
app.get('/api/dashboard', wrap(async (req, res) => {
  const s = buildStats();
  let usage = null, usageError = null;
  try { usage = await M.twilioUsage(); } catch (e) { usageError = e.message; }
  res.json({ ...s, usage, usageError, lists: db.prepare('SELECT COUNT(*) n FROM contacts').get().n,
    optouts: db.prepare('SELECT COUNT(*) n FROM optouts').get().n });
}));
app.get('/api/dashboard/export', (req, res) => {
  const s = buildStats();
  sendCsv(res, isEn(req) ? 'SLC-spending-by-month.csv' : 'SLC-gastos-por-mes.csv', isEn(req) ? ['Month', 'Campaigns', 'Messages sent', 'SMS (segments)', 'Delivered', 'Failed', 'Received', 'Spent USD'] : ['Mes', 'Campañas', 'Mensajes enviados', 'SMS (segmentos)', 'Entregados', 'Fallidos', 'Recibidos', 'Gasto USD'],
    s.months.map((m) => [m.month, m.campaigns, m.out, m.segments, m.delivered, m.failed, m.in, m.spend.toFixed(2)]));
});

// ---------------- Listas ----------------
app.get('/api/lists', (req, res) => {
  res.json({
    lists: db.prepare('SELECT l.id, l.name, l.created_at, (SELECT COUNT(*) FROM contacts c WHERE c.list_id = l.id) count FROM lists l ORDER BY l.id DESC').all(),
    optouts: db.prepare('SELECT COUNT(*) n FROM optouts').get().n,
  });
});
app.post('/api/lists', wrap((req, res) => {
  const name = String(req.body.name || '').trim();
  if (!name) throw fail(400, 'Escribe el nombre de la lista', 'Type the list name');
  const r = db.prepare('INSERT INTO lists (name, created_at) VALUES (?, ?)').run(name, nowIso());
  res.json({ id: Number(r.lastInsertRowid) });
}));
app.put('/api/lists/:id', wrap((req, res) => {
  const name = String(req.body.name || '').trim();
  if (!name) throw fail(400, 'Escribe el nombre', 'Type the name');
  db.prepare('UPDATE lists SET name = ? WHERE id = ?').run(name, req.params.id);
  res.json({ ok: true });
}));
app.delete('/api/lists/:id', (req, res) => {
  db.prepare('DELETE FROM lists WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// ---------------- Contactos ----------------
const CFIELDS = ['first_name', 'last_name', 'organization', 'email', 'fax', 'cf1', 'cf2', 'cf3', 'cf4', 'address', 'city', 'state', 'zip'];
const SORTS = { updated: 'updated_at', first_name: 'first_name COLLATE NOCASE', last_name: 'last_name COLLATE NOCASE', mobile: 'mobile', email: 'email', cf1: 'cf1', cf2: 'cf2', cf3: 'cf3', cf4: 'cf4' };

app.get('/api/lists/:id/contacts', (req, res) => {
  const q = `%${String(req.query.q || '').trim()}%`;
  const qd = String(req.query.q || '').replace(/\D/g, '');
  const where = `list_id = ? AND (first_name LIKE ? OR last_name LIKE ? OR email LIKE ? OR organization LIKE ? ${qd ? 'OR mobile LIKE ?' : ''})`;
  const args = [req.params.id, q, q, q, q, ...(qd ? [`%${qd}%`] : [])];
  const sort = SORTS[req.query.sort] || 'updated_at';
  const dir = req.query.dir === 'asc' ? 'ASC' : 'DESC';
  const limit = Math.min(Number(req.query.limit) || 100, 500), offset = Number(req.query.offset) || 0;
  res.json({
    total: db.prepare(`SELECT COUNT(*) n FROM contacts WHERE ${where}`).get(...args).n,
    rows: db.prepare(`SELECT * FROM contacts WHERE ${where} ORDER BY ${sort} ${dir}, id DESC LIMIT ? OFFSET ?`).all(...args, limit, offset),
  });
});

function contactValues(body) {
  const v = {};
  for (const f of CFIELDS) v[f] = String(body[f] ?? '').trim().slice(0, 500);
  return v;
}
app.post('/api/lists/:id/contacts', wrap((req, res) => {
  const mobile = normPhone(req.body.mobile);
  if (!mobile) throw fail(400, 'El celular no es válido (debe ser de EE.UU., 10 dígitos).', 'Invalid mobile number (must be a 10-digit US number).');
  if (M.isOptedOut(mobile)) throw fail(409, `${fmtPhone(mobile)} está en la lista de BAJAS (respondió STOP). No se puede guardar ni mandarle mensajes.`, `${fmtPhone(mobile)} is on the OPT-OUT list (replied STOP). It can't be saved or messaged.`);
  if (!db.prepare('SELECT 1 FROM lists WHERE id = ?').get(req.params.id)) throw fail(404, 'La lista no existe', 'That list does not exist');
  const v = contactValues(req.body);
  db.prepare(`INSERT INTO contacts (list_id, mobile, ${CFIELDS.join(', ')}, updated_at) VALUES (?, ?, ${CFIELDS.map(() => '?').join(', ')}, ?)
    ON CONFLICT(list_id, mobile) DO UPDATE SET ${CFIELDS.map((f) => `${f} = excluded.${f}`).join(', ')}, updated_at = excluded.updated_at`)
    .run(req.params.id, mobile, ...CFIELDS.map((f) => v[f]), nowIso());
  res.json({ ok: true });
}));
app.put('/api/contacts/:id', wrap((req, res) => {
  const mobile = normPhone(req.body.mobile);
  if (!mobile) throw fail(400, 'El celular no es válido.', 'Invalid mobile number.');
  if (M.isOptedOut(mobile)) throw fail(409, `${fmtPhone(mobile)} está en la lista de BAJAS. No se puede guardar.`, `${fmtPhone(mobile)} is on the OPT-OUT list. It can't be saved.`);
  const v = contactValues(req.body);
  try {
    db.prepare(`UPDATE contacts SET mobile = ?, ${CFIELDS.map((f) => `${f} = ?`).join(', ')}, updated_at = ? WHERE id = ?`)
      .run(mobile, ...CFIELDS.map((f) => v[f]), nowIso(), req.params.id);
  } catch { throw fail(409, 'Ese celular ya existe en esta lista.', 'That number is already in this list.'); }
  res.json({ ok: true });
}));
app.post('/api/contacts/delete', (req, res) => {
  const ids = (req.body.ids || []).map(Number).filter(Boolean);
  const del = db.prepare('DELETE FROM contacts WHERE id = ?');
  tx(() => ids.forEach((id) => del.run(id)));
  res.json({ deleted: ids.length });
});
app.post('/api/contacts/copy', wrap((req, res) => {
  const ids = (req.body.ids || []).map(Number).filter(Boolean);
  const to = Number(req.body.list_id);
  if (!db.prepare('SELECT 1 FROM lists WHERE id = ?').get(to)) throw fail(404, 'La lista no existe', 'That list does not exist');
  let n = 0;
  tx(() => {
    for (const id of ids) {
      const c = db.prepare('SELECT * FROM contacts WHERE id = ?').get(id);
      if (!c || M.isOptedOut(c.mobile)) continue;
      n += db.prepare(`INSERT OR IGNORE INTO contacts (list_id, mobile, ${CFIELDS.join(', ')}, updated_at) VALUES (?, ?, ${CFIELDS.map(() => '?').join(', ')}, ?)`)
        .run(to, c.mobile, ...CFIELDS.map((f) => c[f]), nowIso()).changes;
      if (req.body.move) db.prepare('DELETE FROM contacts WHERE id = ?').run(id);
    }
  });
  res.json({ copied: n });
}));
// Limpiar: quita de la lista los dados de baja (por si acaso) y los números inválidos.
app.post('/api/lists/:id/cleanup', (req, res) => {
  const r = tx(() => {
    const opt = db.prepare('DELETE FROM contacts WHERE list_id = ? AND mobile IN (SELECT mobile FROM optouts)').run(req.params.id).changes;
    const bad = db.prepare("DELETE FROM contacts WHERE list_id = ? AND mobile NOT GLOB '+1[2-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]'").run(req.params.id).changes;
    return { optouts: opt, invalid: bad };
  });
  res.json(r);
});
// Descargar: solo las columnas que tienen datos, con los mismos títulos y orden del archivo que subiste.
const FIELD_LABELS = { first_name: 'Nombre', last_name: 'Apellido', mobile: 'Celular', email: 'Email', organization: 'Organizacion', fax: 'Fax',
  cf1: 'CF1', cf2: 'CF2', cf3: 'CF3', cf4: 'CF4', address: 'Direccion', city: 'Ciudad', state: 'Estado', zip: 'Zip' };
const FIELD_LABELS_EN = { first_name: 'First Name', last_name: 'Last Name', mobile: 'Mobile', email: 'Email', organization: 'Organization', fax: 'Fax',
  cf1: 'CF1', cf2: 'CF2', cf3: 'CF3', cf4: 'CF4', address: 'Address', city: 'City', state: 'State', zip: 'Zip' };
app.get('/api/lists/:id/export', (req, res) => {
  const l = db.prepare('SELECT name FROM lists WHERE id = ?').get(req.params.id) || { name: 'lista' };
  const rows = db.prepare('SELECT * FROM contacts WHERE list_id = ? ORDER BY id').all(req.params.id);
  let saved = [];
  try { saved = JSON.parse(getSetting('list_cols_' + req.params.id, '[]')); } catch { /* nada guardado */ }
  const order = saved.map((c) => c.field);
  for (const f of Object.keys(FIELD_LABELS)) if (!order.includes(f)) order.push(f);
  const cols = order.filter((f) => f === 'mobile' || rows.some((c) => String(c[f] || '').trim()));
  const label = (f) => (saved.find((c) => c.field === f) || {}).header || (isEn(req) ? FIELD_LABELS_EN : FIELD_LABELS)[f];
  sendCsv(res, `${l.name.replace(/[^\w-]+/g, '_')}.csv`, cols.map(label), rows.map((c) => cols.map((f) => c[f])));
});

// ---------------- Importar (Excel / CSV) ----------------
const uploads = new Map(); // id -> { rows, at }
app.post('/api/import/upload', express.raw({ type: () => true, limit: '30mb' }), wrap(async (req, res) => {
  const filename = decodeURIComponent(String(req.headers['x-filename'] || 'archivo.csv'));
  const rows = await parseFile(req.body, filename);
  if (rows.length > 20001) throw fail(400, `El archivo tiene ${rows.length - 1} filas. Máximo 20,000 por archivo.`, `The file has ${rows.length - 1} rows. Maximum 20,000 per file.`);
  const { map, hasHeader } = guessMapping(rows[0], rows.slice(1, 50));
  const id = crypto.randomBytes(8).toString('hex');
  for (const [k, v] of uploads) if (Date.now() - v.at > 3600e3) uploads.delete(k);
  uploads.set(id, { rows, at: Date.now() });
  const headers = hasHeader ? rows[0] : rows[0].map((_, i) => `${isEn(req) ? 'Column' : 'Columna'} ${i + 1}`);
  res.json({ id, filename, headers, hasHeader, map, total: rows.length - (hasHeader ? 1 : 0), sample: rows.slice(hasHeader ? 1 : 0, hasHeader ? 6 : 5) });
}));

function importRows(uploadId, map, hasHeader, onRow) {
  const up = uploads.get(uploadId);
  if (!up) throw fail(400, 'Vuelve a subir el archivo.', 'Please upload the file again.');
  if (map.mobile == null || map.mobile === '') throw fail(400, 'Escoge cuál columna es el celular.', 'Choose which column is the mobile number.');
  const data = up.rows.slice(hasHeader ? 1 : 0);
  const stats = { total: data.length, imported: 0, updated: 0, invalid: 0, duplicates: 0, optedOut: 0 };
  const seen = new Set();
  tx(() => {
    for (const r of data) {
      const mobile = normPhone(r[map.mobile]);
      if (!mobile) { stats.invalid++; continue; }
      if (seen.has(mobile)) { stats.duplicates++; continue; }
      seen.add(mobile);
      const v = {};
      for (const f of CFIELDS) v[f] = map[f] != null && map[f] !== '' ? String(r[map[f]] ?? '').trim().slice(0, 500) : '';
      onRow(mobile, v, stats);
    }
  });
  uploads.delete(uploadId);
  return stats;
}

app.post('/api/lists/:id/import', wrap((req, res) => {
  const listId = Number(req.params.id);
  if (!db.prepare('SELECT 1 FROM lists WHERE id = ?').get(listId)) throw fail(404, 'La lista no existe', 'That list does not exist');
  const exists = db.prepare('SELECT 1 FROM contacts WHERE list_id = ? AND mobile = ?');
  const up = db.prepare(`INSERT INTO contacts (list_id, mobile, ${CFIELDS.join(', ')}, updated_at) VALUES (?, ?, ${CFIELDS.map(() => '?').join(', ')}, ?)
    ON CONFLICT(list_id, mobile) DO UPDATE SET ${CFIELDS.map((f) => `${f} = CASE WHEN excluded.${f} <> '' THEN excluded.${f} ELSE ${f} END`).join(', ')}, updated_at = excluded.updated_at`);
  // Recordar los títulos y el orden de las columnas del archivo, para descargar igual.
  const up0 = uploads.get(req.body.upload_id);
  if (up0) {
    const hdr = req.body.has_header !== false ? up0.rows[0] : [];
    let saved = [];
    try { saved = JSON.parse(getSetting('list_cols_' + listId, '[]')); } catch { /* nada */ }
    const add = Object.entries(req.body.map || {}).filter(([f, i]) => i !== '' && i != null && !saved.some((c) => c.field === f))
      .sort((a, b) => a[1] - b[1]).map(([f, i]) => ({ field: f, header: String(hdr[i] || '').trim() || null }));
    if (add.length) setSetting('list_cols_' + listId, JSON.stringify([...saved, ...add]));
  }
  const stats = importRows(req.body.upload_id, req.body.map || {}, req.body.has_header !== false, (mobile, v, s) => {
    if (M.isOptedOut(mobile)) { s.optedOut++; return; } // Los dados de baja NUNCA se guardan
    if (exists.get(listId, mobile)) s.updated++; else s.imported++;
    up.run(listId, mobile, ...CFIELDS.map((f) => v[f]), nowIso());
  });
  res.json(stats);
}));

// ---------------- Bajas (STOP) ----------------
app.get('/api/optouts', (req, res) => {
  const q = `%${String(req.query.q || '').trim()}%`, qd = String(req.query.q || '').replace(/\D/g, '');
  const where = `(first_name LIKE ? OR last_name LIKE ? OR keyword LIKE ? ${qd ? 'OR mobile LIKE ?' : ''})`;
  const args = [q, q, q, ...(qd ? [`%${qd}%`] : [])];
  const limit = Math.min(Number(req.query.limit) || 100, 500), offset = Number(req.query.offset) || 0;
  res.json({
    total: db.prepare(`SELECT COUNT(*) n FROM optouts WHERE ${where}`).get(...args).n,
    rows: db.prepare(`SELECT o.*, c.name campaign_name FROM optouts o LEFT JOIN campaigns c ON c.id = o.campaign_id WHERE ${where.replace(/\b(first_name|last_name|keyword|mobile)\b/g, 'o.$1')} ORDER BY o.created_at DESC LIMIT ? OFFSET ?`).all(...args, limit, offset),
  });
});
app.post('/api/optouts', wrap((req, res) => {
  const mobile = normPhone(req.body.mobile);
  if (!mobile) throw fail(400, 'Número inválido', 'Invalid number');
  const r = M.optOut(mobile, { keyword: 'manual', source: 'agregado a mano' });
  res.json(r);
}));
app.post('/api/optouts/import', wrap((req, res) => {
  const ins = db.prepare('INSERT OR IGNORE INTO optouts (mobile, first_name, last_name, keyword, source, created_at) VALUES (?, ?, ?, ?, ?, ?)');
  const del = db.prepare('DELETE FROM contacts WHERE mobile = ?');
  const log = db.prepare('INSERT INTO optout_log (mobile, action, keyword, source, created_at) VALUES (?, ?, ?, ?, ?)');
  const stats = importRows(req.body.upload_id, req.body.map || {}, req.body.has_header !== false, (mobile, v, s) => {
    if (ins.run(mobile, v.first_name, v.last_name, 'STOP', 'importado', nowIso()).changes) {
      s.imported++; log.run(mobile, 'baja', 'STOP', 'importado', nowIso());
    } else s.updated++;
    s.removedFromLists = (s.removedFromLists || 0) + del.run(mobile).changes;
  });
  res.json(stats);
}));
app.get('/api/optouts/export', (req, res) => {
  sendCsv(res, isEn(req) ? 'SLC-opt-outs-STOP.csv' : 'SLC-bajas-STOP.csv', isEn(req) ? ['Mobile', 'First name', 'Last name', 'Keyword', 'Source', 'Date'] : ['Celular', 'Nombre', 'Apellido', 'Palabra', 'Origen', 'Fecha'],
    db.prepare('SELECT * FROM optouts ORDER BY created_at DESC').all().map((o) => [o.mobile, o.first_name, o.last_name, o.keyword, o.source, o.created_at]));
});

// ---------------- Plantillas ----------------
app.get('/api/templates', (req, res) => res.json(db.prepare('SELECT * FROM templates ORDER BY name COLLATE NOCASE').all()));
app.post('/api/templates', wrap((req, res) => {
  const name = String(req.body.name || '').trim(), body = String(req.body.body || '').trim();
  if (!name || !body) throw fail(400, 'Falta nombre o texto', 'Name or text is missing');
  if (req.body.id) db.prepare('UPDATE templates SET name = ?, body = ? WHERE id = ?').run(name, body, req.body.id);
  else db.prepare('INSERT INTO templates (name, body, created_at) VALUES (?, ?, ?)').run(name, body, nowIso());
  res.json({ ok: true });
}));
app.delete('/api/templates/:id', (req, res) => { db.prepare('DELETE FROM templates WHERE id = ?').run(req.params.id); res.json({ ok: true }); });

// ---------------- Campañas ----------------
function campaignStats(id) {
  const r = db.prepare(`SELECT
      SUM(direction='out') sent,
      SUM(direction='out' AND status='delivered') delivered,
      SUM(direction='out' AND status IN ('failed','undelivered','error')) failed,
      SUM(direction='out' AND status='prueba') test,
      SUM(direction='in') replies,
      SUM(direction='out' AND sid IS NOT NULL) real,
      SUM(CASE WHEN direction='out' AND sid IS NOT NULL THEN segments ELSE 0 END) segments,
      SUM(CASE WHEN sid IS NOT NULL THEN COALESCE(price, CASE WHEN direction='out' THEN segments * ? ELSE 0 END) + CASE WHEN direction='out' THEN segments * ? ELSE 0 END ELSE 0 END) cost,
      SUM(direction='out' AND sid IS NOT NULL AND price IS NULL) unpriced
    FROM messages WHERE campaign_id = ?`).get(M.pricePerSegment(), M.carrierFee(), id);
  const stops = db.prepare("SELECT COUNT(*) n FROM optout_log WHERE campaign_id = ? AND action = 'baja'").get(id).n;
  return { ...Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v || 0])), stops, fee: M.carrierFee(), progress: M.progress(id) };
}
const listNames = (ids) => {
  const all = Object.fromEntries(db.prepare('SELECT id, name FROM lists').all().map((l) => [l.id, l.name]));
  return ids.map((i) => all[i] || '(lista borrada)');
};

// Costo EXACTO de una campaña: precio real de cada mensaje (Twilio) + tarifas de las compañías que Twilio
// cobró esos días, repartidas según los SMS de la campaña en cada día. Si Twilio todavía no lo reporta, estimado.
async function exactCost(id, stats, fetch) {
  if (!M.isLive()) return stats;
  const per = db.prepare(`SELECT substr(created_at,1,10) day, SUM(segments) seg, SUM(price) priced, SUM(price IS NULL) unpriced
    FROM messages WHERE campaign_id = ? AND direction = 'out' AND sid IS NOT NULL GROUP BY day`).all(id);
  if (!per.length) return stats;
  const fees = await M.carrierFeesForDays(per.map((p) => p.day), { fetch });
  const allSeg = db.prepare("SELECT SUM(segments) n FROM messages WHERE direction = 'out' AND sid IS NOT NULL AND substr(created_at,1,10) = ?");
  const inPrice = db.prepare("SELECT COALESCE(SUM(price),0) p FROM messages WHERE campaign_id = ? AND direction = 'in'").get(id).p;
  let feeTotal = 0, exact = true, segs = 0;
  for (const p of per) {
    segs += p.seg;
    if (p.unpriced) exact = false;
    const f = fees[p.day];
    if (f > 0) feeTotal += f * p.seg / Math.max(p.seg, allSeg.get(p.day).n || 0);
    else { exact = false; feeTotal += p.seg * M.carrierFee(); }
  }
  const priced = per.reduce((t, p) => t + (p.priced || 0) + p.unpriced * M.pricePerSegment(), 0);
  return { ...stats, cost: +(priced + inPrice + feeTotal).toFixed(2), fee: segs ? feeTotal / segs : stats.fee, exact };
}

app.get('/api/campaigns', wrap(async (req, res) => {
  const rows = db.prepare('SELECT * FROM campaigns ORDER BY COALESCE(started_at, scheduled_at, created_at) DESC').all();
  res.json(await Promise.all(rows.map(async (c) => {
    const ids = JSON.parse(c.list_ids), cids = JSON.parse(c.contact_ids);
    return { ...c, list_names: [...listNames(ids), ...(cids.length ? [`${cids.length} seleccionados`] : [])], stats: await exactCost(c.id, campaignStats(c.id), false) };
  })));
}));
app.get('/api/campaigns/:id', wrap(async (req, res) => {
  const c = db.prepare('SELECT * FROM campaigns WHERE id = ?').get(req.params.id);
  if (!c) throw fail(404, 'No existe', 'Not found');
  const msgs = db.prepare(`SELECT m.*, (SELECT first_name || ' ' || last_name FROM contacts WHERE mobile = m.mobile LIMIT 1) name
    FROM messages m WHERE campaign_id = ? ORDER BY m.direction = 'in' DESC, m.created_at DESC LIMIT 3000`).all(c.id);
  res.json({ ...c, list_ids: JSON.parse(c.list_ids), contact_ids: JSON.parse(c.contact_ids), list_names: listNames(JSON.parse(c.list_ids)), stats: await exactCost(c.id, campaignStats(c.id), true), messages: msgs });
}));
app.get('/api/campaigns/:id/export', (req, res) => {
  const c = db.prepare('SELECT name FROM campaigns WHERE id = ?').get(req.params.id) || { name: 'campana' };
  sendCsv(res, `campana-${c.name.replace(/[^\w-]+/g, '_')}.csv`, isEn(req) ? ['Date', 'Type', 'Mobile', 'Status', 'Error', 'SMS', 'Cost', 'Message'] : ['Fecha', 'Tipo', 'Celular', 'Estado', 'Error', 'SMS', 'Costo', 'Mensaje'],
    db.prepare('SELECT * FROM messages WHERE campaign_id = ? ORDER BY created_at').all(req.params.id)
      .map((m) => [m.created_at, m.direction === 'out' ? (isEn(req) ? 'Sent' : 'Enviado') : (isEn(req) ? 'Reply' : 'Respuesta'), m.mobile, m.status, m.error, m.segments, m.price ?? '', m.body]));
});

function saveCampaign(b) {
  const name = String(b.name || '').trim() || new Date().toLocaleDateString('es-MX');
  const vals = [name, JSON.stringify((b.list_ids || []).map(Number)), JSON.stringify((b.contact_ids || []).map(Number)),
    String(b.body || ''), b.add_stop === false ? 0 : 1, b.strip_accents === false ? 0 : 1];
  if (b.id) {
    const c = db.prepare('SELECT status FROM campaigns WHERE id = ?').get(b.id);
    if (!c) throw fail(404, 'No existe', 'Not found');
    if (!['borrador', 'programada', 'vencida'].includes(c.status)) throw fail(400, 'Esta campaña ya se envió; no se puede cambiar. Usa "Duplicar".', 'This campaign was already sent and can\'t be changed. Use "Duplicate".');
    db.prepare("UPDATE campaigns SET name=?, list_ids=?, contact_ids=?, body=?, add_stop=?, strip_accents=?, status='borrador', scheduled_at=NULL WHERE id=?").run(...vals, b.id);
    return Number(b.id);
  }
  return Number(db.prepare('INSERT INTO campaigns (name, list_ids, contact_ids, body, add_stop, strip_accents, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(...vals, nowIso()).lastInsertRowid);
}
app.post('/api/campaigns', wrap((req, res) => res.json({ id: saveCampaign(req.body) })));

// Revisión antes de enviar: cuántos, cuántos en bajas, costo, y ejemplo.
app.post('/api/campaigns/preview', (req, res) => {
  const { recipients, optedOut } = M.recipientsFor(req.body.list_ids, req.body.contact_ids);
  const opts = { addStop: req.body.add_stop !== false, stripAccents: req.body.strip_accents !== false };
  let segments = 0;
  for (const c of recipients) segments += segmentInfo(renderMessage(req.body.body, c, opts)).segments;
  res.json({ count: recipients.length, optedOut, segments, cost: +(segments * (M.pricePerSegment() + M.carrierFee())).toFixed(2), first: recipients[0] || null, seconds: sendSeconds(recipients.length, segments) });
});

// Cuánto tarda en salir una campaña: lo más lento entre el programa (medido en la última campaña real)
// y Twilio (número toll-free: unos 3 SMS por segundo).
function sendSeconds(count, segments) {
  let perMsg = 0.35;
  const last = db.prepare(`SELECT COUNT(*) n, MIN(created_at) a, MAX(created_at) b FROM messages
    WHERE direction = 'out' AND campaign_id = (SELECT campaign_id FROM messages WHERE direction = 'out' AND campaign_id IS NOT NULL
    AND status NOT IN ('prueba','error') GROUP BY campaign_id HAVING COUNT(*) >= 50 ORDER BY MAX(id) DESC LIMIT 1)`).get();
  if (last && last.n >= 50) {
    const s = (new Date(last.b) - new Date(last.a)) / 1000 / (last.n - 1);
    if (s > 0.05 && s < 5) perMsg = s;
  }
  return Math.ceil(Math.max(count * perMsg, segments / 3));
}

app.post('/api/campaigns/:id/send', wrap((req, res) => {
  const id = saveCampaign({ ...req.body, id: req.params.id });
  const c = db.prepare('SELECT * FROM campaigns WHERE id = ?').get(id);
  if (!c.body.trim()) throw fail(400, 'Escribe el mensaje.', 'Write the message.');
  const { recipients } = M.recipientsFor(JSON.parse(c.list_ids), JSON.parse(c.contact_ids));
  if (!recipients.length) throw fail(400, 'No hay destinatarios. Escoge una lista con contactos.', 'No recipients. Choose a list with contacts.');
  if (req.body.scheduled_at) {
    const when = new Date(req.body.scheduled_at);
    if (isNaN(when) || when.getTime() < Date.now() - 60000) throw fail(400, 'La hora programada ya pasó.', 'The scheduled time has already passed.');
    db.prepare("UPDATE campaigns SET status = 'programada', scheduled_at = ?, recipients = ? WHERE id = ?").run(when.toISOString(), recipients.length, id);
  } else {
    db.prepare("UPDATE campaigns SET status = 'enviando', recipients = ? WHERE id = ?").run(recipients.length, id);
    M.runCampaign(id);
  }
  res.json({ id });
}));
app.post('/api/campaigns/:id/cancel', (req, res) => { M.cancelCampaign(Number(req.params.id)); res.json({ ok: true }); });
app.post('/api/campaigns/:id/resume', (req, res) => {
  db.prepare("UPDATE campaigns SET status = 'enviando', last_error = NULL WHERE id = ? AND status IN ('pausada')").run(req.params.id);
  M.runCampaign(Number(req.params.id));
  res.json({ ok: true });
});
app.post('/api/campaigns/:id/unschedule', (req, res) => {
  db.prepare("UPDATE campaigns SET status = 'borrador', scheduled_at = NULL WHERE id = ? AND status = 'programada'").run(req.params.id);
  res.json({ ok: true });
});
app.post('/api/campaigns/:id/duplicate', wrap((req, res) => {
  const c = db.prepare('SELECT * FROM campaigns WHERE id = ?').get(req.params.id);
  if (!c) throw fail(404, 'No existe', 'Not found');
  const r = db.prepare('INSERT INTO campaigns (name, list_ids, contact_ids, body, add_stop, strip_accents, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(c.name + ' (copia)', c.list_ids, c.contact_ids, c.body, c.add_stop, c.strip_accents, nowIso());
  res.json({ id: Number(r.lastInsertRowid) });
}));
app.delete('/api/campaigns/:id', wrap((req, res) => {
  const c = db.prepare('SELECT status FROM campaigns WHERE id = ?').get(req.params.id);
  if (c && !['borrador', 'cancelada', 'vencida'].includes(c.status)) throw fail(400, 'Solo se pueden borrar borradores o canceladas.', 'Only drafts or cancelled campaigns can be deleted.');
  db.prepare('DELETE FROM campaigns WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
}));

// Mensaje de prueba a mi celular
app.post('/api/test-send', wrap(async (req, res) => {
  const to = normPhone(req.body.to);
  if (!to) throw fail(400, 'Número inválido', 'Invalid number');
  const { recipients } = M.recipientsFor(req.body.list_ids, req.body.contact_ids);
  const body = renderMessage(req.body.body, recipients[0] || { first_name: 'John' }, { addStop: req.body.add_stop !== false, stripAccents: req.body.strip_accents !== false });
  const r = await M.sendOne(to, body, null);
  if (r.status === 'error') throw fail(400, 'Twilio: ' + r.error);
  if (r.status === 'bloqueado (baja)') throw fail(400, 'Ese número está en la lista de bajas.', 'That number is on the opt-out list.');
  res.json(r);
}));

// ---------------- Respuestas (bandeja) ----------------
app.get('/api/inbox', (req, res) => {
  res.json(db.prepare(`SELECT m.*, c.name campaign_name,
      (SELECT first_name || ' ' || last_name FROM contacts WHERE mobile = m.mobile LIMIT 1) contact_name,
      (SELECT first_name || ' ' || last_name FROM optouts WHERE mobile = m.mobile) optout_name,
      EXISTS(SELECT 1 FROM optouts WHERE mobile = m.mobile) opted_out
    FROM messages m LEFT JOIN campaigns c ON c.id = m.campaign_id WHERE m.direction = 'in' ORDER BY m.created_at DESC LIMIT 2000`).all()
    .filter((m) => !keywordOf(m.body)).slice(0, 500)); // Los STOP / START no salen aquí: van a Bajas (STOP)
});
app.get('/api/conversation/:mobile', (req, res) => {
  res.json(db.prepare('SELECT * FROM messages WHERE mobile = ? ORDER BY created_at DESC LIMIT 100').all(req.params.mobile).reverse());
});
app.post('/api/reply', wrap(async (req, res) => {
  const to = normPhone(req.body.to), body = String(req.body.body || '').trim();
  if (!to || !body) throw fail(400, 'Falta número o mensaje', 'Number or message is missing');
  const r = await M.sendOne(to, body, null);
  if (r.status === 'bloqueado (baja)') throw fail(400, 'Este cliente se dio de baja (STOP). No se le puede escribir.', 'This customer opted out (STOP). You can\'t message them.');
  if (r.status === 'error') throw fail(400, 'Twilio: ' + r.error);
  res.json(r);
}));
// Versión y actualizaciones (solo en la app de escritorio)
app.get('/api/version', (req, res) => res.json({ version: require('./package.json').version, canUpdate: Boolean(global.SLC_UPDATE) }));
app.post('/api/update/check', wrap(async (req, res) => {
  if (!global.SLC_UPDATE) throw fail(400, 'Solo en la aplicación de escritorio', 'Desktop app only');
  res.json({ newVersion: await global.SLC_UPDATE.check() });
}));
// Respaldo: descargar toda la base de datos (listas, bajas, campañas, ajustes).
app.get('/api/backup', wrap((req, res) => {
  const tmp = path.join(require('os').tmpdir(), `slc-backup-${Date.now()}.db`);
  db.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`);
  res.download(tmp, `SLC-backup-${new Date().toISOString().slice(0, 10)}.db`, () => require('fs').unlink(tmp, () => {}));
}));
app.post('/api/sync', wrap(async (req, res) => { await M.sync(); res.json(M.syncStatus()); }));

// ---------------- Ajustes ----------------
app.get('/api/settings', (req, res) => {
  const tok = getSetting('twilio_token');
  res.json({
    twilio_sid: getSetting('twilio_sid'), twilio_token_set: Boolean(tok), twilio_token_hint: tok ? '••••' + tok.slice(-4) : '',
    twilio_service_sid: getSetting('twilio_service_sid'), twilio_from: getSetting('twilio_from'),
    price_per_segment: M.pricePerSegment(),
    carrier_fee: M.carrierFee(),
  });
});
app.post('/api/settings', wrap(async (req, res) => {
  const b = req.body;
  if (b.twilio_sid != null) setSetting('twilio_sid', String(b.twilio_sid).trim());
  if (b.twilio_token) setSetting('twilio_token', String(b.twilio_token).trim());
  if (b.twilio_service_sid != null) setSetting('twilio_service_sid', String(b.twilio_service_sid).trim());
  if (b.twilio_from != null) {
    const f = String(b.twilio_from).trim();
    if (f && !normPhone(f)) throw fail(400, 'El número de Twilio no es válido', 'The Twilio number is not valid');
    setSetting('twilio_from', f ? normPhone(f) : '');
  }
  if (b.price_per_segment != null) setSetting('price_per_segment', String(parseFloat(b.price_per_segment) || 0.0083));
  if (b.carrier_fee != null && b.carrier_fee !== '' && Number.isFinite(parseFloat(b.carrier_fee))) setSetting('carrier_fee', String(Math.max(0, parseFloat(b.carrier_fee))));
  if (b.new_password) {
    if (String(b.new_password).length < 6) throw fail(400, 'La contraseña debe tener mínimo 6 caracteres', 'The password must have at least 6 characters');
    const salt = crypto.randomBytes(16).toString('hex');
    setSetting('pw_salt', salt); setSetting('pw_hash', hashPw(String(b.new_password), salt));
  }
  let check = null;
  if (M.isLive()) {
    try { const a = await M.client().api.v2010.accounts(getSetting('twilio_sid')).fetch(); check = { ok: true, name: a.friendlyName, status: a.status }; }
    catch (e) { check = { ok: false, error: e.message }; }
    if (check.ok) M.sync();
  } else if (getSetting('twilio_sid') && getSetting('twilio_token')) {
    // Llave puesta pero sin número todavía: probar la llave.
    try {
      const tw = require('twilio')(getSetting('twilio_sid'), getSetting('twilio_token'));
      const a = await tw.api.v2010.accounts(getSetting('twilio_sid')).fetch(); check = { ok: true, name: a.friendlyName, status: a.status };
    } catch (e) { check = { ok: false, error: e.message }; }
  }
  // Mostrar los números de la cuenta para escoger sin escribirlos.
  if (check && check.ok) {
    try {
      const tw = require('twilio')(getSetting('twilio_sid'), getSetting('twilio_token'));
      check.numbers = (await tw.incomingPhoneNumbers.list({ limit: 50 })).map((n) => ({ phone: n.phoneNumber, name: n.friendlyName }));
    } catch { check.numbers = []; }
  }
  res.json({ ok: true, check, token: b.new_password ? sessionToken() : undefined });
}));

// ---------------- Página ----------------
app.use(express.static(path.join(__dirname, 'public')));
app.get(/^\/(?!api).*/, (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

function start(port = PORT, host = HOST) {
  M.startScheduler();
  M.startSync();
  return new Promise((resolve, reject) => {
    const srv = app.listen(port, host, () => resolve(srv.address().port));
    srv.on('error', reject);
  });
}
module.exports = { start };

if (require.main === module) {
  start().then((port) => {
    console.log('');
    console.log('  ✅ SLC Campañas SMS está funcionando');
    console.log(`  👉 Abre en tu navegador:  http://localhost:${port}`);
    console.log(`  Modo: ${M.isLive() ? 'REAL (Twilio conectado)' : 'PRUEBA (todavía no se envía nada de verdad)'}`);
    console.log('  No cierres esta ventana mientras uses el programa.');
    console.log('');
  });
}
