require('dotenv').config();
const pool = require('./db');

async function fixDeveloperRole() {
  try {
    const res = await pool.query(
      "UPDATE users SET role = 'Developer' WHERE LOWER(email) = 'uzairshafqat106@gmail.com' OR LOWER(username) = 'uzair' RETURNING id, username, email, role"
    );
    console.log('✅ Developer role updated successfully:', res.rows);
  } catch (err) {
    console.error('❌ Error updating developer role:', err.message);
  } finally {
    await pool.end();
  }
}

fixDeveloperRole();
