const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const os = require('os');
const { fork, spawn } = require('child_process');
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

function launchExternalInstallProgressWindow(targetVersion, installerExePath, installDir) {
  if (process.platform !== 'win32') return false;
  try {
    const scriptPath = path.join(os.tmpdir(), 'zivoxtech-updater-progress.ps1');
    const psContent = `param(
  [string]$Version = "1.0.0",
  [int]$OldPid = 0,
  [string]$InstallerPath = "",
  [string]$InstallDir = ""
)
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()

$form = New-Object System.Windows.Forms.Form
$form.Text = "Zivoxtech POS Updater"
$form.Size = New-Object System.Drawing.Size(450, 185)
$form.StartPosition = "CenterScreen"
$form.FormBorderStyle = "FixedDialog"
$form.MaximizeBox = $false
$form.MinimizeBox = $false
$form.ControlBox = $false
$form.TopMost = $true
$form.BackColor = [System.Drawing.Color]::White

$title = New-Object System.Windows.Forms.Label
$title.Text = "Installing Zivoxtech POS v$Version..."
$title.Font = New-Object System.Drawing.Font("Segoe UI", 11, [System.Drawing.FontStyle]::Bold)
$title.ForeColor = [System.Drawing.Color]::FromArgb(15, 23, 42)
$title.Location = New-Object System.Drawing.Point(20, 18)
$title.Size = New-Object System.Drawing.Size(400, 24)
$form.Controls.Add($title)

$statusLbl = New-Object System.Windows.Forms.Label
$statusLbl.Text = "Closing active POS session..."
$statusLbl.Font = New-Object System.Drawing.Font("Segoe UI", 9)
$statusLbl.ForeColor = [System.Drawing.Color]::FromArgb(71, 85, 105)
$statusLbl.Location = New-Object System.Drawing.Point(20, 50)
$statusLbl.Size = New-Object System.Drawing.Size(325, 20)
$form.Controls.Add($statusLbl)

$pctLbl = New-Object System.Windows.Forms.Label
$pctLbl.Text = "10%"
$pctLbl.Font = New-Object System.Drawing.Font("Segoe UI", 9.5, [System.Drawing.FontStyle]::Bold)
$pctLbl.ForeColor = [System.Drawing.Color]::FromArgb(22, 163, 74)
$pctLbl.TextAlign = "TopRight"
$pctLbl.Location = New-Object System.Drawing.Point(350, 50)
$pctLbl.Size = New-Object System.Drawing.Size(70, 20)
$form.Controls.Add($pctLbl)

$bar = New-Object System.Windows.Forms.ProgressBar
$bar.Location = New-Object System.Drawing.Point(20, 78)
$bar.Size = New-Object System.Drawing.Size(400, 20)
$bar.Minimum = 0
$bar.Maximum = 100
$bar.Value = 10
$form.Controls.Add($bar)

$hint = New-Object System.Windows.Forms.Label
$hint.Text = "Please wait - Zivoxtech POS will restart automatically when finished."
$hint.Font = New-Object System.Drawing.Font("Segoe UI", 8.5)
$hint.ForeColor = [System.Drawing.Color]::FromArgb(100, 116, 139)
$hint.Location = New-Object System.Drawing.Point(20, 112)
$hint.Size = New-Object System.Drawing.Size(400, 20)
$form.Controls.Add($hint)

$script:pct = 10
$script:ticks = 0
$script:stage = "waiting_close"
$script:installerProc = $null
$script:relaunchTriggered = $false
$script:completing = $false

$relaunchPos = {
  $exePath = Join-Path $InstallDir "Zivoxtech POS.exe"
  if (Test-Path $exePath) {
    Start-Process "explorer.exe" -ArgumentList ('"' + $exePath + '"') | Out-Null
  }
}

$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 300
$timer.Add_Tick({
  $script:ticks++
  if ($script:completing) { return }

  if ($script:stage -eq "waiting_close") {
    $oldRunning = $false
    if ($OldPid -gt 0) {
      $oldRunning = $null -ne (Get-Process -Id $OldPid -ErrorAction SilentlyContinue)
    }
    if ($oldRunning -and $script:ticks -lt 25) {
      $script:pct = [Math]::Min(18, $script:pct + 2)
      $statusLbl.Text = "Closing active POS session..."
    } else {
      $script:pct = 20
      $statusLbl.Text = "Launching Windows installer (approve UAC if asked)..."
      $bar.Value = 20
      $pctLbl.Text = "20%"
      $form.Refresh()
      if ($InstallerPath -and (Test-Path $InstallerPath)) {
        try {
          $script:installerProc = Start-Process -FilePath $InstallerPath -ArgumentList @("/S", "--updated", "--force-run") -Verb RunAs -PassThru
          $script:stage = "installing"
        } catch {
          $script:completing = $true
          $statusLbl.Text = "UAC cancelled or blocked - reopening POS..."
          $form.Refresh()
          & $relaunchPos
          Start-Sleep -Milliseconds 1500
          $timer.Stop()
          $form.Close()
          return
        }
      } else {
        $script:stage = "watching_external"
      }
    }
  } elseif ($script:stage -eq "installing") {
    if ($script:installerProc -and (-not $script:installerProc.HasExited)) {
      $script:pct = [Math]::Min(90, $script:pct + 2)
      if ($script:pct -lt 45) {
        $statusLbl.Text = "Extracting Zivoxtech POS v$Version..."
      } elseif ($script:pct -lt 75) {
        $statusLbl.Text = "Installing Zivoxtech POS v$Version..."
      } else {
        $statusLbl.Text = "Configuring firewall & shortcuts..."
      }
    } else {
      $exitCode = if ($script:installerProc) { $script:installerProc.ExitCode } else { 0 }
      $script:stage = "finishing"
      $script:pct = 94
      if ($exitCode -ne 0) {
        $statusLbl.Text = "Installer exited ($exitCode) - reopening POS..."
      } else {
        $statusLbl.Text = "Starting Zivoxtech POS v$Version..."
      }
      $newPos = Get-Process -Name "Zivoxtech POS" -ErrorAction SilentlyContinue | Where-Object { $_.Id -ne $OldPid }
      if (-not $newPos -and -not $script:relaunchTriggered) {
        $script:relaunchTriggered = $true
        & $relaunchPos
      }
    }
  } elseif ($script:stage -eq "finishing") {
    $newPos = Get-Process -Name "Zivoxtech POS" -ErrorAction SilentlyContinue | Where-Object { $_.Id -ne $OldPid }
    $script:pct = [Math]::Min(99, $script:pct + 2)
    if ($newPos -or $script:pct -ge 99) {
      $script:completing = $true
      $bar.Value = 100
      $pctLbl.Text = "100%"
      $statusLbl.Text = "Update complete! Launching Zivoxtech POS..."
      $form.Refresh()
      Start-Sleep -Milliseconds 900
      $timer.Stop()
      $form.Close()
      return
    }
  } elseif ($script:stage -eq "watching_external") {
    $newPos = Get-Process -Name "Zivoxtech POS" -ErrorAction SilentlyContinue | Where-Object { $_.Id -ne $OldPid }
    if ($newPos) {
      $script:completing = $true
      $bar.Value = 100
      $pctLbl.Text = "100%"
      $statusLbl.Text = "Update complete! Launching Zivoxtech POS..."
      $form.Refresh()
      Start-Sleep -Milliseconds 900
      $timer.Stop()
      $form.Close()
      return
    }
    $script:pct = [Math]::Min(90, $script:pct + 1)
    $statusLbl.Text = "Installing Zivoxtech POS v$Version..."
  }

  if ($script:ticks -gt 450) {
    $timer.Stop()
    $form.Close()
    return
  }

  $bar.Value = [Math]::Max(0, [Math]::Min(100, $script:pct))
  $pctLbl.Text = "$($bar.Value)%"
})
$timer.Start()
[void]$form.ShowDialog()
Remove-Item -Path $PSCommandPath -Force -ErrorAction SilentlyContinue
`;
    fs.writeFileSync(scriptPath, psContent, 'utf8');
    const child = spawn('powershell.exe', [
      '-NoProfile',
      '-ExecutionPolicy', 'Bypass',
      '-WindowStyle', 'Hidden',
      '-STA',
      '-File', scriptPath,
      '-Version', String(targetVersion || ''),
      '-OldPid', String(process.pid),
      '-InstallerPath', String(installerExePath || ''),
      '-InstallDir', String(installDir || '')
    ], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true
    });
    child.unref();
    return true;
  } catch (err) {
    console.warn('[Updater] Progress window launch failed:', err.message);
    return false;
  }
}

function setupUpdater() {
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.forceDevUpdateConfig = true; // Allows testing updates in dev/unpacked mode

  const pendingUpdatePath = path.join(app.getPath('userData'), 'pending-update.json');
  let downloadedUpdateVersion = null;
  let downloadedInstallerPath = null;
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
    const packagedUpdateYml = path.join(process.resourcesPath || '', 'app-update.yml');
    if (app.isPackaged && !fs.existsSync(packagedUpdateYml)) {
      const fallbackUpdateYml = path.join(app.getPath('userData'), 'app-update.yml');
      fs.writeFileSync(
        fallbackUpdateYml,
        [
          'provider: github',
          'owner: uzair-106',
          'repo: Saucy-bite-pos',
          'releaseType: release',
          'updaterCacheDirName: pizza-shop-root-updater',
          ''
        ].join('\n'),
        'utf8'
      );
      autoUpdater.updateConfigPath = fallbackUpdateYml;
      console.log('[Updater] Created fallback app-update.yml at:', fallbackUpdateYml);
    }
  } catch (cfgErr) {
    console.warn('[Updater] app-update.yml fallback warning:', cfgErr.message);
  }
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
      downloadedInstallerPath = null;
      sendStatus({ state: 'up-to-date', version: app.getVersion() });
      return;
    }
    downloadedUpdateVersion = info.version;
    downloadedInstallerPath = info?.downloadedFile || autoUpdater.installerPath || null;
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
        step: 'Launching live installation progress window and restarting POS...'
      });

      const resolvedInstaller = (downloadedInstallerPath && fs.existsSync(downloadedInstallerPath))
        ? downloadedInstallerPath
        : (autoUpdater.installerPath && fs.existsSync(autoUpdater.installerPath) ? autoUpdater.installerPath : '');
      const installDir = path.dirname(app.getPath('exe'));
      const launchedExternal = launchExternalInstallProgressWindow(
        downloadedUpdateVersion,
        resolvedInstaller,
        installDir
      );

      setTimeout(() => {
        try {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.removeAllListeners('close');
          }
          if (launchedExternal && resolvedInstaller) {
            app.exit(0);
          } else {
            autoUpdater.quitAndInstall(true, true);
          }
        } catch (qErr) {
          try { if (fs.existsSync(pendingUpdatePath)) fs.unlinkSync(pendingUpdatePath); } catch (_) { }
          sendStatus({ state: 'error', stage: 'Installation Failed', error: formatUpdaterError(qErr) });
        }
      }, 850);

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
