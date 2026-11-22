const pool = require('./db');

async function run() {
  try {
    await pool.query('ALTER TABLE orders RENAME COLUMN waiter_name TO order_taker;');
    console.log('Column renamed successfully');
  } catch (err) {
    console.error('Error renaming column:', err.message);
  } finally {
    pool.end();
  }
}

run();
