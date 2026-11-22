require('dotenv').config();
const pool = require('./db');

async function seedDefaultTables() {
  const client = await pool.connect();
  try {
    const existingTables = await client.query("SELECT value FROM system_settings WHERE key = 'restaurant_tables'");
    if (existingTables.rows.length === 0) {
      const defaultTables = [
        { id: 't-1', name: 'Table 1', capacity: 4, floor: 'Main Hall', orderIndex: 1 },
        { id: 't-2', name: 'Table 2', capacity: 4, floor: 'Main Hall', orderIndex: 2 },
        { id: 't-3', name: 'Table 3', capacity: 2, floor: 'Main Hall', orderIndex: 3 },
        { id: 't-4', name: 'Table 4', capacity: 6, floor: 'Main Hall', orderIndex: 4 },
        { id: 't-5', name: 'Table 5', capacity: 4, floor: 'Main Hall', orderIndex: 5 },
        { id: 't-6', name: 'Table 6', capacity: 4, floor: 'Main Hall', orderIndex: 6 },
        { id: 't-7', name: 'Table 7', capacity: 8, floor: 'Family Section', orderIndex: 7 },
        { id: 't-8', name: 'Table 8', capacity: 2, floor: 'Main Hall', orderIndex: 8 },
        { id: 't-9', name: 'Table 9', capacity: 4, floor: 'Main Hall', orderIndex: 9 },
        { id: 't-10', name: 'Table 10', capacity: 6, floor: 'Family Section', orderIndex: 10 }
      ];
      await client.query(
        "INSERT INTO system_settings (key, value, updated_at) VALUES ('restaurant_tables', $1, NOW())",
        [JSON.stringify(defaultTables)]
      );
      console.log('✅ Default tables seeded into system_settings.');
    } else {
      console.log('ℹ️ restaurant_tables already exists in system_settings.');
    }

    const existingSettings = await client.query("SELECT value FROM system_settings WHERE key = 'table_selection_settings'");
    if (existingSettings.rows.length === 0) {
      await client.query(
        "INSERT INTO system_settings (key, value, updated_at) VALUES ('table_selection_settings', $1, NOW())",
        [JSON.stringify({ enabled: true })]
      );
      console.log('✅ Table selection settings initialized (enabled: true).');
    } else {
      console.log('ℹ️ table_selection_settings already exists in system_settings.');
    }
  } catch (err) {
    console.error('Error seeding default tables:', err);
  } finally {
    client.release();
    await pool.end();
  }
}

seedDefaultTables();
