// Lee archivos Excel (.xlsx) y CSV y adivina qué columna es cada cosa.
const ExcelJS = require('exceljs');

function parseCSV(text) {
  text = text.replace(/^﻿/, '');
  const first = text.split(/\r?\n/)[0] || '';
  const count = (ch) => first.split(ch).length - 1;
  const d = [',', ';', '\t'].sort((a, b) => count(b) - count(a))[0];
  const out = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { f += '"'; i++; } else if (c === '"') q = false; else f += c; }
    else if (c === '"') q = true;
    else if (c === d) { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); out.push(row); row = []; f = ''; }
    else f += c;
  }
  if (f || row.length) { row.push(f); out.push(row); }
  return out.filter((r) => r.some((x) => String(x).trim()));
}

function cellText(v) {
  if (v == null) return '';
  if (typeof v === 'object') {
    if (v.text) return String(v.text);
    if (v.richText) return v.richText.map((t) => t.text).join('');
    if (v.result != null) return String(v.result);
    if (v instanceof Date) return v.toISOString().slice(0, 10);
    if (v.hyperlink) return String(v.text || v.hyperlink);
    return '';
  }
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(v);
  return String(v);
}

async function parseFile(buffer, filename) {
  const name = String(filename || '').toLowerCase();
  let rows;
  if (name.endsWith('.xlsx') || name.endsWith('.xlsm') || (buffer[0] === 0x50 && buffer[1] === 0x4b)) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);
    const ws = wb.worksheets.find((w) => w.actualRowCount > 0) || wb.worksheets[0];
    rows = [];
    ws.eachRow({ includeEmpty: false }, (r) => {
      const vals = [];
      for (let i = 1; i <= ws.columnCount; i++) vals.push(cellText(r.getCell(i).value).trim());
      if (vals.some(Boolean)) rows.push(vals);
    });
  } else if (name.endsWith('.xls')) {
    throw Object.assign(new Error('Ese archivo es de Excel viejo (.xls). En Excel: Archivo → Guardar como → "Libro de Excel (.xlsx)" o CSV.'), { status: 400, en: 'That is an old Excel file (.xls). In Excel: File → Save As → "Excel Workbook (.xlsx)" or CSV.' });
  } else {
    let text = buffer.toString('utf8');
    if (text.includes('�')) text = buffer.toString('latin1');
    rows = parseCSV(text);
  }
  if (!rows.length) throw Object.assign(new Error('El archivo está vacío.'), { status: 400, en: 'The file is empty.' });
  return rows;
}

// Campos del programa y palabras que los identifican en los encabezados.
const FIELDS = [
  ['mobile', /^(mobile|movil|móvil|cel|celular|cell|phone|telefono|teléfono|tel|numero|número|phone ?number|mobile ?number|whatsapp)/i],
  ['first_name', /^(first ?name|nombre|name|firstname|primer nombre|cliente|contact)/i],
  ['last_name', /^(last ?name|apellido|apellidos|lastname|surname)/i],
  ['organization', /^(organi[sz]ation|organizacion|organización|empresa|company|negocio)/i],
  ['email', /^(e-?mail|correo)/i],
  ['fax', /^fax/i],
  ['cf1', /^(cf1|custom ?1|campo ?1|\(cf1\))/i], ['cf2', /^(cf2|custom ?2|campo ?2|\(cf2\))/i],
  ['cf3', /^(cf3|custom ?3|campo ?3|\(cf3\))/i], ['cf4', /^(cf4|custom ?4|campo ?4|\(cf4\))/i],
  ['address', /^(address|direccion|dirección|address ?line ?1|street)/i],
  ['city', /^(city|ciudad)/i], ['state', /^(state|estado)/i], ['zip', /^(zip|postal|codigo postal|código postal|postcode)/i],
];

function guessMapping(headerRow, sampleRows) {
  const map = {};
  const used = new Set();
  for (const [field, re] of FIELDS) {
    const i = headerRow.findIndex((h, idx) => !used.has(idx) && re.test(String(h).trim()));
    if (i >= 0) { map[field] = i; used.add(i); }
  }
  // Sin encabezado de teléfono: buscar la columna que más parezca teléfono.
  const { normPhone } = require('./public/shared');
  let hasHeader = true;
  if (map.mobile == null) {
    let best = -1, bestScore = 0;
    for (let i = 0; i < headerRow.length; i++) {
      const score = sampleRows.filter((r) => normPhone(r[i])).length;
      if (score > bestScore) { best = i; bestScore = score; }
    }
    if (best >= 0) { map.mobile = best; if (normPhone(headerRow[best])) hasHeader = false; }
  }
  return { map, hasHeader };
}

module.exports = { parseFile, guessMapping, FIELDS };
