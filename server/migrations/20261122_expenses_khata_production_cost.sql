-- Migration: Expenses, Production Cost & Khata Module Enhancements
-- Date: 2026-11-22

-- 1. Stock table enhancement: enable_auto_deduct
ALTER TABLE stock ADD COLUMN IF NOT EXISTS enable_auto_deduct BOOLEAN DEFAULT true;
ALTER TABLE stock ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();

-- 2. Discount packages table
CREATE TABLE IF NOT EXISTS discount_packages (
  id SERIAL PRIMARY KEY,
  name VARCHAR(150) NOT NULL UNIQUE,
  description TEXT,
  rules JSONB NOT NULL DEFAULT '[]', -- [{ type: 'entire_order'|'category'|'item', target_id, target_name, discount_percent }]
  status VARCHAR(20) DEFAULT 'Active',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 3. Khata Customers table
CREATE TABLE IF NOT EXISTS khata_customers (
  id SERIAL PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  phone VARCHAR(50) NOT NULL,
  address TEXT,
  notes TEXT,
  default_discount NUMERIC(5, 2) DEFAULT 0,
  status VARCHAR(20) DEFAULT 'Active',
  discount_mode VARCHAR(30) DEFAULT 'none', -- 'none', 'custom', 'package'
  discount_package_id INTEGER REFERENCES discount_packages(id) ON DELETE SET NULL,
  total_credit NUMERIC(12, 2) DEFAULT 0,
  total_paid NUMERIC(12, 2) DEFAULT 0,
  balance NUMERIC(12, 2) DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_khata_customers_phone ON khata_customers(phone);
CREATE INDEX IF NOT EXISTS idx_khata_customers_name ON khata_customers(name);

-- 4. Customer-specific discounts table
CREATE TABLE IF NOT EXISTS khata_customer_discounts (
  id SERIAL PRIMARY KEY,
  customer_id INTEGER REFERENCES khata_customers(id) ON DELETE CASCADE,
  applies_to VARCHAR(30) NOT NULL, -- 'entire_order', 'category', 'item'
  category_id INTEGER REFERENCES categories(id) ON DELETE CASCADE,
  item_id INTEGER REFERENCES items(id) ON DELETE CASCADE,
  discount_percent NUMERIC(5, 2) NOT NULL,
  start_date DATE,
  expiry_date DATE,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 5. Orders enhancement for Khata & Discounts
ALTER TABLE orders ADD COLUMN IF NOT EXISTS khata_customer_id INTEGER REFERENCES khata_customers(id) ON DELETE SET NULL;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS discount_details JSONB DEFAULT '{}';

-- 6. Khata Transactions table
CREATE TABLE IF NOT EXISTS khata_transactions (
  id SERIAL PRIMARY KEY,
  customer_id INTEGER REFERENCES khata_customers(id) ON DELETE CASCADE,
  order_id INTEGER REFERENCES orders(id) ON DELETE SET NULL,
  type VARCHAR(30) NOT NULL, -- 'Credit', 'Payment', 'Adjustment'
  amount NUMERIC(12, 2) NOT NULL,
  balance_after NUMERIC(12, 2) NOT NULL DEFAULT 0,
  payment_method VARCHAR(50) DEFAULT 'Cash',
  notes TEXT,
  recorded_by VARCHAR(100),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  is_reversed BOOLEAN DEFAULT false,
  reversed_at TIMESTAMPTZ,
  reversed_by VARCHAR(100),
  reversal_reason TEXT
);

CREATE INDEX IF NOT EXISTS idx_khata_trans_cust ON khata_transactions(customer_id);
CREATE INDEX IF NOT EXISTS idx_khata_trans_created ON khata_transactions(created_at);

-- 7. Expenses Table
CREATE TABLE IF NOT EXISTS expenses (
  id SERIAL PRIMARY KEY,
  category VARCHAR(50) NOT NULL, -- 'Utility', 'Fuel', 'Cylinder', 'Salary', 'Other', 'Production Cost'
  subcategory VARCHAR(100),       -- 'Gas Bill', 'Electricity Bill', 'Internet Bill', 'Other Utility', etc.
  expense_name VARCHAR(200) NOT NULL,
  amount NUMERIC(12, 2) NOT NULL,
  quantity NUMERIC(10, 2) DEFAULT 1,
  billing_period VARCHAR(50),     -- 'YYYY-MM' for recurring utility bills
  expense_date DATE NOT NULL DEFAULT CURRENT_DATE,
  notes TEXT,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  user_name VARCHAR(100),
  reference_id VARCHAR(150),      -- e.g. 'prod_manual_2026-11-22' for idempotency
  is_deleted BOOLEAN DEFAULT false,
  deleted_at TIMESTAMPTZ,
  deleted_by VARCHAR(100),
  edit_history JSONB DEFAULT '[]',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(expense_date);
CREATE INDEX IF NOT EXISTS idx_expenses_cat ON expenses(category);
CREATE UNIQUE INDEX IF NOT EXISTS idx_expenses_reference_unique 
  ON expenses (reference_id) 
  WHERE reference_id IS NOT NULL AND is_deleted = false;

-- 8. Daily Manual Production Consumption Table
CREATE TABLE IF NOT EXISTS daily_production_consumption (
  id SERIAL PRIMARY KEY,
  consumption_date DATE NOT NULL,
  stock_id INTEGER REFERENCES stock(id) ON DELETE CASCADE,
  opening_stock NUMERIC(12, 3) NOT NULL DEFAULT 0,
  added_stock NUMERIC(12, 3) NOT NULL DEFAULT 0,
  remaining_stock NUMERIC(12, 3) NOT NULL DEFAULT 0,
  consumed_quantity NUMERIC(12, 3) NOT NULL DEFAULT 0,
  wastage_quantity NUMERIC(12, 3) NOT NULL DEFAULT 0,
  price_per_unit NUMERIC(12, 2) NOT NULL DEFAULT 0,
  production_cost NUMERIC(12, 2) NOT NULL DEFAULT 0,
  wastage_cost NUMERIC(12, 2) NOT NULL DEFAULT 0,
  total_cost NUMERIC(12, 2) NOT NULL DEFAULT 0,
  is_finalized BOOLEAN DEFAULT false,
  finalized_at TIMESTAMPTZ,
  finalized_by VARCHAR(100),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT uq_consumption_date_stock UNIQUE (consumption_date, stock_id)
);

CREATE INDEX IF NOT EXISTS idx_daily_prod_date ON daily_production_consumption(consumption_date);

-- 9. Insert initial default expense settings
INSERT INTO system_settings (key, value, updated_at)
VALUES (
  'expenses_settings',
  '{
    "enable_salary": true,
    "enable_manual_production_cost": true,
    "enable_auto_production_cost": false,
    "roles_expenses_edit": ["Admin", "Developer"],
    "roles_khata_access": ["Admin", "Operator", "Developer"],
    "roles_khata_manage": ["Admin", "Developer"],
    "roles_discount_manage": ["Admin", "Developer"]
  }'::jsonb,
  NOW()
)
ON CONFLICT (key) DO NOTHING;
