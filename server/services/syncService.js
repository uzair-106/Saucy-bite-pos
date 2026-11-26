const pool = require('../db');

// Tables included in idempotent Local -> Cloud sync (ordered by dependency)
const SYNC_TABLES = [
  'categories',
  'items',
  'stock',
  'discount_packages',
  'khata_customers',
  'orders',
  'order_items',
  'khata_transactions',
  'expenses',
  'closings'
];

class SyncService {
  constructor() {
    this.config = {
      schedule: 'on_connect', // 'on_connect' | 'hourly' | 'daily' | 'weekly' | 'manual'
      paused: false,
      lastSyncAt: null,
      lastStatus: 'idle',
      lastError: null,
      lastSyncedCount: 0
    };
    this.logs = [];
    this.timer = null;
    this.isSyncing = false;
    this.initialized = false;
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

  async init() {
    if (this.initialized) return;
    try {
      // Ensure sync tracking columns exist idempotently without altering existing behavior
      for (const tbl of SYNC_TABLES) {
        await pool.query(`ALTER TABLE ${tbl} ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW()`).catch(() => {});
        await pool.query(`ALTER TABLE ${tbl} ADD COLUMN IF NOT EXISTS synced_at TIMESTAMPTZ`).catch(() => {});
        await pool.query(`ALTER TABLE ${tbl} ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN DEFAULT false`).catch(() => {});
      }

      await pool.query(`
        CREATE TABLE IF NOT EXISTS sync_queue (
          id SERIAL PRIMARY KEY,
          table_name VARCHAR(100) NOT NULL,
          record_id INTEGER NOT NULL,
          action VARCHAR(20) NOT NULL DEFAULT 'UPSERT',
          retry_count INTEGER NOT NULL DEFAULT 0,
          last_error TEXT,
          created_at TIMESTAMPTZ DEFAULT NOW(),
          UNIQUE (table_name, record_id)
        )
      `);

      const savedCfg = await pool.query("SELECT value FROM system_settings WHERE key = 'desktop_sync_config'");
      if (savedCfg.rows[0]?.value) {
        this.config = { ...this.config, ...savedCfg.rows[0].value };
      }

      this.initialized = true;
      this.applySchedule();
      this.addLog('info', `SyncService initialized (schedule=${this.config.schedule}, paused=${this.config.paused})`);
    } catch (err) {
      this.addLog('warn', `SyncService init warning: ${err.message}`);
    }
  }

  async updateConfig(newCfg) {
    this.config = { ...this.config, ...newCfg };
    await pool.query(
      `INSERT INTO system_settings (key, value, updated_at)
       VALUES ('desktop_sync_config', $1, NOW())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
      [JSON.stringify(this.config)]
    ).catch(() => {});
    this.applySchedule();
    this.addLog('info', `Sync config updated: schedule=${this.config.schedule}, paused=${this.config.paused}`);
    return this.config;
  }

  applySchedule() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.config.paused) return;

    const intervals = {
      on_connect: 2 * 60 * 1000, // poll connectivity every 2 min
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

  async runSync({ reason = 'manual' } = {}) {
    if (this.config.paused && reason !== 'manual') {
      return { skipped: true, reason: 'Sync is paused' };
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

      for (const tbl of SYNC_TABLES) {
        // Fetch rows modified since last sync (or never synced)
        const unsynced = await pool.query(
          `SELECT * FROM ${tbl}
           WHERE synced_at IS NULL OR updated_at > synced_at
           ORDER BY id ASC
           LIMIT 200`
        );

        for (const row of unsynced.rows) {
          const cols = Object.keys(row).filter(c => c !== 'synced_at');
          const placeholders = cols.map((_, idx) => `$${idx + 1}`).join(', ');
          const updates = cols
            .filter(c => c !== 'id')
            .map(c => `${c} = EXCLUDED.${c}`)
            .join(', ');

          const values = cols.map(c => row[c]);
          try {
            await cloudPool.query(
              `INSERT INTO ${tbl} (${cols.join(', ')})
               VALUES (${placeholders})
               ON CONFLICT (id) DO UPDATE SET ${updates || 'id = EXCLUDED.id'}`,
              values
            );
            await pool.query(`UPDATE ${tbl} SET synced_at = NOW() WHERE id = $1`, [row.id]);
            await pool.query('DELETE FROM sync_queue WHERE table_name = $1 AND record_id = $2', [tbl, row.id]).catch(() => {});
            syncedCount++;
          } catch (rowErr) {
            await pool.query(
              `INSERT INTO sync_queue (table_name, record_id, action, retry_count, last_error)
               VALUES ($1, $2, 'UPSERT', 1, $3)
               ON CONFLICT (table_name, record_id)
               DO UPDATE SET retry_count = sync_queue.retry_count + 1, last_error = EXCLUDED.last_error`,
              [tbl, row.id, rowErr.message]
            ).catch(() => {});
          }
        }
      }

      this.config.lastSyncAt = new Date().toISOString();
      this.config.lastStatus = 'success';
      this.config.lastError = null;
      this.config.lastSyncedCount = syncedCount;
      await this.updateConfig(this.config);
      this.addLog('info', `Sync (${reason}) completed: ${syncedCount} record(s) upserted.`);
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

  getStatus() {
    return {
      ...this.config,
      isSyncing: this.isSyncing,
      logs: this.logs
    };
  }
}

const syncService = new SyncService();
module.exports = syncService;
