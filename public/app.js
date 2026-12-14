/* SLC Campañas SMS — pantallas (inglés / español) */
let LANG = localStorage.getItem('slc_lang') || 'en';
const L = (es, en) => (LANG === 'es' ? es : en);
function setLang(l) {
  localStorage.setItem('slc_lang', l);
  fetch('/api/lang', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lang: l }) }).catch(() => {}).finally(() => location.reload());
}
function applyStatic() {
  document.documentElement.lang = LANG;
  document.title = L('SLC Campañas SMS', 'SLC SMS Campaigns');
  document.querySelectorAll('[data-es]').forEach((el) => { el.textContent = el.dataset[LANG]; });
  document.querySelectorAll('[data-ph-es]').forEach((el) => { el.placeholder = LANG === 'es' ? el.dataset.phEs : el.dataset.phEn; });
  document.querySelectorAll('.langBtn').forEach((b) => { b.onclick = () => setLang(LANG === 'es' ? 'en' : 'es'); });
}
applyStatic();
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n, d = 2) => '$' + Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const int = (n) => Number(n || 0).toLocaleString('en-US');
const fdate = (iso, time = true) => iso ? new Date(iso).toLocaleString(L('es-MX', 'en-US'), { month: 'short', day: 'numeric', year: 'numeric', ...(time ? { hour: 'numeric', minute: '2-digit' } : {}) }) : '';
const MESES = L(['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'],
  ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']);
const mesNombre = (k) => { const [y, m] = k.split('-'); return `${MESES[+m - 1]} ${y}`; };
const { normPhone, fmtPhone, renderMessage, segmentInfo, PLACEHOLDERS, STOP_TEXT } = window.SLC;

let TOKEN = localStorage.getItem('slc_token') || '';
let STATUS = { live: false };

// ---------------- utilidades ----------------
async function api(url, body, method) {
  const r = await fetch(url, {
    method: method || (body !== undefined ? 'POST' : 'GET'),
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + TOKEN, 'x-lang': LANG },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && !url.startsWith('/api/login') && !url.startsWith('/api/setup')) { logout(); throw new Error(L('Inicia sesión', 'Please sign in')); }
  if (!r.ok) throw new Error(j.error || 'Error ' + r.status);
  return j;
}
const dl = (url) => { location.href = url + (url.includes('?') ? '&' : '?') + 't=' + TOKEN + '&lang=' + LANG; };

function toast(msg, kind = '') {
  const t = document.createElement('div');
  t.className = 'toast ' + kind; t.textContent = msg;
  $('#toasts').appendChild(t);
  setTimeout(() => t.remove(), kind === 'err' ? 7000 : 4000);
}
function modal(html, cls = '') {
  $('#modal').className = 'modal ' + cls;
  $('#modal').innerHTML = html;
  $('#modalWrap').classList.remove('hidden');
  const f = $('#modal input:not([type=checkbox]):not([type=file]), #modal textarea'); if (f) setTimeout(() => f.focus(), 30);
  return $('#modal');
}
const closeModal = () => { $('#modalWrap').classList.add('hidden'); $('#modal').innerHTML = ''; };
$('#modalWrap').addEventListener('mousedown', (e) => { if (e.target.id === 'modalWrap') closeModal(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeModal(); closeMenus(); } });
function confirmBox(title, text, okLabel = L('Aceptar', 'OK'), danger = false) {
  return new Promise((resolve) => {
    const m = modal(`<div class="modal-body"><h2>${esc(title)}</h2><p class="muted" style="white-space:pre-line">${text}</p></div>
      <div class="modal-foot"><button class="btn" data-x>${L('Cancelar', 'Cancel')}</button><button class="btn ${danger ? 'danger' : 'primary'}" data-ok>${esc(okLabel)}</button></div>`, 'sm');
    $('[data-x]', m).onclick = () => { closeModal(); resolve(false); };
    $('[data-ok]', m).onclick = () => { closeModal(); resolve(true); };
  });
}
function promptBox(title, label, value = '') {
  return new Promise((resolve) => {
    const m = modal(`<div class="modal-body"><h2>${esc(title)}</h2><label class="f">${esc(label)}</label><input type="text" id="promptVal" value="${esc(value)}"></div>
      <div class="modal-foot"><button class="btn" data-x>${L('Cancelar', 'Cancel')}</button><button class="btn primary" data-ok>${L('Guardar', 'Save')}</button></div>`, 'sm');
    const ok = () => { const v = $('#promptVal').value.trim(); closeModal(); resolve(v || null); };
    $('[data-x]', m).onclick = () => { closeModal(); resolve(null); };
    $('[data-ok]', m).onclick = ok; $('#promptVal').onkeydown = (e) => { if (e.key === 'Enter') ok(); };
  });
}
function closeMenus() { $$('.menu').forEach((m) => m.remove()); }
document.addEventListener('click', (e) => { if (!e.target.closest('.menu') && !e.target.closest('[data-menu]')) closeMenus(); });
function popMenu(anchor, items) {
  closeMenus();
  const m = document.createElement('div'); m.className = 'menu';
  for (const [label, fn, danger] of items) {
    const b = document.createElement('button'); b.textContent = label; if (danger) b.className = 'danger';
    b.onclick = () => { closeMenus(); fn(); }; m.appendChild(b);
  }
  document.body.appendChild(m);
  const r = anchor.getBoundingClientRect();
  m.style.top = (r.bottom + window.scrollY + 4) + 'px';
  m.style.left = Math.min(r.left + window.scrollX, window.innerWidth - m.offsetWidth - 10) + 'px';
}
const badgeFor = (st) => ({
  enviada: ['ok', L('Enviada', 'Sent')], enviando: ['info', L('Enviando…', 'Sending…')], programada: ['warn', L('Programada', 'Scheduled')], borrador: ['', L('Borrador', 'Draft')],
  cancelada: ['', L('Cancelada', 'Cancelled')], pausada: ['err', L('Detenida', 'Stopped')], vencida: ['err', L('No se envió (tarde)', 'Not sent (too late)')],
}[st] || ['', st]);
const msgBadge = (s) => {
  const map = { delivered: ['ok', L('Entregado', 'Delivered')], sent: ['info', L('Enviado', 'Sent')], queued: ['', L('En cola', 'Queued')], accepted: ['', L('En cola', 'Queued')], sending: ['', L('Enviando', 'Sending')],
    failed: ['err', L('Falló', 'Failed')], undelivered: ['err', L('No entregado', 'Undelivered')], error: ['err', 'Error'], prueba: ['warn', L('Prueba', 'Test')], recibido: ['info', L('Respuesta', 'Reply')],
    'bloqueado (baja)': ['err', L('Bloqueado (baja)', 'Blocked (opt-out)')] };
  const [k, t] = map[s] || ['', s];
  return `<span class="badge ${k}">${esc(t)}</span>`;
};

// ---------------- sesión ----------------
async function boot() {
  if (TOKEN) {
    try { STATUS = await api('/api/status'); return showApp(); } catch { /* pide contraseña */ }
  }
  const { needsSetup, needsCode, noVolume } = await (await fetch('/api/auth')).json();
  $('#auth').classList.remove('hidden'); $('#shell').classList.add('hidden');
  $('#authMsg').textContent = needsSetup ? L('Bienvenido. Crea una contraseña para proteger el programa.', 'Welcome. Create a password to protect the program.') : L('Escribe tu contraseña para entrar.', 'Type your password to sign in.');
  $('#authPw2').classList.toggle('hidden', !needsSetup);
  $('#authCode').classList.toggle('hidden', !needsCode);
  if (noVolume) $('#authMsg').innerHTML = `<span style="color:var(--err)">⚠ ${L('Falta el Volume en Railway: los datos se borrarían al actualizar. Agrégalo antes de usar el programa.', 'The Railway Volume is missing: data would be erased on update. Add it before using the program.')}</span><br>` + esc($('#authMsg').textContent);
  $('#authBtn').textContent = needsSetup ? L('Crear contraseña y entrar', 'Create password and sign in') : L('Entrar', 'Sign in');
  const go = async () => {
    try {
      if (needsSetup && $('#authPw').value !== $('#authPw2').value) throw new Error(L('Las contraseñas no son iguales', 'The passwords do not match'));
      const r = await api(needsSetup ? '/api/setup' : '/api/login', { password: $('#authPw').value, code: $('#authCode').value });
      TOKEN = r.token; localStorage.setItem('slc_token', TOKEN);
      STATUS = await api('/api/status'); showApp();
    } catch (e) { $('#authErr').textContent = e.message; }
  };
  $('#authBtn').onclick = go;
  $('#authPw').onkeydown = $('#authPw2').onkeydown = $('#authCode').onkeydown = (e) => { if (e.key === 'Enter') go(); };
  $('#authPw').focus();
}
function logout() { TOKEN = ''; localStorage.removeItem('slc_token'); location.hash = ''; location.reload(); }
$('#logoutBtn').onclick = logout;
$('#menuBtn').onclick = () => $('#side').classList.toggle('open');

const TWILIO_BILLING = 'https://console.twilio.com/us1/billing/manage-billing/billing-overview';
function paintBalance() {
  const el = $('#balance');
  if (!STATUS.live) { el.className = 'balance'; el.innerHTML = L('Saldo: <a href="#/ajustes">conectar Twilio</a>', 'Balance: <a href="#/ajustes">connect Twilio</a>'); return; }
  if (STATUS.balance == null) { el.className = 'balance'; el.innerHTML = L('Saldo', 'Balance') + ': <b>…</b>'; return; }
  const low = STATUS.balance < 10;
  el.className = 'balance' + (low ? ' low' : '');
  el.title = low ? L('Saldo bajo: recarga en Twilio para que no se detengan tus campañas', 'Low balance: add funds in Twilio so your campaigns don’t stop') : L('Dinero disponible en tu cuenta de Twilio', 'Money available in your Twilio account');
  el.innerHTML = `${low ? '⚠ ' : ''}${L('Saldo', 'Balance')}: <b>${money(STATUS.balance)}</b> <a class="add" href="${TWILIO_BILLING}" target="_blank" rel="noopener" title="${L('Recargar saldo en Twilio', 'Add funds in Twilio')}">+</a>`;
}
function paintStatus() {
  paintBalance();
  $('#modeBadge').className = 'badge ' + (STATUS.live ? 'ok' : 'warn');
  $('#modeBadge').textContent = STATUS.live ? L('Twilio conectado', 'Twilio connected') : L('Modo prueba', 'Test mode');
  $('#modeBadge').title = STATUS.live ? L('Los mensajes se envían de verdad', 'Messages are really sent') : L('Todavía no se envía nada de verdad. Conecta Twilio en Ajustes.', 'Nothing is really sent yet. Connect Twilio in Settings.');
  $('#sideFoot').innerHTML = STATUS.live
    ? `${L('Número', 'Number')}: <b>${esc(fmtPhone(STATUS.from))}</b><br>${STATUS.lastSyncAt ? L('Revisado', 'Checked') + ': ' + new Date(STATUS.lastSyncAt).toLocaleTimeString(L('es-MX', 'en-US'), { hour: 'numeric', minute: '2-digit' }) : L('Sincronizando…', 'Syncing…')}${STATUS.lastSyncError ? `<br><span style="color:var(--err)">${L('Error Twilio', 'Twilio error')}</span>` : ''}`
    : L('Modo prueba: conecta Twilio en <a href="#/ajustes">Ajustes</a>.', 'Test mode: connect Twilio in <a href="#/ajustes">Settings</a>.');
}
function showApp() {
  $('#auth').classList.add('hidden'); $('#shell').classList.remove('hidden');
  paintStatus(); route();
  setInterval(async () => { try { STATUS = await api('/api/status'); paintStatus(); } catch { } }, 60000);
}

// ---------------- rutas ----------------
let cleanup = null;
const ROUTES = [
  [/^\/inicio$/, pageHome, 'inicio', L('Inicio', 'Home')],
  [/^\/contactos\/bajas$/, () => pageContacts('bajas'), 'bajas', L('Contactos', 'Contacts')],
  [/^\/contactos(?:\/(\d+))?$/, (m) => pageContacts(m[1]), 'contactos', L('Contactos', 'Contacts')],
  [/^\/campanas$/, pageCampaigns, 'campanas', L('Campañas SMS', 'SMS Campaigns')],
  [/^\/campanas\/nueva$/, () => pageComposer(null), 'campanas', L('Nueva campaña', 'New campaign')],
  [/^\/campanas\/(\d+)\/editar$/, (m) => pageComposer(+m[1]), 'campanas', L('Editar campaña', 'Edit campaign')],
  [/^\/campanas\/(\d+)$/, (m) => pageCampaign(+m[1]), 'campanas', L('Campaña', 'Campaign')],
  [/^\/plantillas$/, pageTemplates, 'plantillas', L('Plantillas', 'Templates')],
  [/^\/respuestas$/, pageInbox, 'respuestas', L('Respuestas', 'Replies')],
  [/^\/ajustes$/, pageSettings, 'ajustes', L('Ajustes', 'Settings')],
];
function route() {
  if (cleanup) { cleanup(); cleanup = null; }
  closeModal(); closeMenus(); $('#side').classList.remove('open');
  const path = (location.hash.slice(1).split('?')[0]) || '/inicio';
  for (const [re, fn, nav, title] of ROUTES) {
    const m = path.match(re);
    if (m) {
      $$('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === nav));
      $('#pageTitle').textContent = title;
      $('#page').innerHTML = `<div class="empty">${L('Cargando…', 'Loading…')}</div>`;
      Promise.resolve(fn(m)).catch((e) => { $('#page').innerHTML = `<div class="notice err">${esc(e.message)}</div>`; });
      window.scrollTo(0, 0);
      return;
    }
  }
  location.hash = '#/inicio';
}
window.addEventListener('hashchange', route);
const qs = () => new URLSearchParams(location.hash.split('?')[1] || '');

// =====================================================================
// INICIO
// =====================================================================
async function pageHome() {
  const d = await api('/api/dashboard');
  const u = d.usage;
  if (u && u.balance != null) { STATUS.balance = u.balance; paintStatus(); }
  const thisM = new Date(); const lastM = new Date(thisM.getFullYear(), thisM.getMonth() - 1, 1);
  $('#page').innerHTML = `
    ${!d.live ? `<div class="notice">${L('Estás en <b>modo prueba</b>: nada se envía de verdad y los números de abajo no cuentan mensajes de prueba. Conecta Twilio en <a href="#/ajustes">Ajustes</a>.', 'You are in <b>test mode</b>: nothing is really sent and the numbers below don’t count test messages. Connect Twilio in <a href="#/ajustes">Settings</a>.')}</div>` : ''}
    <div class="card" style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;padding:14px 20px">
      <span class="muted">${int(d.lists)} ${L('contactos guardados', 'saved contacts')} · ${int(d.optouts)} ${L('en bajas (STOP)', 'opted out (STOP)')}</span>
      <div style="margin-left:auto;display:flex;gap:8px">
        <a class="btn" href="#/contactos">${L('Importar contactos', 'Import contacts')}</a>
        <a class="btn primary" href="#/campanas/nueva">+ ${L('Nueva campaña', 'New campaign')}</a>
      </div>
    </div>
    <div class="tiles">
      <div class="tile"><div class="lbl"><span class="dot" style="background:var(--series-1)"></span>${L('SMS enviados', 'SMS sent')}</div>
        <div class="val">${int(d.out30)}</div><div class="sub">${L('últimos 30 días', 'last 30 days')}</div></div>
      <div class="tile"><div class="lbl"><span class="dot" style="background:var(--series-2)"></span>${L('SMS recibidos', 'SMS received')}</div>
        <div class="val">${int(d.in30)}</div><div class="sub">${L('respuestas, últimos 30 días', 'replies, last 30 days')}</div></div>
      <div class="tile"><div class="lbl">${L('Gastado en ' + MESES[thisM.getMonth()].toLowerCase(), 'Spent in ' + MESES[thisM.getMonth()])}</div>
        <div class="val">${money(d.spentThis)}</div><div class="sub">${MESES[lastM.getMonth()]}: ${money(d.spentLast)}</div></div>
      <div class="tile"><div class="lbl">${L('Gasto total', 'Total spent')}</div>
        <div class="val">${money(d.spentAll)}</div><div class="sub">${int(d.outAll)} ${L('mensajes enviados en total', 'messages sent in total')}${d.estimated > 0.005 ? ` · ${L('incluye', 'includes')} ${money(d.estimated)} ${L('estimado', 'estimated')}` : ''}</div></div>
    </div>
    ${u ? `<div class="card" style="padding:14px 20px"><div class="card-head" style="margin:0"><b>${L('Factura oficial de Twilio', 'Official Twilio bill')}</b>
      <span class="muted small">${L('(todo incluido: mensajes, número, cuotas de operadoras)', '(everything included: messages, number, carrier fees)')}</span>
      <div class="right kv" style="grid-template-columns:auto auto auto auto auto auto;gap:6px 10px">
        <span class="muted">${L('Este mes', 'This month')}</span><b>${money(u.thisMonth)}</b><span class="muted">${L('Mes pasado', 'Last month')}</span><b>${money(u.lastMonth)}</b><span class="muted">Total</span><b>${money(u.allTime)}</b>
      </div></div></div>` : d.usageError ? `<div class="notice err">${L('No se pudo leer la factura de Twilio', 'Could not read the Twilio bill')}: ${esc(d.usageError)}</div>` : ''}
    <div class="card">
      <div class="card-head"><h2>${L('Mensajes por día', 'Messages per day')}</h2><span class="muted small">${L('últimos 30 días', 'last 30 days')}</span>
        <div class="right legend"><span><i style="background:var(--series-1)"></i>${L('Enviados', 'Sent')}</span><span><i style="background:var(--series-2)"></i>${L('Recibidos', 'Received')}</span></div></div>
      <div class="chart" id="chart"></div>
    </div>
    <div class="card">
      <div class="card-head"><h2>${L('Contabilidad por mes', 'Monthly accounting')}</h2>
        <div class="right"><button class="btn" id="expMonths">⬇ ${L('Descargar para Excel', 'Download for Excel')}</button></div></div>
      ${d.months.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>${L('Mes', 'Month')}</th><th class="r">${L('Campañas', 'Campaigns')}</th><th class="r">${L('Mensajes enviados', 'Messages sent')}</th><th class="r">${L('SMS cobrados', 'Billed SMS')}</th><th class="r">${L('Entregados', 'Delivered')}</th><th class="r">${L('Fallidos', 'Failed')}</th><th class="r">${L('Respuestas', 'Replies')}</th><th class="r">${L('Gasto', 'Spent')}</th></tr></thead><tbody>
        ${d.months.map((m) => `<tr><td>${mesNombre(m.month)}</td><td class="r num">${int(m.campaigns)}</td><td class="r num">${int(m.out)}</td><td class="r num">${int(m.segments)}</td><td class="r num">${int(m.delivered)}</td><td class="r num">${int(m.failed)}</td><td class="r num">${int(m.in)}</td><td class="r num"><b>${money(m.spend)}</b></td></tr>`).join('')}
        <tr><td><b>Total</b></td><td></td><td class="r num"><b>${int(d.months.reduce((a, m) => a + m.out, 0))}</b></td><td class="r num"><b>${int(d.months.reduce((a, m) => a + m.segments, 0))}</b></td><td></td><td></td><td class="r num"><b>${int(d.months.reduce((a, m) => a + m.in, 0))}</b></td><td class="r num"><b>${money(d.spentAll)}</b></td></tr>
      </tbody></table></div>
      <p class="muted small" style="margin:10px 0 0">${L(`El gasto usa el costo real que reporta Twilio por cada mensaje. Si Twilio todavía no lo reporta, se calcula con ${money(d.rate, 4)} por SMS (cámbialo en Ajustes).`, `Spending uses the real cost Twilio reports for each message. If Twilio hasn’t reported it yet, it is estimated at ${money(d.rate, 4)} per SMS (change it in Settings).`)}</p>`
      : `<div class="empty">${L('Todavía no hay mensajes enviados.', 'No messages sent yet.')}</div>`}
    </div>`;
  $('#expMonths').onclick = () => dl('/api/dashboard/export');
  drawChart($('#chart'), d.days);
  const onResize = () => drawChart($('#chart'), d.days);
  window.addEventListener('resize', onResize);
  cleanup = () => window.removeEventListener('resize', onResize);
}

function drawChart(el, days) {
  if (!el) return;
  const W = el.clientWidth || 800, H = 280, P = { l: 44, r: 16, t: 14, b: 28 };
  const max = Math.max(5, ...days.map((d) => Math.max(d.out, d.in)));
  const step = niceStep(max / 4); const top = Math.ceil(max / step) * step;
  const x = (i) => P.l + (i * (W - P.l - P.r)) / (days.length - 1);
  const y = (v) => H - P.b - (v / top) * (H - P.t - P.b);
  const path = (k) => days.map((d, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(d[k]).toFixed(1)}`).join('');
  const ticks = []; for (let v = 0; v <= top; v += step) ticks.push(v);
  const lbl = (s) => { const [, m, d] = s.split('-'); return LANG === 'es' ? `${+d} ${MESES[+m - 1].slice(0, 3).toLowerCase()}` : `${MESES[+m - 1].slice(0, 3)} ${+d}`; };
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${L('Mensajes enviados y recibidos por día', 'Messages sent and received per day')}">
    <g class="grid">${ticks.map((v) => `<line x1="${P.l}" x2="${W - P.r}" y1="${y(v)}" y2="${y(v)}"/>`).join('')}</g>
    <g class="axis">${ticks.map((v) => `<text x="${P.l - 8}" y="${y(v) + 4}" text-anchor="end">${int(v)}</text>`).join('')}
      ${days.map((d, i) => (i % Math.ceil(days.length / Math.max(2, Math.floor(W / 80))) === 0 || i === days.length - 1) ? `<text x="${x(i)}" y="${H - 8}" text-anchor="middle">${lbl(d.day)}</text>` : '').join('')}</g>
    <line id="cross" y1="${P.t}" y2="${H - P.b}" stroke="#c5cede" stroke-width="1" visibility="hidden"/>
    <path d="${path('in')}" fill="none" stroke="var(--series-2)" stroke-width="2" stroke-linejoin="round"/>
    <path d="${path('out')}" fill="none" stroke="var(--series-1)" stroke-width="2" stroke-linejoin="round"/>
    ${days.map((d, i) => d.out ? `<circle cx="${x(i)}" cy="${y(d.out)}" r="4" fill="var(--series-1)" stroke="#fff" stroke-width="2"/>` : '').join('')}
    ${days.map((d, i) => d.in ? `<circle cx="${x(i)}" cy="${y(d.in)}" r="4" fill="var(--series-2)" stroke="#fff" stroke-width="2"/>` : '').join('')}
    <g id="hl"></g>
    <rect x="${P.l}" y="0" width="${W - P.l - P.r}" height="${H}" fill="transparent" id="hit"/>
  </svg><div class="tip hidden" id="tip"></div>`;
  const hit = $('#hit', el), tip = $('#tip', el), cross = $('#cross', el), hl = $('#hl', el);
  const move = (ev) => {
    const r = el.getBoundingClientRect();
    const px = ((ev.touches ? ev.touches[0].clientX : ev.clientX) - r.left) * (W / r.width);
    const i = Math.max(0, Math.min(days.length - 1, Math.round(((px - P.l) / (W - P.l - P.r)) * (days.length - 1))));
    const d = days[i];
    cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); cross.setAttribute('visibility', 'visible');
    hl.innerHTML = `<circle cx="${x(i)}" cy="${y(d.out)}" r="5" fill="var(--series-1)" stroke="#fff" stroke-width="2"/><circle cx="${x(i)}" cy="${y(d.in)}" r="5" fill="var(--series-2)" stroke="#fff" stroke-width="2"/>`;
    const [yy, mm, dd] = d.day.split('-');
    tip.innerHTML = `<b>${L(`${+dd} de ${MESES[+mm - 1].toLowerCase()} ${yy}`, `${MESES[+mm - 1]} ${+dd}, ${yy}`)}</b>${L('Enviados', 'Sent')}: ${int(d.out)}<br>${L('Recibidos', 'Received')}: ${int(d.in)}`;
    tip.classList.remove('hidden');
    tip.style.left = Math.min(Math.max(x(i) * (r.width / W), 70), r.width - 70) + 'px';
    tip.style.top = (y(Math.max(d.out, d.in)) * (r.height / H)) + 'px';
  };
  hit.addEventListener('mousemove', move); hit.addEventListener('touchstart', move, { passive: true });
  hit.addEventListener('mouseleave', () => { tip.classList.add('hidden'); cross.setAttribute('visibility', 'hidden'); hl.innerHTML = ''; });
}
function niceStep(v) { const p = Math.pow(10, Math.floor(Math.log10(Math.max(v, 1)))); const n = v / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p; }

// =====================================================================
// CONTACTOS
// =====================================================================
const CF = { sort: 'updated', dir: 'desc', q: '', offset: 0, selected: new Set() };
async function pageContacts(listParam) {
  const { lists, optouts } = await api('/api/lists');
  const isOpt = listParam === 'bajas';
  let current = isOpt ? 'bajas' : (listParam ? +listParam : (lists[0] && lists[0].id));
  if (!isOpt && listParam && !lists.find((l) => l.id === current)) current = lists[0] && lists[0].id;
  CF.selected = new Set(); CF.offset = 0; CF.q = '';
  $('#page').innerHTML = `<div class="contacts">
    <div class="lists-panel">
      <div class="lists-head"><h3>${L('Listas', 'Lists')}</h3><input type="search" id="lsearch" placeholder="${L('Buscar…', 'Search…')}" style="flex:1">
        <button class="btn primary plus" id="newListBtn" title="${L('Nueva lista', 'New list')}">+</button></div>
      <div id="newList" class="newlist hidden"><input type="text" id="newListName" placeholder="${L('Nombre de la lista', 'List name')}">
        <div class="acts"><button class="linkbtn" id="nlCancel">${L('Cancelar', 'Cancel')}</button> &nbsp;|&nbsp; <button class="linkbtn" id="nlAdd"><b>${L('Agregar', 'Add')}</b></button></div></div>
      <div id="lcards">
        ${lists.map((l) => `<div class="lcard ${l.id === current ? 'active' : ''}" data-id="${l.id}" data-name="${esc(l.name.toLowerCase())}">
          <div class="ln">${esc(l.name)}</div><div class="lc">${int(l.count)} ${L('contactos', 'contacts')}</div>
          <button class="dots" data-menu="${l.id}" title="${L('Opciones', 'Options')}">⋯</button></div>`).join('')}
        <div class="lcard optout ${isOpt ? 'active' : ''}" data-id="bajas" data-name="bajas stop opt-out">
          <div class="ln">⛔ ${L('Bajas (STOP)', 'Opt-outs (STOP)')}</div><div class="lc">${int(optouts)} ${L('contactos · nunca reciben mensajes', 'contacts · never get messages')}</div></div>
      </div>
      ${!lists.length ? `<p class="muted small">${L('Crea tu primera lista con el botón <b>+</b>.', 'Create your first list with the <b>+</b> button.')}</p>` : ''}
    </div>
    <div id="listPane"></div></div>`;
  const nl = $('#newList');
  $('#newListBtn').onclick = () => { nl.classList.remove('hidden'); $('#newListName').focus(); };
  $('#nlCancel').onclick = () => { nl.classList.add('hidden'); $('#newListName').value = ''; };
  const addList = async () => {
    const name = $('#newListName').value.trim(); if (!name) return;
    try { const r = await api('/api/lists', { name }); toast(L('Lista creada', 'List created')); location.hash = '#/contactos/' + r.id; } catch (e) { toast(e.message, 'err'); }
  };
  $('#nlAdd').onclick = addList; $('#newListName').onkeydown = (e) => { if (e.key === 'Enter') addList(); };
  $('#lsearch').oninput = (e) => $$('.lcard').forEach((c) => c.classList.toggle('hidden', !c.dataset.name.includes(e.target.value.toLowerCase())));
  $$('.lcard').forEach((c) => c.onclick = (e) => {
    if (e.target.closest('.dots')) return;
    location.hash = c.dataset.id === 'bajas' ? '#/contactos/bajas' : '#/contactos/' + c.dataset.id;
  });
  $$('.lcard .dots').forEach((b) => b.onclick = (e) => {
    e.stopPropagation();
    const l = lists.find((x) => x.id === +b.dataset.menu);
    popMenu(b, [
      ['✉ ' + L('Enviar campaña a esta lista', 'Send a campaign to this list'), () => { location.hash = `#/campanas/nueva?lists=${l.id}`; }],
      ['✎ ' + L('Cambiar nombre', 'Rename'), async () => { const n = await promptBox(L('Cambiar nombre', 'Rename'), L('Nombre de la lista', 'List name'), l.name); if (n) { await api('/api/lists/' + l.id, { name: n }, 'PUT'); route(); } }],
      ['⬇ ' + L('Descargar (Excel/CSV)', 'Download (Excel/CSV)'), () => dl('/api/lists/' + l.id + '/export')],
      ['🗑 ' + L('Borrar lista', 'Delete list'), async () => {
        if (await confirmBox(L('Borrar lista', 'Delete list'), L(`¿Borrar la lista "${esc(l.name)}" y sus ${int(l.count)} contactos?\nLa lista de bajas no se toca.`, `Delete the list "${esc(l.name)}" and its ${int(l.count)} contacts?\nThe opt-out list is not touched.`), L('Borrar', 'Delete'), true)) {
          await api('/api/lists/' + l.id, undefined, 'DELETE'); toast(L('Lista borrada', 'List deleted')); location.hash = '#/contactos';
          route();
        }
      }, true],
    ]);
  });
  if (isOpt) return optoutPane(optouts);
  if (!current) { $('#listPane').innerHTML = `<div class="card empty">${L('Crea una lista con el botón <b>+</b> de la izquierda y luego agrega o importa contactos.', 'Create a list with the <b>+</b> button on the left, then add or import contacts.')}</div>`; return; }
  listPane(lists.find((l) => l.id === current), lists);
}

async function listPane(list, lists) {
  const pane = $('#listPane');
  pane.innerHTML = `<div class="card">
    <div class="card-head"><h2 style="font-weight:500">☁ ${esc(list.name)}</h2><button class="btn primary plus" id="addC" title="${L('Agregar o importar contactos', 'Add or import contacts')}">+</button>
      <div class="right"><input type="search" id="csearch" placeholder="${L('Buscar…', 'Search…')}" style="width:220px"></div></div>
    <div class="list-actions">
      <a class="linkbtn" href="#/campanas/nueva?lists=${list.id}">➤ ${L('Enviar a todos', 'Send to all')}</a>
      <button class="linkbtn" id="groupSms">👥 ${L('SMS a grupo', 'Group SMS')}</button>
      <button class="linkbtn" id="expList">⬇ ${L('Descargar', 'Download')}</button>
      <button class="linkbtn" id="cleanBtn" style="margin-left:auto">${L('Limpiar', 'Clean up')} ▾</button>
    </div>
    <div id="selbar"></div>
    <div class="tbl-wrap"><table class="tbl"><thead><tr>
      <th class="c"><input type="checkbox" id="selAll" title="${L('Seleccionar todos en esta página', 'Select all on this page')}"></th>
      ${[['updated', L('Actualizado', 'Updated')], ['first_name', L('Nombre', 'First name')], ['last_name', L('Apellido', 'Last name')], ['mobile', L('Celular', 'Mobile')], ['email', 'Email'], ['cf1', 'CF1'], ['cf2', 'CF2'], ['cf3', 'CF3'], ['cf4', 'CF4']]
        .map(([k, t]) => `<th class="sort" data-sort="${k}">${t} ${CF.sort === k ? (CF.dir === 'asc' ? '▲' : '▼') : '⇅'}</th>`).join('')}
    </tr></thead><tbody id="cbody"><tr><td colspan="10" class="empty">${L('Cargando…', 'Loading…')}</td></tr></tbody></table></div>
    <div class="pager" id="pager"></div></div>`;
  let timer;
  $('#csearch').value = CF.q;
  $('#csearch').oninput = (e) => { clearTimeout(timer); timer = setTimeout(() => { CF.q = e.target.value; CF.offset = 0; load(); }, 250); };
  $$('th.sort', pane).forEach((th) => th.onclick = () => {
    if (CF.sort === th.dataset.sort) CF.dir = CF.dir === 'asc' ? 'desc' : 'asc'; else { CF.sort = th.dataset.sort; CF.dir = 'asc'; }
    listPane(list, lists);
  });
  $('#addC').onclick = () => contactModal(list, null, () => route());
  $('#expList').onclick = () => dl('/api/lists/' + list.id + '/export');
  $('#cleanBtn').setAttribute('data-menu', '1');
  $('#cleanBtn').onclick = (e) => popMenu(e.currentTarget, [
    [L('Quitar números dados de baja e inválidos', 'Remove opted-out and invalid numbers'), async () => {
      const r = await api(`/api/lists/${list.id}/cleanup`, {});
      toast(L(`Listo: ${r.optouts} de bajas y ${r.invalid} inválidos quitados`, `Done: removed ${r.optouts} opted-out and ${r.invalid} invalid`), 'ok'); route();
    }],
  ]);
  $('#groupSms').onclick = () => {
    if (!CF.selected.size) return toast(L('Primero marca las casillas de los contactos a los que quieres mandar.', 'First tick the boxes of the contacts you want to message.'));
    sessionStorage.setItem('slc_group', JSON.stringify([...CF.selected]));
    location.hash = '#/campanas/nueva?group=1';
  };
  let rows = [];
  async function load() {
    const p = new URLSearchParams({ q: CF.q, sort: CF.sort, dir: CF.dir, offset: CF.offset, limit: 100 });
    const r = await api(`/api/lists/${list.id}/contacts?${p}`);
    rows = r.rows;
    $('#cbody').innerHTML = rows.length ? rows.map((c) => `<tr class="click" data-id="${c.id}">
      <td class="c"><input type="checkbox" data-sel="${c.id}" ${CF.selected.has(c.id) ? 'checked' : ''}></td>
      <td>${esc(fdate(c.updated_at, false))}</td><td>${esc(c.first_name)}</td><td>${esc(c.last_name)}</td><td class="num">${esc(c.mobile)}</td>
      <td>${esc(c.email)}</td><td>${esc(c.cf1)}</td><td>${esc(c.cf2)}</td><td>${esc(c.cf3)}</td><td>${esc(c.cf4)}</td></tr>`).join('')
      : `<tr><td colspan="10" class="empty">${CF.q ? L('No se encontró nada.', 'Nothing found.') : L('Esta lista está vacía. Usa el botón <b>+</b> para agregar o importar contactos.', 'This list is empty. Use the <b>+</b> button to add or import contacts.')}</td></tr>`;
    $('#pager').innerHTML = r.total > 100 ? `<span>${int(CF.offset + 1)}–${int(Math.min(CF.offset + 100, r.total))} ${L('de', 'of')} ${int(r.total)}</span>
      <span><button class="btn sm" id="pPrev" ${CF.offset ? '' : 'disabled'}>‹ ${L('Anterior', 'Previous')}</button> <button class="btn sm" id="pNext" ${CF.offset + 100 < r.total ? '' : 'disabled'}>${L('Siguiente', 'Next')} ›</button></span>`
      : `<span>${int(r.total)} ${L('contactos', 'contacts')}</span><span></span>`;
    if ($('#pPrev')) { $('#pPrev').onclick = () => { CF.offset -= 100; load(); }; $('#pNext').onclick = () => { CF.offset += 100; load(); }; }
    $$('[data-sel]').forEach((cb) => cb.onclick = (e) => { e.stopPropagation(); cb.checked ? CF.selected.add(+cb.dataset.sel) : CF.selected.delete(+cb.dataset.sel); selbar(); });
    $$('#cbody tr.click').forEach((tr) => tr.onclick = (e) => { if (e.target.closest('input')) return; contactModal(list, rows.find((c) => c.id === +tr.dataset.id), load); });
    $('#selAll').checked = rows.length && rows.every((c) => CF.selected.has(c.id));
    selbar();
  }
  $('#selAll').onclick = (e) => { rows.forEach((c) => e.target.checked ? CF.selected.add(c.id) : CF.selected.delete(c.id)); load(); };
  function selbar() {
    const n = CF.selected.size;
    $('#selbar').innerHTML = n ? `<div class="selbar"><b>${int(n)} ${L('seleccionados', 'selected')}</b>
      <button class="btn sm primary" id="sGroup">${L('Mandar SMS a estos', 'Send SMS to these')}</button><button class="btn sm" id="sCopy">${L('Copiar a otra lista', 'Copy to another list')}</button>
      <button class="btn sm" id="sMove">${L('Mover a otra lista', 'Move to another list')}</button><button class="btn sm danger" id="sDel">${L('Borrar', 'Delete')}</button><button class="linkbtn" id="sClear">${L('quitar selección', 'clear selection')}</button></div>` : '';
    if (!n) return;
    $('#sGroup').onclick = () => $('#groupSms').click();
    $('#sClear').onclick = () => { CF.selected.clear(); load(); };
    $('#sDel').onclick = async () => {
      if (!await confirmBox(L('Borrar contactos', 'Delete contacts'), L(`¿Borrar ${n} contactos de esta lista?`, `Delete ${n} contacts from this list?`), L('Borrar', 'Delete'), true)) return;
      await api('/api/contacts/delete', { ids: [...CF.selected] }); CF.selected.clear(); toast(L('Borrados', 'Deleted')); route();
    };
    const copy = (move) => {
      const others = lists.filter((l) => l.id !== list.id);
      if (!others.length) return toast(L('Primero crea otra lista.', 'First create another list.'));
      const m = modal(`<div class="modal-body"><h2>${move ? L('Mover', 'Move') : L('Copiar', 'Copy')} ${n} ${L('contactos', 'contacts')}</h2><label class="f">${L('A la lista', 'To list')}</label>
        <select id="toList">${others.map((l) => `<option value="${l.id}">${esc(l.name)}</option>`).join('')}</select></div>
        <div class="modal-foot"><button class="btn" data-x>${L('Cancelar', 'Cancel')}</button><button class="btn primary" data-ok>${move ? L('Mover', 'Move') : L('Copiar', 'Copy')}</button></div>`, 'sm');
      $('[data-x]', m).onclick = closeModal;
      $('[data-ok]', m).onclick = async () => {
        const r = await api('/api/contacts/copy', { ids: [...CF.selected], list_id: +$('#toList').value, move });
        closeModal(); CF.selected.clear(); toast(L(`${r.copied} contactos ${move ? 'movidos' : 'copiados'}`, `${r.copied} contacts ${move ? 'moved' : 'copied'}`), 'ok'); route();
      };
    };
    $('#sCopy').onclick = () => copy(false); $('#sMove').onclick = () => copy(true);
  }
  load();
}

// Ventana: Agregar contacto / Importar contactos
function contactModal(list, contact, done) {
  const c = contact || {};
  const field = (k, label, type = 'text') => `<div><label class="f">${label}</label><input type="${type}" data-f="${k}" value="${esc(c[k] || '')}"></div>`;
  const m = modal(`
    ${contact ? '' : `<div class="tabs"><button class="on" data-tab="add">${L('Agregar contacto', 'Add contact')}</button><button data-tab="imp">${L('Importar contactos', 'Import contacts')}</button></div>`}
    <div id="tabAdd"><div class="modal-body">
      <h3>${contact ? L('Editar contacto', 'Edit contact') : L('Información del contacto', 'Contact information')}</h3>
      <div class="grid2">${field('first_name', L('Nombre', 'First name'))}${field('last_name', L('Apellido', 'Last name'))}${field('organization', L('Organización', 'Organization'))}${field('mobile', L('Celular *', 'Mobile *'), 'tel')}${field('email', 'Email', 'email')}${field('fax', 'Fax')}</div>
      <h3 style="margin-top:18px">${L('Campos personalizados', 'Custom fields')}</h3>
      <div class="grid2">${field('cf1', L('Campo 1', 'Field 1'))}${field('cf2', L('Campo 2', 'Field 2'))}${field('cf3', L('Campo 3', 'Field 3'))}${field('cf4', L('Campo 4', 'Field 4'))}</div>
      <h3 style="margin-top:18px">${L('Dirección', 'Address')} <button class="linkbtn small" id="addrT">${c.address || c.city ? '' : L('mostrar para agregar', 'show to add')}</button></h3>
      <div class="grid2 ${c.address || c.city ? '' : 'hidden'}" id="addr">${field('address', L('Dirección', 'Address'))}${field('city', L('Ciudad', 'City'))}${field('state', L('Estado', 'State'))}${field('zip', L('Código postal', 'Zip code'))}</div>
      <p class="err" id="cErr"></p>
    </div>
    <div class="modal-foot">${contact ? `<button class="btn danger" id="cDel" style="margin-right:auto">${L('Borrar', 'Delete')}</button>` : ''}<button class="btn" data-x>${L('Cancelar', 'Cancel')}</button><button class="btn primary" id="cSave" disabled>${contact ? L('Guardar', 'Save') : L('Agregar', 'Add')}</button></div></div>
    <div id="tabImp" class="hidden"></div>`);
  $('[data-x]', m).onclick = closeModal;
  const mob = $('[data-f=mobile]', m);
  const check = () => { $('#cSave').disabled = !normPhone(mob.value); };
  mob.oninput = check; check();
  $('#addrT').onclick = () => { $('#addr').classList.remove('hidden'); $('#addrT').remove(); };
  $('#cSave').onclick = async () => {
    const body = Object.fromEntries($$('[data-f]', m).map((i) => [i.dataset.f, i.value]));
    try {
      if (contact) await api('/api/contacts/' + contact.id, body, 'PUT'); else await api(`/api/lists/${list.id}/contacts`, body);
      closeModal(); toast(contact ? L('Guardado', 'Saved') : L('Contacto agregado', 'Contact added'), 'ok'); done();
    } catch (e) { $('#cErr').textContent = e.message; }
  };
  if (contact) $('#cDel').onclick = async () => { await api('/api/contacts/delete', { ids: [contact.id] }); closeModal(); toast(L('Borrado', 'Deleted')); route(); };
  $$('[data-tab]', m).forEach((b) => b.onclick = () => {
    $$('[data-tab]', m).forEach((x) => x.classList.toggle('on', x === b));
    $('#tabAdd').classList.toggle('hidden', b.dataset.tab !== 'add');
    $('#tabImp').classList.toggle('hidden', b.dataset.tab !== 'imp');
    if (b.dataset.tab === 'imp' && !$('#tabImp').innerHTML) importer($('#tabImp'), `/api/lists/${list.id}/import`, list.name, false);
  });
}

// Importador (sirve para listas y para la lista de bajas)
const DROP_HTML = () => `<div class="ic">☁</div>${L('Arrastra el archivo aquí o', 'Drag the file here or')} <a href="#" id="pick">${L('haz clic para escogerlo', 'click to choose it')}</a>`;
function importer(box, endpoint, targetName, forOptouts) {
  box.innerHTML = `<div class="modal-body" style="max-width:560px;margin:0 auto">
      <h3>${L('Paso 1: Subir archivo a', 'Step 1: Upload a file to')} ${esc(targetName)}</h3>
      <p class="muted" style="margin-top:0">${L('Excel (.xlsx) o CSV, columnas en cualquier orden.', 'Excel (.xlsx) or CSV, columns in any order.')} <a href="#" id="exFile">${L('Descargar archivo de ejemplo', 'Download a sample file')}</a>.</p>
      <div class="drop" id="drop">${DROP_HTML()}</div>
      <input type="file" id="file" accept=".csv,.xlsx,.xlsm,.txt" class="hidden">
      <p class="muted small" style="text-align:right">${L('Máx. 20,000 filas', 'Max. 20,000 rows')}</p>
      <div id="impStep2"></div><p class="err" id="impErr"></p></div>
    <div class="modal-foot"><button class="btn" data-x2>${L('Cancelar', 'Cancel')}</button><button class="btn primary" id="impGo" disabled>${L('Importar', 'Import')}</button></div>`;
  $('[data-x2]', box).onclick = closeModal;
  $('#exFile', box).onclick = (e) => {
    e.preventDefault();
    const csv = L(forOptouts ? 'Celular,Nombre\n8015551234,Juan\n' : 'Nombre,Apellido,Celular,Email\nJuan,Perez,8015551234,juan@ejemplo.com\nMaria,Lopez,(801) 555-9876,\n',
      forOptouts ? 'Mobile,First Name\n8015551234,John\n' : 'First Name,Last Name,Mobile,Email\nJohn,Smith,8015551234,john@example.com\nMary,Jones,(801) 555-9876,\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' })); a.download = L('ejemplo-contactos.csv', 'sample-contacts.csv'); a.click();
  };
  const drop = $('#drop', box), file = $('#file', box);
  $('#pick', box).onclick = (e) => { e.preventDefault(); file.click(); };
  drop.onclick = (e) => { if (e.target.id !== 'pick') file.click(); };
  drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('over'); if (e.dataTransfer.files[0]) upload(e.dataTransfer.files[0]); };
  file.onchange = () => { if (file.files[0]) upload(file.files[0]); };
  let up = null;
  async function upload(f) {
    $('#impErr', box).textContent = ''; drop.innerHTML = `<div class="ic">⏳</div>${L('Leyendo', 'Reading')} ${esc(f.name)}…`;
    try {
      const r = await fetch('/api/import/upload', { method: 'POST', headers: { Authorization: 'Bearer ' + TOKEN, 'x-lang': LANG, 'x-filename': encodeURIComponent(f.name) }, body: f });
      const j = await r.json(); if (!r.ok) throw new Error(j.error);
      up = j;
      drop.innerHTML = `<div class="ic">📄</div><b>${esc(f.name)}</b> — ${int(j.total)} ${L('filas', 'rows')}. <a href="#" id="pick2">${L('Cambiar archivo', 'Change file')}</a>`;
      $('#pick2', box).onclick = (e) => { e.preventDefault(); e.stopPropagation(); file.value = ''; file.click(); };
      const fields = forOptouts ? [['mobile', L('Celular *', 'Mobile *')], ['first_name', L('Nombre', 'First name')], ['last_name', L('Apellido', 'Last name')]]
        : [['mobile', L('Celular *', 'Mobile *')], ['first_name', L('Nombre', 'First name')], ['last_name', L('Apellido', 'Last name')], ['email', 'Email'], ['organization', L('Organización', 'Organization')], ['fax', 'Fax'],
          ['cf1', L('Campo 1', 'Field 1')], ['cf2', L('Campo 2', 'Field 2')], ['cf3', L('Campo 3', 'Field 3')], ['cf4', L('Campo 4', 'Field 4')], ['address', L('Dirección', 'Address')], ['city', L('Ciudad', 'City')], ['state', L('Estado', 'State')], ['zip', L('Código postal', 'Zip code')]];
      const used = new Set(Object.values(j.map).filter((v) => Number.isInteger(v)));
      const shown = (k) => k === 'mobile' || k === 'first_name' || Number.isInteger(j.map[k]);
      const extra = j.headers.length - used.size;
      const opts = (sel) => `<option value="">${L('— no importar —', '— don’t import —')}</option>` + j.headers.map((h, i) => `<option value="${i}" ${sel === i ? 'selected' : ''}>${esc(h || L('Columna ', 'Column ') + (i + 1))}</option>`).join('');
      $('#impStep2', box).innerHTML = `<h3 style="margin-top:14px">${L('Paso 2: Revisa las columnas', 'Step 2: Check the columns')}</h3>
        <p class="muted small" style="margin-top:0">${L('Ya las adiviné; cámbialas si algo está mal.', 'They were matched automatically; change them if something is wrong.')}</p>
        <div class="map-grid">${fields.map(([k, t]) => `<div class="${shown(k) ? '' : 'hidden'}" data-mf><label class="f">${t}</label><select data-map="${k}">${opts(j.map[k])}</select></div>`).join('')}</div>
        ${extra > 0 ? `<p class="small" id="moreWrap" style="margin:6px 0 0"><a href="#" id="moreF">+ ${L('Más campos', 'More fields')}</a> <span class="muted">(${L('tu archivo tiene', 'your file has')} ${extra} ${extra === 1 ? L('columna más', 'more column') : L('columnas más', 'more columns')})</span></p>` : ''}
        <div class="tbl-wrap" style="margin-top:12px"><table class="tbl small"><thead><tr>${j.headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead>
        <tbody>${j.sample.map((r) => `<tr>${j.headers.map((_, i) => `<td>${esc(r[i])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
        <div class="notice info" style="margin-top:12px">${forOptouts ? L('Estos números pasan a <b>Bajas</b>: se quitan de todas tus listas y nunca más reciben mensajes.', 'These numbers go to <b>Opt-outs</b>: they are removed from all your lists and never get messages again.') : L('Los números que están en <b>Bajas (STOP)</b> no se importan. Los repetidos se juntan en uno solo.', 'Numbers on the <b>Opt-outs (STOP)</b> list are not imported. Duplicates are merged into one.')}</div>`;
      if ($('#moreF', box)) $('#moreF', box).onclick = (e) => { e.preventDefault(); $$('[data-mf]', box).forEach((d) => d.classList.remove('hidden')); $('#moreWrap', box).style.display = 'none'; };
      const ok = () => { $('#impGo', box).disabled = $('[data-map=mobile]', box).value === ''; };
      $('[data-map=mobile]', box).onchange = ok; ok();
    } catch (e) { drop.innerHTML = DROP_HTML(); $('#pick', box).onclick = (ev) => { ev.preventDefault(); file.click(); }; $('#impErr', box).textContent = e.message; }
  }
  $('#impGo', box).onclick = async () => {
    const map = Object.fromEntries($$('[data-map]', box).filter((s) => s.value !== '').map((s) => [s.dataset.map, +s.value]));
    $('#impGo', box).disabled = true; $('#impGo', box).textContent = L('Importando…', 'Importing…');
    try {
      const r = await api(endpoint, { upload_id: up.id, map, has_header: up.hasHeader });
      box.innerHTML = `<div class="modal-body" style="max-width:520px;margin:0 auto"><h2>✅ ${L('Importación lista', 'Import complete')}</h2>
        <div class="kv" style="margin-top:14px">
          <span>${forOptouts ? L('Nuevos en bajas', 'New opt-outs') : L('Contactos nuevos', 'New contacts')}</span><b>${int(r.imported)}</b>
          <span>${forOptouts ? L('Ya estaban en bajas', 'Already opted out') : L('Ya existían (actualizados)', 'Already existed (updated)')}</span><b>${int(r.updated)}</b>
          ${forOptouts ? `<span>${L('Quitados de tus listas', 'Removed from your lists')}</span><b>${int(r.removedFromLists || 0)}</b>` : `<span>${L('No importados porque están en Bajas (STOP)', 'Not imported because they opted out (STOP)')}</span><b>${int(r.optedOut)}</b>`}
          <span>${L('Repetidos en el archivo', 'Duplicates in the file')}</span><b>${int(r.duplicates)}</b>
          <span>${L('Teléfonos inválidos (no importados)', 'Invalid numbers (not imported)')}</span><b>${int(r.invalid)}</b>
        </div></div><div class="modal-foot"><button class="btn primary" id="impDone">${L('Listo', 'Done')}</button></div>`;
      $('#impDone', box).onclick = () => { closeModal(); route(); };
    } catch (e) { $('#impErr', box).textContent = e.message; $('#impGo', box).disabled = false; $('#impGo', box).textContent = L('Importar', 'Import'); }
  };
}

const SRC_EN = { 'respuesta del cliente': 'customer reply', importado: 'imported', 'agregado a mano': 'added manually', 'Twilio (ya estaba dado de baja)': 'Twilio (already opted out)' };
const srcLabel = (s) => (LANG === 'es' ? s : SRC_EN[s] || s);
async function optoutPane() {
  const pane = $('#listPane');
  const st = { q: '', offset: 0 };
  pane.innerHTML = `<div class="card">
    <div class="card-head"><h2 style="font-weight:500">⛔ ${L('Bajas (STOP)', 'Opt-outs (STOP)')}</h2>
      <div class="right"><input type="search" id="osearch" placeholder="${L('Buscar…', 'Search…')}" style="width:200px">
      <button class="btn" id="oSync" title="${L('Revisar en Twilio si alguien respondió STOP', 'Check Twilio for new STOP replies')}">↻ ${L('Actualizar', 'Refresh')}</button><button class="btn" id="oAdd">+ ${L('Agregar número', 'Add number')}</button><button class="btn" id="oImp">${L('Importar bajas', 'Import opt-outs')}</button><button class="btn" id="oExp">⬇ ${L('Descargar', 'Download')}</button></div></div>
    <div class="notice info">${L(`Cuando un cliente responde <b>STOP</b> (o ALTO, BAJA, CANCEL, UNSUBSCRIBE…), su número llega aquí solo, se quita de todas tus listas y <b>nunca más</b> recibe mensajes, aunque lo vuelvas a importar o agregar.
      Solo sale de aquí si el cliente mismo responde <b>START</b>.`, `When a customer replies <b>STOP</b> (or UNSUBSCRIBE, CANCEL, QUIT, ALTO, BAJA…), their number comes here automatically, is removed from all your lists and <b>never</b> gets messages again, even if you import or add it again.
      It only leaves this list if the customer replies <b>START</b>.`)}</div>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th>${L('Fecha', 'Date')}</th><th>${L('Celular', 'Mobile')}</th><th>${L('Nombre', 'Name')}</th><th>${L('Respondió', 'Replied')}</th><th>${L('Origen', 'Source')}</th><th>${L('Campaña', 'Campaign')}</th></tr></thead><tbody id="obody"></tbody></table></div>
    <div class="pager" id="opager"></div></div>`;
  async function load() {
    const r = await api(`/api/optouts?q=${encodeURIComponent(st.q)}&offset=${st.offset}`);
    $('#obody').innerHTML = r.rows.length ? r.rows.map((o) => `<tr><td>${esc(fdate(o.created_at))}</td><td class="num">${esc(o.mobile)}</td>
      <td>${esc((o.first_name + ' ' + o.last_name).trim())}</td><td>${esc(o.keyword)}</td><td>${esc(srcLabel(o.source))}</td><td>${esc(o.campaign_name || '')}</td></tr>`).join('')
      : `<tr><td colspan="6" class="empty">${L('No hay nadie dado de baja todavía. Importa tu lista de bajas de ClickSend con el botón "Importar bajas".', 'Nobody has opted out yet. Import your ClickSend opt-out list with the "Import opt-outs" button.')}</td></tr>`;
    $('#opager').innerHTML = `<span>${int(r.total)} ${r.total === 1 ? L('número', 'number') : L('números', 'numbers')}</span><span>${r.total > 100 ? `<button class="btn sm" id="oPrev" ${st.offset ? '' : 'disabled'}>‹</button> <button class="btn sm" id="oNext" ${st.offset + 100 < r.total ? '' : 'disabled'}>›</button>` : ''}</span>`;
    if ($('#oPrev')) { $('#oPrev').onclick = () => { st.offset -= 100; load(); }; $('#oNext').onclick = () => { st.offset += 100; load(); }; }
  }
  let t; $('#osearch').oninput = (e) => { clearTimeout(t); t = setTimeout(() => { st.q = e.target.value; st.offset = 0; load(); }, 250); };
  $('#oExp').onclick = () => dl('/api/optouts/export');
  // Botón Actualizar: pregunta a Twilio ahora mismo y vuelve a cargar la lista.
  $('#oSync').onclick = async () => {
    const b = $('#oSync'); b.disabled = true; b.textContent = '↻ ' + L('Revisando…', 'Checking…');
    try { await api('/api/sync', {}); route(); toast(L('Lista de bajas actualizada', 'Opt-out list updated'), 'ok'); }
    catch (e) { toast(e.message, 'err'); b.disabled = false; b.textContent = '↻ ' + L('Actualizar', 'Refresh'); }
  };
  // Mientras ves esta pantalla, se actualiza sola cada 30 segundos.
  let lastTotal = null;
  api(`/api/optouts?q=&offset=0`).then((r) => { lastTotal = r.total; }).catch(() => {});
  const auto = setInterval(async () => {
    try {
      const r = await api(`/api/optouts?q=&offset=0`);
      if (lastTotal != null && r.total !== lastTotal) route(); else lastTotal = r.total;
    } catch { /* nada */ }
  }, 30000);
  cleanup = () => clearInterval(auto);
  $('#oImp').onclick = () => { const m = modal('<div id="impBox"></div>'); importer($('#impBox', m), '/api/optouts/import', L('Bajas (STOP)', 'Opt-outs (STOP)'), true); };
  $('#oAdd').onclick = async () => {
    const n = await promptBox(L('Agregar a bajas', 'Add to opt-outs'), L('Celular (este número ya nunca recibirá mensajes)', 'Mobile (this number will never get messages again)'));
    if (!n) return;
    if (!normPhone(n)) return toast(L('Número inválido', 'Invalid number'), 'err');
    if (!await confirmBox(L('Confirmar', 'Confirm'), L(`¿Dar de baja ${fmtPhone(normPhone(n))}? Se quita de todas las listas y no se puede deshacer a mano (solo si el cliente responde START).`, `Opt out ${fmtPhone(normPhone(n))}? It is removed from all lists and can’t be undone by hand (only if the customer replies START).`), L('Dar de baja', 'Opt out'), true)) return;
    await api('/api/optouts', { mobile: n }); toast(L('Número dado de baja', 'Number opted out'), 'ok'); route();
  };
  load();
}

// =====================================================================
// CAMPAÑAS
// =====================================================================
async function pageCampaigns() {
  const rows = await api('/api/campaigns');
  $('#page').innerHTML = `<div class="card">
    <div class="card-head"><h2 style="font-weight:500">${L('Campañas SMS', 'SMS Campaigns')}</h2><a class="btn primary plus" href="#/campanas/nueva" title="${L('Nueva campaña', 'New campaign')}">+</a>
      <div class="right"><input type="search" id="csq" placeholder="${L('Buscar…', 'Search…')}" style="width:220px"></div></div>
    ${rows.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr>
      <th class="sort" data-k="name">${L('Campaña', 'Campaign')} ⇅</th><th class="sort" data-k="status">${L('Estado', 'Status')} ⇅</th><th class="sort" data-k="date">${L('Fecha', 'Date')} ⇅</th><th>${L('Listas', 'Lists')}</th>
      <th class="r sort" data-k="recipients">${L('Destinatarios', 'Recipients')} ⇅</th><th class="r">${L('Entregados', 'Delivered')}</th><th class="r">${L('Respuestas', 'Replies')}</th><th class="r">${L('Bajas', 'Opt-outs')}</th><th class="r">${L('Costo', 'Cost')}</th></tr></thead>
      <tbody id="ctb"></tbody></table></div>` : `<div class="empty">${L('Todavía no hay campañas. Crea la primera con el botón <b>+</b>.', 'No campaigns yet. Create the first one with the <b>+</b> button.')}</div>`}</div>`;
  if (!rows.length) return;
  let sort = 'date', dir = -1, q = '';
  const date = (c) => c.started_at || c.scheduled_at || c.created_at;
  const draw = () => {
    const list = rows.filter((c) => !q || c.name.toLowerCase().includes(q) || c.list_names.join(' ').toLowerCase().includes(q))
      .sort((a, b) => {
        const va = sort === 'date' ? date(a) : a[sort], vb = sort === 'date' ? date(b) : b[sort];
        return (va > vb ? 1 : va < vb ? -1 : 0) * dir;
      });
    $('#ctb').innerHTML = list.map((c) => {
      const [k, t] = badgeFor(c.status); const s = c.stats;
      return `<tr class="click" data-id="${c.id}" data-st="${c.status}"><td><b style="font-weight:500">${esc(c.name)}</b></td>
        <td><span class="badge ${k}">${t}${s.progress ? ` ${Math.round(100 * s.progress.done / Math.max(1, s.progress.total))}%` : ''}</span></td>
        <td>${esc(fdate(date(c)))}</td><td class="muted">${esc(c.list_names.join(', '))}</td>
        <td class="r num">${int(c.recipients)}</td><td class="r num">${['borrador', 'programada', 'vencida'].includes(c.status) ? '' : int(s.delivered)}</td>
        <td class="r num">${s.replies ? int(s.replies) : ''}</td><td class="r num">${s.stops ? int(s.stops) : ''}</td>
        <td class="r num">${s.real ? money(s.cost) : (s.test ? `<span class="badge warn">${L('prueba', 'test')}</span>` : '')}</td></tr>`;
    }).join('');
    $$('#ctb tr').forEach((tr) => tr.onclick = () => { location.hash = (tr.dataset.st === 'borrador' ? `#/campanas/${tr.dataset.id}/editar` : `#/campanas/${tr.dataset.id}`); });
  };
  $$('th.sort').forEach((th) => th.onclick = () => { if (sort === th.dataset.k) dir *= -1; else { sort = th.dataset.k; dir = 1; } draw(); });
  $('#csq').oninput = (e) => { q = e.target.value.toLowerCase(); draw(); };
  draw();
  if (rows.some((c) => c.status === 'enviando')) { const t = setTimeout(() => location.hash === '#/campanas' && route(), 4000); cleanup = () => clearTimeout(t); }
}

const EMOJIS = ['😀', '😊', '😉', '😍', '🤩', '👍', '👏', '🙏', '🔥', '⭐', '✅', '❗', '⏰', '⌛', '📣', '🎉', '💰', '💵', '🏷️', '🛒', '🚚', '📦', '🔨', '🛠️', '🏠', '🚗', '📱', '💻', '❤️', '👉', '📍', '🕖'];

const segText = (si) => {
  const max = si.unicode ? (si.segments === 1 ? 70 : si.segments * 67) : (si.segments === 1 ? 160 : si.segments * 153);
  return L(`${si.chars} / ${max} caracteres · ${si.segments} SMS por destinatario`, `${si.chars} / ${max} characters · ${si.segments} SMS per recipient`);
};
async function pageComposer(id) {
  const [{ lists }, templates, settings] = await Promise.all([api('/api/lists'), api('/api/templates'), api('/api/settings')]);
  let c = { name: '', list_ids: [], contact_ids: [], body: '', add_stop: 1, strip_accents: 1 };
  if (id) {
    c = await api('/api/campaigns/' + id);
    if (!['borrador', 'programada', 'vencida'].includes(c.status)) { location.hash = '#/campanas/' + id; return; }
  } else {
    const p = qs();
    if (p.get('lists')) c.list_ids = p.get('lists').split(',').map(Number);
    if (p.get('group')) c.contact_ids = JSON.parse(sessionStorage.getItem('slc_group') || '[]');
  }
  c.list_ids = c.list_ids.filter((lid) => lists.some((l) => l.id === lid));
  const fromNum = settings.twilio_from;
  let open = c.body ? 'msg' : (c.list_ids.length || c.contact_ids.length ? 'msg' : 'to');
  let reviewed = false;
  let preview = { count: 0, optedOut: 0, segments: 0, cost: 0, first: null };

  $('#page').innerHTML = `<div class="card cs"><div class="composer">
    <div>
      <div class="cs-head">
        <div><input type="text" id="cName" class="cs-name" value="${esc(c.name)}" placeholder="${L('Nombre de la campaña…', 'Campaign name…')}">
          <button class="linkbtn cs-edit" id="editName">${L('Editar nombre', 'Edit name')}</button></div>
        <button class="btn primary cs-draft" id="saveDraft">${L('GUARDAR BORRADOR', 'SAVE DRAFT')}</button>
      </div>
      ${c.status === 'programada' ? `<div class="notice">${L('Programada para', 'Scheduled for')} <b>${esc(fdate(c.scheduled_at))}</b>. ${L('Si la cambias, vuelve a borrador hasta que la programes otra vez.', 'If you change it, it goes back to draft until you schedule it again.')}</div>` : ''}

      <section class="step cs-step" id="stTo">
        <div class="step-h" data-open="to"><span class="chk" id="ck1"></span><b>${L('Para', 'To')}</b><small>${L('Tus destinatarios', 'Your recipients')}</small><span class="cs-sum" id="sumTo"></span></div>
        <div class="cs-body" id="bodyTo">
          ${c.contact_ids.length ? `<div class="notice info" style="margin-bottom:10px">${L('Incluye', 'Includes')} <b>${int(c.contact_ids.length)} ${L('contactos seleccionados', 'selected contacts')}</b>. <button class="linkbtn" id="clrGroup">${L('quitar', 'remove')}</button></div>` : ''}
          <div class="cs-row"><label class="cs-lbl">${L('Lista', 'List')}</label><div style="flex:1">
            <div id="chips" class="chips"></div>
            <select id="listPick" class="cs-select">${''}</select>
          </div></div>
          ${lists.length ? '' : `<p class="muted">${L('No tienes listas. <a href="#/contactos">Crea una e importa contactos</a>.', 'You have no lists. <a href="#/contactos">Create one and import contacts</a>.')}</p>`}
          <p class="muted small" style="margin:8px 0 0 72px">${L('Si un número está en dos listas, le llega <b>un solo</b> mensaje. Los de Bajas (STOP) nunca reciben.', 'If a number is in two lists, it gets <b>only one</b> message. Opted-out (STOP) numbers never get anything.')}</p>
        </div>
      </section>

      <section class="step cs-step">
        <div class="step-h"><span class="chk ${fromNum ? 'done' : ''}">${fromNum ? '✓' : ''}</span><b>${L('Desde', 'From')}</b><small>${L('Tu número', 'Your number')}</small></div>
        <div class="cs-row cs-from">
          <div class="muted small" style="flex:1">${fromNum ? L('Tu mensaje se enviará desde el número escogido. Las respuestas llegan a <a href="#/respuestas">Respuestas</a>.', 'Your message will be sent from this number. Replies arrive in <a href="#/respuestas">Replies</a>.') : L('Modo prueba: todavía no hay número de Twilio. <a href="#/ajustes">Configurar en Ajustes</a>.', 'Test mode: no Twilio number yet. <a href="#/ajustes">Set it up in Settings</a>.')}</div>
          <select class="cs-select" style="max-width:260px" disabled><option>${esc(fromNum ? fmtPhone(fromNum) : L('Sin número (modo prueba)', 'No number (test mode)'))}</option></select>
        </div>
      </section>

      <section class="step cs-step" id="stMsg">
        <div class="step-h" data-open="msg"><span class="chk" id="ck3"></span><b>${L('Mensaje', 'Message')}</b><small>${L('Tu texto de SMS', 'Your SMS text')}</small><span class="cs-sum" id="sumMsg"></span></div>
        <div class="cs-body" id="bodyMsg">
          <div class="toolbar">
            <button class="btn ghost sm" id="tbPh" data-menu="1">✎ ${L('Campo personalizado', 'Custom field')}</button>
            <button class="btn ghost sm" id="tbTpl" data-menu="1">🔖 ${L('Plantilla', 'Template')}</button>
            <button class="btn ghost sm" id="tbLink">🔗 Link</button>
            <button class="btn ghost sm" id="tbEmoji" data-menu="1">☺ Emoji</button>
          </div>
          <div class="cs-ta"><textarea id="cBody" placeholder="${L('Escribe tu mensaje…', 'Type your message…')}">${esc(c.body)}</textarea><div class="counter" id="counter"></div></div>
          <div class="optbox">
            <div>
              <label class="radio"><input type="checkbox" id="cStop" ${c.add_stop ? 'checked' : ''}> ${L('Responder STOP', 'Reply STOP')}</label>
              <label class="radio muted" title="${L('Necesita que el programa esté en internet', 'Needs the program to be online')}"><input type="checkbox" disabled> ${L('Link para darse de baja', 'Opt-out link')}</label>
              <label class="small muted" style="display:flex;gap:6px;align-items:center;margin-top:4px"><input type="checkbox" id="cAcc" ${c.strip_accents ? 'checked' : ''}> ${L('Quitar acentos (más barato)', 'Remove accents (cheaper)')}</label>
            </div>
            <div class="notice info" style="margin:0">${L('¿Mensajes de promoción? Dar la opción de salir es un <b>requisito</b>.', 'Promotional messages? Giving an opt-out option is <b>required</b>.')}<div class="small" style="margin-top:4px">${L('Los que respondan STOP pasan solos a la lista de <b>Bajas</b> y ya no reciben mensajes.', 'Anyone who replies STOP moves automatically to the <b>Opt-outs</b> list and gets no more messages.')}</div></div>
          </div>
          <div style="text-align:right;margin-top:14px"><button class="btn primary" id="nextBtn">${L('SIGUIENTE', 'NEXT')}</button></div>
        </div>
      </section>

      <section class="step cs-step hidden" id="stRev">
        <div class="step-h"><span class="chk done">✓</span><b>${L('Revisar', 'Review')}</b><small>${L('Antes de enviar', 'Before sending')}</small></div>
        <div id="revBox" style="margin-top:12px"></div>
      </section>

      <div class="sendbar">
        <button class="btn" id="testBtn">📱 ${L('Mandarme una prueba', 'Send me a test')}</button>
        <div class="split"><button class="btn primary" id="sendNow">${L('ENVIAR AHORA', 'SEND NOW')}</button><button class="btn primary" id="schedBtn" title="${L('Programar fecha y hora', 'Schedule date and time')}">🕒</button></div>
      </div>
    </div>
    <div class="phone-col">
      <div class="phone"><div class="ph-top">‹ &nbsp; <b>${esc(fromNum ? fmtPhone(fromNum) : 'SLC Auctions')}</b></div><div class="ph-body"><div class="bubble" id="pv"></div></div></div>
      <p class="phone-note">${L('Los campos personalizados se cambian por los datos de cada contacto. Este es un ejemplo con el primer contacto.', 'Custom fields are replaced with each contact’s details. This is an example with the first contact.')}</p>
    </div></div></div>`;

  const body = $('#cBody');
  const state = () => ({
    id: c.id, name: $('#cName').value, body: body.value, add_stop: $('#cStop').checked, strip_accents: $('#cAcc').checked,
    list_ids: c.list_ids, contact_ids: c.contact_ids,
  });
  const sample = () => preview.first || { first_name: 'John', last_name: 'Smith' };

  function paintLists() {
    $('#chips').innerHTML = c.list_ids.map((lid) => {
      const l = lists.find((x) => x.id === lid);
      return `<span class="chip">${esc(l.name)} (${int(l.count)}) <button data-rm="${lid}" title="${L('Quitar', 'Remove')}">×</button></span>`;
    }).join('');
    const rest = lists.filter((l) => !c.list_ids.includes(l.id));
    $('#listPick').innerHTML = `<option value="">${c.list_ids.length ? L('+ Agregar otra lista', '+ Add another list') : L('Escoger lista', 'Choose a list')}</option>` + rest.map((l) => `<option value="${l.id}">${esc(l.name)} (${int(l.count)})</option>`).join('');
    $('#listPick').classList.toggle('hidden', !rest.length);
    $$('[data-rm]').forEach((b) => b.onclick = () => { c.list_ids = c.list_ids.filter((x) => x !== +b.dataset.rm); changed(); });
  }
  $('#listPick').onchange = (e) => { if (e.target.value) { c.list_ids.push(+e.target.value); changed(); if (!body.value.trim()) setOpen('msg'); } };

  function setOpen(which) {
    open = which;
    $('#bodyTo').classList.toggle('hidden', which !== 'to');
    $('#bodyMsg').classList.toggle('hidden', which !== 'msg');
    $('#stTo').classList.toggle('on', which === 'to'); $('#stMsg').classList.toggle('on', which === 'msg');
    if (which === 'msg') setTimeout(() => body.focus(), 30);
  }
  $$('[data-open]').forEach((h) => h.onclick = () => setOpen(h.dataset.open));

  function paint() {
    const s = state();
    const txt = renderMessage(s.body, sample(), { addStop: s.add_stop, stripAccents: s.strip_accents });
    $('#pv').textContent = s.body.trim() ? txt : L('Tu mensaje aparecerá aquí', 'Your message will appear here');
    $('#pv').style.opacity = s.body.trim() ? 1 : .5;
    const si = segmentInfo(txt);
    $('#counter').innerHTML = `${segText(si)}${si.unicode ? ` · <span style="color:var(--warn)">${L('emojis o caracteres especiales: cada SMS lleva menos letras', 'emojis or special characters: each SMS holds fewer letters')}</span>` : ''}`;
    const ok1 = preview.count > 0, ok3 = Boolean(s.body.trim());
    $('#ck1').className = 'chk ' + (ok1 ? 'done' : ''); $('#ck1').textContent = ok1 ? '✓' : '';
    $('#ck3').className = 'chk ' + (ok3 ? 'done' : ''); $('#ck3').textContent = ok3 ? '✓' : '';
    $('#sumTo').innerHTML = open !== 'to' && ok1 ? `${int(preview.count)} ${L('destinatarios', 'recipients')}` : '';
    $('#sumMsg').innerHTML = open !== 'msg' ? segText(si) : '';
    $('#nextBtn').disabled = !(ok1 && ok3);
    $('#sendNow').disabled = $('#schedBtn').disabled = !(ok1 && ok3 && reviewed);
    $('#stRev').classList.toggle('hidden', !reviewed);
    if (reviewed) $('#revBox').innerHTML = `<div class="kv">
      <span>${L('Listas', 'Lists')}</span><b>${esc([...c.list_ids.map((lid) => (lists.find((l) => l.id === lid) || {}).name), ...(c.contact_ids.length ? [c.contact_ids.length + ' ' + L('seleccionados', 'selected')] : [])].join(', '))}</b>
      <span>${L('Recibirán el mensaje', 'Will receive the message')}</span><b>${int(preview.count)}</b>
      ${preview.optedOut ? `<span>${L('No reciben (están en Bajas)', 'Won’t receive (opted out)')}</span><b style="color:var(--err)">${int(preview.optedOut)}</b>` : ''}
      <span>${L('SMS en total', 'Total SMS')}</span><b>${int(preview.segments)}</b>
      <span>${L('Costo aproximado', 'Approximate cost')}</span><b>${money(preview.cost)}</b>
    </div>${STATUS.live ? '' : `<div class="notice" style="margin:12px 0 0">${L('MODO PRUEBA: no se enviará de verdad.', 'TEST MODE: nothing will really be sent.')}</div>`}`;
  }
  let pt;
  const refresh = () => { clearTimeout(pt); pt = setTimeout(async () => { preview = await api('/api/campaigns/preview', state()); paint(); }, 200); };
  function changed() { reviewed = false; paintLists(); paint(); refresh(); }
  body.oninput = () => { reviewed = false; paint(); refresh(); };
  $('#cStop').onchange = $('#cAcc').onchange = () => { reviewed = false; paint(); refresh(); };
  if ($('#clrGroup')) $('#clrGroup').onclick = () => { c.contact_ids = []; $('#clrGroup').closest('.notice').remove(); changed(); };
  $('#editName').onclick = () => { $('#cName').focus(); $('#cName').select(); };
  $('#nextBtn').onclick = async () => {
    if (!$('#cStop').checked && !await confirmBox(L('Sin opción de salir', 'No opt-out option'), L('Tu mensaje no tiene "Responder STOP". En mensajes de promoción es obligatorio dar la opción de salir.\n\n¿Seguir de todos modos?', 'Your message has no "Reply STOP". Promotional messages must give an opt-out option.\n\nContinue anyway?'), L('Seguir', 'Continue'))) return;
    preview = await api('/api/campaigns/preview', state());
    reviewed = true; setOpen(null); paint();
    $('#stRev').scrollIntoView({ behavior: 'smooth', block: 'center' });
  };
  paintLists(); setOpen(open); paint(); refresh();

  const insert = (t) => {
    if (open !== 'msg') setOpen('msg');
    const p = body.selectionStart ?? body.value.length;
    body.value = body.value.slice(0, p) + t + body.value.slice(body.selectionEnd ?? p);
    body.focus(); body.selectionStart = body.selectionEnd = p + t.length; body.oninput();
  };
  $('#tbPh').onclick = (e) => popMenu(e.currentTarget, PLACEHOLDERS.map(([ph, label, , labelEn, phEn]) => [`${L(label, labelEn)}  ${L(ph, phEn)}`, () => insert(L(ph, phEn))]));
  $('#tbTpl').onclick = (e) => popMenu(e.currentTarget, templates.length
    ? [...templates.map((t) => [t.name, () => { body.value = t.body; body.oninput(); body.focus(); body.selectionStart = body.selectionEnd = body.value.length; }]), ['＋ ' + L('Administrar plantillas…', 'Manage templates…'), () => { location.hash = '#/plantillas'; }]]
    : [[L('No hay plantillas. Crear una…', 'No templates. Create one…'), () => { location.hash = '#/plantillas'; }]]);
  $('#tbLink').onclick = async () => {
    const pos = body.selectionStart;
    const u = await promptBox(L('Insertar link', 'Insert link'), L('Link de la subasta (https://…)', 'Auction link (https://…)'), 'https://');
    if (u && u !== 'https://') { body.focus(); body.selectionStart = body.selectionEnd = pos ?? body.value.length; insert((pos && !/\s$/.test(body.value.slice(0, pos)) ? ' ' : '') + u.trim()); }
  };
  $('#tbEmoji').onclick = (e) => {
    closeMenus();
    const m = document.createElement('div'); m.className = 'menu';
    m.innerHTML = `<div class="emoji-pick">${EMOJIS.map((x) => `<button>${x}</button>`).join('')}</div>`;
    document.body.appendChild(m);
    const r = e.currentTarget.getBoundingClientRect(); m.style.top = r.bottom + window.scrollY + 4 + 'px'; m.style.left = r.left + window.scrollX + 'px';
    $$('button', m).forEach((b) => b.onclick = () => { insert(b.textContent); closeMenus(); });
  };

  const save = async () => {
    if (!$('#cName').value.trim()) { const d = new Date(); $('#cName').value = `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}-${String(d.getFullYear()).slice(2)}`; }
    const r = await api('/api/campaigns', state()); c.id = r.id; return r.id;
  };
  $('#saveDraft').onclick = async () => { try { await save(); toast(L('Borrador guardado', 'Draft saved'), 'ok'); location.hash = '#/campanas'; } catch (e) { toast(e.message, 'err'); } };
  $('#testBtn').onclick = async () => {
    if (!body.value.trim()) return toast(L('Primero escribe el mensaje.', 'First write the message.'));
    const last = localStorage.getItem('slc_test_phone') || '';
    const n = await promptBox(L('Mandarme una prueba', 'Send me a test'), L('Tu celular (te llega como lo verá el primer contacto)', 'Your mobile (you get it as the first contact will see it)'), last);
    if (!n) return;
    if (!normPhone(n)) return toast(L('Número inválido', 'Invalid number'), 'err');
    localStorage.setItem('slc_test_phone', n);
    try { const r = await api('/api/test-send', { ...state(), to: n }); toast(r.status === 'prueba' ? L('Modo prueba: no se envió de verdad (conecta Twilio).', 'Test mode: not really sent (connect Twilio).') : L('Prueba enviada ✔ Revisa tu celular.', 'Test sent ✔ Check your phone.'), r.status === 'prueba' ? '' : 'ok'); }
    catch (e) { toast(e.message, 'err'); }
  };
  $('#sendNow').onclick = async () => {
    if (!await confirmBox(L('Enviar campaña', 'Send campaign'), L(`Se enviará a <b>${int(preview.count)}</b> ${preview.count === 1 ? 'persona' : 'personas'} ahora mismo.\nCosto aproximado: <b>${money(preview.cost)}</b>.`, `It will be sent to <b>${int(preview.count)}</b> ${preview.count === 1 ? 'person' : 'people'} right now.\nApproximate cost: <b>${money(preview.cost)}</b>.`) + (STATUS.live ? '' : L('\n\nMODO PRUEBA: no se enviará de verdad.', '\n\nTEST MODE: nothing will really be sent.')), L('Enviar ahora', 'Send now'))) return;
    try { const sid = await save(); await api(`/api/campaigns/${sid}/send`, state()); toast(L('Enviando campaña…', 'Sending campaign…'), 'ok'); location.hash = '#/campanas/' + sid; }
    catch (e) { toast(e.message, 'err'); }
  };
  $('#schedBtn').onclick = () => {
    const d = new Date(Date.now() + 3600e3); d.setMinutes(0, 0, 0);
    const def = c.scheduled_at ? new Date(c.scheduled_at) : d;
    const loc = new Date(def.getTime() - def.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    const secs = preview.seconds || Math.ceil(preview.segments / 3);
    const lead = Math.ceil((secs + 60) / 60); // minutos antes (con 1 minuto de margen)
    const dur = (s) => s < 90 ? L('menos de 2 minutos', 'less than 2 minutes') : `${Math.round(s / 60)} ${L('minutos', 'minutes')}`;
    const ftime = (dt) => dt.toLocaleTimeString(L('es-MX', 'en-US'), { hour: 'numeric', minute: '2-digit' });
    const m = modal(`<div class="modal-body"><h2>🕒 ${L('Programar envío', 'Schedule sending')}</h2>
      <div class="seg-opts" style="display:grid;gap:6px;margin:4px 0 12px">
        <label style="display:flex;gap:8px;align-items:center;cursor:pointer"><input type="radio" name="mode" value="arrive" checked> ${L('Que <b>terminen de llegar</b> a esta hora', 'Have them <b>all arrive by</b> this time')}</label>
        <label style="display:flex;gap:8px;align-items:center;cursor:pointer"><input type="radio" name="mode" value="start"> ${L('Que <b>empiece a enviar</b> a esta hora', '<b>Start sending</b> at this time')}</label>
      </div>
      <label class="f">${L('Fecha y hora', 'Date and time')}</label><input type="datetime-local" id="when" value="${loc}">
      <p class="muted small">${L(`Se enviará a <b>${int(preview.count)}</b> ${preview.count === 1 ? 'persona' : 'personas'}. Tarda unos <b>${dur(secs)}</b> en salir todo.`, `It will be sent to <b>${int(preview.count)}</b> ${preview.count === 1 ? 'person' : 'people'}. It takes about <b>${dur(secs)}</b> to send them all.`)}</p>
      <div class="notice info" id="planBox" style="margin-top:6px"></div>
      <div class="notice" style="margin-top:10px">⚠ ${STATUS.cloud ? L('El programa trabaja en internet: no necesitas tener la computadora prendida. Si por algún problema se pasa <b>más de 10 minutos</b> de la hora de empezar, <b>no se envía</b>: queda marcada como "No se envió" para que tú decidas.', 'The program runs online: your computer does not need to be on. If for some problem it is <b>more than 10 minutes</b> past the start time, it is <b>not sent</b>: it is marked "Not sent" so you can decide.') : L('La computadora debe estar <b>prendida</b> a esa hora (el programa sigue trabajando escondido junto al reloj aunque cierres la ventana). Si estaba apagada y se pasa <b>más de 10 minutos</b> de la hora, <b>no se envía</b>: queda marcada como "No se envió" para que tú decidas.', 'The computer must be <b>on</b> at that time (the program keeps working hidden next to the clock even if you close the window). If it was off and it is <b>more than 10 minutes</b> late, it is <b>not sent</b>: it is marked "Not sent" so you can decide.')}</div></div>
      <div class="modal-foot"><button class="btn" data-x>${L('Cancelar', 'Cancel')}</button><button class="btn primary" data-ok>${L('Programar', 'Schedule')}</button></div>`, 'sm');
    const mode = () => $('[name=mode]:checked', m).value;
    const startOf = () => { const v = $('#when').value; if (!v) return null; const t = new Date(v); if (mode() === 'arrive') t.setMinutes(t.getMinutes() - lead, 0, 0); return t; };
    const plan = () => {
      const st = startOf(), box = $('#planBox', m);
      if (!st) { box.innerHTML = ''; return; }
      const end = new Date(st.getTime() + secs * 1000);
      box.className = 'notice ' + (st.getTime() < Date.now() - 60000 ? 'err' : 'info');
      box.innerHTML = st.getTime() < Date.now() - 60000 ? L('Esa hora de empezar ya pasó. Escoge una hora más tarde.', 'That start time has already passed. Choose a later time.')
        : L(`Empieza a enviar a las <b>${ftime(st)}</b> y termina más o menos a las <b>${ftime(end)}</b>.`, `Starts sending at <b>${ftime(st)}</b> and finishes around <b>${ftime(end)}</b>.`);
    };
    $('#when', m).oninput = plan; $$('[name=mode]', m).forEach((r) => r.onchange = plan); plan();
    $('[data-x]', m).onclick = closeModal;
    $('[data-ok]', m).onclick = async () => {
      const when = startOf(); if (!when) return;
      try { const sid = await save(); await api(`/api/campaigns/${sid}/send`, { ...state(), scheduled_at: when.toISOString() }); closeModal(); toast(L('Campaña programada para ', 'Campaign scheduled for ') + fdate(when.toISOString()), 'ok'); location.hash = '#/campanas'; }
      catch (e) { toast(e.message, 'err'); }
    };
  };
}

async function pageCampaign(id) {
  const c = await api('/api/campaigns/' + id);
  const s = c.stats; const [k, t] = badgeFor(c.status);
  const outs = c.messages.filter((m) => m.direction === 'out'), ins = c.messages.filter((m) => m.direction === 'in');
  $('#pageTitle').textContent = c.name;
  $('#page').innerHTML = `
    <p><a href="#/campanas">‹ ${L('Todas las campañas', 'All campaigns')}</a></p>
    ${c.last_error ? `<div class="notice err"><b>${L('La campaña se detuvo:', 'The campaign stopped:')}</b> ${esc(c.last_error)}</div>` : ''}
    ${c.status === 'vencida' ? `<div class="notice err">${L(`<b>No se envió.</b> Estaba programada para ${esc(fdate(c.scheduled_at))}, pero la computadora estaba apagada o el programa cerrado, y ya habían pasado más de 10 minutos. Para mandarla, dale "Editar y volver a programar".`, `<b>Not sent.</b> It was scheduled for ${esc(fdate(c.scheduled_at))}, but the computer was off or the program was closed, and more than 10 minutes had passed. To send it, click "Edit and reschedule".`)}</div>` : ''}
    <div class="card"><div class="card-head"><h2>${esc(c.name)}</h2><span class="badge ${k}">${t}</span>
      <div class="right">
        ${c.status === 'programada' ? `<button class="btn" id="unsch">${L('Quitar programación', 'Unschedule')}</button>` : ''}
        ${c.status === 'enviando' || c.status === 'programada' ? `<button class="btn danger" id="cancel">${L('Cancelar envío', 'Cancel sending')}</button>` : ''}
        ${c.status === 'pausada' ? `<button class="btn primary" id="resume">${L('Continuar envío', 'Resume sending')}</button>` : ''}
        <button class="btn" id="dup">${L('Duplicar', 'Duplicate')}</button><button class="btn" id="exp">⬇ ${L('Descargar', 'Download')}</button>
        ${c.status === 'vencida' ? `<a class="btn primary" href="#/campanas/${c.id}/editar">${L('Editar y volver a programar', 'Edit and reschedule')}</a>` : ''}
        ${['cancelada', 'vencida'].includes(c.status) ? `<button class="btn danger" id="del">${L('Borrar', 'Delete')}</button>` : ''}
      </div></div>
      ${s.progress ? `<div style="margin:6px 0 14px"><div class="progress"><i style="width:${100 * s.progress.done / Math.max(1, s.progress.total)}%"></i></div>
        <div class="small muted" style="margin-top:4px">${L(`Enviando ${int(s.progress.done)} de ${int(s.progress.total)}… puedes seguir usando el programa.`, `Sending ${int(s.progress.done)} of ${int(s.progress.total)}… you can keep using the program.`)}</div></div>` : ''}
      <div class="tiles" style="margin-bottom:0">
        <div class="tile"><div class="lbl">${L('Destinatarios', 'Recipients')}</div><div class="val">${int(c.recipients)}</div><div class="sub">${esc(c.list_names.join(', '))}${c.skipped_optout ? ` · ${int(c.skipped_optout)} ${L('saltados por Bajas', 'skipped (opted out)')}` : ''}</div></div>
        <div class="tile"><div class="lbl">${L('Entregados', 'Delivered')}</div><div class="val">${int(s.delivered)}</div><div class="sub">${int(s.failed)} ${L('fallidos', 'failed')}${s.test ? ` · ${int(s.test)} ${L('de prueba', 'test')}` : ''}</div></div>
        <div class="tile"><div class="lbl">${L('Respuestas', 'Replies')}</div><div class="val">${int(s.replies)}</div><div class="sub">${int(s.stops)} ${L('pidieron STOP', 'asked to STOP')}</div></div>
        <div class="tile"><div class="lbl">${L('Costo', 'Cost')}</div><div class="val">${money(s.cost)}</div><div class="sub">${int(s.segments)} ${L('SMS cobrados · con tarifas de las compañías', 'billed SMS · carrier fees included')}${s.exact === true ? ' · <b style="color:var(--ok)">✔ ' + L('exacto según Twilio', 'exact per Twilio') + '</b>' : s.exact === false ? ' · ' + L('estimado: Twilio todavía no reporta todo (tarda unas horas)', 'estimated: Twilio has not reported everything yet (takes a few hours)') : (s.unpriced ? ' · ' + L('algunos estimados', 'some estimated') : '')}</div></div>
      </div></div>
    <div class="grid2" style="gap:18px;align-items:start">
      <div class="card"><h3>${L('Mensaje', 'Message')}</h3><div class="bubble" style="max-width:100%">${esc(c.body)}${c.add_stop && !/\bSTOP\b/i.test(c.body) ? '\n' + esc(STOP_TEXT) : ''}</div>
        <div class="kv" style="margin-top:14px">
          ${c.scheduled_at ? `<span>${L('Programada para', 'Scheduled for')}</span><b>${esc(fdate(c.scheduled_at))}</b>` : ''}
          ${c.started_at ? `<span>${L('Inició', 'Started')}</span><b>${esc(fdate(c.started_at))}</b>` : ''}
          ${c.finished_at ? `<span>${L('Terminó', 'Finished')}</span><b>${esc(fdate(c.finished_at))}</b>` : ''}
        </div></div>
      <div class="card"><h3>${L('Respuestas', 'Replies')} (${int(ins.length)})</h3>
        ${ins.length ? `<div class="tbl-wrap" style="max-height:340px"><table class="tbl"><tbody>${ins.map((m) => `<tr><td class="num">${esc(m.mobile)}<div class="small muted">${esc(m.name || '')}</div></td><td>${esc(m.body)}</td><td class="small muted">${esc(fdate(m.created_at))}</td></tr>`).join('')}</tbody></table></div>`
        : `<p class="muted">${L('Sin respuestas todavía.', 'No replies yet.')}</p>`}</div>
    </div>
    <div class="card"><div class="card-head"><h3 style="margin:0">${L('Mensajes enviados', 'Sent messages')} (${int(outs.length)})</h3>
      <div class="right"><select id="fst" style="width:auto"><option value="">${L('Todos', 'All')}</option><option value="delivered">${L('Entregados', 'Delivered')}</option><option value="fail">${L('Fallidos', 'Failed')}</option><option value="pend">${L('Pendientes', 'Pending')}</option></select></div></div>
      <div class="tbl-wrap" style="max-height:520px"><table class="tbl"><thead><tr><th>${L('Celular', 'Mobile')}</th><th>${L('Nombre', 'Name')}</th><th>${L('Estado', 'Status')}</th><th>${L('Detalle', 'Detail')}</th><th class="r">SMS</th><th class="r">${L('Costo', 'Cost')}</th><th>${L('Hora', 'Time')}</th></tr></thead><tbody id="mtb"></tbody></table></div></div>`;
  const drawMsgs = () => {
    const f = $('#fst').value;
    const rows = outs.filter((m) => !f || (f === 'delivered' ? m.status === 'delivered' : f === 'fail' ? ['failed', 'undelivered', 'error'].includes(m.status) : ['queued', 'accepted', 'sending', 'sent'].includes(m.status)));
    $('#mtb').innerHTML = rows.slice(0, 1500).map((m) => `<tr><td class="num">${esc(m.mobile)}</td><td>${esc(m.name || '')}</td><td>${msgBadge(m.status)}</td>
      <td class="small muted">${esc(m.error || '')}</td><td class="r num">${m.segments}</td><td class="r num">${m.price != null ? money(m.price + (m.segments || 1) * (s.fee || 0), 4) : ''}</td><td class="small">${esc(fdate(m.created_at))}</td></tr>`).join('')
      || `<tr><td colspan="7" class="empty">${L('Nada por aquí.', 'Nothing here.')}</td></tr>`;
  };
  $('#fst').onchange = drawMsgs; drawMsgs();
  $('#dup').onclick = async () => { const r = await api(`/api/campaigns/${id}/duplicate`, {}); location.hash = `#/campanas/${r.id}/editar`; };
  $('#exp').onclick = () => dl(`/api/campaigns/${id}/export`);
  if ($('#cancel')) $('#cancel').onclick = async () => { if (await confirmBox(L('Cancelar', 'Cancel'), L('¿Detener esta campaña? Los mensajes que ya salieron no se pueden regresar.', 'Stop this campaign? Messages already sent can’t be taken back.'), L('Detener', 'Stop'), true)) { await api(`/api/campaigns/${id}/cancel`, {}); setTimeout(route, 600); } };
  if ($('#unsch')) $('#unsch').onclick = async () => { await api(`/api/campaigns/${id}/unschedule`, {}); location.hash = `#/campanas/${id}/editar`; };
  if ($('#resume')) $('#resume').onclick = async () => { await api(`/api/campaigns/${id}/resume`, {}); setTimeout(route, 500); };
  if ($('#del')) $('#del').onclick = async () => { await api('/api/campaigns/' + id, undefined, 'DELETE'); location.hash = '#/campanas'; };
  if (c.status === 'enviando') { const tm = setTimeout(() => location.hash === '#/campanas/' + id && route(), 3000); cleanup = () => clearTimeout(tm); }
}

// =====================================================================
// PLANTILLAS
// =====================================================================
async function pageTemplates() {
  const rows = await api('/api/templates');
  $('#page').innerHTML = `<div class="card"><div class="card-head"><h2 style="font-weight:500">${L('Plantillas', 'Templates')}</h2><button class="btn primary plus" id="tNew">+</button>
    <span class="muted small">${L('Textos guardados para usarlos rápido en una campaña.', 'Saved texts to use quickly in a campaign.')}</span></div>
    ${rows.length ? `<table class="tbl"><thead><tr><th>${L('Nombre', 'Name')}</th><th>${L('Texto', 'Text')}</th><th class="r">SMS</th></tr></thead><tbody>${rows.map((t) => `<tr class="click" data-id="${t.id}"><td><b style="font-weight:500">${esc(t.name)}</b></td><td class="muted">${esc(t.body)}</td><td class="r">${segmentInfo(renderMessage(t.body, { first_name: 'John' }, { addStop: true, stripAccents: true })).segments}</td></tr>`).join('')}</tbody></table>`
    : `<div class="empty">${L('No hay plantillas.', 'No templates.')}</div>`}</div>`;
  const edit = (t = {}) => {
    const m = modal(`<div class="modal-body"><h2>${t.id ? L('Editar plantilla', 'Edit template') : L('Nueva plantilla', 'New template')}</h2>
      <label class="f">${L('Nombre', 'Name')}</label><input type="text" id="tn" value="${esc(t.name || '')}">
      <label class="f">${L('Texto', 'Text')}</label><textarea id="tb">${esc(t.body || '')}</textarea>
      <p class="muted small">${L('Puedes usar', 'You can use')} ${PLACEHOLDERS.slice(0, 2).map((p) => L(p[0], p[4])).join(', ')} … ${L('El aviso de STOP se agrega solo al enviar.', 'The STOP notice is added automatically when sending.')}</p><p class="err" id="te"></p></div>
      <div class="modal-foot">${t.id ? `<button class="btn danger" id="td" style="margin-right:auto">${L('Borrar', 'Delete')}</button>` : ''}<button class="btn" data-x>${L('Cancelar', 'Cancel')}</button><button class="btn primary" data-ok>${L('Guardar', 'Save')}</button></div>`, 'sm');
    $('[data-x]', m).onclick = closeModal;
    $('[data-ok]', m).onclick = async () => { try { await api('/api/templates', { id: t.id, name: $('#tn').value, body: $('#tb').value }); closeModal(); route(); } catch (e) { $('#te').textContent = e.message; } };
    if (t.id) $('#td').onclick = async () => { await api('/api/templates/' + t.id, undefined, 'DELETE'); closeModal(); route(); };
  };
  $('#tNew').onclick = () => edit();
  $$('tr.click').forEach((tr) => tr.onclick = () => edit(rows.find((t) => t.id === +tr.dataset.id)));
}

// =====================================================================
// RESPUESTAS
// =====================================================================
async function pageInbox() {
  const rows = await api('/api/inbox');
  const byNum = new Map();
  for (const m of rows) if (!byNum.has(m.mobile)) byNum.set(m.mobile, m);
  const convos = [...byNum.values()];
  $('#page').innerHTML = `
    ${STATUS.live ? '' : `<div class="notice">${L('En modo prueba no llegan respuestas. Cuando conectes Twilio, aquí verás lo que te contestan los clientes (se revisa cada 30 segundos).', 'In test mode no replies arrive. Once you connect Twilio, you’ll see customer replies here (checked every 30 seconds).')}</div>`}
    <div class="inbox"><div class="card" style="padding:0"><div class="card-head" style="padding:14px 16px 0"><h3 style="margin:0">${L('Respuestas', 'Replies')}</h3>
      <div class="right"><button class="btn sm" id="syncBtn">↻ ${L('Revisar ahora', 'Check now')}</button></div></div>
      <div class="convo-list">${convos.length ? convos.map((m) => `<div class="convo-item" data-n="${esc(m.mobile)}">
        <div class="t"><b style="font-weight:500">${esc((m.contact_name || m.optout_name || '').trim() || fmtPhone(m.mobile))}</b><span class="small muted">${esc(fdate(m.created_at))}</span></div>
        <div class="p">${m.opted_out ? `<span class="badge err">${L('BAJA', 'OPTED OUT')}</span> ` : ''}${esc(m.body)}</div></div>`).join('') : `<div class="empty">${L('Sin respuestas todavía.', 'No replies yet.')}</div>`}</div></div>
      <div class="card" id="thread"><div class="empty">${L('Escoge una conversación.', 'Choose a conversation.')}</div></div></div>`;
  $('#syncBtn').onclick = async () => { try { await api('/api/sync', {}); route(); } catch (e) { toast(e.message, 'err'); } };
  $$('.convo-item').forEach((el) => el.onclick = async () => {
    $$('.convo-item').forEach((x) => x.classList.toggle('on', x === el));
    const n = el.dataset.n; const info = byNum.get(n);
    const msgs = await api('/api/conversation/' + encodeURIComponent(n));
    $('#thread').innerHTML = `<div class="card-head"><h3 style="margin:0">${esc((info.contact_name || info.optout_name || '').trim() || '')} <span class="muted num">${esc(fmtPhone(n))}</span></h3>
      ${info.opted_out ? `<span class="badge err">${L('Dado de baja (STOP)', 'Opted out (STOP)')}</span>` : ''}</div>
      <div class="thread" id="thr">${msgs.map((m) => `<div class="m ${m.direction}">${esc(m.body)}<small>${esc(fdate(m.created_at))}</small></div>`).join('')}</div>
      ${info.opted_out ? `<p class="muted small">${L('Este cliente pidió no recibir mensajes. No se le puede escribir.', 'This customer asked not to get messages. You can’t write to them.')}</p>`
      : `<div style="display:flex;gap:8px;margin-top:12px"><input type="text" id="rep" placeholder="${L('Escribe una respuesta…', 'Type a reply…')}"><button class="btn primary" id="repBtn">${L('Enviar', 'Send')}</button></div>`}`;
    $('#thr').scrollTop = 1e6;
    if ($('#repBtn')) {
      const send = async () => { const b = $('#rep').value.trim(); if (!b) return; try { await api('/api/reply', { to: n, body: b }); el.click(); } catch (e) { toast(e.message, 'err'); } };
      $('#repBtn').onclick = send; $('#rep').onkeydown = (e) => { if (e.key === 'Enter') send(); };
    }
  });
}

// =====================================================================
// AJUSTES
// =====================================================================
async function pageSettings() {
  const s = await api('/api/settings');
  $('#page').innerHTML = `<div class="card" style="max-width:760px">
    <h2>🌐 ${L('Idioma', 'Language')}</h2>
    <div style="display:flex;gap:8px"><button class="btn ${LANG === 'en' ? 'primary' : ''}" data-lang="en">English</button><button class="btn ${LANG === 'es' ? 'primary' : ''}" data-lang="es">Español</button></div>
    <p class="muted small" style="margin-bottom:0">${L('Solo cambia los menús y pantallas del programa. Los mensajes a tus clientes los escribes tú (en inglés).', 'This only changes the program’s menus and screens. You write the customer messages yourself (in English).')}</p>
  </div>
  <div class="card" style="max-width:760px">
    <h2>${L('Conexión con Twilio', 'Twilio connection')}</h2>
    <p class="muted">${L('Copia estos datos de tu cuenta de Twilio (console.twilio.com → página principal, "Account Info"). Mientras estén vacíos, el programa está en <b>modo prueba</b>.', 'Copy these details from your Twilio account (console.twilio.com → home page, "Account Info"). While they are empty, the program is in <b>test mode</b>.')}</p>
    <div class="grid2">
      <div><label class="f">Account SID</label><input type="text" id="sSid" value="${esc(s.twilio_sid)}" placeholder="AC…"></div>
      <div><label class="f">Auth Token <span id="sTokOk" class="badge ok ${s.twilio_token_set ? '' : 'hidden'}">✔ ${L('guardado', 'saved')}</span></label><input type="password" id="sTok" placeholder="${s.twilio_token_set ? L('Guardado ', 'Saved ') + esc(s.twilio_token_hint) + L(' (déjalo vacío para no cambiarlo)', ' (leave empty to keep it)') : L('Pega tu Auth Token', 'Paste your Auth Token')}"></div>
      <div><label class="f">${L('Tu número de Twilio (el que envía)', 'Your Twilio number (the sender)')}</label><input type="tel" id="sFrom" value="${esc(s.twilio_from)}" placeholder="+1 801 555 1234"></div>
      <div><label class="f">${L('Messaging Service SID (opcional)', 'Messaging Service SID (optional)')}</label><input type="text" id="sSvc" value="${esc(s.twilio_service_sid)}" placeholder="${L('MG… (si Twilio te dio uno)', 'MG… (if Twilio gave you one)')}"></div>
      <div><label class="f">${L('Costo por SMS para estimar (USD)', 'Cost per SMS for estimates (USD)')}</label><input type="number" step="0.0001" id="sRate" value="${s.price_per_segment}"></div>
      <div><label class="f">${L('Tarifas de las compañías por SMS (USD)', 'Carrier fees per SMS (USD)')}</label><input type="number" step="0.0001" id="sFee" value="${s.carrier_fee}"><p class="muted small" style="margin:4px 0 0">${L('Twilio las cobra aparte. Se ajusta sola con tu factura de Twilio.', 'Twilio charges these separately. It adjusts itself from your Twilio bill.')}</p></div>
    </div>
    <p class="err" id="sErr"></p><div id="sChk"></div>
    <button class="btn primary" id="sSave">${L('Guardar y probar conexión', 'Save and test connection')}</button>
  </div>
  <div class="card" style="max-width:760px"><h2>${L('Cambiar contraseña', 'Change password')}</h2>
    <div class="grid2"><div><label class="f">${L('Nueva contraseña', 'New password')}</label><input type="password" id="np"></div><div><label class="f">${L('Repite', 'Repeat')}</label><input type="password" id="np2"></div></div>
    <p class="err" id="pErr"></p><button class="btn" id="pSave">${L('Cambiar contraseña', 'Change password')}</button></div>
  <div class="card" style="max-width:760px" id="updCard"><h2>${L('Actualizaciones', 'Updates')}</h2>
    <p class="muted">${L('Versión instalada', 'Installed version')}: <b id="verNow">…</b>. ${L('El programa busca versiones nuevas solo y se actualiza sin que descargues nada.', 'The program looks for new versions by itself and updates without you downloading anything.')}</p>
    <button class="btn" id="updBtn">↻ ${L('Buscar actualizaciones ahora', 'Check for updates now')}</button></div>
  <div class="card" style="max-width:760px"><h2>${L('Respaldo', 'Backup')}</h2>
    <p class="muted">${STATUS.cloud ? L('Todo (listas, bajas, campañas, gastos) se guarda en el servidor de internet.', 'Everything (lists, opt-outs, campaigns, spending) is saved on the internet server.') : `${L('Todo (listas, bajas, campañas, gastos) se guarda en el archivo', 'Everything (lists, opt-outs, campaigns, spending) is saved in the file')} <code>%APPDATA%\\SLC Campanas SMS\\data\\slc.db</code>.`} ${L('Descarga un respaldo de vez en cuando y guárdalo en una USB o en Google Drive.', 'Download a backup now and then and keep it on a USB drive or Google Drive.')}</p>
    <button class="btn" id="bkBtn">⬇ ${L('Descargar respaldo', 'Download backup')}</button></div>`;
  $('#bkBtn').onclick = () => dl('/api/backup');
  api('/api/version').then((v) => { $('#verNow').textContent = v.version; if (!v.canUpdate) { $('#updBtn').classList.add('hidden'); $('#updCard p').innerHTML = `${L('Versión', 'Version')}: <b>${esc(v.version)}</b>. ${L('Se actualiza sola.', 'It updates by itself.')}`; } }).catch(() => {});
  $('#updBtn').onclick = async () => {
    const b = $('#updBtn'); b.disabled = true; b.textContent = '↻ ' + L('Buscando…', 'Checking…');
    try {
      const r = await api('/api/update/check', {});
      toast(r.newVersion ? L(`Versión ${r.newVersion} descargada. Sigue las instrucciones de la ventana.`, `Version ${r.newVersion} downloaded. Follow the window’s instructions.`) : L('Ya tienes la versión más nueva ✔', 'You already have the latest version ✔'), 'ok');
    } catch (e) { toast(e.message, 'err'); }
    b.disabled = false; b.textContent = '↻ ' + L('Buscar actualizaciones ahora', 'Check for updates now');
  };
  $$('[data-lang]').forEach((b) => b.onclick = () => { if (b.dataset.lang !== LANG) setLang(b.dataset.lang); });
  $('#sSave').onclick = async () => {
    $('#sErr').textContent = ''; $('#sChk').innerHTML = '';
    try {
      const r = await api('/api/settings', { twilio_sid: $('#sSid').value, twilio_token: $('#sTok').value, twilio_from: $('#sFrom').value, twilio_service_sid: $('#sSvc').value, price_per_segment: $('#sRate').value, carrier_fee: $('#sFee').value });
      STATUS = await api('/api/status'); paintStatus();
      const nums = (r.check && r.check.numbers) || [];
      $('#sChk').innerHTML = r.check ? (r.check.ok ? (STATUS.live ? `<div class="notice ok">✅ ${L('Conectado a Twilio', 'Connected to Twilio')}: <b>${esc(r.check.name)}</b>. ${L('Ya puedes enviar de verdad.', 'You can now really send.')}</div>`
          : `<div class="notice">✅ ${L('La llave es correcta', 'The key is correct')} (<b>${esc(r.check.name)}</b>). ${L('Falta escoger tu número de Twilio:', 'Now choose your Twilio number:')}</div>`)
        : `<div class="notice err">❌ ${L('Twilio rechazó los datos', 'Twilio rejected the details')}: ${esc(r.check.error)}</div>`)
        : `<div class="notice">${L('Guardado. Faltan datos para conectar (Account SID y Auth Token).', 'Saved. Details are missing to connect (Account SID and Auth Token).')}</div>`;
      if (r.check && r.check.ok && nums.length) {
        $('#sChk').innerHTML += `<label class="f">${L('Números de tu cuenta de Twilio', 'Numbers in your Twilio account')}</label><div style="display:flex;gap:8px;margin-bottom:14px">
          <select id="numPick">${nums.map((n) => `<option value="${esc(n.phone)}" ${n.phone === $('#sFrom').value || n.phone === normPhone($('#sFrom').value) ? 'selected' : ''}>${esc(fmtPhone(n.phone))}${n.name && n.name !== n.phone ? ' — ' + esc(n.name) : ''}</option>`).join('')}</select>
          <button class="btn primary" id="numUse">${L('Usar este número', 'Use this number')}</button></div>`;
        $('#numUse').onclick = () => { $('#sFrom').value = $('#numPick').value; $('#sSave').click(); };
      } else if (r.check && r.check.ok && !nums.length && !STATUS.live) {
        $('#sChk').innerHTML += `<div class="notice err">${L('Tu cuenta de Twilio todavía no tiene números. Compra uno en Twilio (Phone Numbers → Buy a number) y vuelve a "Guardar".', 'Your Twilio account has no numbers yet. Buy one in Twilio (Phone Numbers → Buy a number) and click "Save" again.')}</div>`;
      }
      if ($('#sTok').value) { $('#sTok').value = ''; $('#sTok').placeholder = L('Guardado ✔ (déjalo vacío para no cambiarlo)', 'Saved ✔ (leave empty to keep it)'); }
      $('#sTokOk').classList.remove('hidden');
    } catch (e) { $('#sErr').textContent = e.message; }
  };
  $('#pSave').onclick = async () => {
    if ($('#np').value !== $('#np2').value) { $('#pErr').textContent = L('No son iguales', 'They don’t match'); return; }
    try { const r = await api('/api/settings', { new_password: $('#np').value }); TOKEN = r.token; localStorage.setItem('slc_token', TOKEN); toast(L('Contraseña cambiada', 'Password changed'), 'ok'); $('#np').value = $('#np2').value = ''; $('#pErr').textContent = ''; }
    catch (e) { $('#pErr').textContent = e.message; }
  };
}

boot();
