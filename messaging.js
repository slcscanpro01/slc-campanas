// Envío de campañas, programación por hora, y sincronización con Twilio (respuestas, STOP, estados y costos).
const { db, getSetting, setSetting, tx } = require('./db');
const { normPhone, keywordOf, renderMessage, segmentInfo } = require('./public/shared');

const nowIso = () => new Date().toISOString();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------- Twilio ----------------
let _client = null, _clientKey = '';
function twilioConfig() {
  return {
    sid: getSetting('twilio_sid'), token: getSetting('twilio_token'),
    service: getSetting('twilio_service_sid'), from: getSetting('twilio_from'),
  };
}
function isLive() {
  const c = twilioConfig();
  return Boolean(c.sid && c.token && c.from);
}
function client() {
  const c = twilioConfig();
  if (!isLive()) return null;
  const key = c.sid + c.token;
  if (key !== _clientKey) { _client = require('twilio')(c.sid, c.token); _clientKey = key; }
  return _client;
}
const pricePerSegment = () => parseFloat(getSetting('price_per_segment', '0.0083')) || 0.0083;
// Tarifas de las compañías telefónicas (carrier fees): Twilio las cobra aparte del precio de cada mensaje.
// 0.0056 sale de la primera campaña real (costó $24.85 por 1,781 SMS). Se recalcula sola con la factura de Twilio.
const carrierFee = () => { const v = parseFloat(getSetting('carrier_fee', '0.0056')); return Number.isFinite(v) && v >= 0 ? v : 0.0056; };

// ---------------- Lista de bajas (STOP) ----------------
const isOptedOut = (mobile) => Boolean(db.prepare('SELECT 1 FROM optouts WHERE mobile = ?').get(mobile));

// Da de baja un número: lo pasa a la lista de bajas y lo QUITA de todas las listas de contactos.
function optOut(mobile, { keyword = '', source = '', campaignId = null } = {}) {
  return tx(() => {
    const c = db.prepare('SELECT first_name, last_name FROM contacts WHERE mobile = ? ORDER BY updated_at DESC LIMIT 1').get(mobile) || {};
    const existed = isOptedOut(mobile);
    if (!existed) {
      db.prepare('INSERT INTO optouts (mobile, first_name, last_name, keyword, source, campaign_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(mobile, c.first_name || '', c.last_name || '', keyword, source, campaignId, nowIso());
    }
    const removed = db.prepare('DELETE FROM contacts WHERE mobile = ?').run(mobile).changes;
    if (!existed) db.prepare('INSERT INTO optout_log (mobile, action, keyword, source, campaign_id, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(mobile, 'baja', keyword, source, campaignId, nowIso());
    return { added: !existed, removed };
  });
}
// Solo cuando el cliente mismo manda START.
function optIn(mobile, keyword) {
  const r = db.prepare('DELETE FROM optouts WHERE mobile = ?').run(mobile);
  if (r.changes) db.prepare('INSERT INTO optout_log (mobile, action, keyword, source, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(mobile, 'alta', keyword, 'respuesta del cliente', nowIso());
}

// Quién recibe la campaña: contactos de las listas escogidas + contactos sueltos, sin repetir, sin bajas.
function recipientsFor(listIds, contactIds) {
  const seen = new Map();
  let optedOut = 0;
  const add = (c) => { if (!seen.has(c.mobile)) seen.set(c.mobile, c); };
  const lids = (listIds || []).map(Number).filter(Boolean);
  if (lids.length) {
    for (const c of db.prepare(`SELECT * FROM contacts WHERE list_id IN (${lids.map(() => '?').join(',')}) ORDER BY id`).all(...lids)) add(c);
  }
  const cids = (contactIds || []).map(Number).filter(Boolean);
  for (let i = 0; i < cids.length; i += 500) {
    const part = cids.slice(i, i + 500);
    for (const c of db.prepare(`SELECT * FROM contacts WHERE id IN (${part.map(() => '?').join(',')})`).all(...part)) add(c);
  }
  const out = [];
  for (const c of seen.values()) { if (isOptedOut(c.mobile)) optedOut++; else out.push(c); }
  return { recipients: out, optedOut };
}

// Manda UN mensaje (o lo simula en modo prueba). Revisa bajas justo antes de mandar.
async function sendOne(mobile, body, campaignId = null) {
  const seg = segmentInfo(body).segments;
  if (isOptedOut(mobile)) return { status: 'bloqueado (baja)' };
  const ins = db.prepare('INSERT INTO messages (campaign_id, sid, direction, mobile, body, status, error, segments, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
  const tw = client();
  if (!tw) {
    ins.run(campaignId, null, 'out', mobile, body, 'prueba', null, seg, nowIso());
    return { status: 'prueba' };
  }
  const c = twilioConfig();
  const params = { to: mobile, body };
  if (c.service) params.messagingServiceSid = c.service; else params.from = c.from;
  try {
    const r = await tw.messages.create(params);
    ins.run(campaignId, r.sid, 'out', mobile, body, r.status || 'queued', null, Number(r.numSegments) || seg, nowIso());
    return { status: r.status, sid: r.sid };
  } catch (e) {
    // 21610 = el número ya había mandado STOP a Twilio → pasarlo a bajas.
    if (e.code === 21610) optOut(mobile, { keyword: 'STOP', source: 'Twilio (ya estaba dado de baja)', campaignId });
    ins.run(campaignId, null, 'out', mobile, body, 'error', `${e.code || ''} ${e.message}`.trim(), seg, nowIso());
    return { status: 'error', error: e.message, code: e.code };
  }
}

// ---------------- Envío de campañas ----------------
const running = new Map(); // campaignId -> { sent, total, cancel }

async function runCampaign(id) {
  if (running.has(id)) return;
  const camp = db.prepare('SELECT * FROM campaigns WHERE id = ?').get(id);
  if (!camp) return;
  const state = { done: 0, total: 0, cancel: false };
  running.set(id, state);
  try {
    const { recipients, optedOut } = recipientsFor(JSON.parse(camp.list_ids), JSON.parse(camp.contact_ids));
    const already = new Set(db.prepare("SELECT mobile FROM messages WHERE campaign_id = ? AND direction = 'out'").all(id).map((r) => r.mobile));
    db.prepare('UPDATE campaigns SET status = ?, started_at = COALESCE(started_at, ?), recipients = ?, skipped_optout = ? WHERE id = ?')
      .run('enviando', nowIso(), recipients.length, optedOut, id);
    const todo = recipients.filter((c) => !already.has(c.mobile));
    state.total = recipients.length; state.done = recipients.length - todo.length;
    let consecutiveErrors = 0;
    for (const c of todo) {
      if (state.cancel) break;
      const body = renderMessage(camp.body, c, { addStop: !!camp.add_stop, stripAccents: !!camp.strip_accents });
      const r = await sendOne(c.mobile, body, id);
      state.done++;
      if (r.status === 'error' && [20003, 20404, 21606, 21212, 30034].includes(r.code)) consecutiveErrors += 10;
      else if (r.status === 'error') consecutiveErrors++; else consecutiveErrors = 0;
      if (consecutiveErrors >= 10) throw new Error(require('./db').getSetting('lang', 'en') === 'es' ? 'Se detuvo: Twilio está rechazando los mensajes (' + (r.error || 'error') + '). Revisa Ajustes.' : 'Stopped: Twilio is rejecting the messages (' + (r.error || 'error') + '). Check Settings.');
      await sleep(client() ? 120 : 5);
    }
    db.prepare('UPDATE campaigns SET status = ?, finished_at = ?, last_error = NULL WHERE id = ?')
      .run(state.cancel ? 'cancelada' : 'enviada', nowIso(), id);
  } catch (e) {
    console.error('Campaña', id, e.message);
    db.prepare("UPDATE campaigns SET status = 'pausada', last_error = ? WHERE id = ?").run(e.message, id);
  } finally {
    running.delete(id);
  }
}
const progress = (id) => running.get(id) || null;
function cancelCampaign(id) {
  const s = running.get(id);
  if (s) s.cancel = true;
  else db.prepare("UPDATE campaigns SET status = 'cancelada' WHERE id = ? AND status IN ('programada','pausada')").run(id);
}

// Revisa cada 20 segundos si hay campañas programadas que ya les toca.
// Si la computadora estaba apagada y ya pasaron más de 10 minutos de la hora, NO se envía.
const LATE_MS = 10 * 60 * 1000;
const tl = (es, en) => (getSetting('lang', 'en') === 'es' ? es : en);
function checkSchedules() {
  const now = Date.now();
  for (const c of db.prepare("SELECT id, scheduled_at FROM campaigns WHERE status = 'programada' AND scheduled_at <= ?").all(nowIso())) {
    if (now - new Date(c.scheduled_at).getTime() > LATE_MS) {
      db.prepare("UPDATE campaigns SET status = 'vencida' WHERE id = ? AND status = 'programada'").run(c.id);
    } else runCampaign(c.id);
  }
}
function startScheduler() {
  // Si el programa se cerró a la mitad de un envío: si fue hace poco lo continúa (sin repetir mensajes);
  // si ya pasaron más de 10 minutos, la deja "Detenida" para que tú decidas si continuar.
  for (const c of db.prepare("SELECT id FROM campaigns WHERE status = 'enviando'").all()) {
    const last = db.prepare("SELECT MAX(created_at) t FROM messages WHERE campaign_id = ? AND direction = 'out'").get(c.id).t;
    const camp = db.prepare('SELECT started_at FROM campaigns WHERE id = ?').get(c.id);
    const lastAt = new Date(last || camp.started_at || 0).getTime();
    if (Date.now() - lastAt > LATE_MS) {
      db.prepare("UPDATE campaigns SET status = 'pausada', last_error = ? WHERE id = ?").run(
        tl('El programa se cerró a la mitad del envío y ya pasaron más de 10 minutos. Revisa y dale "Continuar envío" si todavía la quieres mandar.',
          'The program closed in the middle of sending and more than 10 minutes have passed. Check it and click "Resume sending" if you still want to send it.'), c.id);
    } else runCampaign(c.id);
  }
  checkSchedules();
  setInterval(checkSchedules, 20000);
}

// ---------------- Sincronización con Twilio ----------------
// Como el programa corre en tu computadora, en vez de esperar avisos de Twilio, le pregunta cada 30 segundos:
//  1) ¿hay respuestas nuevas? → las guarda y procesa STOP / START
//  2) ¿cómo van los mensajes enviados? → estado (entregado / fallido) y costo real.
let syncing = false, lastSyncError = null, lastSyncAt = null;
async function sync() {
  const tw = client();
  if (!tw || syncing) return;
  syncing = true;
  try {
    const c = twilioConfig();
    // 1) Respuestas entrantes
    const lastIn = getSetting('sync_inbound_since') || new Date(Date.now() - 30 * 864e5).toISOString();
    const startedAt = new Date();
    const inbound = await tw.messages.list({ to: c.from, dateSentAfter: new Date(new Date(lastIn).getTime() - 2 * 864e5), limit: 5000 });
    inbound.sort((a, b) => new Date(a.dateCreated) - new Date(b.dateCreated));
    const exists = db.prepare('SELECT 1 FROM messages WHERE sid = ?');
    const insIn = db.prepare('INSERT INTO messages (campaign_id, sid, direction, mobile, body, status, segments, price, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
    for (const m of inbound) {
      if (!String(m.direction).startsWith('inbound') || exists.get(m.sid)) continue;
      const mobile = normPhone(m.from) || m.from;
      // ¿De qué campaña venía? La última que se le mandó.
      const lastOut = db.prepare("SELECT campaign_id FROM messages WHERE mobile = ? AND direction = 'out' AND created_at <= ? ORDER BY created_at DESC LIMIT 1")
        .get(mobile, new Date(m.dateCreated).toISOString());
      const campId = lastOut ? lastOut.campaign_id : null;
      insIn.run(campId, m.sid, 'in', mobile, m.body, 'recibido', Number(m.numSegments) || 1,
        m.price != null ? Math.abs(parseFloat(m.price)) : null, new Date(m.dateCreated).toISOString());
      const kw = keywordOf(m.body);
      if (kw === 'stop') optOut(mobile, { keyword: String(m.body).trim().slice(0, 30), source: 'respuesta del cliente', campaignId: campId });
      if (kw === 'start') optIn(mobile, String(m.body).trim().slice(0, 30));
    }
    setSetting('sync_inbound_since', startedAt.toISOString());

    // 2) Estado y costo de los enviados (últimos 10 días que aún no tienen costo o estado final)
    const pend = db.prepare(`SELECT MIN(created_at) d FROM messages WHERE direction = 'out' AND sid IS NOT NULL
      AND (price IS NULL OR status IN ('queued','accepted','sending','sent','scheduled')) AND created_at >= ?`)
      .get(new Date(Date.now() - 10 * 864e5).toISOString());
    if (pend && pend.d) {
      const out = await tw.messages.list({ from: c.from, dateSentAfter: new Date(new Date(pend.d).getTime() - 864e5), limit: 20000, pageSize: 1000 });
      const upd = db.prepare('UPDATE messages SET status = ?, price = COALESCE(?, price), segments = COALESCE(?, segments), error = COALESCE(?, error) WHERE sid = ?');
      tx(() => {
        for (const m of out) {
          upd.run(m.status, m.price != null ? Math.abs(parseFloat(m.price)) : null, Number(m.numSegments) || null,
            m.errorCode ? `${m.errorCode} ${m.errorMessage || ''}`.trim() : null, m.sid);
          if (m.errorCode === 21610) {
            const row = db.prepare('SELECT campaign_id, mobile FROM messages WHERE sid = ?').get(m.sid);
            if (row) optOut(row.mobile, { keyword: 'STOP', source: 'Twilio (ya estaba dado de baja)', campaignId: row.campaign_id });
          }
        }
      });
    }
    lastSyncError = null; lastSyncAt = nowIso();
  } catch (e) {
    lastSyncError = e.message;
    console.error('Sincronización con Twilio:', e.message);
  } finally {
    syncing = false;
  }
}
function startSync() {
  setTimeout(sync, 3000);
  setInterval(sync, 30000); // cada 30 segundos
}
const syncStatus = () => ({ lastSyncAt, lastSyncError });

// Factura real de Twilio (todo incluido), con caché de 10 min.
let usageCache = { at: 0, data: null };
async function twilioUsage() {
  const tw = client();
  if (!tw) return null;
  if (Date.now() - usageCache.at < 600000 && usageCache.data) return usageCache.data;
  const pick = async (fn) => {
    const r = await fn.list({ category: 'totalprice' });
    return r[0] ? Math.abs(parseFloat(r[0].price || 0)) : 0;
  };
  const [thisMonth, lastMonth, allTime] = await Promise.all([
    pick(tw.usage.records.thisMonth), pick(tw.usage.records.lastMonth), pick(tw.usage.records.allTime),
  ]);
  let balance = null;
  try { const b = await tw.api.v2010.accounts(twilioConfig().sid).balance.fetch(); balance = parseFloat(b.balance); } catch { /* algunas cuentas no lo permiten */ }
  // Calibrar la tarifa por SMS con lo que Twilio cobró este mes en carrier fees.
  try {
    const [fees, outb] = await Promise.all([
      tw.usage.records.thisMonth.list({ category: 'sms-messages-carrierfees' }),
      tw.usage.records.thisMonth.list({ category: 'sms-outbound' }),
    ]);
    const feeTotal = fees[0] ? Math.abs(parseFloat(fees[0].price || 0)) : 0;
    const segs = outb[0] ? parseInt(outb[0].count || 0, 10) : 0;
    if (feeTotal > 0 && segs >= 50) {
      const per = feeTotal / segs;
      if (per > 0.0005 && per < 0.03) setSetting('carrier_fee', per.toFixed(5));
    }
  } catch { /* categoría no disponible: se queda la tarifa guardada */ }
  usageCache = { at: Date.now(), data: { thisMonth, lastMonth, allTime, balance } };
  return usageCache.data;
}

// Tarifas EXACTAS de las compañías telefónicas por día (UTC), leídas de los registros de uso de Twilio.
// Se guardan en Ajustes; un día ya cerrado (más de 2 días atrás) no se vuelve a pedir.
function cachedFeeDay(day) {
  try { return JSON.parse(getSetting('fee_day_' + day, 'null')); } catch { return null; }
}
async function carrierFeesForDays(days, { fetch = true } = {}) {
  const out = {};
  const tw = fetch ? client() : null;
  for (const d of days) {
    const c = cachedFeeDay(d);
    const closed = Date.now() - new Date(d + 'T00:00:00Z').getTime() > 3 * 864e5;
    if (c && (closed && c.final || (!tw) || Date.now() - c.at < 3600e3)) { out[d] = c.fees; continue; }
    if (!tw) continue;
    try {
      const r = await tw.usage.records.daily.list({ category: 'sms-messages-carrierfees', startDate: d, endDate: d, limit: 5 });
      const fees = r.reduce((s, x) => s + Math.abs(parseFloat(x.price || 0)), 0);
      setSetting('fee_day_' + d, JSON.stringify({ fees, at: Date.now(), final: closed }));
      out[d] = fees;
    } catch (e) { if (c) out[d] = c.fees; }
  }
  return out;
}

module.exports = {
  carrierFeesForDays,
  isLive, client, twilioConfig, pricePerSegment, carrierFee, isOptedOut, optOut, optIn, recipientsFor, sendOne,
  runCampaign, progress, cancelCampaign, startScheduler, startSync, sync, syncStatus, twilioUsage,
};
