// Migration to add discount_type and discount_value support
const pool = require('../db');

async function migrate() {
  try {
    await pool.query(`
      ALTER TABLE khata_customer_discounts ADD COLUMN IF NOT EXISTS discount_type VARCHAR(20) DEFAULT 'percent';
      ALTER TABLE khata_customer_discounts ADD COLUMN IF NOT EXISTS discount_value NUMERIC(10, 2) DEFAULT 0;
      ALTER TABLE khata_customer_discounts ADD COLUMN IF NOT EXISTS fixed_discount NUMERIC(10, 2) DEFAULT 0;
      ALTER TABLE khata_customers ADD COLUMN IF NOT EXISTS default_discount_type VARCHAR(20) DEFAULT 'percent';
      UPDATE khata_customer_discounts SET discount_value = discount_percent WHERE (discount_value = 0 OR discount_value IS NULL) AND discount_percent > 0;
    `);
    console.log('✅ Added discount_type & discount_value columns to database.');
    process.exit(0);
  } catch (err) {
    console.error('❌ Migration error:', err);
    process.exit(1);
  }
}

migrate();
