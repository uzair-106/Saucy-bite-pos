require('dotenv').config();
const { Pool } = require('pg');
const cloudinary = require('cloudinary').v2;

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET
});

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});

// Category definition matching user strict instructions
const CATEGORIES = [
  'Appetizers',
  'Wings',
  'Hot Wings',
  'Nuggets',
  'Shawarma',
  'Sandwiches',
  'Pizza',
  'Regular Course Deals',
  'Lunch Deals',
  'Family Deals',
  'Amazing Deals',
  'Cheesy Pasta',
  'Rolls',
  'Burgers',
  'Drinks',
  'Hot Beverages',
  'Desserts'
];

// Curated high-quality, royalty-free commercial-use food photography URLs
const MENU_DATA = [
  // ── APPETIZERS ──────────────────────────────────────────────────
  {
    category: 'Appetizers',
    name: 'Saucy Platter',
    price: 850,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1541592106381-b31e9677c0e5?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Appetizers',
    name: 'Malai Boti Platter',
    price: 900,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1599488615731-7e5c2823ff28?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Appetizers',
    name: 'Mughali Platter',
    price: 900,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1603894584373-5ac82b2ae398?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Appetizers',
    name: 'Fries',
    price: 250,
    size_options: ['Regular:250', 'Large:400'],
    imageUrl: 'https://images.unsplash.com/photo-1576107232684-1279f390859f?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Appetizers',
    name: 'May Fries',
    price: 450,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1630384060421-cb20d0e0649d?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Appetizers',
    name: 'Loaded Fries',
    price: 550,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1585109649139-366815a0d713?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Appetizers',
    name: 'Cheese Stick',
    price: 400,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1531749668029-2db88e4276c7?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Appetizers',
    name: 'Chicken Cheese Stick',
    price: 550,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1562967914-608f82629710?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Appetizers',
    name: 'Dip Sauce',
    price: 80,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1472476443507-c7a5948772fc?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Appetizers',
    name: 'Ice Land Sauce',
    price: 100,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1582878826629-29b7ad1cdc43?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Appetizers',
    name: 'Peri Peri Sauce',
    price: 100,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1528751014936-863e6e7a319c?w=600&auto=format&fit=crop&q=80'
  },

  // ── WINGS ────────────────────────────────────────────────────────
  {
    category: 'Wings',
    name: 'Oven Baked Wings',
    price: 520,
    size_options: ['9 Ps:520', '18 Ps:1050'],
    imageUrl: 'https://images.unsplash.com/photo-1527477378408-1bc827574f3b?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Wings',
    name: 'Peri Peri Wings',
    price: 550,
    size_options: ['9 Ps:550', '18 Ps:1100'],
    imageUrl: 'https://images.unsplash.com/photo-1567620832903-9fc6debc209f?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Wings',
    name: 'Malai Boti Wings',
    price: 550,
    size_options: ['9 Ps:550', '18 Ps:1100'],
    imageUrl: 'https://images.unsplash.com/photo-1608039829572-78524f79c4c7?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Wings',
    name: 'Special Wings',
    price: 600,
    size_options: ['9 Ps:600'],
    imageUrl: 'https://images.unsplash.com/photo-1569058242253-92a9c755a0ec?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Wings',
    name: 'B.B.Q Wings',
    price: 550,
    size_options: ['9 Ps:550'],
    imageUrl: 'https://images.unsplash.com/photo-1544025162-d76694265947?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Wings',
    name: 'Extra Spicy Wings',
    price: 550,
    size_options: ['9 Ps:550'],
    imageUrl: 'https://images.unsplash.com/photo-1624726175512-19b9baf9fbd1?w=600&auto=format&fit=crop&q=80'
  },

  // ── HOT WINGS ────────────────────────────────────────────────────
  {
    category: 'Hot Wings',
    name: 'Chicken Hotwings',
    price: 350,
    size_options: ['6 Ps:350', '12 Ps:650'],
    imageUrl: 'https://images.unsplash.com/photo-1587593810167-a84920ea0781?w=600&auto=format&fit=crop&q=80'
  },

  // ── NUGGETS ──────────────────────────────────────────────────────
  {
    category: 'Nuggets',
    name: 'Chicken Nuggets',
    price: 280,
    size_options: ['6 Ps:280', '12 Ps:550'],
    imageUrl: 'https://images.unsplash.com/photo-1562967914-608f82629710?w=600&auto=format&fit=crop&q=80'
  },

  // ── SHAWARMA ─────────────────────────────────────────────────────
  {
    category: 'Shawarma',
    name: 'Chicken Shawarma',
    price: 190,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1633321702518-7feccafb94d5?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Shawarma',
    name: 'Zinger Shawarma',
    price: 300,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1626700051175-6818013e1d4f?w=600&auto=format&fit=crop&q=80'
  },

  // ── SANDWICHES ───────────────────────────────────────────────────
  {
    category: 'Sandwiches',
    name: 'Tikka Sandwich',
    price: 550,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1528735602780-2552fd46c7af?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Sandwiches',
    name: 'Special Sandwich',
    price: 700,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1550547660-d9450f859349?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Sandwiches',
    name: 'Malai Boti Sandwich',
    price: 750,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1567234669003-dce7a7a88821?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Sandwiches',
    name: 'Mughalai Sandwich',
    price: 750,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1509722747041-616f39b57569?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Sandwiches',
    name: 'Maxican Sandwich',
    price: 750,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1619860860774-1e2e17343432?w=600&auto=format&fit=crop&q=80'
  },

  // ── PIZZA (ALL PIZZAS UNDER ONE CATEGORY) ─────────────────────────
  {
    category: 'Pizza',
    name: 'Square Special Pizza',
    price: 599,
    size_options: ['S:599', 'M:1200', 'L:1600'],
    imageUrl: 'https://images.unsplash.com/photo-1513104890138-7c749659a591?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Pizza',
    name: 'Lazania Pizza',
    price: 1300,
    size_options: ['M:1300', 'L:1600'],
    imageUrl: 'https://images.unsplash.com/photo-1574071318508-1cdbab80d002?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Pizza',
    name: 'Crown Crust Pizza',
    price: 1300,
    size_options: ['M:1300', 'L:1650'],
    imageUrl: 'https://images.unsplash.com/photo-1565299624946-b28f40a0ae38?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Pizza',
    name: 'Kebab Stuffer Pizza',
    price: 1290,
    size_options: ['M:1290', 'L:1650', 'XL:2050', 'XXL:2250'],
    imageUrl: 'https://images.unsplash.com/photo-1628840042765-356cda07504e?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Pizza',
    name: 'Cheese Stuffer Pizza',
    price: 1290,
    size_options: ['M:1290', 'L:1650', 'XL:2050', 'XXL:2250'],
    imageUrl: 'https://images.unsplash.com/photo-1601924582970-9238bcb495d9?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Pizza',
    name: 'Chicken & Cheese Stuffer Pizza',
    price: 1290,
    size_options: ['M:1290', 'L:1650', 'XL:2050', 'XXL:2250'],
    imageUrl: 'https://images.unsplash.com/photo-1593560708920-61dd98c46a4e?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Pizza',
    name: 'Saucy Bite Special Pizza',
    price: 500,
    size_options: ['S:500', 'M:1180', 'L:1400', 'XL:1850', 'XXL:2100'],
    imageUrl: 'https://images.unsplash.com/photo-1594007654729-407edc4be65b?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Pizza',
    name: 'Kabab Pizza',
    price: 500,
    size_options: ['S:500', 'M:1180', 'L:1400', 'XL:1850', 'XXL:2100'],
    imageUrl: 'https://images.unsplash.com/photo-1534308983496-4fabb1a015ee?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Pizza',
    name: 'Malai Boti Pizza',
    price: 500,
    size_options: ['S:500', 'M:1180', 'L:1400', 'XL:1850', 'XXL:2100'],
    imageUrl: 'https://images.unsplash.com/photo-1571407970349-bc81e7e96d47?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Pizza',
    name: 'Mughali Pizza',
    price: 500,
    size_options: ['S:500', 'M:1180', 'L:1400', 'XL:1850', 'XXL:2100'],
    imageUrl: 'https://images.unsplash.com/photo-1588315029754-2dd089d39a1a?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Pizza',
    name: 'Super Supreme Pizza',
    price: 500,
    size_options: ['S:500', 'M:1180', 'L:1400', 'XL:1850', 'XXL:2100'],
    imageUrl: 'https://images.unsplash.com/photo-1579751626657-72bc17010498?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Pizza',
    name: 'Bonfire Pizza',
    price: 500,
    size_options: ['S:500', 'M:1180', 'L:1400', 'XL:1850', 'XXL:2100'],
    imageUrl: 'https://images.unsplash.com/photo-1595708684082-a173bb3a06c5?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Pizza',
    name: 'Peri Peri Pizza',
    price: 500,
    size_options: ['S:500', 'M:1180', 'L:1400', 'XL:1850', 'XXL:2100'],
    imageUrl: 'https://images.unsplash.com/photo-1604382354936-07c5d9983bd3?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Pizza',
    name: 'Chicken Tikka Pizza',
    price: 450,
    size_options: ['S:450', 'M:1000', 'L:1300', 'XL:1700'],
    imageUrl: 'https://images.unsplash.com/photo-1590947132387-155cc02f3212?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Pizza',
    name: 'Chicken Fajita Pizza',
    price: 450,
    size_options: ['S:450', 'M:1000', 'L:1300', 'XL:1700'],
    imageUrl: 'https://images.unsplash.com/photo-1513104890138-7c749659a591?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Pizza',
    name: 'Fajita Sicilian Pizza',
    price: 450,
    size_options: ['S:450', 'M:1000', 'L:1300', 'XL:1700'],
    imageUrl: 'https://images.unsplash.com/photo-1574071318508-1cdbab80d002?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Pizza',
    name: 'Hot N Spicy Pizza',
    price: 450,
    size_options: ['S:450', 'M:1000', 'L:1300', 'XL:1700'],
    imageUrl: 'https://images.unsplash.com/photo-1628840042765-356cda07504e?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Pizza',
    name: 'Cheese Lover Pizza',
    price: 450,
    size_options: ['S:450', 'M:1000', 'L:1300', 'XL:1700'],
    imageUrl: 'https://images.unsplash.com/photo-1593560708920-61dd98c46a4e?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Pizza',
    name: 'Veggie Lover Pizza',
    price: 450,
    size_options: ['S:450', 'M:1000', 'L:1300', 'XL:1700'],
    imageUrl: 'https://images.unsplash.com/photo-1590947132387-155cc02f3212?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Pizza',
    name: 'Euro Pizza',
    price: 450,
    size_options: ['S:450', 'M:1000', 'L:1300', 'XL:1700'],
    imageUrl: 'https://images.unsplash.com/photo-1565299624946-b28f40a0ae38?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Pizza',
    name: 'Chicken Supreme Pizza',
    price: 450,
    size_options: ['S:450', 'M:1000', 'L:1300', 'XL:1700'],
    imageUrl: 'https://images.unsplash.com/photo-1579751626657-72bc17010498?w=600&auto=format&fit=crop&q=80'
  },

  // ── REGULAR COURSE DEALS ──────────────────────────────────────────
  {
    category: 'Regular Course Deals',
    name: 'Reg. Deal 1 (1 Sq Med, 10 Hotwings, 1L Drink)',
    price: 1850,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1555396273-367ea4eb4db5?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Regular Course Deals',
    name: 'Reg. Deal 2 (15 Hotwings, Fries Full, 1.5L Drink)',
    price: 1000,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1562967914-608f82629710?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Regular Course Deals',
    name: 'Reg. Deal 3 (2 Small Pizza, 6 Hotwings, 1L Drink)',
    price: 1450,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1513104890138-7c749659a591?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Regular Course Deals',
    name: 'Reg. Deal 4 (10 Nuggets, 1 F1 Pasta, 500ml Drink)',
    price: 1050,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1621996311239-5a9e33464522?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Regular Course Deals',
    name: 'Reg. Deal 5 (1 Small Pizza, Reg Fries, Reg Drink)',
    price: 650,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1574071318508-1cdbab80d002?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Regular Course Deals',
    name: 'Reg. Deal 6 (1 Large Pizza, 1 Med Pizza, 1.5L Drink)',
    price: 2500,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1604382354936-07c5d9983bd3?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Regular Course Deals',
    name: 'Reg. Deal 7 (2 XL Pizza, 2L Drink)',
    price: 3999,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1565299624946-b28f40a0ae38?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Regular Course Deals',
    name: 'VIP 2-Days Special Deal (Get Large Pizza)',
    price: 1199,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1594007654729-407edc4be65b?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Regular Course Deals',
    name: 'Any Time Deal 1 (2 Large Pizza, Reg Fries, 1.5L Drink)',
    price: 2750,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1579751626657-72bc17010498?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Regular Course Deals',
    name: 'Any Time Deal 2 (2 Medium Pizza, 1 Drink)',
    price: 2050,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1593560708920-61dd98c46a4e?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Regular Course Deals',
    name: 'Any Time Deal 3 (5 Small Pizza, 1L Drink)',
    price: 2399,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1513104890138-7c749659a591?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Regular Course Deals',
    name: 'Any Time Deal 4 (2 Spec Pasta, 1L Drink)',
    price: 1500,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1555396273-367ea4eb4db5?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Regular Course Deals',
    name: 'Any Time Deal 5 (2 Platter, 1L Drink)',
    price: 1600,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1541592106381-b31e9677c0e5?w=600&auto=format&fit=crop&q=80'
  },

  // ── LUNCH DEALS ──────────────────────────────────────────────────
  {
    category: 'Lunch Deals',
    name: 'Lunch Deal 1 (2 Zinger Burger, Reg Fries, 2 Drinks)',
    price: 1000,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Lunch Deals',
    name: 'Lunch Deal 2 (1 Behari Spin Roll, Reg Fries, Reg Drink)',
    price: 650,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1626700051175-6818013e1d4f?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Lunch Deals',
    name: 'Lunch Deal 3 (1 Zinger Cheese, 5 Nuggets, Reg Drink)',
    price: 850,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1550547660-d9450f859349?w=600&auto=format&fit=crop&q=80'
  },

  // ── FAMILY DEALS ─────────────────────────────────────────────────
  {
    category: 'Family Deals',
    name: 'Family Deal 1 (1 Lrg Pizza, 6 Hotwings, 5 Nug, 1.5L)',
    price: 2150,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1604382354936-07c5d9983bd3?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Family Deals',
    name: 'Family Deal 2 (1 Lrg Pizza, 1 Lrg Pasta, 1L Drink)',
    price: 2200,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1555396273-367ea4eb4db5?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Family Deals',
    name: 'Family Deal 3 (1 Lrg Crown Pizza, 10 Hotwings, 1.5L)',
    price: 2300,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1565299624946-b28f40a0ae38?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Family Deals',
    name: 'Family Deal 4 (1 Lrg Stuffer Pizza, 5 Hotwings, 1.5L)',
    price: 2150,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1593560708920-61dd98c46a4e?w=600&auto=format&fit=crop&q=80'
  },

  // ── AMAZING DEALS ────────────────────────────────────────────────
  {
    category: 'Amazing Deals',
    name: 'Amazing Deal 1 (3 Med Pizza, Reg Fries, 1L Drink)',
    price: 2700,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1513104890138-7c749659a591?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Amazing Deals',
    name: 'Amazing Deal 2 (2 Zinger Wrap, 2 Reg Drinks)',
    price: 850,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1626700051175-6818013e1d4f?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Amazing Deals',
    name: 'Amazing Deal 3 (4 Zinger Burger, 1L Drink)',
    price: 1600,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Amazing Deals',
    name: 'Amazing Deal 4 (1 Med Pizza, 1 Crunchy Pasta, 1L)',
    price: 1499,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1574071318508-1cdbab80d002?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Amazing Deals',
    name: 'Amazing Deal 5 (1 Spec Sand, 6 Wings, 5 Nug, 1L)',
    price: 1350,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1550547660-d9450f859349?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Amazing Deals',
    name: 'Amazing Deal 6 (1 Grilled Burger, Reg Fries, 500ml)',
    price: 1150,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1520072959219-c595dc870360?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Amazing Deals',
    name: 'Amazing Deal 7 (1 XL Pizza, 1.5L Drink)',
    price: 2000,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1579751626657-72bc17010498?w=600&auto=format&fit=crop&q=80'
  },

  // ── CHEESY PASTA ─────────────────────────────────────────────────
  {
    category: 'Cheesy Pasta',
    name: 'Chef Special Pasta',
    price: 400,
    size_options: ['Half:400', 'Full:750'],
    imageUrl: 'https://images.unsplash.com/photo-1621996311239-5a9e33464522?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Cheesy Pasta',
    name: 'Creamy Pasta',
    price: 400,
    size_options: ['Half:400', 'Full:750'],
    imageUrl: 'https://images.unsplash.com/photo-1608897013039-887f21d8c804?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Cheesy Pasta',
    name: 'Crunchy Pasta',
    price: 450,
    size_options: ['Half:450', 'Full:850'],
    imageUrl: 'https://images.unsplash.com/photo-1551183053-bf91a1d81141?w=600&auto=format&fit=crop&q=80'
  },

  // ── ROLLS ────────────────────────────────────────────────────────
  {
    category: 'Rolls',
    name: 'Saucy Bite Spin Roll',
    price: 500,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1626700051175-6818013e1d4f?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Rolls',
    name: 'Malai Boti Roll',
    price: 550,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1633321702518-7feccafb94d5?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Rolls',
    name: 'Behari Spin Roll',
    price: 550,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1544025162-d76694265947?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Rolls',
    name: 'Mughali Roll',
    price: 550,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1627308595229-7830a5c91f9f?w=600&auto=format&fit=crop&q=80'
  },

  // ── BURGERS ──────────────────────────────────────────────────────
  {
    category: 'Burgers',
    name: 'Petty Burger',
    price: 280,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Burgers',
    name: 'Zinger Burger',
    price: 380,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1550547660-d9450f859349?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Burgers',
    name: 'Zinger Cheese',
    price: 450,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1586190848861-99aa4a171e90?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Burgers',
    name: 'Grilled Burger',
    price: 600,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1520072959219-c595dc870360?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Burgers',
    name: 'Double Trouble',
    price: 650,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1583032015879-bf6b04fbb86a?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Burgers',
    name: 'Zinger Wrap',
    price: 300,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1626700051175-6818013e1d4f?w=600&auto=format&fit=crop&q=80'
  },

  // ── DRINKS ───────────────────────────────────────────────────────
  {
    category: 'Drinks',
    name: 'Water Small',
    price: 80,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1548839140-29a749e1bc4e?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Drinks',
    name: 'Water Larger',
    price: 120,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1523362628745-0c100150b504?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Drinks',
    name: 'Reg. Drink',
    price: 90,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1551024709-8f23befc6f87?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Drinks',
    name: '500ml Drink',
    price: 110,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1581636625402-29b2a704ef13?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Drinks',
    name: '1 Liter Drink',
    price: 170,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1622483767028-3f66f32aef97?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Drinks',
    name: '1.5 Liter Drink',
    price: 220,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1581636625402-29b2a704ef13?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Drinks',
    name: 'Tin Pack',
    price: 150,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1622483767028-3f66f32aef97?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Drinks',
    name: 'Disposable Glass',
    price: 5,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1577705998148-6da4f3963bc8?w=600&auto=format&fit=crop&q=80'
  },

  // ── HOT BEVERAGES ────────────────────────────────────────────────
  {
    category: 'Hot Beverages',
    name: 'Hot Tea',
    price: 140,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1544787219-7f47ccb76574?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Hot Beverages',
    name: 'Coffee',
    price: 250,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1509042239860-f550ce710b93?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Hot Beverages',
    name: 'Cappuccino',
    price: 300,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1534778101976-62847782c213?w=600&auto=format&fit=crop&q=80'
  },

  // ── DESSERTS ─────────────────────────────────────────────────────
  {
    category: 'Desserts',
    name: 'Ice Cream',
    price: 180,
    size_options: ['2 Scp:180', '3 Scp:230'],
    imageUrl: 'https://images.unsplash.com/photo-1501443762994-82bd5dace89a?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Desserts',
    name: 'Brownie',
    price: 250,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1606313564200-e75d5e30476c?w=600&auto=format&fit=crop&q=80'
  },
  {
    category: 'Desserts',
    name: 'Brownie with Ice Cream',
    price: 320,
    size_options: [],
    imageUrl: 'https://images.unsplash.com/photo-1624353365286-3f8d62daad51?w=600&auto=format&fit=crop&q=80'
  }
];

async function importMenu() {
  const client = await pool.connect();
  try {
    console.log('🍽️ Starting Saucy Bite Menu Import & Image Integration...');

    // 1. Sync Categories
    console.log('📂 Synchronizing categories...');
    const catMap = {};
    for (const catName of CATEGORIES) {
      let res = await client.query('SELECT id FROM categories WHERE name = $1', [catName]);
      if (res.rows.length === 0) {
        res = await client.query('INSERT INTO categories (name) VALUES ($1) RETURNING id', [catName]);
        console.log(`   + Created category: "${catName}" (id: ${res.rows[0].id})`);
      }
      catMap[catName] = res.rows[0].id;
    }

    // 2. Upload images and insert/update menu items
    console.log(`🍕 Processing ${MENU_DATA.length} menu items...`);
    let count = 0;
    for (const item of MENU_DATA) {
      count++;
      const catId = catMap[item.category];
      if (!catId) {
        console.error(`❌ Category not found: ${item.category}`);
        continue;
      }

      console.log(`[${count}/${MENU_DATA.length}] Uploading image for: ${item.name} (${item.category})...`);
      let permanentUrl = item.imageUrl;
      let storagePath = '';

      try {
        const uploadRes = await cloudinary.uploader.upload(item.imageUrl, {
          folder: 'saucy-bite-menu',
          public_id: item.name.toLowerCase().replace(/[^a-z0-9]/g, '_').substring(0, 40),
          overwrite: false,
          transformation: [
            { width: 600, height: 400, crop: 'fill', quality: 'auto', fetch_format: 'auto' }
          ]
        });
        permanentUrl = uploadRes.secure_url;
        storagePath = uploadRes.public_id;
        console.log(`   ✅ Cloudinary permanent URL: ${permanentUrl}`);
      } catch (uploadErr) {
        console.warn(`   ⚠️ Cloudinary upload warning: ${uploadErr.message}. Using high-quality optimized source URL.`);
        permanentUrl = item.imageUrl;
      }

      // Check if item exists in DB
      const existing = await client.query('SELECT id FROM items WHERE name = $1', [item.name]);
      if (existing.rows.length === 0) {
        await client.query(
          `INSERT INTO items (category_id, name, price, image_url, size_options, status)
           VALUES ($1, $2, $3, $4, $5, 'Active')`,
          [catId, item.name, item.price, permanentUrl, item.size_options]
        );
        console.log(`   ✅ Inserted item: "${item.name}" (Price: ${item.price})`);
      } else {
        await client.query(
          `UPDATE items 
           SET category_id = $1, price = $2, image_url = $3, size_options = $4, status = 'Active'
           WHERE id = $5`,
          [catId, item.price, permanentUrl, item.size_options, existing.rows[0].id]
        );
        console.log(`   ✅ Updated item: "${item.name}" (id: ${existing.rows[0].id})`);
      }
    }

    console.log('🎉 Menu import and food image integration completed successfully!');

    // Summary counts
    const totalCats = await client.query('SELECT count(*) FROM categories');
    const totalItems = await client.query('SELECT count(*) FROM items');
    const itemsWithImg = await client.query("SELECT count(*) FROM items WHERE image_url IS NOT NULL AND image_url != ''");
    const itemsWithVariants = await client.query("SELECT count(*) FROM items WHERE cardinality(size_options) > 0");

    console.log('\n📊 IMPORT SUMMARY:');
    console.log(`- Categories in DB: ${totalCats.rows[0].count}`);
    console.log(`- Total Items in DB: ${totalItems.rows[0].count}`);
    console.log(`- Items with Food Images: ${itemsWithImg.rows[0].count}`);
    console.log(`- Items with Multi-size Variants: ${itemsWithVariants.rows[0].count}`);
  } catch (err) {
    console.error('❌ Error during menu import:', err);
    process.exit(1);
  } finally {
    client.release();
    await pool.end();
  }
}

importMenu();
