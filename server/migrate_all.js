require('dotenv').config();
const { Pool } = require('pg');
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcrypt');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});

async function runMigration() {
  const client = await pool.connect();
  try {
    console.log('🚀 Starting full database migration to new database...');
    console.log(`📡 Connected to: ${process.env.DATABASE_URL ? process.env.DATABASE_URL.split('@')[1] : 'Unknown'}`);

    await client.query('BEGIN');

    // 1. Run schema.sql
    console.log('📋 Step 1: Applying base schema.sql...');
    const schemaSql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
    await client.query(schemaSql);
    console.log('✅ Base schema applied.');

    // 2. Run migrations
    console.log('⚙️ Step 2: Running SQL migrations...');
    const migrationsDir = path.join(__dirname, 'migrations');
    if (fs.existsSync(migrationsDir)) {
      const files = fs.readdirSync(migrationsDir)
        .filter(f => f.endsWith('.sql'))
        .sort((a, b) => {
          if (a.includes('stock_history_and_autodeduct') && b.includes('low_stock_fifo')) return -1;
          if (a.includes('low_stock_fifo') && b.includes('stock_history_and_autodeduct')) return 1;
          return a.localeCompare(b);
        });

      for (const file of files) {
        console.log(`   Running migration: ${file}`);
        const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
        await client.query(sql);
      }
      console.log('✅ All SQL migrations applied.');
    }

    // 3. Ensure system_settings table
    console.log('⚙️ Step 3: Ensuring system_settings table and custom columns...');
    await client.query(`
      CREATE TABLE IF NOT EXISTS system_settings (
        key VARCHAR(100) PRIMARY KEY,
        value JSONB NOT NULL,
        updated_at TIMESTAMP DEFAULT NOW()
      );
    `);

    // Ensure order_taker column in orders
    try {
      await client.query('ALTER TABLE orders RENAME COLUMN waiter_name TO order_taker;');
    } catch (e) {
      // If already renamed or doesn't exist, ignore
    }
    await client.query('ALTER TABLE orders ADD COLUMN IF NOT EXISTS order_taker VARCHAR(100);');

    // Per-size recipe support: add size_label column and unique index
    await client.query('ALTER TABLE recipes ADD COLUMN IF NOT EXISTS size_label VARCHAR(50);');
    await client.query(`
      DO $$ BEGIN
        BEGIN ALTER TABLE recipes DROP CONSTRAINT IF EXISTS recipes_item_id_stock_id_key;
        EXCEPTION WHEN OTHERS THEN NULL; END;
        BEGIN
          CREATE UNIQUE INDEX IF NOT EXISTS recipes_item_stock_size_unique
          ON recipes (item_id, stock_id, COALESCE(size_label, ''));
        EXCEPTION WHEN duplicate_table THEN NULL; END;
      END $$;
    `);

    // 4. Developer user creation
    console.log('👤 Step 4: Creating developer user (uzairshafqat106@gmail.com)...');
    const devPasswordHash = await bcrypt.hash('uzair@106', 10);
    await client.query(
      `INSERT INTO users (username, email, password_hash, role)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (email) DO UPDATE SET password_hash = $3, role = $4`,
      ['uzair', 'uzairshafqat106@gmail.com', devPasswordHash, 'Developer']
    );
    console.log('✅ Developer account successfully created with role Developer.');

    // 5. Default admin user
    console.log('👤 Step 5: Creating admin user (SaucyBite / admin@saucybite.com)...');
    const adminPasswordHash = await bcrypt.hash('dpnjj@130', 10);
    await client.query(
      `INSERT INTO users (username, email, password_hash, role)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (email) DO UPDATE SET password_hash = $3, role = $4`,
      ['SaucyBite', 'admin@saucybite.com', adminPasswordHash, 'Admin']
    );
    console.log('✅ Admin account created.');

    await client.query('COMMIT');
    console.log('🎉 Full schema migration and user setup completed successfully!');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('❌ Migration failed:', err);
    process.exit(1);
  } finally {
    client.release();
    await pool.end();
  }
}

runMigration();
