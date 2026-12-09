// Código compartido entre el navegador y el servidor.
(function (root) {
  const STOP_WORDS = ['STOP', 'STOPALL', 'STOP ALL', 'UNSUBSCRIBE', 'CANCEL', 'END', 'QUIT', 'OPTOUT', 'OPT OUT', 'REVOKE',
    'ALTO', 'BAJA', 'PARAR', 'PARA', 'DETENER', 'CANCELAR', 'NO MAS', 'NO MÁS'];
  const START_WORDS = ['START', 'UNSTOP'];
  const STOP_TEXT = 'Reply STOP to opt out.';

  // Convierte cualquier formato de teléfono de EE.UU. a +1XXXXXXXXXX. Devuelve null si no es válido.
  function normPhone(v) {
    let d = String(v ?? '').replace(/\.0+$/, '').replace(/\D/g, '');
    if (d.length === 11 && d[0] === '1') d = d.slice(1);
    if (d.length !== 10 || d[0] === '0' || d[0] === '1') return null;
    return '+1' + d;
  }
  function fmtPhone(p) {
    const m = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(p || '');
    return m ? `(${m[1]}) ${m[2]}-${m[3]}` : (p || '');
  }

  // ¿La respuesta del cliente es una palabra de baja / alta?
  function keywordOf(body) {
    const t = String(body || '').trim().toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[.!¡?¿,"']/g, '').replace(/\s+/g, ' ');
    const norm = (w) => w.normalize('NFD').replace(/[̀-ͯ]/g, '');
    if (STOP_WORDS.some((w) => norm(w) === t)) return 'stop';
    if (START_WORDS.includes(t)) return 'start';
    return null;
  }

  // [código en español, etiqueta, campo, etiqueta en inglés, código en inglés] — los dos códigos funcionan.
  const PLACEHOLDERS = [
    ['{nombre}', 'Nombre', 'first_name', 'First name', '{first_name}'], ['{apellido}', 'Apellido', 'last_name', 'Last name', '{last_name}'],
    ['{organizacion}', 'Organización', 'organization', 'Organization', '{organization}'], ['{email}', 'Email', 'email', 'Email', '{email}'],
    ['{cf1}', 'Campo 1', 'cf1', 'Field 1', '{cf1}'], ['{cf2}', 'Campo 2', 'cf2', 'Field 2', '{cf2}'], ['{cf3}', 'Campo 3', 'cf3', 'Field 3', '{cf3}'], ['{cf4}', 'Campo 4', 'cf4', 'Field 4', '{cf4}'],
  ];

  function stripAccents(s) {
    return s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[¿¡]/g, '')
      .replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/[–—]/g, '-').replace(/…/g, '...');
  }

  // Arma el mensaje final para un contacto.
  function renderMessage(body, contact, opts) {
    let t = String(body || '');
    for (const [ph, , field, , phEn] of PLACEHOLDERS) { const v = ((contact && contact[field]) || '').trim(); t = t.split(ph).join(v).split(phEn).join(v); }
    t = t.replace(/[ \t]+([!,.:?])/g, '$1').replace(/[ \t]{2,}/g, ' ').trim();
    if (opts && opts.addStop && !/\bSTOP\b/i.test(t)) t += '\n' + STOP_TEXT;
    if (opts && opts.stripAccents) t = stripAccents(t);
    return t;
  }

  // Cuántos SMS (segmentos) ocupa un texto.
  const GSM_BASIC = '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà';
  const GSM_EXT = '^{}\\[~]|€\f';
  function segmentInfo(text) {
    const chars = [...String(text || '')];
    let gsm = true, len = 0;
    for (const c of chars) {
      if (GSM_BASIC.includes(c)) len += 1; else if (GSM_EXT.includes(c)) len += 2; else { gsm = false; break; }
    }
    if (gsm) return { chars: len, segments: len <= 160 ? 1 : Math.ceil(len / 153), unicode: false };
    const n = chars.reduce((a, c) => a + (c.codePointAt(0) > 0xffff ? 2 : 1), 0);
    return { chars: n, segments: n <= 70 ? 1 : Math.ceil(n / 67), unicode: true };
  }

  const api = { STOP_WORDS, START_WORDS, STOP_TEXT, PLACEHOLDERS, normPhone, fmtPhone, keywordOf, renderMessage, segmentInfo, stripAccents };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.SLC = api;
})(typeof window !== 'undefined' ? window : globalThis);
