const pool = require('./db');

const categories = [
  'Appetizer',
  'Sandwich',
  'Pasta',
  'Midnight Deals',
  'Burgers',
  'Fries',
  'Cold Drink'
];

const items = [
  // Appetizer
  { category: 'Appetizer', name: 'Oven Baked Wings (6 Pcs)', price: 390 },
  { category: 'Appetizer', name: 'Oven Baked Wings (12 Pcs)', price: 710 },
  { category: 'Appetizer', name: 'Crispy Wings (6 Pcs)', price: 450 },
  { category: 'Appetizer', name: 'Crispy Wings (12 Pcs)', price: 840 },
  { category: 'Appetizer', name: 'Crispy Nuggets (6 Pcs)', price: 330 },
  { category: 'Appetizer', name: 'Crispy Nuggets (12 Pcs)', price: 610 },
  { category: 'Appetizer', name: 'Cheese Sticks (4 Pcs)', price: 470 },
  { category: 'Appetizer', name: 'Kebab Sticks (4 Pcs)', price: 450 },
  { category: 'Appetizer', name: 'Behari Rolls', price: 640 },
  { category: 'Appetizer', name: 'Peri Peri Rolls', price: 640 },
  { category: 'Appetizer', name: 'Malai Boti Rolls', price: 690 },
  { category: 'Appetizer', name: 'T & T Special Platter', price: 950 },
  { category: 'Appetizer', name: 'Malai Boti Platter', price: 1000 },
  { category: 'Appetizer', name: 'Crispy Wings Platter', price: 950 },
  
  // Sandwich
  { category: 'Sandwich', name: 'T & T Special Sandwich', price: 780 },
  { category: 'Sandwich', name: 'Super Supreme Sandwich', price: 750 },
  { category: 'Sandwich', name: 'Turkish Donor Sandwich', price: 700 },
  { category: 'Sandwich', name: 'Malai Boti Sandwich', price: 750 },
  
  // Pasta
  { category: 'Pasta', name: 'F1 Pasta (all Flavours)', price: 520 },
  { category: 'Pasta', name: 'T & T Special Pasta', price: 850 },
  { category: 'Pasta', name: 'Flaming Pasta', price: 850 },
  { category: 'Pasta', name: 'Crunchy Zinger Pasta', price: 850 },
  
  // Midnight Deals
  { category: 'Midnight Deals', name: 'DEAL 1 (1 small Pizza, 345ml Drink)', price: 570 },
  { category: 'Midnight Deals', name: 'DEAL 2 (1 small Pizza, F1 Pasta, 500ml Drink)', price: 1060 },
  { category: 'Midnight Deals', name: 'DEAL 3 (1 Reg. Pizza, Traditional Flavor, 1 Drink 1 Ltr)', price: 1190 },
  { category: 'Midnight Deals', name: 'DEAL 4 (1 Large Special Pizza, 1 Drink 1.5 Ltr)', price: 1680 },
  { category: 'Midnight Deals', name: 'DEAL 5 (1 Large Pizza, 1 Pasta(F2), 1 Drink 1.5 Ltr)', price: 2440 },
  { category: 'Midnight Deals', name: 'DEAL 6 (2 Large Special Pizzas, 1 Drink 1.5 Ltr)', price: 3280 },
  { category: 'Midnight Deals', name: 'SQUARE (1 Square Pizza, 1 Drink 1.5 Ltr)', price: 2160 },
  { category: 'Midnight Deals', name: 'Chaska (1 Pasta F2, 6 Pcs Wings, 1 Drink 500ml)', price: 1230 },
  { category: 'Midnight Deals', name: 'Mega Deal (3 Large Special Pizzas, 2 Drink 1.5 Ltr)', price: 4770 },
  { category: 'Midnight Deals', name: 'Royal Deal (2 Large Special Pizzas, 12Pcs Wings, 1 Drink 1.5 Ltr)', price: 4000 },
  { category: 'Midnight Deals', name: 'Solo Starter (1 Zinger Burger With Fries & 345ml Drink)', price: 820 },
  { category: 'Midnight Deals', name: 'Birthday Bash 1 (3 Square Pizzas, 12 Pcs Wings, 2 Drinks 1.5 Ltr)', price: 6920 },
  
  // Burgers
  { category: 'Burgers', name: 'Tower Burger', price: 720 },
  { category: 'Burgers', name: 'Classic Zinger Burger', price: 470 },
  { category: 'Burgers', name: 'Petty Burger', price: 370 },
  
  // Fries
  { category: 'Fries', name: 'Classic Fries (F1)', price: 300 },
  { category: 'Fries', name: 'Classic Fries (F2)', price: 550 },
  { category: 'Fries', name: 'Mayo Garlic Fries', price: 360 },
  { category: 'Fries', name: 'Special Loaded Fries (s)', price: 450 },
  { category: 'Fries', name: 'Special Loaded Fries (L)', price: 680 },
  
  // Cold Drink
  { category: 'Cold Drink', name: 'Coke 345 ml', price: 100 },
  { category: 'Cold Drink', name: 'Coke 1 Ltr.', price: 200 },
  { category: 'Cold Drink', name: 'Coke 1.5 Ltr.', price: 250 },
  { category: 'Cold Drink', name: 'Mineral Water (S)', price: 90 },
];

async function seedMenu() {
  try {
    console.log('Adding missing categories...');
    const catMap = {};
    for (const cat of categories) {
      // check if exists
      const res = await pool.query('SELECT id FROM categories WHERE name = $1', [cat]);
      if (res.rows.length > 0) {
        catMap[cat] = res.rows[0].id;
      } else {
        const insertRes = await pool.query('INSERT INTO categories (name) VALUES ($1) RETURNING id', [cat]);
        catMap[cat] = insertRes.rows[0].id;
      }
    }
    
    console.log('Categories synced.');
    
    console.log('Inserting items...');
    for (const item of items) {
      const catId = catMap[item.category];
      
      // Check if item already exists to avoid duplicates
      const itemRes = await pool.query('SELECT id FROM items WHERE name = $1', [item.name]);
      if (itemRes.rows.length === 0) {
        await pool.query(
          'INSERT INTO items (category_id, name, price, status) VALUES ($1, $2, $3, $4)',
          [catId, item.name, item.price, 'Active']
        );
        console.log(`Added: ${item.name}`);
      } else {
        console.log(`Skipped (already exists): ${item.name}`);
      }
    }
    
    console.log('Menu upload complete!');
  } catch (error) {
    console.error('Error seeding menu:', error);
  } finally {
    pool.end();
  }
}

seedMenu();
