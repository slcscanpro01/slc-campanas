// Aplicación de escritorio: abre el programa en su propia ventana (sin navegador ni ventana negra).
const { app, BrowserWindow, Tray, Menu, nativeImage, shell, Notification } = require('electron');
const path = require('path');

const PORT = 37650; // fijo, para que la sesión (contraseña) se recuerde
const START_HIDDEN = process.argv.includes('--hidden');

if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }
app.setAppUserModelId('com.slcuniversal.campanas');

// Los datos se guardan en  C:\Users\<tú>\AppData\Roaming\SLC Campanas SMS\data
app.setName('SLC Campanas SMS');
app.setPath('userData', path.join(app.getPath('appData'), 'SLC Campanas SMS'));
process.env.SLC_DATA_DIR = path.join(app.getPath('userData'), 'data');

let win = null, tray = null, quitting = false, url = '';
// Idioma: el que escogiste en el programa (inglés por defecto)
const T = (es, en) => { try { return require('./db').getSetting('lang', 'en') === 'es' ? es : en; } catch { return en; } };
const icon = nativeImage.createFromPath(path.join(__dirname, 'build', 'icon.png'));

function createWindow() {
  if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); return; }
  win = new BrowserWindow({
    width: 1360, height: 880, minWidth: 900, minHeight: 600,
    title: T('SLC Universal Auctions | Campañas SMS', 'SLC Universal Auctions | SMS Campaigns'), icon, show: false, backgroundColor: '#eef1f7',
    autoHideMenuBar: true, webPreferences: { contextIsolation: true, sandbox: true },
  });
  win.removeMenu();
  win.loadURL(url);
  win.once('ready-to-show', () => { win.maximize(); win.show(); });
  // Clic derecho: Cortar / Copiar / Pegar
  win.webContents.on('context-menu', (e, p) => {
    const items = [];
    if (p.isEditable) items.push({ role: 'cut', label: T('Cortar', 'Cut') }, { role: 'copy', label: T('Copiar', 'Copy') }, { role: 'paste', label: T('Pegar', 'Paste') }, { type: 'separator' }, { role: 'selectAll', label: T('Seleccionar todo', 'Select all') });
    else if (p.selectionText) items.push({ role: 'copy', label: T('Copiar', 'Copy') });
    if (items.length) Menu.buildFromTemplate(items).popup({ window: win });
  });
  win.webContents.setWindowOpenHandler(({ url: u }) => { shell.openExternal(u); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, u) => { if (!u.startsWith(url)) { e.preventDefault(); shell.openExternal(u); } });
  // Al cerrar la ventana el programa sigue trabajando escondido (campañas programadas y STOP).
  win.on('close', (e) => {
    if (quitting) return;
    e.preventDefault(); win.hide();
    if (!app.__avisado && Notification.isSupported()) {
      app.__avisado = true;
      new Notification({ title: T('SLC Campañas sigue funcionando', 'SLC SMS is still running'), body: T('Está junto al reloj (abajo a la derecha). Ahí manda tus campañas programadas y revisa los STOP.', 'It is next to the clock (bottom right). From there it sends your scheduled campaigns and checks STOP replies.'), icon }).show();
    }
  });
  win.on('closed', () => { win = null; });
}

function buildTray() {
  tray = new Tray(icon.resize({ width: 16, height: 16 }));
  tray.setToolTip(T('SLC Campañas SMS', 'SLC SMS Campaigns'));
  const menu = () => Menu.buildFromTemplate([
    { label: T('Abrir SLC Campañas', 'Open SLC SMS'), click: createWindow },
    { type: 'separator' },
    { label: T('Abrir al prender la computadora', 'Open when the computer starts'), type: 'checkbox', checked: app.getLoginItemSettings().openAtLogin,
      click: (it) => app.setLoginItemSettings({ openAtLogin: it.checked, args: ['--hidden'] }) },
    { type: 'separator' },
    { label: T('Salir (ya no manda campañas programadas)', 'Quit (scheduled campaigns will not be sent)'), click: () => { quitting = true; app.quit(); } },
  ]);
  tray.setContextMenu(menu());
  tray.on('right-click', () => tray.setContextMenu(menu()));
  tray.on('click', createWindow);
  tray.on('double-click', createWindow);
}

app.on('second-instance', createWindow);
app.on('before-quit', () => { quitting = true; });
app.on('window-all-closed', (e) => e.preventDefault());

app.whenReady().then(async () => {
  try {
    const { start } = require('./server');
    const port = await start(PORT, '127.0.0.1');
    url = `http://127.0.0.1:${port}/`;
  } catch (e) {
    const { dialog } = require('electron');
    dialog.showErrorBox('SLC SMS', 'Could not start the program / No se pudo iniciar el programa:\n' + e.message);
    app.exit(1); return;
  }
  // La primera vez: que arranque solo al prender la computadora (se puede quitar en el ícono junto al reloj).
  const { getSetting, setSetting } = require('./db');
  if (!getSetting('autostart_set')) { app.setLoginItemSettings({ openAtLogin: true, args: ['--hidden'] }); setSetting('autostart_set', '1'); }
  // La primera vez: crear ícono en el Escritorio y en el menú Inicio.
  if (process.platform === 'win32' && getSetting('shortcut_exe') !== process.execPath) {
    const opts = { target: process.execPath, description: 'SLC Campañas SMS', icon: process.execPath, iconIndex: 0, appUserModelId: 'com.slcuniversal.campanas' };
    try { shell.writeShortcutLink(path.join(app.getPath('desktop'), 'SLC Campañas SMS.lnk'), 'create', opts); } catch { /* ignore */ }
    try { shell.writeShortcutLink(path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'SLC Campañas SMS.lnk'), 'create', opts); } catch { /* ignore */ }
    app.setLoginItemSettings({ openAtLogin: app.getLoginItemSettings().openAtLogin, path: process.execPath, args: ['--hidden'] });
    setSetting('shortcut_exe', process.execPath);
  }
  buildTray();
  if (!START_HIDDEN) createWindow();
  startUpdates(getSetting);
});

// ---------------- Actualizaciones automáticas ----------------
function startUpdates(getSetting) {
  const U = require('./updater');
  const { dialog } = require('electron');
  const { db } = require('./db');
  const version = require('./package.json').version;
  const opts = { currentVersion: version, userData: app.getPath('userData') };
  let asked = false;
  const sending = () => db.prepare("SELECT COUNT(*) n FROM campaigns WHERE status = 'enviando'").get().n > 0;
  const restart = () => { app.relaunch({ args: process.argv.slice(1).filter((a) => a !== '--hidden').concat(win && win.isVisible() ? [] : ['--hidden']) }); quitting = true; app.exit(0); };
  const onReady = async (info) => {
    if (asked) return;
    // No reiniciar a la mitad de un envío: espera a que termine.
    if (sending()) { setTimeout(() => onReady(info), 60000); return; }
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
