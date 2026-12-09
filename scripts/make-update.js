// Crea el paquete de actualización automática:  node scripts/make-update.js "notas en español" "notes in English"
// Sube después la carpeta update/ a GitHub (git push). Los programas instalados la descargan solos.
// OJO: solo lleva el código del programa. Si cambian las librerías (dependencies) o Electron, hay que hacer un instalador nuevo.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');

const root = path.join(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const FILES = ['desktop.js', 'server.js', 'db.js', 'messaging.js', 'files.js', 'updater.js', 'package.json', 'build/icon.png'];
const walk = (d) => fs.readdirSync(path.join(root, d), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const all = [...FILES, ...walk('public')];
const files = {};
for (const f of all) files[f.split(path.sep).join('/')] = fs.readFileSync(path.join(root, f)).toString('base64');
const buf = zlib.gzipSync(Buffer.from(JSON.stringify({ version: pkg.version, files })), { level: 9 });
const out = path.join(root, 'update');
fs.mkdirSync(out, { recursive: true });
for (const f of fs.readdirSync(out)) if (f.startsWith('slc-update-')) fs.unlinkSync(path.join(out, f));
const file = `slc-update-${pkg.version}.json.gz`;
fs.writeFileSync(path.join(out, file), buf);
const info = { version: pkg.version, file, sha256: crypto.createHash('sha256').update(buf).digest('hex'), notes_es: process.argv[2] || '', notes_en: process.argv[3] || '', date: new Date().toISOString() };
fs.writeFileSync(path.join(out, 'latest.json'), JSON.stringify(info, null, 2) + '\n');
console.log('update', info.version, Object.keys(files).length, 'files', buf.length, 'bytes');
