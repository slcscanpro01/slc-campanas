// Actualizaciones automáticas.
// Revisa en GitHub si hay una versión nueva; si hay, la descarga a  %APPDATA%\SLC Campanas SMS\app-new
// y al reiniciar el programa (boot.js) la pone en uso. Tus datos (data\slc.db) nunca se tocan.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');

const BASE = process.env.SLC_UPDATE_URL || 'https://raw.githubusercontent.com/slcscanpro01/slc-campanas/main/update/';

const newer = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };

let busy = false, ready = null;

async function check({ currentVersion, userData }) {
  if (busy || ready) return ready;
  busy = true;
  try {
    const r = await fetch(BASE + 'latest.json?t=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) return null;
    const info = await r.json();
    if (!info.version || !newer(info.version, currentVersion)) return null;
    const b = await fetch(new URL(info.file, BASE).href + '?t=' + Date.now(), { cache: 'no-store' });
    if (!b.ok) return null;
    const buf = Buffer.from(await b.arrayBuffer());
    if (crypto.createHash('sha256').update(buf).digest('hex') !== info.sha256) throw new Error('update checksum mismatch');
    const pack = JSON.parse(zlib.gunzipSync(buf).toString('utf8'));
    if (pack.version !== info.version || !pack.files || !pack.files['desktop.js'] || !pack.files['package.json']) throw new Error('bad update package');
    const dest = path.join(userData, 'app-new');
    fs.rmSync(dest, { recursive: true, force: true });
    for (const [rel, b64] of Object.entries(pack.files)) {
      const out = path.join(dest, rel);
      if (!out.startsWith(dest + path.sep)) throw new Error('bad path in update');
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, Buffer.from(b64, 'base64'));
    }
    fs.writeFileSync(path.join(dest, '.ok'), info.version);
    ready = info;
    return info;
  } catch (e) {
    console.error('update check failed:', e.message);
    return null;
  } finally { busy = false; }
}

// Revisa al abrir (después de 15 s) y luego cada 3 horas.
function start(opts, onReady) {
  const run = async () => { const info = await check(opts); if (info) onReady(info); };
  setTimeout(run, 15000);
  setInterval(run, 3 * 3600e3);
}

module.exports = { start, check, newer };
