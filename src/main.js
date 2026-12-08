const {
  app, BrowserWindow, ipcMain, dialog, shell, screen, session,
  desktopCapturer, globalShortcut,
} = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const { checkForUpdates, reinstallAndRelaunch } = require('./updater');

// Modalità di prova automatica (usata solo in sviluppo): registra pochi secondi ed esce.
const SELFTEST = process.env.REC_SELFTEST === '1';

const WIDGET_W = 312;
const WIDGET_H = 60;
const ICON = path.join(__dirname, 'icon.png');

let settings;
let firstRun = false;
let widget = null;
let settingsWin = null;
let busy = false;          // registrazione o salvataggio in corso
let current = null;        // { tmpFile, stream }

// ---------------------------------------------------------------- impostazioni

function settingsFile() {
  return path.join(app.getPath('userData'), 'settings.json');
}

function loadSettings() {
  const defaults = {
    outputDir: path.join(app.getPath('videos'), 'Rec'),
    mic: true,
    systemAudio: true,
    maxHeight: 1080,       // 0 = risoluzione originale
    countdown: true,
    openFolder: true,
    displayId: null,       // null = schermo principale
    widgetPos: null,
  };
  let saved = {};
  try {
    saved = JSON.parse(fs.readFileSync(settingsFile(), 'utf8'));
  } catch {
    firstRun = true;
  }
  settings = { ...defaults, ...saved };
  if (SELFTEST) {
    settings.outputDir = process.env.REC_SELFTEST_OUT || settings.outputDir;
    settings.openFolder = false;
    settings.countdown = false;
  }
}

function saveSettings() {
  if (SELFTEST) return;
  try {
    fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
    fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2));
  } catch (e) {
    console.error('Impossibile salvare le impostazioni:', e);
  }
}

function displayList() {
  const primary = screen.getPrimaryDisplay().id;
  return screen.getAllDisplays().map((d, i) => ({
    id: d.id,
    label: `Schermo ${i + 1} (${Math.round(d.size.width * d.scaleFactor)}×${Math.round(d.size.height * d.scaleFactor)})` +
      (d.id === primary ? ' — principale' : ''),
  }));
}

function publicSettings() {
  return { ...settings, displays: displayList(), firstRun, selftest: SELFTEST, version: app.getVersion() };
}

// --------------------------------------------------------------------- finestre

function positionIsVisible(pos) {
  if (!pos || typeof pos.x !== 'number' || typeof pos.y !== 'number') return false;
  return screen.getAllDisplays().some((d) => {
    const a = d.workArea;
    return pos.x >= a.x - 20 && pos.y >= a.y - 20 &&
      pos.x + WIDGET_W <= a.x + a.width + 20 && pos.y + WIDGET_H <= a.y + a.height + 20;
  });
}

// Esclude una finestra da qualsiasi cattura dello schermo: si vede a monitor, non nel video.
// Va riapplicato dopo show(): su Windows l'impostazione può andare persa quando la finestra compare.
function protect(win) {
  if (win && !win.isDestroyed()) win.setContentProtection(true);
}

function createWidget() {
  let pos = settings.widgetPos;
  if (!positionIsVisible(pos)) {
    const a = screen.getPrimaryDisplay().workArea;
    pos = { x: Math.round(a.x + (a.width - WIDGET_W) / 2), y: a.y + a.height - WIDGET_H - 24 };
  }

  widget = new BrowserWindow({
    width: WIDGET_W,
    height: WIDGET_H,
    x: pos.x,
    y: pos.y,
    title: 'Rec',
    icon: ICON,
    frame: false,
    backgroundColor: "#16181d",
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    hasShadow: false,
    alwaysOnTop: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      backgroundThrottling: false,
    },
  });

  widget.setAlwaysOnTop(true, 'screen-saver');
  // Rende la finestra invisibile a qualsiasi cattura dello schermo: si vede a monitor, non nel video.
  widget.setContentProtection(true);
  widget.loadFile(path.join(__dirname, 'widget.html'));

  widget.once('ready-to-show', () => {
    widget.show();
    protect(widget);
  });
  widget.on('show', () => protect(widget));
  widget.on('moved', () => {
    const [x, y] = widget.getPosition();
    settings.widgetPos = { x, y };
    saveSettings();
  });
  widget.on('close', (e) => {
    if (busy) e.preventDefault();
  });
  widget.on('closed', () => {
    widget = null;
    app.quit();
  });

  if (SELFTEST) {
    widget.webContents.once('did-finish-load', () => {
      console.log('SELFTEST_BOUNDS ' + JSON.stringify({
        bounds: widget.getBounds(),
        scale: screen.getDisplayMatching(widget.getBounds()).scaleFactor,
      }));
      widget.webContents.executeJavaScript('window.__selftest()', true);
    });
  }
}

function openSettings() {
  if (settingsWin) {
    settingsWin.show();
    settingsWin.focus();
    return;
  }
  settingsWin = new BrowserWindow({
    width: 500,
    height: 690,
    title: 'Rec — Impostazioni',
    icon: ICON,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    autoHideMenuBar: true,
    backgroundColor: '#16181d',
    show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js') },
  });
  settingsWin.setMenu(null);
  settingsWin.setContentProtection(true);
  settingsWin.loadFile(path.join(__dirname, 'settings.html'));
  settingsWin.once('ready-to-show', () => {
    settingsWin.show();
    protect(settingsWin);
  });
  settingsWin.on('closed', () => {
    settingsWin = null;
    if (firstRun) {
      firstRun = false;
      saveSettings();
    }
  });
}

// -------------------------------------------------------------- cattura schermo

function setupCapture() {
  session.defaultSession.setDisplayMediaRequestHandler(async (request, callback) => {
    try {
      const sources = await desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: { width: 0, height: 0 },
      });
      const wanted = String(settings.displayId ?? screen.getPrimaryDisplay().id);
      const source =
        sources.find((s) => s.display_id === wanted) ||
        sources.find((s) => s.display_id === String(screen.getPrimaryDisplay().id)) ||
        sources[0];
      const streams = { video: source };
      if (request.audioRequested && settings.systemAudio) streams.audio = 'loopback';
      callback(streams);
    } catch (e) {
      console.error('Cattura schermo non riuscita:', e);
      callback({});
    }
  });
}

// ------------------------------------------------------------------ conversione

function ffmpegPath() {
  return require('ffmpeg-static').replace('app.asar', 'app.asar.unpacked');
}

function timestampName() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `Rec_${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
}

function freePath(dir, base, ext) {
  let file = path.join(dir, base + ext);
  for (let i = 2; fs.existsSync(file); i++) file = path.join(dir, `${base}_${i}${ext}`);
  return file;
}

// Converte la registrazione grezza in MP4 H.264 + AAC, il formato che WhatsApp e Telegram
// riproducono direttamente in chat.
function convertToMp4(input, output, durationMs, onProgress) {
  return new Promise((resolve, reject) => {
    const h = settings.maxHeight > 0 ? settings.maxHeight : 100000;
    const scale =
      `scale=w='trunc(iw*min(1,${h}/ih)/2)*2':h='trunc(ih*min(1,${h}/ih)/2)*2':flags=lanczos`;
    const args = [
      '-y', '-hide_banner', '-nostats', '-progress', 'pipe:1',
      '-i', input,
      '-vf', `${scale},fps=30,format=yuv420p`,
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-profile:v', 'high',
      '-c:a', 'aac', '-b:a', '128k', '-ar', '44100', '-ac', '2',
      '-movflags', '+faststart',
      output,
    ];
    const proc = spawn(ffmpegPath(), args, { windowsHide: true });
    let log = '';
    proc.stdout.on('data', (chunk) => {
      const m = /out_time_(?:us|ms)=(\d+)/.exec(chunk.toString());
      if (m && durationMs > 0) {
        onProgress(Math.max(0, Math.min(99, Math.round((Number(m[1]) / 1000 / durationMs) * 100))));
      }
    });
    proc.stderr.on('data', (chunk) => {
      log = (log + chunk.toString()).slice(-4000);
    });
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg è terminato con codice ${code}\n${log}`));
    });
  });
}

function closeStream(stream) {
  return new Promise((resolve) => stream.end(resolve));
}

// -------------------------------------------------------------------------- IPC

function setupIpc() {
  ipcMain.handle('settings:get', () => publicSettings());

  ipcMain.handle('settings:set', (_e, patch) => {
    const allowed = ['outputDir', 'mic', 'systemAudio', 'maxHeight', 'countdown', 'openFolder', 'displayId'];
    for (const key of allowed) if (key in patch) settings[key] = patch[key];
    saveSettings();
    return publicSettings();
  });

  ipcMain.handle('settings:pickFolder', async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    const res = await dialog.showOpenDialog(win, {
      title: 'Scegli la cartella dove salvare i video',
      defaultPath: settings.outputDir,
      properties: ['openDirectory', 'createDirectory'],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    settings.outputDir = res.filePaths[0];
    saveSettings();
    return settings.outputDir;
  });

  ipcMain.handle('settings:open', () => openSettings());

  ipcMain.handle('folder:open', async () => {
    fs.mkdirSync(settings.outputDir, { recursive: true });
    await shell.openPath(settings.outputDir);
  });

  ipcMain.handle('file:show', (_e, file) => {
    if (typeof file === 'string' && fs.existsSync(file)) shell.showItemInFolder(file);
  });

  ipcMain.handle('ui:error', (_e, message) => {
    if (SELFTEST) {
      console.log('SELFTEST_RESULT ' + JSON.stringify({ error: String(message) }));
      busy = false;
      app.quit();
      return;
    }
    dialog.showMessageBox(widget, { type: 'error', title: 'Rec', message: String(message) });
  });

  ipcMain.handle('app:quit', () => {
    if (!busy) app.quit();
  });

  ipcMain.handle('rec:begin', () => {
    try {
      fs.mkdirSync(settings.outputDir, { recursive: true });
      fs.accessSync(settings.outputDir, fs.constants.W_OK);
    } catch {
      return { error: `Non riesco a scrivere nella cartella dei video:\n${settings.outputDir}\n\nScegline un'altra nelle impostazioni.` };
    }
    const tmpFile = path.join(app.getPath('temp'), `rec-${Date.now()}.webm`);
    current = { tmpFile, stream: fs.createWriteStream(tmpFile) };
    busy = true;
    return { ok: true };
  });

  ipcMain.handle('rec:chunk', (_e, data) => {
    if (!current) return;
    return new Promise((resolve, reject) => {
      current.stream.write(Buffer.from(data), (err) => (err ? reject(err) : resolve()));
    });
  });

  ipcMain.handle('rec:cancel', async () => {
    if (current) {
      await closeStream(current.stream);
      fs.rm(current.tmpFile, { force: true }, () => {});
      current = null;
    }
    busy = false;
  });

  ipcMain.handle('rec:finish', async (e, { durationMs }) => {
    if (!current) return { error: 'Nessuna registrazione in corso.' };
    const { tmpFile, stream } = current;
    current = null;
    await closeStream(stream);

    const base = timestampName();
    const output = freePath(settings.outputDir, base, '.mp4');
    try {
      await convertToMp4(tmpFile, output, durationMs, (pct) => {
        if (!e.sender.isDestroyed()) e.sender.send('progress', pct);
      });
      fs.rm(tmpFile, { force: true }, () => {});
      busy = false;
      if (settings.openFolder) shell.showItemInFolder(output);
      return { file: output };
    } catch (err) {
      console.error(err);
      fs.rm(output, { force: true }, () => {});
      // Non perdere la registrazione: conserva almeno il file grezzo.
      let rescued = null;
      try {
        rescued = freePath(settings.outputDir, base, '.webm');
        fs.copyFileSync(tmpFile, rescued);
        fs.rm(tmpFile, { force: true }, () => {});
      } catch {
        rescued = tmpFile;
      }
      busy = false;
      return {
        error: `La conversione in MP4 non è riuscita.\nLa registrazione originale è stata conservata qui:\n${rescued}`,
      };
    }
  });

  ipcMain.handle('selftest:done', (_e, result) => {
    console.log('SELFTEST_RESULT ' + JSON.stringify(result));
    busy = false;
    app.quit();
  });
}

function setupShortcuts() {
  // executeJavaScript con userGesture=true: la cattura dello schermo richiede un "gesto" dell'utente.
  const call = (fn) => () => {
    if (widget) widget.webContents.executeJavaScript(`window.${fn}()`, true).catch(() => {});
  };
  globalShortcut.register('Control+Alt+R', call('__toggle'));
  globalShortcut.register('Control+Alt+S', call('__stop'));
}

// ---------------------------------------------------------------- aggiornamenti

function notice(text) {
  if (widget && !widget.isDestroyed()) widget.webContents.send('notice', text);
}

async function autoUpdate() {
  const appDir = app.getAppPath();
  const result = await checkForUpdates(appDir, {
    canApply: () => !busy,
    onUpdating: () => {
      busy = true; // niente registrazioni mentre si aggiorna
      notice('Aggiorno Rec…');
    },
  });
  if (result.status === 'updated') {
    busy = false;
    if (result.depsChanged) {
      reinstallAndRelaunch(appDir);
    } else {
      app.relaunch({ args: process.argv.slice(1).filter((a) => a !== '--updated').concat('--updated') });
    }
    app.exit(0);
  } else if (result.status === 'blocked') {
    busy = false;
    if (result.reason && widget) {
      dialog.showMessageBox(widget, { type: 'info', title: 'Rec — aggiornamento', message: result.reason });
    }
  }
}

// ------------------------------------------------------------------------ avvio

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (widget) {
      widget.show();
      widget.focus();
    }
  });

  app.whenReady().then(() => {
    app.setAppUserModelId('it.rec.app');
    loadSettings();
    setupCapture();
    setupIpc();
    createWidget();
    if (!SELFTEST) {
      setupShortcuts();
      if (firstRun) openSettings();
      widget.webContents.once('did-finish-load', () => {
        if (process.argv.includes('--updated')) notice(`Aggiornato alla v${app.getVersion()} ✓`);
        autoUpdate().catch((e) => console.error('Controllo aggiornamenti non riuscito:', e));
      });
    }
  });

  app.on('will-quit', () => globalShortcut.unregisterAll());
  app.on('window-all-closed', () => app.quit());
}
