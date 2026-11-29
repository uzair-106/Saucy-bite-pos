const express = require('express');
const router = express.Router();
const path = require('path');
const fs = require('fs');
const os = require('os');
const { execFile } = require('child_process');
const pool = require('../db');
const syncService = require('../services/syncService');
const { authenticateToken } = require('../middleware/auth');

const requireDeveloper = (req, res, next) => {
  if ((req.user?.role || '').toLowerCase() !== 'developer') {
    return res.status(403).json({ error: 'Developer role required.' });
  }
  next();
};

router.use(authenticateToken);
router.use(requireDeveloper);

function getBackupDir() {
  const base = process.env.USER_DATA_PATH || path.join(os.homedir(), 'Documents', 'SaucyBiteBackups');
  const dir = path.join(base, 'backups');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

// GET overall desktop, DB, sync & diagnostics status
router.get('/status', async (req, res) => {
  await syncService.init();
  const dbInfo = pool.getDbConfigInfo();
  const [localStatus, cloudStatus, metrics] = await Promise.all([
    pool.testDbConnection('local'),
    pool.testDbConnection('cloud'),
    syncService.getSyncMetrics()
  ]);

  res.json({
    isElectronDesktop: process.env.ELECTRON_DESKTOP === 'true',
    db: {
      ...dbInfo,
      localStatus,
      cloudStatus
    },
    sync: {
      ...syncService.getStatus(),
      pendingQueue: metrics.pendingSyncCount,
      pendingSyncCount: metrics.pendingSyncCount,
      failedQueueCount: metrics.failedQueueCount
    }
  });
});

// POST test local or Neon PostgreSQL connection (optionally with an unsaved URL)
router.post('/test-db', async (req, res) => {
  const { target = 'local', url = null } = req.body;
  const result = await pool.testDbConnection(target, url);
  res.json(result);
});

// POST update LOCAL_DATABASE_URL / NEON_DATABASE_URL runtime config
router.post('/db-config', async (req, res) => {
  const { localUrl, neonUrl } = req.body;
  const updated = pool.updateRuntimeDbConfig({ localUrl, neonUrl });
  syncService.addLog('info', 'Database connection settings updated from Developer tab.');
  res.json({ success: true, db: updated });
});

// POST update sync schedule / appMode / neonBackupEnabled / onlineSync / pause toggle
router.post('/sync-config', async (req, res) => {
  await syncService.init();
  const { schedule, paused, onlineSync, appMode, neonBackupEnabled } = req.body;
  const updated = await syncService.updateConfig({
    ...(appMode !== undefined ? { appMode } : {}),
    ...(neonBackupEnabled !== undefined ? { neonBackupEnabled: Boolean(neonBackupEnabled) } : {}),
    ...(schedule !== undefined ? { schedule } : {}),
    ...(onlineSync !== undefined ? { onlineSync: Boolean(onlineSync) } : {}),
    ...(paused !== undefined ? { paused: Boolean(paused) } : {})
  });
  res.json({ success: true, config: updated });
});

// POST trigger immediate manual sync (Local <-> Neon)
router.post('/sync-now', async (req, res) => {
  await syncService.init();
  const result = await syncService.runSync({ reason: 'manual' });
  res.json(result);
});

// POST push Local -> Neon PostgreSQL
router.post('/push-to-cloud', async (req, res) => {
  await syncService.init();
  const forceAll = Boolean(req.body?.forceAll);
  const result = await syncService.pushToCloud({ forceAll });
  res.json(result);
});

// POST pull data from Neon -> Local PostgreSQL
router.post('/pull-from-cloud', async (req, res) => {
  await syncService.init();
  const result = await syncService.pullFromCloud({ onlyIfUsersEmpty: false });
  res.json(result);
});

// POST manual Neon Cloud Backup (used in Desktop-Only mode)
router.post('/neon-backup', async (req, res) => {
  await syncService.init();
  const result = await syncService.runNeonBackup({ reason: 'manual', maxRetries: 2 });
  res.json(result);
});

// POST create non-blocking local PostgreSQL backup via pg_dump
router.post('/backup', async (req, res) => {
  const dbInfo = pool.getDbConfigInfo();
  const backupDir = getBackupDir();
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const outFile = path.join(backupDir, `saucy_bite_backup_${stamp}.sql`);

  let pgDumpBin = process.env.PG_DUMP_PATH || 'pg_dump';
  if (pgDumpBin === 'pg_dump' && process.platform === 'win32') {
    for (const ver of ['17', '16', '15', '14']) {
      const candidate = `C:\\Program Files\\PostgreSQL\\${ver}\\bin\\pg_dump.exe`;
      if (fs.existsSync(candidate)) {
        pgDumpBin = candidate;
        break;
      }
    }
  }
  execFile(pgDumpBin, [`--dbname=${dbInfo.localUrlRaw}`, '-f', outFile], (err) => {
    if (err) {
      syncService.addLog('error', `Backup failed: ${err.message}`);
      return res.status(500).json({ error: `pg_dump failed: ${err.message}` });
    }
    const stat = fs.statSync(outFile);
    syncService.addLog('info', `Backup created: ${path.basename(outFile)} (${stat.size} bytes)`);
    res.json({
      success: true,
      fileName: path.basename(outFile),
      filePath: outFile,
      sizeBytes: stat.size,
      createdAt: new Date().toISOString()
    });
  });
});

// GET list recent local backups
router.get('/backups', (req, res) => {
  const backupDir = getBackupDir();
  const files = fs.readdirSync(backupDir)
    .filter(f => f.endsWith('.sql'))
    .map(f => {
      const s = fs.statSync(path.join(backupDir, f));
      return { fileName: f, sizeBytes: s.size, createdAt: s.mtime.toISOString() };
    })
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .slice(0, 20);
  res.json(files);
});

module.exports = router;
