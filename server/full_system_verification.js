require('dotenv').config();
const pool = require('./db');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');

async function verifyAll() {
  const client = await pool.connect();
  let errors = [];

  console.log('====================================================');
  console.log('🔍 FULL TECHNICAL SYSTEM AUDIT & VERIFICATION');
  console.log('====================================================\n');

  try {
    // 1. Connection & Tables Verification
    console.log('1️⃣ Checking Database & Tables...');
    const tablesRes = await client.query(`
      SELECT table_name 
      FROM information_schema.tables 
      WHERE table_schema = 'public' 
      ORDER BY table_name
    `);
    const existingTables = tablesRes.rows.map(r => r.table_name);
    console.log('   Existing tables:', existingTables.join(', '));

    const expectedTables = [
      'categories', 'daily_closings', 'items', 'order_item_usage',
      'order_items', 'orders', 'recipes', 'shift_closings',
      'stock', 'stock_history', 'stock_waste_history',
      'system_settings', 'transactions', 'users'
    ];

    for (const t of expectedTables) {
      if (!existingTables.includes(t)) {
        errors.push(`Missing table: ${t}`);
      }
    }
    if (errors.length === 0) {
      console.log('   ✅ All 14 expected tables exist in new database.\n');
    }

    // 2. Developer Account Verification
    console.log('2️⃣ Verifying Developer User Account...');
    const devUserRes = await client.query(
      'SELECT id, username, email, password_hash, role FROM users WHERE email = $1',
      ['uzairshafqat106@gmail.com']
    );
    if (devUserRes.rows.length === 0) {
      errors.push('Developer user uzairshafqat106@gmail.com not found');
    } else {
      const dev = devUserRes.rows[0];
      const pwMatches = await bcrypt.compare('uzair@106', dev.password_hash);
      if (!pwMatches) {
        errors.push('Developer password uzair@106 does not match password_hash');
      } else {
        console.log(`   ✅ Developer user verified: id=${dev.id}, email=${dev.email}, role=${dev.role}`);
      }

      if (dev.role !== 'Developer') {
        errors.push(`Developer user has role '${dev.role}', expected 'Developer'`);
      } else {
        console.log('   ✅ Developer role accurately assigned.');
      }

      // Test JWT generation & verification
      const token = jwt.sign(
        { id: dev.id, username: dev.username, email: dev.email, role: dev.role },
        process.env.JWT_SECRET || 'secret',
        { expiresIn: '10d' }
      );
      const decoded = jwt.verify(token, process.env.JWT_SECRET || 'secret');
      console.log(`   ✅ JWT token generation & verification passed (role: ${decoded.role}).\n`);
    }

    // 3. Category & Menu Verification
    console.log('3️⃣ Verifying Categories & Menu Items...');
    const catsRes = await client.query('SELECT * FROM categories ORDER BY id');
    console.log(`   ✅ Categories created: ${catsRes.rows.length}`);
    for (const c of catsRes.rows) {
      const countRes = await client.query('SELECT count(*) FROM items WHERE category_id = $1', [c.id]);
      console.log(`      - [${c.id}] ${c.name}: ${countRes.rows[0].count} items`);
    }

    const itemsRes = await client.query('SELECT id, name, price, image_url, size_options FROM items ORDER BY id');
    console.log(`\n   ✅ Total Menu Items: ${itemsRes.rows.length}`);

    let nonCloudinary = 0;
    let withVariants = 0;
    for (const item of itemsRes.rows) {
      if (!item.image_url || !item.image_url.startsWith('https://res.cloudinary.com/')) {
        nonCloudinary++;
      }
      if (item.size_options && item.size_options.length > 0) {
        withVariants++;
      }
    }
    console.log(`   ✅ Items with Cloudinary CDN permanent URLs: ${itemsRes.rows.length - nonCloudinary} / ${itemsRes.rows.length}`);
    console.log(`   ✅ Items with multi-size variants: ${withVariants}`);
    if (nonCloudinary > 0) {
      errors.push(`${nonCloudinary} items do not have permanent Cloudinary URLs`);
    }

    // 4. Test CRUD Operations on Database
    console.log('\n4️⃣ Testing Complete Database CRUD Operations...');
    // Create Category
    const newCat = await client.query("INSERT INTO categories (name) VALUES ('Test Category') RETURNING *");
    const testCatId = newCat.rows[0].id;
    console.log(`   ✅ CREATE category passed (id: ${testCatId})`);

    // Create Item
    const newItem = await client.query(
      "INSERT INTO items (category_id, name, price, image_url, size_options, status) VALUES ($1, $2, $3, $4, $5, 'Active') RETURNING *",
      [testCatId, 'Test CRUD Item', 99.99, 'https://res.cloudinary.com/test.jpg', ['S:99', 'M:149']]
    );
    const testItemId = newItem.rows[0].id;
    console.log(`   ✅ CREATE item passed (id: ${testItemId})`);

    // Read Item
    const readItem = await client.query('SELECT * FROM items WHERE id = $1', [testItemId]);
    if (readItem.rows.length !== 1) errors.push('READ item failed');
    console.log(`   ✅ READ item passed (name: "${readItem.rows[0].name}")`);

    // Update Item
    const updatedItem = await client.query(
      'UPDATE items SET price = 120.00, name = $1 WHERE id = $2 RETURNING *',
      ['Updated CRUD Item', testItemId]
    );
    console.log(`   ✅ UPDATE item passed (price: ${updatedItem.rows[0].price})`);

    // Create Order & Order Item
    const newOrder = await client.query(
      `INSERT INTO orders (subtotal, tax, grand_total, status, customer_name, customer_phone, order_type)
       VALUES (120.00, 0, 120.00, 'Pending', 'Test Customer', '03001234567', 'Dine-in') RETURNING *`
    );
    const testOrderId = newOrder.rows[0].id;
    console.log(`   ✅ CREATE order passed (id: ${testOrderId})`);

    const newOrderItem = await client.query(
      'INSERT INTO order_items (order_id, item_id, item_name, qty, unit_price) VALUES ($1, $2, $3, 1, 120.00) RETURNING *',
      [testOrderId, testItemId, 'Updated CRUD Item']
    );
    console.log(`   ✅ CREATE order_item passed (id: ${newOrderItem.rows[0].id})`);

    // Create Transaction
    const newTxn = await client.query(
      'INSERT INTO transactions (order_id, payment_method, amount) VALUES ($1, $2, $3) RETURNING *',
      [testOrderId, 'Cash', 120.00]
    );
    console.log(`   ✅ CREATE transaction passed (id: ${newTxn.rows[0].id})`);

    // Delete test records (cleanup)
    await client.query('DELETE FROM transactions WHERE id = $1', [newTxn.rows[0].id]);
    await client.query('DELETE FROM order_items WHERE id = $1', [newOrderItem.rows[0].id]);
    await client.query('DELETE FROM orders WHERE id = $1', [testOrderId]);
    await client.query('DELETE FROM items WHERE id = $1', [testItemId]);
    await client.query('DELETE FROM categories WHERE id = $1', [testCatId]);
    console.log('   ✅ DELETE & Cleanup test records passed.');

    console.log('\n====================================================');
    if (errors.length === 0) {
      console.log('🎯 ALL VERIFICATION CHECKS PASSED PERFECTLY!');
    } else {
      console.log('⚠️ ERRORS FOUND:', errors);
    }
    console.log('====================================================');
  } catch (err) {
    console.error('❌ Verification failed with exception:', err);
    process.exit(1);
  } finally {
    client.release();
    await pool.end();
  }
}

verifyAll();
