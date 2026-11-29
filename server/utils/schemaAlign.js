const crypto = require('crypto');

/**
 * Ensures database schema, columns, UUID order/transaction keys, order_number,
 * and sync tracking columns are 100% aligned on a given PostgreSQL pool.
 * Safe and idempotent to run on both Local PostgreSQL and Neon PostgreSQL.
 */
async function ensureAlignedSchema(targetPool, label = 'DB') {
  if (!targetPool) return;
  const client = await targetPool.connect();
  try {
    await client.query('BEGIN');

    // Ensure pgcrypto for gen_random_uuid()
    await client.query(`DO $$ BEGIN CREATE EXTENSION IF NOT EXISTS pgcrypto; EXCEPTION WHEN OTHERS THEN NULL; END $$;`);

    // Base order columns
    await client.query('ALTER TABLE orders ADD COLUMN IF NOT EXISTS client_order_id UUID UNIQUE');
    await client.query('ALTER TABLE orders ADD COLUMN IF NOT EXISTS delay_alert_dismissed BOOLEAN DEFAULT FALSE');
    await client.query('ALTER TABLE orders ADD COLUMN IF NOT EXISTS order_number VARCHAR(50)');
    await client.query("ALTER TABLE orders ADD COLUMN IF NOT EXISTS order_source VARCHAR(10) DEFAULT 'W'");
    await client.query(`
      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='orders' AND column_name='waiter_name') THEN
          ALTER TABLE orders RENAME COLUMN waiter_name TO order_taker;
        END IF;
      END $$;
    `);

    // Stock columns & constraints
    await client.query('ALTER TABLE stock ADD COLUMN IF NOT EXISTS low_stock_threshold NUMERIC(10,3) DEFAULT 0');
    await client.query('ALTER TABLE stock ADD COLUMN IF NOT EXISTS low_stock_at TIMESTAMP');
    await client.query('ALTER TABLE stock ADD COLUMN IF NOT EXISTS is_dismissed BOOLEAN DEFAULT FALSE');
    await client.query(`
      DO $$ BEGIN
        BEGIN ALTER TABLE stock DROP CONSTRAINT IF EXISTS stock_quantity_non_negative;
        EXCEPTION WHEN undefined_object THEN NULL; END;
      END $$;
    `);

    // System settings
    await client.query(`
      CREATE TABLE IF NOT EXISTS system_settings (
        key VARCHAR(100) PRIMARY KEY,
        value JSONB NOT NULL,
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
    await client.query('ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW()');

    // Local Network Mobile Access tables (Desktop Only LAN pairing & devices)
    await client.query(`
      CREATE TABLE IF NOT EXISTS mobile_pairing_tokens (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        token_hash TEXT UNIQUE NOT NULL,
        created_by INTEGER,
        expires_at TIMESTAMPTZ NOT NULL,
        revoked BOOLEAN DEFAULT FALSE,
        created_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
    await client.query(`
      CREATE TABLE IF NOT EXISTS mobile_devices (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        device_name VARCHAR(120) NOT NULL,
        device_type VARCHAR(60) DEFAULT 'Mobile Browser',
        device_secret_hash TEXT NOT NULL,
        assigned_user_id INTEGER,
        assigned_username VARCHAR(100),
        assigned_role VARCHAR(50),
        ip_address VARCHAR(64),
        printer_config JSONB DEFAULT '{}'::jsonb,
        status VARCHAR(30) DEFAULT 'paired',
        is_connected BOOLEAN DEFAULT FALSE,
        last_active_at TIMESTAMPTZ DEFAULT NOW(),
        paired_at TIMESTAMPTZ DEFAULT NOW(),
        revoked_at TIMESTAMPTZ
      )
    `);

    // Per-size recipes & stock deduction flags
    await client.query('ALTER TABLE items ADD COLUMN IF NOT EXISTS deduct_stock BOOLEAN DEFAULT true');
    await client.query('ALTER TABLE recipes ADD COLUMN IF NOT EXISTS size_label VARCHAR(50)');
    await client.query('ALTER TABLE recipes ADD COLUMN IF NOT EXISTS deduct_stock BOOLEAN DEFAULT true');
    await client.query(`
      DO $$ BEGIN
        BEGIN ALTER TABLE recipes DROP CONSTRAINT IF EXISTS recipes_item_id_stock_id_key;
        EXCEPTION WHEN OTHERS THEN NULL; END;
        BEGIN
          CREATE UNIQUE INDEX recipes_item_stock_size_unique
          ON recipes (item_id, stock_id, COALESCE(size_label, ''));
        EXCEPTION WHEN duplicate_table THEN NULL; END;
      END $$;
    `);

    // Stock history FIFO column & index
    await client.query('ALTER TABLE stock_history ADD COLUMN IF NOT EXISTS remaining_quantity NUMERIC(10,3)');
    await client.query(`
      DO $$ BEGIN
        CREATE INDEX IF NOT EXISTS idx_stock_history_remaining
        ON stock_history (stock_id, remaining_quantity)
        WHERE remaining_quantity > 0;
      EXCEPTION WHEN OTHERS THEN NULL; END $$;
    `);

    // Khata discount columns
    await client.query("ALTER TABLE khata_customers ADD COLUMN IF NOT EXISTS default_discount_type VARCHAR(20) DEFAULT 'percent'");
    await client.query("ALTER TABLE khata_customer_discounts ADD COLUMN IF NOT EXISTS discount_type VARCHAR(20) DEFAULT 'percent'");
    await client.query('ALTER TABLE khata_customer_discounts ADD COLUMN IF NOT EXISTS discount_value NUMERIC(10,2) DEFAULT 0');
    await client.query('ALTER TABLE khata_customer_discounts ADD COLUMN IF NOT EXISTS fixed_discount NUMERIC(10,2) DEFAULT 0');

    // Ensure order_item_usage exists before UUID migration (orders.id / order_items.id may still be integer on older local DBs)
    await client.query(`
      CREATE TABLE IF NOT EXISTS order_item_usage (
        id SERIAL PRIMARY KEY,
        order_item_id INTEGER,
        stock_history_id INTEGER,
        quantity_used NUMERIC(10,3) NOT NULL,
        cost_at_time NUMERIC(12,2) NOT NULL,
        created_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);

    // Check if orders.id is still integer -> migrate orders, order_items, transactions, order_item_usage, khata_transactions to UUID
    const ordTypeRes = await client.query(
      "SELECT data_type FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'orders' AND column_name = 'id'"
    );
    const ordType = ordTypeRes.rows[0]?.data_type;

    if (ordType && ordType !== 'uuid') {
      console.log(`🔄 [${label}] Migrating orders & child tables to conflict-free UUID primary keys...`);

      // Drop dependent foreign keys first
      await client.query('ALTER TABLE order_items DROP CONSTRAINT IF EXISTS order_items_order_id_fkey');
      await client.query('ALTER TABLE transactions DROP CONSTRAINT IF EXISTS transactions_order_id_fkey');
      await client.query('ALTER TABLE khata_transactions DROP CONSTRAINT IF EXISTS khata_transactions_order_id_fkey');
      await client.query('ALTER TABLE order_item_usage DROP CONSTRAINT IF EXISTS order_item_usage_order_item_id_fkey');

      // 1. Add UUID columns
      await client.query('ALTER TABLE orders ADD COLUMN IF NOT EXISTS uuid_id UUID');
      await client.query(`
        UPDATE orders
        SET uuid_id = COALESCE(
          client_order_id,
          ('00000000-0000-4000-8000-' || LPAD(id::text, 12, '0'))::uuid
        )
        WHERE uuid_id IS NULL
      `);

      await client.query('ALTER TABLE order_items ADD COLUMN IF NOT EXISTS uuid_id UUID');
      await client.query('ALTER TABLE order_items ADD COLUMN IF NOT EXISTS uuid_order_id UUID');
      await client.query(`
        UPDATE order_items oi
        SET uuid_id = ('00000000-0000-4001-8000-' || LPAD(oi.id::text, 12, '0'))::uuid,
            uuid_order_id = o.uuid_id
        FROM orders o
        WHERE oi.order_id = o.id
      `);
      await client.query(`
        UPDATE order_items
        SET uuid_id = ('00000000-0000-4001-8000-' || LPAD(id::text, 12, '0'))::uuid
        WHERE uuid_id IS NULL
      `);

      await client.query('ALTER TABLE transactions ADD COLUMN IF NOT EXISTS uuid_id UUID');
      await client.query('ALTER TABLE transactions ADD COLUMN IF NOT EXISTS uuid_order_id UUID');
      await client.query(`
        UPDATE transactions t
        SET uuid_id = ('00000000-0000-4002-8000-' || LPAD(t.id::text, 12, '0'))::uuid,
            uuid_order_id = o.uuid_id
        FROM orders o
        WHERE t.order_id = o.id
      `);
      await client.query(`
        UPDATE transactions
        SET uuid_id = ('00000000-0000-4002-8000-' || LPAD(id::text, 12, '0'))::uuid
        WHERE uuid_id IS NULL
      `);

      await client.query('ALTER TABLE order_item_usage ADD COLUMN IF NOT EXISTS uuid_id UUID');
      await client.query('ALTER TABLE order_item_usage ADD COLUMN IF NOT EXISTS uuid_order_item_id UUID');
      await client.query(`
        UPDATE order_item_usage u
        SET uuid_id = ('00000000-0000-4003-8000-' || LPAD(u.id::text, 12, '0'))::uuid,
            uuid_order_item_id = oi.uuid_id
        FROM order_items oi
        WHERE u.order_item_id = oi.id
      `);
      await client.query(`
        UPDATE order_item_usage
        SET uuid_id = ('00000000-0000-4003-8000-' || LPAD(id::text, 12, '0'))::uuid
        WHERE uuid_id IS NULL
      `);

      await client.query('ALTER TABLE khata_transactions ADD COLUMN IF NOT EXISTS uuid_id UUID');
      await client.query('ALTER TABLE khata_transactions ADD COLUMN IF NOT EXISTS uuid_order_id UUID');
      await client.query(`
        UPDATE khata_transactions kt
        SET uuid_id = ('00000000-0000-4004-8000-' || LPAD(kt.id::text, 12, '0'))::uuid,
            uuid_order_id = o.uuid_id
        FROM orders o
        WHERE kt.order_id = o.id
      `);
      await client.query(`
        UPDATE khata_transactions
        SET uuid_id = ('00000000-0000-4004-8000-' || LPAD(id::text, 12, '0'))::uuid
        WHERE uuid_id IS NULL
      `);

      // 2. Swap columns for orders
      await client.query('ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_pkey CASCADE');
      await client.query('ALTER TABLE orders DROP COLUMN id');
      await client.query('ALTER TABLE orders RENAME COLUMN uuid_id TO id');
      await client.query('ALTER TABLE orders ALTER COLUMN id SET NOT NULL');
      await client.query('ALTER TABLE orders ALTER COLUMN id SET DEFAULT gen_random_uuid()');
      await client.query('ALTER TABLE orders ADD PRIMARY KEY (id)');

      // 3. Swap columns for order_items
      await client.query('ALTER TABLE order_items DROP CONSTRAINT IF EXISTS order_items_pkey CASCADE');
      await client.query('ALTER TABLE order_items DROP COLUMN id');
      await client.query('ALTER TABLE order_items RENAME COLUMN uuid_id TO id');
      await client.query('ALTER TABLE order_items ALTER COLUMN id SET NOT NULL');
      await client.query('ALTER TABLE order_items ALTER COLUMN id SET DEFAULT gen_random_uuid()');
      await client.query('ALTER TABLE order_items ADD PRIMARY KEY (id)');
      await client.query('ALTER TABLE order_items DROP COLUMN order_id');
      await client.query('ALTER TABLE order_items RENAME COLUMN uuid_order_id TO order_id');
      await client.query('ALTER TABLE order_items ADD CONSTRAINT order_items_order_id_fkey FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE');

      // 4. Swap columns for transactions
      await client.query('ALTER TABLE transactions DROP CONSTRAINT IF EXISTS transactions_pkey CASCADE');
      await client.query('ALTER TABLE transactions DROP COLUMN id');
      await client.query('ALTER TABLE transactions RENAME COLUMN uuid_id TO id');
      await client.query('ALTER TABLE transactions ALTER COLUMN id SET NOT NULL');
      await client.query('ALTER TABLE transactions ALTER COLUMN id SET DEFAULT gen_random_uuid()');
      await client.query('ALTER TABLE transactions ADD PRIMARY KEY (id)');
      await client.query('ALTER TABLE transactions DROP COLUMN order_id');
      await client.query('ALTER TABLE transactions RENAME COLUMN uuid_order_id TO order_id');
      await client.query('ALTER TABLE transactions ADD CONSTRAINT transactions_order_id_fkey FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE');

      // 5. Swap columns for order_item_usage
      await client.query('ALTER TABLE order_item_usage DROP CONSTRAINT IF EXISTS order_item_usage_pkey CASCADE');
      await client.query('ALTER TABLE order_item_usage DROP COLUMN id');
      await client.query('ALTER TABLE order_item_usage RENAME COLUMN uuid_id TO id');
      await client.query('ALTER TABLE order_item_usage ALTER COLUMN id SET NOT NULL');
      await client.query('ALTER TABLE order_item_usage ALTER COLUMN id SET DEFAULT gen_random_uuid()');
      await client.query('ALTER TABLE order_item_usage ADD PRIMARY KEY (id)');
      await client.query('ALTER TABLE order_item_usage DROP COLUMN order_item_id');
      await client.query('ALTER TABLE order_item_usage RENAME COLUMN uuid_order_item_id TO order_item_id');
      await client.query('ALTER TABLE order_item_usage ADD CONSTRAINT order_item_usage_order_item_id_fkey FOREIGN KEY (order_item_id) REFERENCES order_items(id) ON DELETE CASCADE');

      // 6. Swap columns for khata_transactions
      await client.query('ALTER TABLE khata_transactions DROP CONSTRAINT IF EXISTS khata_transactions_pkey CASCADE');
      await client.query('ALTER TABLE khata_transactions DROP COLUMN id');
      await client.query('ALTER TABLE khata_transactions RENAME COLUMN uuid_id TO id');
      await client.query('ALTER TABLE khata_transactions ALTER COLUMN id SET NOT NULL');
      await client.query('ALTER TABLE khata_transactions ALTER COLUMN id SET DEFAULT gen_random_uuid()');
      await client.query('ALTER TABLE khata_transactions ADD PRIMARY KEY (id)');
      await client.query('ALTER TABLE khata_transactions DROP COLUMN order_id');
      await client.query('ALTER TABLE khata_transactions RENAME COLUMN uuid_order_id TO order_id');
      await client.query('ALTER TABLE khata_transactions ADD CONSTRAINT khata_transactions_order_id_fkey FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE SET NULL');

      console.log(`✅ [${label}] Migrated orders & child tables to UUID primary keys.`);
    }

    // Backfill order_number on existing orders that don't have one yet
    await client.query(`
      UPDATE orders
      SET order_number = COALESCE(slip_number::text, SUBSTRING(id::text FROM 1 FOR 6)) || '-' || COALESCE(order_source, 'W')
      WHERE order_number IS NULL
    `);

    // Ensure sync tracking columns exist on all synced tables
    const syncTables = [
      'users', 'categories', 'items', 'stock', 'recipes', 'discount_packages',
      'khata_customers', 'khata_customer_discounts', 'orders', 'order_items',
      'transactions', 'order_item_usage', 'stock_history', 'stock_waste_history',
      'khata_transactions', 'expenses', 'daily_closings', 'shift_closings',
      'daily_production_consumption', 'saved_orders'
    ];
    for (const tbl of syncTables) {
      await client.query(`
        DO $$ BEGIN
          IF to_regclass('public.${tbl}') IS NOT NULL THEN
            ALTER TABLE ${tbl} ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();
            ALTER TABLE ${tbl} ADD COLUMN IF NOT EXISTS synced_at TIMESTAMPTZ;
            ALTER TABLE ${tbl} ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN DEFAULT false;
          END IF;
        END $$;
      `);
    }

    // Ensure sync_queue exists and record_id is TEXT (supports both integer and UUID IDs)
    await client.query(`
      CREATE TABLE IF NOT EXISTS sync_queue (
        id SERIAL PRIMARY KEY,
        table_name VARCHAR(100) NOT NULL,
        record_id TEXT NOT NULL,
        action VARCHAR(20) NOT NULL DEFAULT 'UPSERT',
        retry_count INTEGER NOT NULL DEFAULT 0,
        last_error TEXT,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        UNIQUE (table_name, record_id)
      )
    `);
    await client.query(`
      DO $$ BEGIN
        IF EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'sync_queue' AND column_name = 'record_id' AND data_type <> 'text'
        ) THEN
          ALTER TABLE sync_queue ALTER COLUMN record_id TYPE TEXT USING record_id::text;
        END IF;
      END $$;
    `);

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.warn(`⚠️ [${label}] Schema alignment warning:`, err.message);
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { ensureAlignedSchema };
