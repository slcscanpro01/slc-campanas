// Aplicación de escritorio: abre el programa (que vive en internet) en su propia ventana.
const { app, BrowserWindow, Menu, nativeImage, shell } = require('electron');
const path = require('path');

// Ahora el programa vive en internet (Railway): esta ventana solo abre esa página.
// Así la computadora del trabajo, la de la casa y el celular ven exactamente lo mismo.
const REMOTE = process.env.SLC_REMOTE_URL || 'https://slc-campanas-production.up.railway.app/';
const START_HIDDEN = process.argv.includes('--hidden');

if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }
app.setAppUserModelId('com.slcuniversal.campanas');

// Datos locales viejos (ya no se usan para enviar):  C:\Users\<tú>\AppData\Roaming\SLC Campanas SMS\data
app.setName('SLC Campanas SMS');
app.setPath('userData', path.join(app.getPath('appData'), 'SLC Campanas SMS'));
process.env.SLC_DATA_DIR = path.join(app.getPath('userData'), 'data');

let win = null, quitting = false;
const url = REMOTE;
const T = (es, en) => { try { return require('./db').getSetting('lang', 'en') === 'es' ? es : en; } catch { return en; } };
const icon = nativeImage.createFromPath(path.join(__dirname, 'build', 'icon.png'));

const offlinePage = () => 'data:text/html;charset=utf-8,' + encodeURIComponent(`<!doctype html><html><body style="font-family:Segoe UI,sans-serif;background:#eef1f7;display:flex;align-items:center;justify-content:center;height:100vh;margin:0">
  <div style="background:#fff;padding:32px 40px;border-radius:12px;max-width:460px;text-align:center;box-shadow:0 2px 8px #0001">
  <h2 style="margin-top:0">${T('Sin conexión a internet', 'No internet connection')}</h2>
  <p style="color:#555">${T('El programa está en internet. Revisa tu conexión y vuelve a intentar.', 'The program lives on the internet. Check your connection and try again.')}</p>
  <button onclick="location.href='${REMOTE}'" style="background:#1d6fe0;color:#fff;border:0;padding:10px 22px;border-radius:8px;font-size:15px;cursor:pointer">${T('Reintentar', 'Try again')}</button></div></body></html>`);

function createWindow() {
  if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); return; }
  win = new BrowserWindow({
    width: 1360, height: 880, minWidth: 900, minHeight: 600,
    title: 'SLC Universal Auctions | SMS', icon, show: false, backgroundColor: '#eef1f7',
    autoHideMenuBar: true, webPreferences: { contextIsolation: true, sandbox: true },
  });
  win.removeMenu();
  win.loadURL(url);
  win.once('ready-to-show', () => { win.maximize(); win.show(); });
  win.webContents.on('did-fail-load', (e, code, desc, failedUrl, isMain) => { if (isMain && failedUrl.startsWith(REMOTE)) win.loadURL(offlinePage()); });
  // Clic derecho: Cortar / Copiar / Pegar
  win.webContents.on('context-menu', (e, p) => {
    const items = [];
    if (p.isEditable) items.push({ role: 'cut', label: T('Cortar', 'Cut') }, { role: 'copy', label: T('Copiar', 'Copy') }, { role: 'paste', label: T('Pegar', 'Paste') }, { type: 'separator' }, { role: 'selectAll', label: T('Seleccionar todo', 'Select all') });
    else if (p.selectionText) items.push({ role: 'copy', label: T('Copiar', 'Copy') });
    if (items.length) Menu.buildFromTemplate(items).popup({ window: win });
  });
  win.webContents.setWindowOpenHandler(({ url: u }) => { shell.openExternal(u); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, u) => { if (!u.startsWith(REMOTE) && !u.startsWith('data:')) { e.preventDefault(); shell.openExternal(u); } });
  // Las descargas (Excel, respaldo) se guardan en la carpeta Descargas.
  win.webContents.session.on('will-download', (e, item) => item.setSavePath(path.join(app.getPath('downloads'), item.getFilename())));
  win.on('closed', () => { win = null; if (!quitting) app.quit(); });
}

app.on('second-instance', createWindow);
app.on('before-quit', () => { quitting = true; });

app.whenReady().then(async () => {
  // Ya no hace falta que arranque escondido al prender la computadora: las campañas salen desde internet.
  try { if (app.getLoginItemSettings().openAtLogin) app.setLoginItemSettings({ openAtLogin: false }); } catch { /* nada */ }
  const { getSetting, setSetting } = require('./db');
  // Crear (o arreglar) el ícono del Escritorio y del menú Inicio.
  if (process.platform === 'win32' && getSetting('shortcut_exe') !== process.execPath) {
    const opts = { target: process.execPath, description: 'SLC SMS', icon: process.execPath, iconIndex: 0, appUserModelId: 'com.slcuniversal.campanas' };
    try { shell.writeShortcutLink(path.join(app.getPath('desktop'), 'SLC Campañas SMS.lnk'), 'create', opts); } catch { /* ignore */ }
    try { shell.writeShortcutLink(path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'SLC Campañas SMS.lnk'), 'create', opts); } catch { /* ignore */ }
    setSetting('shortcut_exe', process.execPath);
  }
  if (START_HIDDEN) {
    // Quedó de antes el arranque automático: revisar actualización y salir.
    try { await require('./updater').check({ currentVersion: require('./package.json').version, userData: app.getPath('userData') }); } catch { /* nada */ }
    app.quit(); return;
  }
  createWindow();
  startUpdates(getSetting);
});

// ---------------- Actualizaciones automáticas ----------------
function startUpdates(getSetting) {
  const U = require('./updater');
  const { dialog } = require('electron');
  const version = require('./package.json').version;
  const opts = { currentVersion: version, userData: app.getPath('userData') };
  let asked = false;
  const restart = () => { app.relaunch({ args: process.argv.slice(1).filter((a) => a !== '--hidden') }); quitting = true; app.exit(0); };
  const onReady = async (info) => {
    if (asked) return;
    if (!win || !win.isVisible()) return restart(); // nadie está usando la ventana: se actualiza solo
    asked = true;
    const es = getSetting('lang', 'en') === 'es';
    const notes = (es ? info.notes_es : info.notes_en) || '';
    const r = await dialog.showMessageBox(win, {
      type: 'info', title: 'SLC SMS',
      message: es ? `Hay una versión nueva (${info.version}) lista.` : `A new version (${info.version}) is ready.`,
      detail: (notes ? notes + '\n\n' : '') + (es ? 'El programa se cierra y se vuelve a abrir solo en unos segundos. Tus datos no se tocan.' : 'The program will close and reopen by itself in a few seconds. Your data is not touched.'),
      buttons: es ? ['Actualizar ahora', 'Más tarde'] : ['Update now', 'Later'], defaultId: 0, cancelId: 1,
    });
    if (r.response === 0) restart();
    // "Más tarde": se aplica sola la próxima vez que se abra el programa.
  };
  U.start(opts, onReady);
  // Para el botón "Buscar actualizaciones" en Ajustes.
  global.SLC_UPDATE = {
    version,
    check: async () => { const info = await U.check(opts); if (info) { asked = false; setTimeout(() => onReady(info), 300); } return info ? info.version : null; },
  };
}
