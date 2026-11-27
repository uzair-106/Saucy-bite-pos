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
  'daily_production_consumption'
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
  { name: 'daily_production_consumption', conflictKey: 'id', serial: true }
];

// Incremental pull tables (catalog + orders, ordered by FK dependency)
const INCREMENTAL_PULL_TABLES = [
  { name: 'users', serial: true },
  { name: 'categories', serial: true },
  { name: 'items', serial: true },
  { name: 'stock', serial: true },
  { name: 'recipes', serial: true },
  { name: 'discount_packages', serial: true },
  { name: 'khata_customers', serial: true },
  { name: 'khata_customer_discounts', serial: true },
  { name: 'orders', serial: false },
  { name: 'order_items', serial: false },
  { name: 'transactions', serial: false },
  { name: 'order_item_usage', serial: false },
  { name: 'khata_transactions', serial: false }
];

class SyncService extends EventEmitter {
  constructor() {
    super();
    this.config = {
      onlineSync: true,
      schedule: 'quick', // 'quick' | 'on_connect' | 'hourly' | 'daily' | 'weekly' | 'manual'
      paused: false,
      lastSyncAt: null,
      lastOrderPullAt: null,
      lastStatus: 'idle',
      lastError: null,
      lastSyncedCount: 0
    };
    this.logs = [];
    this.timer = null;
    this.quickPushTimer = null;
    this.isSyncing = false;
    this.initialized = false;
    this.neonAligned = false;
  }

  isOnlineSyncEnabled() {
    return Boolean(this.config.onlineSync && !this.config.paused);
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
    if (newCfg.onlineSync !== undefined) {
      next.onlineSync = Boolean(newCfg.onlineSync);
      next.paused = !next.onlineSync;
      if (next.onlineSync && (!newCfg.schedule && (next.schedule === 'manual' || next.schedule === 'on_connect'))) {
        next.schedule = 'quick';
      }
    } else if (newCfg.paused !== undefined) {
      next.paused = Boolean(newCfg.paused);
      next.onlineSync = !next.paused;
    }
    this.config = next;

    await pool.query(
      `INSERT INTO system_settings (key, value, updated_at)
       VALUES ('desktop_sync_config', $1, NOW())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
      [JSON.stringify(this.config)]
    ).catch(() => {});

    this.applySchedule();
    this.addLog('info', `Mode updated: ${this.isOnlineSyncEnabled() ? 'Online Sync Mode' : 'Desktop-Only Local Mode'} (schedule=${this.config.schedule})`);

    // When switching Online Sync Mode ON, immediately trigger an incremental sync
    if (this.isOnlineSyncEnabled() && (newCfg.onlineSync === true || newCfg.paused === false)) {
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

  applySchedule() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (!this.isOnlineSyncEnabled()) return;

    if (this.config.schedule === 'quick') {
      this.timer = setInterval(() => {
        this.runQuickOrderSync({ reason: 'scheduled:quick' }).catch(() => {});
      }, 5 * 1000);
      return;
    }

    const intervals = {
      on_connect: 15 * 1000,
      hourly: 60 * 60 * 1000,
      daily: 24 * 60 * 60 * 1000,
      weekly: 7 * 24 * 60 * 60 * 1000
    };
    const ms = intervals[this.config.schedule];
    if (ms) {
      this.timer = setInterval(() => {
        this.runSync({ reason: `scheduled:${this.config.schedule}` }).catch(() => {});
      }, ms);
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

  async _pullIncrementalFromCloud(cloudPool) {
    let pulled = 0;
    const changedTables = new Set();
    const since = this.config.lastOrderPullAt
      ? new Date(new Date(this.config.lastOrderPullAt).getTime() - 60000).toISOString()
      : new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();

    for (const { name: tbl, serial } of INCREMENTAL_PULL_TABLES) {
      const [localColsRes, cloudColsRes] = await Promise.all([
        pool.query(`SELECT column_name, data_type FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1`, [tbl]),
        cloudPool.query(`SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1`, [tbl])
      ]);
      const localSet = new Set(localColsRes.rows.map(r => r.column_name));
      const localJsonCols = new Set(localColsRes.rows.filter(r => r.data_type === 'json' || r.data_type === 'jsonb').map(r => r.column_name));
      const cloudCols = cloudColsRes.rows.map(r => r.column_name);
      const sharedCols = cloudCols.filter(c => localSet.has(c) && c !== 'synced_at');
      if (!sharedCols.includes('id')) continue;

      const hasUpdatedAt = cloudCols.includes('updated_at');
      const hasCreatedAt = cloudCols.includes('created_at');
      const timeCol = hasUpdatedAt ? 'updated_at' : (hasCreatedAt ? 'created_at' : null);

      const q = timeCol
        ? `SELECT ${sharedCols.join(', ')} FROM ${tbl} WHERE ${timeCol} >= $1 ORDER BY ${timeCol} ASC LIMIT 200`
        : `SELECT ${sharedCols.join(', ')} FROM ${tbl} ORDER BY id DESC LIMIT 200`;
      const cloudRows = timeCol ? await cloudPool.query(q, [since]) : await cloudPool.query(q);
      const hasLocalUpdated = localSet.has('updated_at');
      const hasLocalSynced = localSet.has('synced_at');

      let tablePulled = 0;
      for (const row of cloudRows.rows) {
        const placeholders = sharedCols.map((_, idx) => `$${idx + 1}`).join(', ');
        const updates = sharedCols.filter(c => c !== 'id').map(c => `${c} = EXCLUDED.${c}`).join(', ');
        const whereGuard = hasLocalUpdated && sharedCols.includes('updated_at')
          ? ` WHERE ${tbl}.updated_at IS NULL OR EXCLUDED.updated_at > ${tbl}.updated_at`
          : '';
        try {
          const res = await pool.query(
            `INSERT INTO ${tbl} (${sharedCols.join(', ')}${hasLocalSynced ? ', synced_at' : ''})
             VALUES (${placeholders}${hasLocalSynced ? ', NOW()' : ''})
             ON CONFLICT (id) DO UPDATE SET ${updates || 'id = EXCLUDED.id'}${hasLocalSynced ? ', synced_at = NOW()' : ''}${whereGuard}`,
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
        if (serial) {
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
        pushed += await this._pushTableRows(cloudPool, tbl, 150);
      }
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
      const [uRes, iRes, cRes] = await Promise.all([
        pool.query('SELECT COUNT(*)::int AS cnt FROM users').catch(() => ({ rows: [{ cnt: 0 }] })),
        pool.query('SELECT COUNT(*)::int AS cnt FROM items').catch(() => ({ rows: [{ cnt: 0 }] })),
        pool.query('SELECT COUNT(*)::int AS cnt FROM categories').catch(() => ({ rows: [{ cnt: 0 }] }))
      ]);
      const hasUsers = (uRes.rows[0]?.cnt || 0) > 0;
      const hasItems = (iRes.rows[0]?.cnt || 0) > 0;
      const hasCats = (cRes.rows[0]?.cnt || 0) > 0;
      if (hasUsers && hasItems && hasCats) {
        return { skipped: true, reason: 'Local database already hydrated.' };
      }
    }

    await this.ensureNeonAligned(cloudPool);

    let pulledCount = 0;
    for (const tbl of PULL_TABLES) {
      const tableName = tbl.name;
      const conflictKey = tbl.conflictKey;

      const [cloudColsRes, localColsRes] = await Promise.all([
        cloudPool.query(
          `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1`,
          [tableName]
        ),
        pool.query(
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

      for (const row of cloudRowsRes.rows) {
        // Never overwrite local desktop sync/db configuration from cloud
        if (tableName === 'system_settings' && ['desktop_sync_config', 'desktop_db_config'].includes(row.key)) {
          continue;
        }
        const placeholders = sharedCols.map((_, idx) => `$${idx + 1}`).join(', ');
        const updates = sharedCols
          .filter(c => c !== conflictKey)
          .map(c => `${c} = EXCLUDED.${c}`)
          .join(', ');
        const values = sharedCols.map(c => (localJsonCols.has(c) && row[c] !== null && row[c] !== undefined ? JSON.stringify(row[c]) : row[c]));
        const setSynced = hasSyncedAt ? ', synced_at = NOW()' : '';

        await pool.query(
          `INSERT INTO ${tableName} (${sharedCols.join(', ')}${hasSyncedAt ? ', synced_at' : ''})
           VALUES (${placeholders}${hasSyncedAt ? ', NOW()' : ''})
           ON CONFLICT (${conflictKey}) DO UPDATE SET ${updates || `${conflictKey} = EXCLUDED.${conflictKey}`}${setSynced}`,
          values
        );
        pulledCount++;
      }

      if (tbl.serial && conflictKey === 'id') {
        await pool.query(
          `SELECT setval(pg_get_serial_sequence($1, 'id'), COALESCE((SELECT MAX(id) FROM ${tableName}), 1), true)`,
          [tableName]
        ).catch(() => {});
      }
    }

    await this.cacheProductImages();
    if (pulledCount > 0) {
      this.emit('sync-pulled', { pulled: pulledCount, tables: PULL_TABLES.map(t => t.name) });
    }
    return { success: true, pulledCount };
  }

  async pullFromCloud({ onlyIfUsersEmpty = false } = {}) {
    const cloudPool = pool.getCloudPool();
    if (!cloudPool) {
      return { success: false, error: 'Cloud PostgreSQL URL not configured.' };
    }

    if (this.isSyncing) {
      return { skipped: true, reason: 'Sync already in progress' };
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
      this.addLog('info', `Pulled ${result.pulledCount} record(s) from Neon -> Local PostgreSQL.`);
      return { success: true, pulledCount: result.pulledCount, lastSyncAt: this.config.lastSyncAt };
    } catch (err) {
      this.config.lastStatus = 'error';
      this.config.lastError = err.message;
      this.addLog('error', `Neon -> Local pull failed: ${err.message}`);
      return { success: false, error: err.message };
    } finally {
      this.isSyncing = false;
    }
  }

  getStatus() {
    return {
      ...this.config,
      onlineSync: this.isOnlineSyncEnabled(),
      isSyncing: this.isSyncing,
      logs: this.logs
    };
  }
}

const syncService = new SyncService();
module.exports = syncService;
