const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const { fork } = require('child_process');
const http = require('http');
const fs = require('fs');
const { autoUpdater } = require('electron-updater');
const { LicenseManager } = require('./licenseManager');

// Load environment variables from server/.env if available
try {
  const envPath = path.join(__dirname, '..', 'server', '.env');
  if (fs.existsSync(envPath)) {
    require('dotenv').config({ path: envPath });
  }
} catch (_) { }

let mainWindow = null;
let serverProcess = null;
let licenseManager = null;

const BACKEND_PORT = process.env.PORT || 5000;
const BACKEND_URL = `http://127.0.0.1:${BACKEND_PORT}`;
const isDev = !app.isPackaged;

// Single-instance lock so two POS instances don't bind port 5000 simultaneously
const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

function waitForBackend(timeoutMs = 20000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const check = () => {
      const req = http.get(`${BACKEND_URL}/api/health`, (res) => {
        if (res.statusCode === 200) return resolve();
        retry();
      });
      req.on('error', retry);
      req.setTimeout(1000, () => { req.destroy(); retry(); });
    };
    const retry = () => {
      if (Date.now() - start > timeoutMs) {
        return reject(new Error('Local Express backend failed to start within timeout.'));
      }
      setTimeout(check, 300);
    };
    check();
  });
}

function startLocalBackend() {
  const serverEntry = isDev
    ? path.join(__dirname, '..', 'server', 'server.js')
    : path.join(process.resourcesPath, 'app.asar.unpacked', 'server', 'server.js');

  const fallbackEntry = path.join(__dirname, '..', 'server', 'server.js');
  const targetEntry = fs.existsSync(serverEntry) ? serverEntry : fallbackEntry;

  const userDataPath = app.getPath('userData');
  const env = {
    ...process.env,
    PORT: String(BACKEND_PORT),
    ELECTRON_DESKTOP: 'true',
    USER_DATA_PATH: userDataPath,
    DB_MODE: process.env.DB_MODE || 'local'
  };
  // Do NOT overwrite LOCAL_DATABASE_URL from server/.env unless explicitly set in OS env
  if (process.env.LOCAL_DATABASE_URL) {
    env.LOCAL_DATABASE_URL = process.env.LOCAL_DATABASE_URL;
  }

  serverProcess = fork(targetEntry, [], {
    env,
    cwd: path.dirname(targetEntry),
    stdio: ['ignore', 'pipe', 'pipe', 'ipc']
  });

  serverProcess.stdout?.on('data', (d) => console.log(`[Express] ${d.toString().trim()}`));
  serverProcess.stderr?.on('data', (d) => console.error(`[Express ERR] ${d.toString().trim()}`));
  serverProcess.on('exit', (code) => {
    console.log(`[Express] exited with code ${code}`);
  });
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1366,
    height: 820,
    minWidth: 1024,
    minHeight: 700,
    title: 'Zivoxtech POS & ERP',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  if (isDev && process.env.ELECTRON_START_URL) {
    mainWindow.loadURL(process.env.ELECTRON_START_URL);
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'client', 'dist', 'index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// Silent 80mm thermal receipt printing via hidden BrowserWindow
let activePrintLock = false;

function setupPrinterIPC() {
  ipcMain.handle('printer:list', async () => {
    if (!mainWindow) return [];
    return await mainWindow.webContents.getPrintersAsync();
  });

  ipcMain.handle('printer:print-silent', async (_event, { html, deviceName = '', silent = true }) => {
    if (activePrintLock) {
      return { success: false, duplicateBlocked: true, error: 'A print job is already in progress.' };
    }
    activePrintLock = true;

    const os = require('os');
    const distDir = path.join(__dirname, '..', 'client', 'dist');

    // Inline local/relative asset images as base64 data URIs so logo always renders reliably
    let resolvedHtml = String(html || '');
    resolvedHtml = resolvedHtml.replace(/(<img\b[^>]*\bsrc=["'])([^"']+)(["'][^>]*>)/gi, (full, pre, src, post) => {
      try {
        if (/^data:/i.test(src)) return full;
        let filePath = '';
        if (/^file:\/\//i.test(src)) {
          filePath = decodeURIComponent(src.replace(/^file:\/\/\/?/i, '')).replace(/\//g, path.sep);
        } else {
          const cleanRel = src.replace(/^\.?\//, '').split('?')[0];
          const candidate = path.join(distDir, cleanRel);
          if (fs.existsSync(candidate)) filePath = candidate;
        }
        if (filePath && fs.existsSync(filePath)) {
          const ext = path.extname(filePath).toLowerCase().replace('.', '') || 'png';
          const mime = ext === 'svg' ? 'image/svg+xml' : `image/${ext === 'jpg' ? 'jpeg' : ext}`;
          const b64 = fs.readFileSync(filePath).toString('base64');
          return `${pre}data:${mime};base64,${b64}${post}`;
        }
      } catch (_) { }
      return full;
    });

    const tmpPrintFile = path.join(os.tmpdir(), `saucybite-receipt-${Date.now()}.html`);
    fs.writeFileSync(tmpPrintFile, resolvedHtml, 'utf8');

    return new Promise((resolve) => {
      let settled = false;
      const printWin = new BrowserWindow({
        show: false,
        width: 302,
        height: 640,
        useContentSize: true,
        webPreferences: {
          contextIsolation: true,
          nodeIntegration: false
        }
      });

      const finish = (result) => {
        if (settled) return;
        settled = true;
        activePrintLock = false;
        clearTimeout(safetyTimer);
        try { fs.unlinkSync(tmpPrintFile); } catch (_) { }
        try { if (!printWin.isDestroyed()) printWin.close(); } catch (_) { }
        resolve(result);
      };

      const safetyTimer = setTimeout(() => {
        finish({ success: false, error: 'Print operation timed out.' });
      }, 15000);

      printWin.loadFile(tmpPrintFile);
      printWin.webContents.once('did-finish-load', async () => {
        try {
          await printWin.webContents.executeJavaScript(`
            Promise.all([
              document.fonts ? document.fonts.ready : Promise.resolve(),
              ...Array.from(document.images || []).map(img =>
                img.complete
                  ? Promise.resolve()
                  : new Promise(r => { img.onload = r; img.onerror = r; setTimeout(r, 3000); })
              )
            ]).then(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
          `);
        } catch (_) { }

        if (settled) return;
        printWin.webContents.print(
          {
            silent,
            printBackground: true,
            deviceName: deviceName || undefined,
            margins: { marginType: 'none' }
          },
          (success, failureReason) => {
            finish({ success, error: failureReason || null });
          }
        );
      });
    });
  });
}

function formatUpdaterError(err) {
  const msg = String(err?.message || err || 'Unknown updater error');
  if (/ERR_INTERNET_DISCONNECTED|ENOTFOUND|ETIMEDOUT|ECONNREFUSED|net::ERR_|offline/i.test(msg)) {
    return 'Cannot reach GitHub Releases. Please check your internet connection.';
  }
  if (/401|403|Bad credentials/i.test(msg)) {
    return 'GitHub authentication failed. Check GH_TOKEN in server/.env for private repository.';
  }
  return msg.split('\n')[0].slice(0, 180);
}

function stopLocalBackend() {
  return new Promise((resolve) => {
    if (!serverProcess || serverProcess.killed) {
      serverProcess = null;
      return resolve();
    }
    const pid = serverProcess.pid;
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      serverProcess = null;
      resolve();
    };
    serverProcess.once('exit', done);
    try {
      serverProcess.kill('SIGTERM');
    } catch (_) { }
    setTimeout(() => {
      if (!settled && process.platform === 'win32' && pid) {
        try {
          require('child_process').execFileSync('taskkill', ['/F', '/PID', String(pid), '/T'], { stdio: 'ignore' });
        } catch (_) { }
      }
      done();
    }, 1200);
  });
}

function setupUpdater() {
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.forceDevUpdateConfig = true; // Allows testing updates in dev/unpacked mode

  const pendingUpdatePath = path.join(app.getPath('userData'), 'pending-update.json');
  let downloadedUpdateVersion = null;
  let currentUpdateStatus = { state: 'idle', version: app.getVersion() };

  // Verify whether a previously triggered update actually applied
  try {
    if (fs.existsSync(pendingUpdatePath)) {
      const pending = JSON.parse(fs.readFileSync(pendingUpdatePath, 'utf8'));
      fs.unlinkSync(pendingUpdatePath);
      const currentVer = app.getVersion();
      if (pending?.targetVersion && currentVer === pending.targetVersion) {
        currentUpdateStatus = {
          state: 'installed',
          version: currentVer,
          previousVersion: pending.previousVersion || ''
        };
      } else if (pending?.targetVersion) {
        currentUpdateStatus = {
          state: 'error',
          version: currentVer,
          error: `Update to v${pending.targetVersion} did not complete (still running v${currentVer}). Please approve Windows UAC or run the installer as Administrator.`
        };
      }
    }
  } catch (_) { }

  // Explicitly configure GitHub Releases feed to ensure it always uses correct repo
  const ghToken = process.env.GH_TOKEN || process.env.GITHUB_TOKEN || '';
  try {
    autoUpdater.setFeedURL({
      provider: 'github',
      owner: 'uzair-106',
      repo: 'Saucy-bite-pos',
      ...(ghToken ? { private: true, token: ghToken } : {})
    });
    console.log('[Updater] Configured GitHub feed: uzair-106/Saucy-bite-pos (authenticated: ' + Boolean(ghToken) + ')');
  } catch (feedErr) {
    console.warn('[Updater] setFeedURL warning:', feedErr.message);
  }

  // Safe sender: always checks mainWindow is alive before sending IPC
  const sendStatus = (payload) => {
    currentUpdateStatus = payload;
    if (mainWindow && !mainWindow.isDestroyed()) {
      try { mainWindow.webContents.send('updater:status', payload); } catch (_) { }
    }
  };

  autoUpdater.on('checking-for-update', () => sendStatus({ state: 'checking' }));
  autoUpdater.on('update-available', (info) => sendStatus({ state: 'available', version: info.version, releaseNotes: info.releaseNotes }));
  autoUpdater.on('update-not-available', (info) => sendStatus({ state: 'up-to-date', version: info.version || app.getVersion() }));
  autoUpdater.on('download-progress', (prog) => sendStatus({
    state: 'downloading',
    percent: Math.round(prog.percent || 0),
    transferred: prog.transferred || 0,
    total: prog.total || 0
  }));
  autoUpdater.on('update-downloaded', (info) => {
    if (!info?.version || info.version === app.getVersion()) {
      downloadedUpdateVersion = null;
      sendStatus({ state: 'up-to-date', version: app.getVersion() });
      return;
    }
    downloadedUpdateVersion = info.version;
    sendStatus({ state: 'downloaded', version: info.version });
  });
  autoUpdater.on('error', (err) => {
    const isNoRelease = /404|Cannot find latest\.yml|No published versions/i.test(String(err?.message || err));
    if (isNoRelease) {
      // If GitHub has no newer release or latest.yml published yet, the current app is up to date!
      sendStatus({ state: 'up-to-date', version: app.getVersion() });
      return;
    }
    const friendly = formatUpdaterError(err);
    console.warn('[Updater] Error:', friendly);
    sendStatus({ state: 'error', error: friendly });
  });

  ipcMain.handle('updater:check', async () => {
    try {
      const res = await autoUpdater.checkForUpdates();
      return { success: true, updateInfo: res?.updateInfo || null };
    } catch (err) {
      const isNoRelease = /404|Cannot find latest\.yml|No published versions/i.test(String(err?.message || err));
      if (isNoRelease) {
        const upToDate = { state: 'up-to-date', version: app.getVersion() };
        sendStatus(upToDate);
        return { success: true, updateInfo: upToDate };
      }
      const friendly = formatUpdaterError(err);
      sendStatus({ state: 'error', error: friendly });
      return { success: false, error: friendly };
    }
  });

  ipcMain.handle('updater:download', async () => {
    try {
      await autoUpdater.downloadUpdate();
      return { success: true };
    } catch (err) {
      const friendly = formatUpdaterError(err);
      sendStatus({ state: 'error', error: friendly });
      return { success: false, error: friendly };
    }
  });

  ipcMain.handle('updater:get-status', () => currentUpdateStatus);

  ipcMain.handle('updater:install', async () => {
    try {
      if (!downloadedUpdateVersion || downloadedUpdateVersion === app.getVersion()) {
        const errMsg = 'No verified newer update is downloaded yet.';
        sendStatus({ state: 'error', stage: 'Installation Failed', error: errMsg });
        return { success: false, error: errMsg };
      }

      sendStatus({
        state: 'installing',
        stage: 'Preparing Update',
        version: downloadedUpdateVersion,
        percent: 20,
        step: `Preparing v${downloadedUpdateVersion} installer and verifying update package...`
      });

      fs.writeFileSync(
        pendingUpdatePath,
        JSON.stringify({
          targetVersion: downloadedUpdateVersion,
          previousVersion: app.getVersion(),
          startedAt: new Date().toISOString()
        }),
        'utf8'
      );

      sendStatus({
        state: 'installing',
        stage: 'Closing Active Operations',
        version: downloadedUpdateVersion,
        percent: 55,
        step: 'Completing pending database operations and closing local backend...'
      });
      await stopLocalBackend();
      app.releaseSingleInstanceLock();

      sendStatus({
        state: 'installing',
        stage: 'Installing Update',
        version: downloadedUpdateVersion,
        percent: 85,
        step: 'Handing over to Windows Installer (approve UAC if prompted). POS will restart automatically...'
      });

      // Keep mainWindow open until quitAndInstall() itself exits Electron cleanly
      // so window-all-closed never aborts installer spawning.
      setTimeout(() => {
        try {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.removeAllListeners('close');
          }
          autoUpdater.quitAndInstall(true, true);
        } catch (qErr) {
          try { if (fs.existsSync(pendingUpdatePath)) fs.unlinkSync(pendingUpdatePath); } catch (_) { }
          sendStatus({ state: 'error', stage: 'Installation Failed', error: formatUpdaterError(qErr) });
        }
      }, 450);

      return { success: true };
    } catch (err) {
      try { if (fs.existsSync(pendingUpdatePath)) fs.unlinkSync(pendingUpdatePath); } catch (_) { }
      const friendly = formatUpdaterError(err);
      sendStatus({ state: 'error', stage: 'Installation Failed', error: friendly });
      return { success: false, error: friendly };
    }
  });
}

function setupLicenseIPC() {
  ipcMain.handle('license:get-status', () => licenseManager.getStatus());
  ipcMain.handle('license:activate', (_e, payload) => licenseManager.activateOrVerify(payload));
  ipcMain.handle('license:verify', () => licenseManager.activateOrVerify({}));
  ipcMain.handle('app:get-version', () => app.getVersion());
}

app.whenReady().then(async () => {
  licenseManager = new LicenseManager(app.getPath('userData'));
  setupPrinterIPC();
  setupLicenseIPC();
  // setupUpdater must be called BEFORE createMainWindow so IPC handlers are
  // registered, but the actual update check is deferred until after the window
  // is fully loaded so sendStatus() has a live mainWindow target.
  setupUpdater();

  startLocalBackend();
  try {
    await waitForBackend();
  } catch (err) {
    dialog.showErrorBox('Backend Startup Error', `${err.message}\nCheck local PostgreSQL service and .env settings.`);
  }

  createMainWindow();

  // Auto-check for GitHub releases silently after the renderer has fully loaded
  // (did-finish-load fires after all assets are ready, ensuring sendStatus works)
  mainWindow.webContents.once('did-finish-load', () => {
    setTimeout(() => {
      autoUpdater.checkForUpdates().catch((err) => {
        console.warn('[Updater] Background auto-check failed:', formatUpdaterError(err));
      });
    }, 3000);
  });
});

app.on('before-quit', () => {
  if (serverProcess && !serverProcess.killed) {
    serverProcess.kill();
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
