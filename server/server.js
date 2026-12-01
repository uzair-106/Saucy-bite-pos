require('dotenv').config();
const express = require('express');
const cors = require('cors');
const pool = require('./db');
const { ensureAlignedSchema } = require('./utils/schemaAlign');

// Database initialization & schema alignment (awaited by API routes so queries never hit an unaligned DB)
const schemaReadyPromise = (async () => {
  try {
    await ensureAlignedSchema(pool, process.env.ELECTRON_DESKTOP === 'true' ? 'Local' : 'Cloud');
    // Ensure developer role for uzair account
    await pool.query("UPDATE users SET role = 'Developer' WHERE LOWER(email) = 'uzairshafqat106@gmail.com' OR LOWER(username) = 'uzair'");
    console.log('✅ Database schema verified: all columns, UUID keys, and constraints up to date.');
  } catch (err) {
    console.warn('⚠️ Database schema verification warning:', err.message);
  }
})();

const app = express();
const PORT = process.env.PORT || 5000;

app.use('/api', async (req, res, next) => {
  if (req.path === '/health') return next();
  await schemaReadyPromise;
  next();
});

// CORS — allowed origins (add your deployed frontend URLs here)
const ALLOWED_ORIGINS = [
  'http://localhost:5173',
  'http://localhost:5174',
  'http://localhost:3000',
  /^http:\/\/localhost:\d+$/,
  /^http:\/\/127\.0\.0\.1:\d+$/,
  // Allow local Wi-Fi / LAN & mDNS origins for Desktop-Only Mobile Access
  /^http:\/\/192\.168\.\d+\.\d+(:\d+)?$/,
  /^http:\/\/10\.\d+\.\d+\.\d+(:\d+)?$/,
  /^http:\/\/172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+(:\d+)?$/,
  /^http:\/\/[a-zA-Z0-9-]+\.local(:\d+)?$/,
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
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Device-Id', 'X-Device-Token'],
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
app.use('/api/mobile-access', require('./routes/mobileAccess'));

// Dedicated local images route for Desktop-Only Local Mode
app.use('/api/local-images', (req, res, next) => {
  const syncService = require('./services/syncService');
  return express.static(syncService.getLocalImagesDir())(req, res, next);
});

// Live SSE stream for remote sync updates (Desktop UI auto-refresh)
app.get('/api/sync/events', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const syncService = require('./services/syncService');
  const onPulled = (payload) => {
    res.write(`event: sync-pulled\ndata: ${JSON.stringify(payload)}\n\n`);
  };
  syncService.on('sync-pulled', onPulled);

  const heartbeat = setInterval(() => {
    res.write(': ping\n\n');
  }, 25000);

  req.on('close', () => {
    clearInterval(heartbeat);
    syncService.off('sync-pulled', onPulled);
  });
});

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

// Serve built React frontend over LAN when running as Desktop Local Network Server
const path = require('path');
const fs = require('fs');
const clientDistCandidates = [
  path.join(__dirname, '..', 'client', 'dist'),
  path.join(__dirname, '..', '..', 'app.asar.unpacked', 'client', 'dist'),
  path.join(__dirname, '..', '..', 'app.asar', 'client', 'dist')
];
const clientDistDir = clientDistCandidates.find((dir) => fs.existsSync(path.join(dir, 'index.html'))) || clientDistCandidates[0];
if (process.env.ELECTRON_DESKTOP === 'true' && fs.existsSync(path.join(clientDistDir, 'index.html'))) {
  app.use(express.static(clientDistDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    return res.sendFile(path.join(clientDistDir, 'index.html'));
  });
}

// Error handling middleware
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({ error: 'Internal Server Error' });
});

const listenHost = process.env.ELECTRON_DESKTOP === 'true' ? '0.0.0.0' : undefined;
app.listen(PORT, listenHost, () => {
  console.log(`🍕 Pizza Shop Server running on http://${listenHost || 'localhost'}:${PORT}`);
  if (process.env.ELECTRON_DESKTOP === 'true') {
    try { require('./utils/lanDiscovery').startMdnsResponder(); } catch (_) {}
  }
  require('./services/syncService').init().catch((err) => {
    console.warn('SyncService startup init warning:', err.message);
  });
});

module.exports = app;
