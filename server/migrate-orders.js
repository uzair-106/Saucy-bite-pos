require('dotenv').config();
const pool = require('./db');

async function migrate() {
  try {
    console.log('Adding new columns to orders table...');
    await pool.query(`
      ALTER TABLE orders 
      ADD COLUMN IF NOT EXISTS order_type VARCHAR(50) DEFAULT 'Delivery / Takeaway',
      ADD COLUMN IF NOT EXISTS table_number VARCHAR(50),
      ADD COLUMN IF NOT EXISTS waiter_name VARCHAR(100),
      ADD COLUMN IF NOT EXISTS delivery_boy VARCHAR(100);
    `);
    console.log('Migration successful.');
  } catch (err) {
    console.error('Migration failed:', err);
  } finally {
    pool.end();
  }
}

migrate();
