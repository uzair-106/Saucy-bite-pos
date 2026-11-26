require('dotenv').config();
const express = require('express');
const cors = require('cors');
const pool = require('./db');

// Database initialization (reloaded)
(async () => {
  try {
    await pool.query('ALTER TABLE orders ADD COLUMN IF NOT EXISTS client_order_id UUID UNIQUE');
    await pool.query('ALTER TABLE orders ADD COLUMN IF NOT EXISTS delay_alert_dismissed BOOLEAN DEFAULT FALSE');
    try { await pool.query('ALTER TABLE orders RENAME COLUMN waiter_name TO order_taker'); } catch(e) {}
    // Ensure all stock alert columns exist
    await pool.query('ALTER TABLE stock ADD COLUMN IF NOT EXISTS low_stock_threshold NUMERIC(10,3) DEFAULT 0');
    await pool.query('ALTER TABLE stock ADD COLUMN IF NOT EXISTS low_stock_at TIMESTAMP');
    await pool.query('ALTER TABLE stock ADD COLUMN IF NOT EXISTS is_dismissed BOOLEAN DEFAULT FALSE');

    
    await pool.query(`
      CREATE TABLE IF NOT EXISTS system_settings (
        key VARCHAR(100) PRIMARY KEY,
        value JSONB NOT NULL,
        updated_at TIMESTAMP DEFAULT NOW()
      )
    `);
    
    // Ensure non-negative check on stock_history if desired, but allow negative stock in stock table for allow_negative policy
    await pool.query(`
      DO $$ BEGIN
        BEGIN ALTER TABLE stock DROP CONSTRAINT IF EXISTS stock_quantity_non_negative;
        EXCEPTION WHEN undefined_object THEN NULL; END;
      END $$;
    `);

    // Per-size recipe support: add size_label column and update unique constraint
    await pool.query('ALTER TABLE recipes ADD COLUMN IF NOT EXISTS size_label VARCHAR(50)');
    await pool.query(`
      DO $$ BEGIN
        -- Drop old unique constraint on (item_id, stock_id) if still exists
        BEGIN ALTER TABLE recipes DROP CONSTRAINT IF EXISTS recipes_item_id_stock_id_key;
        EXCEPTION WHEN OTHERS THEN NULL; END;
        -- Create new unique index treating NULL size_label as '' (all sizes)
        BEGIN
          CREATE UNIQUE INDEX recipes_item_stock_size_unique
          ON recipes (item_id, stock_id, COALESCE(size_label, ''));
        EXCEPTION WHEN duplicate_table THEN NULL; END;
      END $$;
    `);

    // Ensure developer role for uzair account
    await pool.query("UPDATE users SET role = 'Developer' WHERE LOWER(email) = 'uzairshafqat106@gmail.com' OR LOWER(username) = 'uzair'");

    console.log('✅ Database schema verified: all columns and constraints up to date.');
  } catch (err) {
    console.warn('⚠️ Database schema verification warning:', err.message);
  }
})();

const app = express();
const PORT = process.env.PORT || 5000;

// CORS — allowed origins (add your deployed frontend URLs here)
const ALLOWED_ORIGINS = [
  'http://localhost:5173',
  'http://localhost:5174',
  'http://localhost:3000',
  /^http:\/\/localhost:\d+$/,
  /^http:\/\/127\.0\.0\.1:\d+$/,
  // Vercel deployments
  'https://ddnjj.vercel.app',
  'https://1-mu-pink.vercel.app',
  // Allow any Vercel preview URLs for this project
  /https:\/\/.*\.vercel\.app$/,
  // Custom FRONTEND_URL from env (if set)
  ...(process.env.FRONTEND_URL ? [process.env.FRONTEND_URL] : []),
];

app.use(cors({
  origin: (origin, callback) => {
    // Allow requests with no origin (e.g. mobile apps, curl, Postman)
    if (!origin) return callback(null, true);
    const allowed = ALLOWED_ORIGINS.some(o =>
      typeof o === 'string' ? o === origin : o.test(origin)
    );
    if (allowed) return callback(null, true);
    callback(new Error(`CORS blocked: ${origin}`));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));

// Handle preflight for all routes
app.options('*', cors());

app.use(express.json({ limit: '10mb' }));

// Routes
app.use('/api/auth', require('./routes/auth'));
app.use('/api/upload', require('./routes/upload'));
app.use('/api/categories', require('./routes/categories'));
app.use('/api/items', require('./routes/items'));
app.use('/api/orders', require('./routes/orders'));
app.use('/api/transactions', require('./routes/transactions'));
app.use('/api/stats', require('./routes/stats'));
app.use('/api/reports', require('./routes/reports'));
app.use('/api/stock', require('./routes/stock'));
app.use('/api/recipes', require('./routes/recipes'));
app.use('/api/support', require('./routes/support'));
app.use('/api/settings', require('./routes/settings'));
app.use('/api/closings', require('./routes/closings'));
app.use('/api/expenses', require('./routes/expenses'));
app.use('/api/khata', require('./routes/khata'));
app.use('/api/production-cost', require('./routes/productionCost'));
app.use('/api/saved-orders', require('./routes/savedOrders'));
app.use('/api/desktop', require('./routes/desktop'));

// Offline product image cache endpoint (serves local cached Cloudinary image or SVG fallback)
app.get('/api/product-image', async (req, res) => {
  const imageUrl = String(req.query.url || '').trim();
  const syncService = require('./services/syncService');
  const fs = require('fs');
  const cachedPath = syncService.getCachedImagePath(imageUrl);

  if (cachedPath && fs.existsSync(cachedPath)) {
    return res.sendFile(cachedPath);
  }
  if (cachedPath) {
    const downloaded = await syncService.downloadImageToCache(imageUrl);
    if (downloaded && fs.existsSync(downloaded)) {
      return res.sendFile(downloaded);
    }
  }

  res.setHeader('Content-Type', 'image/svg+xml');
  res.send('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" viewBox="0 0 120 120"><rect width="120" height="120" fill="#f3f4f6"/><text x="50%" y="52%" dominant-baseline="middle" text-anchor="middle" fill="#9ca3af" font-family="sans-serif" font-size="13">No Image</text></svg>');
});

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', time: new Date().toISOString() });
});

// Error handling middleware
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({ error: 'Internal Server Error' });
});

app.listen(PORT, () => {
  console.log(`🍕 Pizza Shop Server running on http://localhost:${PORT}`);
  require('./services/syncService').init().catch((err) => {
    console.warn('SyncService startup init warning:', err.message);
  });
});

module.exports = app;
