require('dotenv').config();
const pool = require('./db');

async function migrate() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    
    // Create daily_closings table
    await client.query(`
      CREATE TABLE IF NOT EXISTS daily_closings (
        id SERIAL PRIMARY KEY,
        closed_by VARCHAR(100),
        total_sales NUMERIC(10, 2) DEFAULT 0,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
    `);

    // Create shift_closings table
    await client.query(`
      CREATE TABLE IF NOT EXISTS shift_closings (
        id SERIAL PRIMARY KEY,
        username VARCHAR(100) NOT NULL,
        start_time TIMESTAMPTZ NOT NULL,
        end_time TIMESTAMPTZ NOT NULL,
        total_sales NUMERIC(10, 2) DEFAULT 0,
        total_orders INTEGER DEFAULT 0,
        cash_sales NUMERIC(10, 2) DEFAULT 0,
        online_sales NUMERIC(10, 2) DEFAULT 0,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
    `);

    await client.query('COMMIT');
    console.log('Successfully created daily_closings and shift_closings tables.');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Error during migration:', err);
  } finally {
    client.release();
    pool.end();
  }
}

migrate();
