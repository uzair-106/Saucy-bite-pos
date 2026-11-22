require('dotenv').config();
const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

async function updateDB() {
  try {
    const oldUrl = 'https://images.unsplash.com/photo-1511689660979-10d2b1eccbbc?w=300';
    const newUrl = 'https://images.unsplash.com/photo-1590947132387-155cc02f3212?w=300';
    const res = await pool.query('UPDATE items SET image_url = $1 WHERE image_url = $2', [newUrl, oldUrl]);
    console.log(`Updated ${res.rowCount} item(s).`);
  } catch (err) {
    console.error(err);
  } finally {
    await pool.end();
  }
}

updateDB();
