const path = require('node:path');
const fs = require('node:fs');

function loadEnvFile() {
  const envPath = path.join(__dirname, '..', '.env');
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '');
    if (!(key in process.env)) process.env[key] = val;
  }
}

loadEnvFile();

const ROOT_DIR = path.join(__dirname, '..');
const SUPABASE_URL = (process.env.SUPABASE_URL || '')
  .trim()
  .replace(/\/+$/, '')
  .replace(/\/rest\/v1$/i, '')
  .replace(/\/+$/, '');
const SUPABASE_SERVICE_ROLE_KEY = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
const SUPABASE_BUCKET = (process.env.SUPABASE_BUCKET || 'souq-uploads').trim();

module.exports = {
  ROOT_DIR,
  PORT: Number(process.env.PORT) || 3000,
  HOST: process.env.HOST || '0.0.0.0',
  DB_PATH: path.resolve(ROOT_DIR, process.env.DB_PATH || './data/souq.db'),
  UPLOADS_DIR: path.resolve(ROOT_DIR, process.env.UPLOADS_DIR || './uploads'),
  PUBLIC_DIR: path.join(ROOT_DIR, 'public'),
  MAX_IMAGE_MB: Number(process.env.MAX_IMAGE_MB) || 4,
  MAX_IMAGES_PER_LISTING: 8,
  PUBLIC_URL: (
    process.env.PUBLIC_URL ||
    process.env.RENDER_EXTERNAL_URL ||
    (process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}` : '') ||
    'http://localhost:3000'
  ).replace(/\/$/, ''),
  COOKIE_SECURE: process.env.COOKIE_SECURE === 'true',
  SESSION_TTL_DAYS: 30,
  COOKIE_NAME: 'souq_session',
  SUPABASE_URL,
  SUPABASE_SERVICE_ROLE_KEY,
  SUPABASE_BUCKET,
  USE_SUPABASE: Boolean(SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY),
  ADMIN_BOOTSTRAP: {
    name: process.env.ADMIN_NAME || '',
    identifier: process.env.ADMIN_IDENTIFIER || '',
    password: process.env.ADMIN_PASSWORD || ''
  }
};
