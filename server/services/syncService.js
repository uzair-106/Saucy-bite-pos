const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const http = require('http');
const https = require('https');
const { EventEmitter } = require('events');
const pool = require('../db');
const { ensureAlignedSchema } = require('../utils/schemaAlign');

// Tables included in idempotent Local <-> Cloud sync (strictly ordered by FK dependency)
const SYNC_TABLES = [
  'users',
  'categories',
  'items',
  'stock',
  'recipes',
  'discount_packages',
  'khata_customers',
  'khata_customer_discounts',
  'orders',
  'order_items',
  'transactions',
  'order_item_usage',
  'stock_history',
  'stock_waste_history',
  'khata_transactions',
  'expenses',
  'daily_closings',
  'shift_closings',
  'daily_production_consumption',
  'saved_orders'
];

// Tables pulled from Neon -> Local (ordered by FK dependency)
const PULL_TABLES = [
  { name: 'users', conflictKey: 'id', serial: true },
  { name: 'system_settings', conflictKey: 'key', serial: false },
  { name: 'categories', conflictKey: 'id', serial: true },
  { name: 'items', conflictKey: 'id', serial: true },
  { name: 'stock', conflictKey: 'id', serial: true },
  { name: 'recipes', conflictKey: 'id', serial: true },
  { name: 'discount_packages', conflictKey: 'id', serial: true },
  { name: 'khata_customers', conflictKey: 'id', serial: true },
  { name: 'khata_customer_discounts', conflictKey: 'id', serial: true },
  { name: 'orders', conflictKey: 'id', serial: false },
  { name: 'order_items', conflictKey: 'id', serial: false },
  { name: 'transactions', conflictKey: 'id', serial: false },
  { name: 'order_item_usage', conflictKey: 'id', serial: false },
  { name: 'stock_history', conflictKey: 'id', serial: true },
  { name: 'stock_waste_history', conflictKey: 'id', serial: true },
  { name: 'khata_transactions', conflictKey: 'id', serial: false },
  { name: 'expenses', conflictKey: 'id', serial: true },
  { name: 'daily_closings', conflictKey: 'id', serial: true },
  { name: 'shift_closings', conflictKey: 'id', serial: true },
  { name: 'daily_production_consumption', conflictKey: 'id', serial: true },
  { name: 'saved_orders', conflictKey: 'id', serial: true }
];

// Incremental pull tables (all business modules, ordered by FK dependency)
const INCREMENTAL_PULL_TABLES = [
  { name: 'users', conflictKey: 'id', serial: true },
  { name: 'system_settings', conflictKey: 'key', serial: false },
  { name: 'categories', conflictKey: 'id', serial: true },
  { name: 'items', conflictKey: 'id', serial: true },
  { name: 'stock', conflictKey: 'id', serial: true },
  { name: 'recipes', conflictKey: 'id', serial: true },
  { name: 'discount_packages', conflictKey: 'id', serial: true },
  { name: 'khata_customers', conflictKey: 'id', serial: true },
  { name: 'khata_customer_discounts', conflictKey: 'id', serial: true },
  { name: 'orders', conflictKey: 'id', serial: false },
  { name: 'order_items', conflictKey: 'id', serial: false },
  { name: 'transactions', conflictKey: 'id', serial: false },
  { name: 'order_item_usage', conflictKey: 'id', serial: false },
  { name: 'stock_history', conflictKey: 'id', serial: true },
  { name: 'stock_waste_history', conflictKey: 'id', serial: true },
  { name: 'khata_transactions', conflictKey: 'id', serial: false },
  { name: 'expenses', conflictKey: 'id', serial: true },
  { name: 'daily_closings', conflictKey: 'id', serial: true },
  { name: 'shift_closings', conflictKey: 'id', serial: true },
  { name: 'daily_production_consumption', conflictKey: 'id', serial: true },
  { name: 'saved_orders', conflictKey: 'id', serial: true }
];

class SyncService extends EventEmitter {
  constructor() {
    super();
    this.config = {
      appMode: 'live_system', // 'desktop_only' | 'live_system'
      onlineSync: true,
      schedule: 'realtime', // 'realtime' | 'quick' | '1h' | '2h' | '4h' | '6h' | 'on_connect' | 'hourly' | 'daily' | 'weekly' | 'manual'
      paused: false,
      neonBackupEnabled: false,
      lastSyncAt: null,
      nextSyncAt: null,
      lastOrderPullAt: null,
      lastStatus: 'idle',
      lastError: null,
      lastSyncedCount: 0,
      lastBackupAt: null,
      lastBackupDate: null,
      nextBackupAt: null,
      lastBackupStatus: 'idle',
      lastBackupError: null
    };
    this.logs = [];
    this.conflictLogs = [];
    this.lastReport = null;
    this.timer = null;
    this.backupTimer = null;
    this.quickPushTimer = null;
    this.isSyncing = false;
    this.isBackingUp = false;
    this.initialized = false;
    this.neonAligned = false;
  }

  isOnlineSyncEnabled() {
    return Boolean(this.config.appMode !== 'desktop_only' && this.config.onlineSync && !this.config.paused);
  }

  addConflict(entry) {
    this.conflictLogs.unshift({
      time: new Date().toISOString(),
      ...entry
    });
    if (this.conflictLogs.length > 50) this.conflictLogs.length = 50;
  }

  getNextMidnightIso() {
    const now = new Date();
    const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0);
    return next.toISOString();
  }

  getLocalDateStamp(d = new Date()) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  addLog(level, message) {
    const safeMsg = String(message || '').replace(/postgres:\/\/[^\s]+/gi, 'postgres://****');
    this.logs.unshift({
      time: new Date().toISOString(),
      level,
      message: safeMsg
    });
    if (this.logs.length > 50) this.logs.length = 50;
  }

  async ensureNeonAligned(cloudPool) {
    if (this.neonAligned || !cloudPool) return;
    await ensureAlignedSchema(cloudPool, 'Neon');
    this.neonAligned = true;
  }

  async init() {
    if (this.initialized) return;
    try {
      await ensureAlignedSchema(pool, 'Local').catch((err) => {
        this.addLog('warn', `Local schema align warning: ${err.message}`);
      });

      const savedCfg = await pool.query("SELECT value FROM system_settings WHERE key = 'desktop_sync_config'").catch(() => ({ rows: [] }));
      if (savedCfg.rows[0]?.value) {
        const val = savedCfg.rows[0].value;
        this.config = {
          ...this.config,
          ...val,
          onlineSync: val.onlineSync !== undefined ? Boolean(val.onlineSync) : !Boolean(val.paused),
          paused: val.paused !== undefined ? Boolean(val.paused) : (val.onlineSync === false)
        };
      }

      // First-run hydration ONLY when Online Sync Mode is enabled
      if (this.isOnlineSyncEnabled()) {
        await this.pullFromCloud({ onlyIfUsersEmpty: true }).catch((err) => {
          this.addLog('warn', `Initial Neon pull skipped/warning: ${err.message}`);
        });
      }

      this.initialized = true;
      this.applySchedule();
      this.addLog('info', `SyncService initialized (mode=${this.isOnlineSyncEnabled() ? 'Online Sync' : 'Desktop-Only Local'}, schedule=${this.config.schedule})`);
    } catch (err) {
      this.addLog('warn', `SyncService init warning: ${err.message}`);
    }
  }

  async updateConfig(newCfg) {
    const next = { ...this.config, ...newCfg };
    if (newCfg.appMode !== undefined) {
      next.appMode = newCfg.appMode === 'desktop_only' ? 'desktop_only' : 'live_system';
      next.onlineSync = next.appMode === 'live_system';
      next.paused = !next.onlineSync;
      if (next.onlineSync && (!newCfg.schedule && (next.schedule === 'manual' || next.schedule === 'on_connect'))) {
        next.schedule = 'realtime';
      }
    } else if (newCfg.onlineSync !== undefined) {
      next.onlineSync = Boolean(newCfg.onlineSync);
      next.paused = !next.onlineSync;
      next.appMode = next.onlineSync ? 'live_system' : 'desktop_only';
      if (next.onlineSync && (!newCfg.schedule && (next.schedule === 'manual' || next.schedule === 'on_connect'))) {
        next.schedule = 'realtime';
      }
    } else if (newCfg.paused !== undefined) {
      next.paused = Boolean(newCfg.paused);
      next.onlineSync = !next.paused;
      next.appMode = next.onlineSync ? 'live_system' : 'desktop_only';
    }
    if (newCfg.neonBackupEnabled !== undefined) {
      next.neonBackupEnabled = Boolean(newCfg.neonBackupEnabled);
      next.nextBackupAt = next.neonBackupEnabled ? this.getNextMidnightIso() : null;
    }
    this.config = next;

    await pool.query(
      `INSERT INTO system_settings (key, value, updated_at)
       VALUES ('desktop_sync_config', $1, NOW())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
      [JSON.stringify(this.config)]
    ).catch(() => {});

    this.applySchedule();
    this.addLog('info', `Mode updated: ${this.isOnlineSyncEnabled() ? 'Live System (Desktop + Web)' : 'Desktop-Only Local Mode'} (schedule=${this.config.schedule})`);

    // When switching Live System ON, immediately trigger an incremental sync
    if (this.isOnlineSyncEnabled() && (newCfg.onlineSync === true || newCfg.paused === false || newCfg.appMode === 'live_system')) {
      this.runQuickOrderSync({ reason: 'mode-enabled' }).catch(() => {});
    }
    return this.config;
  }

  notifyDataMutation(sourceTable = 'orders') {
    if (!this.isOnlineSyncEnabled()) return;
    if (this.quickPushTimer) clearTimeout(this.quickPushTimer);
    this.quickPushTimer = setTimeout(() => {
      this.runQuickOrderSync({ reason: `mutation:${sourceTable}` }).catch(() => {});
    }, 100);
  }

  notifyOrderMutation() {
    this.notifyDataMutation('orders');
  }

  async syncSingleOrderNow(orderId) {
    if (!this.isOnlineSyncEnabled()) return { synced: false, reason: 'desktop_only' };
    const cloudPool = pool.getCloudPool();
    if (!cloudPool) return { synced: false, reason: 'no_cloud_pool' };
    try {
      await cloudPool.query('SELECT 1');
      await this.ensureNeonAligned(cloudPool);
      const orderTables = ['orders', 'order_items', 'transactions', 'order_item_usage', 'khata_transactions'];
      for (const tbl of orderTables) {
        await this._pushTableRows(cloudPool, tbl, 50);
      }
      const checkRes = await pool.query('SELECT synced_at FROM orders WHERE id = $1', [orderId]);
      const isSynced = Boolean(checkRes.rows[0]?.synced_at);
      return { synced: isSynced };
    } catch (err) {
      return { synced: false, error: err.message };
    }
  }

  applySchedule() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.backupTimer) {
      clearInterval(this.backupTimer);
      this.backupTimer = null;
    }

    // 1. Desktop-Only Mode: 12:00 AM Daily Neon Cloud Backup (single non-overlapping check)
    if (this.config.appMode === 'desktop_only' && this.config.neonBackupEnabled) {
      this.config.nextBackupAt = this.getNextMidnightIso();
      this.backupTimer = setInterval(() => {
        const now = new Date();
        const todayStr = this.getLocalDateStamp(now);
        const isMidnightWindow = now.getHours() === 0 && now.getMinutes() <= 5;
        if (isMidnightWindow && this.config.lastBackupDate !== todayStr && !this.isBackingUp) {
          this.runNeonBackup({ reason: 'scheduled:midnight', maxRetries: 3 }).catch(() => {});
        }
      }, 30 * 1000);
    } else if (this.config.appMode === 'desktop_only') {
      this.config.nextBackupAt = null;
    }

    if (!this.isOnlineSyncEnabled()) {
      this.config.nextSyncAt = null;
      return;
    }

    if (this.config.schedule === 'realtime' || this.config.schedule === 'quick') {
      this.config.nextSyncAt = new Date(Date.now() + 5000).toISOString();
      this.timer = setInterval(() => {
        if (!this.isSyncing && !this.manualSyncRequested) {
          this.runQuickOrderSync({ reason: 'scheduled:realtime' }).catch(() => {});
        }
      }, 5 * 1000);
      return;
    }

    const intervals = {
      on_connect: 15 * 1000,
      '1h': 60 * 60 * 1000,
      '2h': 2 * 60 * 60 * 1000,
      '4h': 4 * 60 * 60 * 1000,
      '6h': 6 * 60 * 60 * 1000,
      hourly: 60 * 60 * 1000,
      daily: 24 * 60 * 60 * 1000,
      weekly: 7 * 24 * 60 * 60 * 1000
    };
    const ms = intervals[this.config.schedule];
    if (ms) {
      this.config.nextSyncAt = new Date(Date.now() + ms).toISOString();
      this.timer = setInterval(() => {
        this.config.nextSyncAt = new Date(Date.now() + ms).toISOString();
        this.runSync({ reason: `scheduled:${this.config.schedule}` }).catch(() => {});
      }, ms);
    } else {
      this.config.nextSyncAt = null;
    }
  }

  async _pushTableRows(cloudPool, tbl, limit = 200) {
    const [localExists, cloudExists] = await Promise.all([
      pool.query(`SELECT to_regclass($1) AS oid`, [`public.${tbl}`]),
      cloudPool.query(`SELECT to_regclass($1) AS oid`, [`public.${tbl}`])
    ]);
    if (!localExists.rows[0]?.oid || !cloudExists.rows[0]?.oid) return 0;

    const cloudColsRes = await cloudPool.query(
      `SELECT column_name, data_type FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1`,
      [tbl]
    );
    const cloudColSet = new Set(cloudColsRes.rows.map(r => r.column_name));
    const cloudJsonCols = new Set(cloudColsRes.rows.filter(r => r.data_type === 'json' || r.data_type === 'jsonb').map(r => r.column_name));

    const unsynced = await pool.query(
      `SELECT * FROM ${tbl}
       WHERE synced_at IS NULL OR updated_at > synced_at
       ORDER BY updated_at ASC NULLS LAST, id ASC
       LIMIT $1`,
      [limit]
    );

    let count = 0;
    for (const row of unsynced.rows) {
      const cols = Object.keys(row).filter(c => c !== 'synced_at' && cloudColSet.has(c));
      if (!cols.includes('id')) continue;
      const placeholders = cols.map((_, idx) => `$${idx + 1}`).join(', ');
      const updates = cols
        .filter(c => c !== 'id')
        .map(c => `${c} = EXCLUDED.${c}`)
        .join(', ');
      const values = cols.map(c => (cloudJsonCols.has(c) && row[c] !== null && row[c] !== undefined ? JSON.stringify(row[c]) : row[c]));
      try {
        await cloudPool.query(
          `INSERT INTO ${tbl} (${cols.join(', ')})
           VALUES (${placeholders})
           ON CONFLICT (id) DO UPDATE SET ${updates || 'id = EXCLUDED.id'}`,
          values
        );
        await pool.query(`UPDATE ${tbl} SET synced_at = NOW() WHERE id = $1`, [row.id]);
        await pool.query('DELETE FROM sync_queue WHERE table_name = $1 AND record_id = $2', [tbl, String(row.id)]).catch(() => {});
        count++;
      } catch (rowErr) {
        await pool.query(
          `INSERT INTO sync_queue (table_name, record_id, action, retry_count, last_error)
           VALUES ($1, $2, 'UPSERT', 1, $3)
           ON CONFLICT (table_name, record_id)
           DO UPDATE SET retry_count = sync_queue.retry_count + 1, last_error = EXCLUDED.last_error`,
          [tbl, String(row.id), rowErr.message]
        ).catch(() => {});
      }
    }
    return count;
  }

  async _pushSystemSettings(cloudPool) {
    try {
      const localSettings = await pool.query(
        `SELECT key, value, updated_at FROM system_settings
         WHERE key NOT IN ('desktop_sync_config', 'desktop_db_config')`
      );
      let pushed = 0;
      for (const row of localSettings.rows) {
        const res = await cloudPool.query(
          `INSERT INTO system_settings (key, value, updated_at)
           VALUES ($1, $2, COALESCE($3, NOW()))
           ON CONFLICT (key) DO UPDATE
           SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at
           WHERE system_settings.updated_at IS NULL OR EXCLUDED.updated_at > system_settings.updated_at`,
          [row.key, JSON.stringify(row.value), row.updated_at]
        );
        if (res.rowCount > 0) pushed++;
      }
      return pushed;
    } catch (_) {
      return 0;
    }
  }

  async _pullIncrementalFromCloud(cloudPool) {
    let pulled = 0;
    const changedTables = new Set();
    const since = this.config.lastOrderPullAt
      ? new Date(new Date(this.config.lastOrderPullAt).getTime() - 60000).toISOString()
      : new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();

    for (const { name: tbl, conflictKey = 'id', serial } of INCREMENTAL_PULL_TABLES) {
      if (this.manualSyncRequested) break;
      const [localColsRes, cloudColsRes] = await Promise.all([
        pool.query(`SELECT column_name, data_type FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1`, [tbl]),
        cloudPool.query(`SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1`, [tbl])
      ]);
      const localSet = new Set(localColsRes.rows.map(r => r.column_name));
      const localJsonCols = new Set(localColsRes.rows.filter(r => r.data_type === 'json' || r.data_type === 'jsonb').map(r => r.column_name));
      const cloudCols = cloudColsRes.rows.map(r => r.column_name);
      const sharedCols = cloudCols.filter(c => localSet.has(c) && c !== 'synced_at');
      if (!sharedCols.includes(conflictKey)) continue;

      const hasUpdatedAt = cloudCols.includes('updated_at');
      const hasCreatedAt = cloudCols.includes('created_at');
      const timeCol = hasUpdatedAt ? 'updated_at' : (hasCreatedAt ? 'created_at' : null);

      const q = timeCol
        ? `SELECT ${sharedCols.join(', ')} FROM ${tbl} WHERE ${timeCol} >= $1 ORDER BY ${timeCol} ASC LIMIT 500`
        : `SELECT ${sharedCols.join(', ')} FROM ${tbl} ORDER BY ${conflictKey} DESC LIMIT 500`;
      const cloudRows = timeCol ? await cloudPool.query(q, [since]) : await cloudPool.query(q);
      const hasLocalUpdated = localSet.has('updated_at');
      const hasLocalSynced = localSet.has('synced_at');

      let tablePulled = 0;
      for (const row of cloudRows.rows) {
        if (tbl === 'system_settings' && ['desktop_sync_config', 'desktop_db_config'].includes(row.key)) {
          continue;
        }
        const placeholders = sharedCols.map((_, idx) => `$${idx + 1}`).join(', ');
        const updates = sharedCols.filter(c => c !== conflictKey).map(c => `${c} = EXCLUDED.${c}`).join(', ');
        const whereGuard = hasLocalUpdated && sharedCols.includes('updated_at')
          ? ` WHERE ${tbl}.updated_at IS NULL OR EXCLUDED.updated_at > ${tbl}.updated_at`
          : '';
        try {
          const res = await pool.query(
            `INSERT INTO ${tbl} (${sharedCols.join(', ')}${hasLocalSynced ? ', synced_at' : ''})
             VALUES (${placeholders}${hasLocalSynced ? ', NOW()' : ''})
             ON CONFLICT (${conflictKey}) DO UPDATE SET ${updates || `${conflictKey} = EXCLUDED.${conflictKey}`}${hasLocalSynced ? ', synced_at = NOW()' : ''}${whereGuard}`,
            sharedCols.map(c => (localJsonCols.has(c) && row[c] !== null && row[c] !== undefined ? JSON.stringify(row[c]) : row[c]))
          );
          if (res.rowCount > 0) {
            pulled++;
            tablePulled++;
          }
        } catch (err) {
          this.addLog('warn', `Pull upsert warning (${tbl}): ${err.message}`);
        }
      }

      if (tablePulled > 0) {
        changedTables.add(tbl);
        if (serial && conflictKey === 'id') {
          await pool.query(
            `SELECT setval(pg_get_serial_sequence($1, 'id'), COALESCE((SELECT MAX(id) FROM ${tbl}), 1), true)`,
            [tbl]
          ).catch(() => {});
        }
      }
    }

    if (changedTables.has('items')) {
      this.cacheProductImages().catch(() => {});
    }
    if (pulled > 0) {
      this.emit('sync-pulled', { pulled, tables: Array.from(changedTables) });
    }

    this.config.lastOrderPullAt = new Date().toISOString();
    return pulled;
  }

  async runQuickOrderSync({ reason = 'quick' } = {}) {
    if (!this.isOnlineSyncEnabled() || this.isSyncing) return { skipped: true };
    const cloudPool = pool.getCloudPool();
    if (!cloudPool) return { skipped: true, error: 'Cloud PostgreSQL URL not configured.' };

    this.isSyncing = true;
    try {
      await cloudPool.query('SELECT 1');
      await this.ensureNeonAligned(cloudPool);

      let pushed = 0;
      for (const tbl of SYNC_TABLES) {
        if (this.manualSyncRequested) break;
        pushed += await this._pushTableRows(cloudPool, tbl, 150);
      }
      pushed += await this._pushSystemSettings(cloudPool);
      const pulled = await this._pullIncrementalFromCloud(cloudPool);
      if (pushed > 0 || pulled > 0) {
        this.config.lastSyncAt = new Date().toISOString();
        this.config.lastStatus = 'success';
        this.config.lastError = null;
        this.config.lastSyncedCount = pushed + pulled;
        this.addLog('info', `Instant sync (${reason}): pushed ${pushed}, pulled ${pulled}.`);
      }
      return { success: true, pushed, pulled };
    } catch (err) {
      this.config.lastStatus = 'error';
      this.config.lastError = err.message;
      return { success: false, error: err.message };
    } finally {
      this.isSyncing = false;
    }
  }

  async runSync({ reason = 'manual' } = {}) {
    if (!this.isOnlineSyncEnabled() && reason !== 'manual') {
      return { skipped: true, reason: 'Desktop-Only Local Mode is active' };
    }
    if (this.isSyncing) {
      return { skipped: true, reason: 'Sync already in progress' };
    }

    const cloudPool = pool.getCloudPool();
    if (!cloudPool) {
      this.config.lastStatus = 'error';
      this.config.lastError = 'Cloud PostgreSQL URL not configured.';
      return { success: false, error: this.config.lastError };
    }

    this.isSyncing = true;
    this.config.lastStatus = 'syncing';
    let syncedCount = 0;

    try {
      await cloudPool.query('SELECT 1');
      await this.ensureNeonAligned(cloudPool);

      // Hydrate missing core catalog/users first if needed
      await this._pullFromCloudInternal(cloudPool, { onlyIfUsersEmpty: true }).catch((err) => {
        this.addLog('warn', `Pre-sync Neon pull warning: ${err.message}`);
      });

      for (const tbl of SYNC_TABLES) {
        syncedCount += await this._pushTableRows(cloudPool, tbl, 500);
      }
      syncedCount += await this._pushSystemSettings(cloudPool);

      // Pull incremental updates (catalog, stock, recipes, orders) from Neon -> Local
      syncedCount += await this._pullIncrementalFromCloud(cloudPool).catch(() => 0);

      this.config.lastSyncAt = new Date().toISOString();
      this.config.lastStatus = 'success';
      this.config.lastError = null;
      this.config.lastSyncedCount = syncedCount;
      await this.updateConfig(this.config);
      this.addLog('info', `Sync (${reason}) completed: ${syncedCount} record(s) synced.`);
      return { success: true, syncedCount, lastSyncAt: this.config.lastSyncAt };
    } catch (err) {
      this.config.lastStatus = 'error';
      this.config.lastError = err.message;
      this.addLog('error', `Sync (${reason}) failed: ${err.message}`);
      return { success: false, error: err.message };
    } finally {
      this.isSyncing = false;
    }
  }

  getProductImageCacheDir() {
    const base = process.env.USER_DATA_PATH || path.join(__dirname, '..', 'cache');
    const dir = path.join(base, 'product-images');
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  getLocalImagesDir() {
    const base = process.env.USER_DATA_PATH || path.join(__dirname, '..', 'uploads');
    const dir = path.join(base, 'local-images');
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  getCachedImagePath(imageUrl) {
    if (!imageUrl || !/^https?:\/\//i.test(imageUrl)) return null;
    const hash = crypto.createHash('sha256').update(imageUrl).digest('hex');
    const dir = this.getProductImageCacheDir();
    const urlPath = imageUrl.split('?')[0];
    const extMatch = path.extname(urlPath).toLowerCase();
    const ext = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif'].includes(extMatch) ? extMatch : '.jpg';
    return path.join(dir, `${hash}${ext}`);
  }

  downloadImageToCache(imageUrl, redirects = 0) {
    return new Promise((resolve) => {
      const destPath = this.getCachedImagePath(imageUrl);
      if (!destPath) return resolve(null);
      if (fs.existsSync(destPath) && fs.statSync(destPath).size > 0) return resolve(destPath);
      if (redirects > 3) return resolve(null);

      const client = imageUrl.startsWith('https') ? https : http;
      const req = client.get(imageUrl, { timeout: 10000 }, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          return this.downloadImageToCache(res.headers.location, redirects + 1).then(resolve);
        }
        if (res.statusCode !== 200) {
          res.resume();
          return resolve(null);
        }
        const tmpPath = `${destPath}.tmp`;
        const file = fs.createWriteStream(tmpPath);
        res.pipe(file);
        file.on('finish', () => {
          file.close(() => {
            try { fs.renameSync(tmpPath, destPath); } catch (_) {}
            resolve(destPath);
          });
        });
        file.on('error', () => {
          try { fs.unlinkSync(tmpPath); } catch (_) {}
          resolve(null);
        });
      });
      req.on('error', () => resolve(null));
      req.on('timeout', () => { req.destroy(); resolve(null); });
    });
  }

  async cacheProductImages() {
    try {
      const res = await pool.query(`SELECT DISTINCT image_url FROM items WHERE image_url IS NOT NULL AND image_url <> ''`);
      let cached = 0;
      for (const row of res.rows) {
        const dest = this.getCachedImagePath(row.image_url);
        if (dest && !fs.existsSync(dest)) {
          const saved = await this.downloadImageToCache(row.image_url);
          if (saved) cached++;
        }
      }
      if (cached > 0) this.addLog('info', `Cached ${cached} product image(s) for offline use.`);
      return cached;
    } catch (_) {
      return 0;
    }
  }

  async _pullFromCloudInternal(cloudPool, { onlyIfUsersEmpty = false } = {}) {
    if (onlyIfUsersEmpty) {
      const [uRes, iRes, cRes, oRes, sRes] = await Promise.all([
        pool.query('SELECT COUNT(*)::int AS cnt FROM users').catch(() => ({ rows: [{ cnt: 0 }] })),
        pool.query('SELECT COUNT(*)::int AS cnt FROM items').catch(() => ({ rows: [{ cnt: 0 }] })),
        pool.query('SELECT COUNT(*)::int AS cnt FROM categories').catch(() => ({ rows: [{ cnt: 0 }] })),
        pool.query('SELECT COUNT(*)::int AS cnt FROM orders').catch(() => ({ rows: [{ cnt: 0 }] })),
        pool.query('SELECT COUNT(*)::int AS cnt FROM system_settings').catch(() => ({ rows: [{ cnt: 0 }] }))
      ]);
      const hasUsers = (uRes.rows[0]?.cnt || 0) > 0;
      const hasItems = (iRes.rows[0]?.cnt || 0) > 0;
      const hasCats = (cRes.rows[0]?.cnt || 0) > 0;
      const hasOrders = (oRes.rows[0]?.cnt || 0) > 0;
      const hasSettings = (sRes.rows[0]?.cnt || 0) > 0;
      if (hasUsers && hasItems && hasCats && hasOrders && hasSettings) {
        return { skipped: true, reason: 'Local database already hydrated.' };
      }
    }

    await ensureAlignedSchema(pool, 'Local');
    await this.ensureNeonAligned(cloudPool);

    let pulledCount = 0;
    let skippedLocalNewer = 0;
    const conflicts = [];
    const tableCounts = {};

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      for (const tbl of PULL_TABLES) {
        const tableName = tbl.name;
        const conflictKey = tbl.conflictKey;

        const [cloudColsRes, localColsRes] = await Promise.all([
          cloudPool.query(
            `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1`,
            [tableName]
          ),
          client.query(
            `SELECT column_name, data_type FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1`,
            [tableName]
          )
        ]);

        const cloudCols = cloudColsRes.rows.map(r => r.column_name);
        const localCols = new Set(localColsRes.rows.map(r => r.column_name));
        const localJsonCols = new Set(localColsRes.rows.filter(r => r.data_type === 'json' || r.data_type === 'jsonb').map(r => r.column_name));
        const sharedCols = cloudCols.filter(c => localCols.has(c) && c !== 'synced_at');
        if (!sharedCols.length || !sharedCols.includes(conflictKey)) continue;

        const cloudRowsRes = await cloudPool.query(`SELECT ${sharedCols.join(', ')} FROM ${tableName}`);
        const hasSyncedAt = localCols.has('synced_at');
        const hasUpdatedAt = localCols.has('updated_at') && sharedCols.includes('updated_at');

        // Preload unsynced local timestamps to detect conflicts without overwriting newer local edits
        const localUnsyncedMap = new Map();
        if (hasSyncedAt && hasUpdatedAt) {
          const unsyncedRes = await client.query(
            `SELECT ${conflictKey}, updated_at FROM ${tableName} WHERE synced_at IS NULL OR updated_at > synced_at`
          );
          for (const lr of unsyncedRes.rows) {
            localUnsyncedMap.set(String(lr[conflictKey]), lr.updated_at ? new Date(lr.updated_at).getTime() : 0);
          }
        }

        let tablePulled = 0;
        for (const row of cloudRowsRes.rows) {
          if (tableName === 'system_settings' && ['desktop_sync_config', 'desktop_db_config'].includes(row.key)) {
            continue;
          }
          const keyVal = String(row[conflictKey]);
          if (localUnsyncedMap.has(keyVal)) {
            const localTs = localUnsyncedMap.get(keyVal) || 0;
            const cloudTs = row.updated_at ? new Date(row.updated_at).getTime() : 0;
            if (localTs > cloudTs) {
              skippedLocalNewer++;
              const conflict = {
                table: tableName,
                recordId: keyVal,
                resolution: 'kept_local_newer',
                localUpdatedAt: new Date(localTs).toISOString(),
                cloudUpdatedAt: cloudTs ? new Date(cloudTs).toISOString() : null
              };
              conflicts.push(conflict);
              this.addConflict(conflict);
              continue;
            }
          }

          const placeholders = sharedCols.map((_, idx) => `$${idx + 1}`).join(', ');
          const updates = sharedCols
            .filter(c => c !== conflictKey)
            .map(c => `${c} = EXCLUDED.${c}`)
            .join(', ');
          const values = sharedCols.map(c => (localJsonCols.has(c) && row[c] !== null && row[c] !== undefined ? JSON.stringify(row[c]) : row[c]));
          const setSynced = hasSyncedAt ? ', synced_at = NOW()' : '';
          const whereGuard = hasUpdatedAt
            ? ` WHERE (${tableName}.updated_at IS NULL OR EXCLUDED.updated_at >= ${tableName}.updated_at)`
            : '';

          const res = await client.query(
            `INSERT INTO ${tableName} (${sharedCols.join(', ')}${hasSyncedAt ? ', synced_at' : ''})
             VALUES (${placeholders}${hasSyncedAt ? ', NOW()' : ''})
             ON CONFLICT (${conflictKey}) DO UPDATE SET ${updates || `${conflictKey} = EXCLUDED.${conflictKey}`}${setSynced}${whereGuard}`,
            values
          );
          if (res.rowCount > 0) {
            pulledCount++;
            tablePulled++;
          }
        }

        if (tbl.serial && conflictKey === 'id') {
          await client.query(
            `SELECT setval(pg_get_serial_sequence($1, 'id'), COALESCE((SELECT MAX(id) FROM ${tableName}), 1), true)`,
            [tableName]
          ).catch(() => {});
        }
        const cntRes = await client.query(`SELECT COUNT(*)::int AS cnt FROM ${tableName}`);
        tableCounts[tableName] = { cloud: cloudRowsRes.rows.length, local: cntRes.rows[0]?.cnt || 0, pulled: tablePulled };
      }

      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }

    await this.cacheProductImages();
    if (pulledCount > 0) {
      this.emit('sync-pulled', { pulled: pulledCount, tables: PULL_TABLES.map(t => t.name) });
    }
    this.lastReport = {
      direction: 'pull_neon_to_local',
      at: new Date().toISOString(),
      pulledCount,
      skippedLocalNewer,
      conflicts,
      tableCounts
    };
    return { success: true, pulledCount, skippedLocalNewer, conflicts, tableCounts };
  }

  async _waitForIdle(timeoutMs = 25000) {
    this.manualSyncRequested = true;
    try {
      const start = Date.now();
      while (this.isSyncing && Date.now() - start < timeoutMs) {
        await new Promise(r => setTimeout(r, 150));
      }
      return !this.isSyncing;
    } finally {
      this.manualSyncRequested = false;
    }
  }

  async pullFromCloud({ onlyIfUsersEmpty = false } = {}) {
    const cloudPool = pool.getCloudPool();
    if (!cloudPool) {
      return { success: false, error: 'Cloud PostgreSQL URL not configured.' };
    }

    if (this.isSyncing) {
      const idle = await this._waitForIdle();
      if (!idle) return { skipped: true, reason: 'Sync already in progress' };
    }

    this.isSyncing = true;
    this.config.lastStatus = 'syncing';

    try {
      await cloudPool.query('SELECT 1');
      const result = await this._pullFromCloudInternal(cloudPool, { onlyIfUsersEmpty });
      if (result.skipped) return result;

      this.config.lastSyncAt = new Date().toISOString();
      this.config.lastStatus = 'success';
      this.config.lastError = null;
      this.config.lastSyncedCount = result.pulledCount;
      this.addLog('info', `Pulled ${result.pulledCount} record(s) from Neon -> Local PostgreSQL (${result.conflicts?.length || 0} conflict(s) preserved).`);
      return { ...result, lastSyncAt: this.config.lastSyncAt };
    } catch (err) {
      this.config.lastStatus = 'error';
      this.config.lastError = err.message;
      this.addLog('error', `Neon -> Local pull failed: ${err.message}`);
      return { success: false, error: err.message };
    } finally {
      this.isSyncing = false;
    }
  }

  async pushToCloud({ forceAll = false } = {}) {
    const cloudPool = pool.getCloudPool();
    if (!cloudPool) {
      return { success: false, error: 'Cloud PostgreSQL URL not configured.' };
    }
    if (this.isSyncing) {
      const idle = await this._waitForIdle();
      if (!idle) return { skipped: true, reason: 'Sync already in progress' };
    }

    this.isSyncing = true;
    this.config.lastStatus = 'syncing';
    let pushedCount = 0;
    const conflicts = [];
    const tableCounts = {};

    try {
      await cloudPool.query('SELECT 1');
      await ensureAlignedSchema(pool, 'Local');
      await this.ensureNeonAligned(cloudPool);

      for (const tbl of SYNC_TABLES) {
        if (forceAll) {
          await pool.query(`UPDATE ${tbl} SET synced_at = NULL WHERE synced_at IS NOT NULL`).catch(() => {});
        }
        const pushed = await this._pushTableRows(cloudPool, tbl, 5000);
        pushedCount += pushed;
        const [lCnt, cCnt] = await Promise.all([
          pool.query(`SELECT COUNT(*)::int AS cnt FROM ${tbl}`).catch(() => ({ rows: [{ cnt: 0 }] })),
          cloudPool.query(`SELECT COUNT(*)::int AS cnt FROM ${tbl}`).catch(() => ({ rows: [{ cnt: 0 }] }))
        ]);
        tableCounts[tbl] = { local: lCnt.rows[0]?.cnt || 0, cloud: cCnt.rows[0]?.cnt || 0, pushed };
      }
      pushedCount += await this._pushSystemSettings(cloudPool);

      this.config.lastSyncAt = new Date().toISOString();
      this.config.lastStatus = 'success';
      this.config.lastError = null;
      this.config.lastSyncedCount = pushedCount;
      this.lastReport = {
        direction: 'push_local_to_neon',
        at: this.config.lastSyncAt,
        pushedCount,
        conflicts,
        tableCounts
      };
      await this.updateConfig(this.config);
      this.addLog('info', `Pushed ${pushedCount} record(s) from Local -> Neon PostgreSQL.`);
      return { success: true, pushedCount, conflicts, tableCounts, lastSyncAt: this.config.lastSyncAt };
    } catch (err) {
      this.config.lastStatus = 'error';
      this.config.lastError = err.message;
      this.addLog('error', `Local -> Neon push failed: ${err.message}`);
      return { success: false, error: err.message };
    } finally {
      this.isSyncing = false;
    }
  }

  async runNeonBackup({ reason = 'manual', maxRetries = 1 } = {}) {
    const cloudPool = pool.getCloudPool();
    if (!cloudPool) {
      const errMsg = 'Neon PostgreSQL URL not configured.';
      this.config.lastBackupStatus = 'error';
      this.config.lastBackupError = errMsg;
      return { success: false, error: errMsg };
    }
    if (this.isBackingUp || this.isSyncing) {
      return { skipped: true, reason: 'Backup or sync already in progress' };
    }

    this.isBackingUp = true;
    this.config.lastBackupStatus = 'running';
    let lastErr = null;

    try {
      for (let attempt = 1; attempt <= maxRetries; attempt++) {
        try {
          await cloudPool.query('SELECT 1');
          await ensureAlignedSchema(pool, 'Local');
          await this.ensureNeonAligned(cloudPool);

          let backedUpCount = 0;
          for (const tbl of SYNC_TABLES) {
            backedUpCount += await this._pushTableRows(cloudPool, tbl, 5000);
          }
          backedUpCount += await this._pushSystemSettings(cloudPool);

          const nowIso = new Date().toISOString();
          this.config.lastBackupAt = nowIso;
          this.config.lastBackupDate = this.getLocalDateStamp();
          this.config.nextBackupAt = this.config.neonBackupEnabled ? this.getNextMidnightIso() : null;
          this.config.lastBackupStatus = 'success';
          this.config.lastBackupError = null;
          await this.updateConfig(this.config);
          this.addLog('info', `Neon backup (${reason}) completed: ${backedUpCount} record(s) backed up.`);
          return { success: true, backedUpCount, lastBackupAt: nowIso, nextBackupAt: this.config.nextBackupAt };
        } catch (err) {
          lastErr = err;
          if (attempt < maxRetries) {
            await new Promise(r => setTimeout(r, attempt * 2000));
          }
        }
      }
      throw lastErr || new Error('Neon backup failed');
    } catch (err) {
      this.config.lastBackupStatus = 'error';
      this.config.lastBackupError = err.message;
      this.addLog('error', `Neon backup (${reason}) failed: ${err.message}`);
      return { success: false, error: err.message };
    } finally {
      this.isBackingUp = false;
    }
  }

  async getSyncMetrics() {
    let pendingSyncCount = 0;
    let failedQueueCount = 0;
    try {
      const qRes = await pool.query('SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE retry_count > 0)::int AS failed FROM sync_queue');
      failedQueueCount = qRes.rows[0]?.failed || 0;
      const queueTotal = qRes.rows[0]?.total || 0;
      let unsyncedRows = 0;
      for (const tbl of SYNC_TABLES) {
        const r = await pool.query(
          `SELECT COUNT(*)::int AS cnt FROM ${tbl} WHERE synced_at IS NULL OR updated_at > synced_at`
        ).catch(() => ({ rows: [{ cnt: 0 }] }));
        unsyncedRows += r.rows[0]?.cnt || 0;
      }
      pendingSyncCount = Math.max(unsyncedRows, queueTotal);
    } catch (_) {}
    return { pendingSyncCount, failedQueueCount };
  }

  getStatus() {
    return {
      ...this.config,
      appMode: this.config.appMode || (this.isOnlineSyncEnabled() ? 'live_system' : 'desktop_only'),
      onlineSync: this.isOnlineSyncEnabled(),
      isSyncing: this.isSyncing,
      isBackingUp: this.isBackingUp,
      logs: this.logs,
      conflictLogs: this.conflictLogs,
      lastReport: this.lastReport
    };
  }
}

const syncService = new SyncService();
module.exports = syncService;
