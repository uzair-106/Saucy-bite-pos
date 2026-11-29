const { Pool } = require('pg');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');
require('dotenv').config();

const cleanUrl = (url) =>
  (url || '').replace(/([?&])channel_binding=[^&]+(&|$)/, (m, p1, p2) => (p2 === '&' ? p1 : ''));

const isLocalUrl = (url) => /localhost|127\.0\.0\.1/i.test(url || '');

const dbMode = (process.env.DB_MODE || (process.env.ELECTRON_DESKTOP === 'true' ? 'local' : 'cloud')).toLowerCase();

function getConfigSecretKey() {
  const seed = `${os.hostname()}:${os.userInfo().username}:${process.env.JWT_SECRET || 'saucy-bite-local-key'}`;
  return crypto.createHash('sha256').update(seed).digest();
}

function encryptText(plain) {
  if (!plain) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getConfigSecretKey(), iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc:v1:${iv.toString('hex')}:${tag.toString('hex')}:${enc.toString('hex')}`;
}

function decryptText(val) {
  if (!val || typeof val !== 'string') return '';
  if (!val.startsWith('enc:v1:')) return val; // Backward-compatible with legacy plaintext
  try {
    const [, , ivHex, tagHex, dataHex] = val.split(':');
    const decipher = crypto.createDecipheriv('aes-256-gcm', getConfigSecretKey(), Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    return Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]).toString('utf8');
  } catch (_) {
    return '';
  }
}

// Load optional runtime override config (saved from Settings -> Developer tab)
const runtimeCfgPath = path.join(process.env.USER_DATA_PATH || __dirname, 'desktop-db-config.json');
function readRuntimeDbCfg() {
  try {
    if (fs.existsSync(runtimeCfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(runtimeCfgPath, 'utf8'));
      return {
        localUrl: decryptText(parsed.localUrl || ''),
        neonUrl: decryptText(parsed.neonUrl || '')
      };
    }
  } catch (_) {}
  return {};
}

const runtimeCfg = readRuntimeDbCfg();
let neonConnectionString = cleanUrl(
  runtimeCfg.neonUrl || process.env.NEON_DATABASE_URL || process.env.CLOUD_DATABASE_URL || process.env.DATABASE_URL
);
let localConnectionString = cleanUrl(
  runtimeCfg.localUrl || process.env.LOCAL_DATABASE_URL || 'postgres://postgres:postgres@127.0.0.1:5432/saucy_bite'
);

const activeConnectionString = dbMode === 'local' ? localConnectionString : neonConnectionString;

function createPoolForUrl(connStr) {
  const local = isLocalUrl(connStr);
  return new Pool({
    connectionString: connStr,
    ssl: local ? false : { rejectUnauthorized: false }, // Supports Neon sslmode=require
    max: 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 15000,
  });
}

const pool = createPoolForUrl(activeConnectionString);

pool.on('connect', () => {
  console.log(`✅ Connected to ${dbMode === 'local' ? 'Local' : 'Neon'} PostgreSQL`);
});

pool.on('error', (err) => {
  console.error('❌ DB pool error:', err.message);
});

let neonPoolInstance = null;
function getCloudPool() {
  if (!neonConnectionString) return null;
  if (!neonPoolInstance) {
    neonPoolInstance = createPoolForUrl(neonConnectionString);
    neonPoolInstance.on('error', (err) => console.warn('Neon pool background error:', err.message));
  }
  return neonPoolInstance;
}

function updateRuntimeDbConfig({ localUrl, neonUrl }) {
  if (localUrl !== undefined && localUrl.trim()) {
    localConnectionString = cleanUrl(localUrl.trim());
  }
  if (neonUrl !== undefined) {
    neonConnectionString = cleanUrl(neonUrl.trim());
    if (neonPoolInstance) {
      neonPoolInstance.end().catch(() => {});
      neonPoolInstance = null;
    }
  }
  fs.mkdirSync(path.dirname(runtimeCfgPath), { recursive: true });
  fs.writeFileSync(
    runtimeCfgPath,
    JSON.stringify({
      localUrl: encryptText(localConnectionString),
      neonUrl: encryptText(neonConnectionString)
    }, null, 2),
    'utf8'
  );
  return getDbConfigInfo();
}

async function testDbConnection(target = 'local', overrideUrl = null) {
  const targetUrl = overrideUrl
    ? cleanUrl(overrideUrl)
    : target === 'cloud' || target === 'neon'
      ? neonConnectionString
      : localConnectionString;
  if (!targetUrl) return { ok: false, error: 'Connection URL not configured.' };
  const testPool = createPoolForUrl(targetUrl);
  const start = Date.now();
  try {
    await testPool.query('SELECT 1 AS ok');
    return { ok: true, latencyMs: Date.now() - start };
  } catch (err) {
    return { ok: false, error: err.message };
  } finally {
    await testPool.end().catch(() => {});
  }
}

function maskUrl(url) {
  if (!url) return 'Not configured';
  return url.replace(/:([^:@]+)@/, ':****@');
}

function getDbConfigInfo() {
  return {
    dbMode,
    localConfigured: Boolean(localConnectionString),
    cloudConfigured: Boolean(neonConnectionString),
    localMasked: maskUrl(localConnectionString),
    cloudMasked: maskUrl(neonConnectionString),
    localUrlRaw: localConnectionString
  };
}

pool.getCloudPool = getCloudPool;
pool.testDbConnection = testDbConnection;
pool.getDbConfigInfo = getDbConfigInfo;
pool.updateRuntimeDbConfig = updateRuntimeDbConfig;

module.exports = pool;
