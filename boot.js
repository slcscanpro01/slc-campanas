// Arranque: usa la versión más nueva del programa.
// Las actualizaciones automáticas se guardan en  %APPDATA%\SLC Campanas SMS\app
// Si esa carpeta tiene una versión más nueva que la que vino con el instalador, se usa esa.
const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const Module = require('module');

const userData = path.join(app.getPath('appData'), 'SLC Campanas SMS');
const updDir = path.join(userData, 'app');

const verOf = (dir) => { try { return JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).version || '0'; } catch { return '0'; } };
const newer = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };

// Si ya se descargó una actualización completa (app-new), ponerla en uso ahora, antes de cargar nada.
const pending = path.join(userData, 'app-new');
if (fs.existsSync(path.join(pending, '.ok'))) {
  try {
    fs.rmSync(path.join(userData, 'app-old'), { recursive: true, force: true });
    if (fs.existsSync(updDir)) fs.renameSync(updDir, path.join(userData, 'app-old'));
    fs.renameSync(pending, updDir);
  } catch (e) { console.error('No se pudo aplicar la actualización:', e); }
}

let dir = __dirname;
if (fs.existsSync(path.join(updDir, 'desktop.js')) && newer(verOf(updDir), verOf(__dirname))) dir = updDir;

// Las librerías (express, twilio…) vienen con el instalador; la versión actualizada las usa de ahí.
process.env.NODE_PATH = path.join(__dirname, 'node_modules');
Module._initPaths();
process.env.SLC_BUNDLED_DIR = __dirname;
process.env.SLC_APP_DIR = dir;

try {
  require(path.join(dir, 'desktop.js'));
} catch (e) {
  if (dir === __dirname) throw e;
  // Si la actualización viene mala, se usa la versión original para no quedarse sin programa.
  console.error('Actualización con error, usando la versión original:', e);
  process.env.SLC_APP_DIR = __dirname;
  try { fs.renameSync(updDir, updDir + '-bad-' + Date.now()); } catch { /* nada */ }
  require(path.join(__dirname, 'desktop.js'));
}
