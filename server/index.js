const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const config = require('./config');
const repo = require('./repo');
const { ensureUploadsDir } = require('./uploads');
const { getAuthUser, ensureAdminFromEnv } = require('./auth');
const { addClient } = require('./realtime');
const { httpError } = require('./validation');

const handleAuthRoutes = require('./routes/auth');
const handleMetaRoutes = require('./routes/meta');
const { handleListingsRoutes } = require('./routes/listings');
const handleChatRoutes = require('./routes/chat');
const handleUsersRoutes = require('./routes/users');
const handleNotificationRoutes = require('./routes/notifications');
const handleReportRoutes = require('./routes/reports');
const handleAdminRoutes = require('./routes/admin');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2'
};

function sendJson(res, status, data) {
  const payload = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'SAMEORIGIN'
  });
  res.end(payload);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    const limit = 25 * 1024 * 1024;
    req.on('data', chunk => {
      total += chunk.length;
      if (total > limit) {
        req.destroy();
        reject(httpError(413, 'حجم البيانات المرسلة كبير جداً'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(httpError(400, 'تنسيق البيانات غير صالح (JSON)'));
      }
    });
    req.on('error', reject);
  });
}

function serveStaticFile(res, baseDir, relPath) {
  const safePath = path.normalize(relPath).replace(/^(\.\.[/\\])+/, '');
  const fullPath = path.resolve(baseDir, safePath);
  if (!fullPath.startsWith(baseDir + path.sep) && fullPath !== baseDir) {
    res.writeHead(403);
    res.end('Forbidden');
    return true;
  }
  if (!fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) return false;
  const ext = path.extname(fullPath).toLowerCase();
  const mime = MIME_TYPES[ext] || 'application/octet-stream';
  const cacheControl = ['.html', '.css', '.js'].includes(ext) || safePath === 'sw.js'
    ? 'no-cache'
    : 'public, max-age=604800';
  res.writeHead(200, {
    'Content-Type': mime,
    'Cache-Control': cacheControl,
    'X-Content-Type-Options': 'nosniff'
  });
  fs.createReadStream(fullPath).pipe(res);
  return true;
}

async function boot() {
  repo.init();
  ensureUploadsDir();
  try {
    await ensureAdminFromEnv();
  } catch (err) {
    console.error('[ADMIN BOOTSTRAP WARNING]', err.message);
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname;
    const method = req.method || 'GET';
    const clientIp = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'local').toString().split(',')[0].trim();

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');

    // Local uploads fallback (when not using Supabase Storage)
    if (pathname.startsWith('/uploads/')) {
      const rel = pathname.slice('/uploads/'.length);
      if (!serveStaticFile(res, config.UPLOADS_DIR, rel)) {
        res.writeHead(404);
        res.end('Not found');
      }
      return;
    }

    // Real-time Server-Sent Events stream
    if (method === 'GET' && pathname === '/api/events') {
      const auth = await getAuthUser(req);
      if (!auth) {
        res.writeHead(401);
        res.end('Unauthorized');
        return;
      }
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        'Connection': 'keep-alive',
        'X-Accel-Buffering': 'no'
      });
      addClient(auth.user.id, res);
      return;
    }

    // API routes
    if (pathname.startsWith('/api/')) {
      try {
        const body = ['POST', 'PATCH', 'PUT'].includes(method) ? await readJsonBody(req) : {};
        const ctx = {
          method,
          pathname,
          query: url.searchParams,
          req,
          res,
          body,
          clientIp,
          sendJson: (status, data) => {
            sendJson(res, status, data);
            return true;
          }
        };

        const handled =
          (await handleMetaRoutes(ctx)) ||
          (await handleAuthRoutes(ctx)) ||
          (await handleListingsRoutes(ctx)) ||
          (await handleChatRoutes(ctx)) ||
          (await handleUsersRoutes(ctx)) ||
          (await handleNotificationRoutes(ctx)) ||
          (await handleReportRoutes(ctx)) ||
          (await handleAdminRoutes(ctx));

        if (!handled) sendJson(res, 404, { error: 'المسار غير موجود' });
      } catch (err) {
        const status = err.status || 500;
        if (status >= 500) console.error('[API ERROR]', method, pathname, err);
        sendJson(res, status, { error: err.status ? err.message : 'حدث خطأ في الخادم، يرجى المحاولة لاحقاً' });
      }
      return;
    }

    const rel = pathname === '/' ? 'index.html' : pathname.slice(1);
    if (serveStaticFile(res, config.PUBLIC_DIR, rel)) return;
    if (!path.extname(rel)) {
      serveStaticFile(res, config.PUBLIC_DIR, 'index.html');
      return;
    }
    res.writeHead(404);
    res.end('Not found');
  });

  server.listen(config.PORT, config.HOST, () => {
    const mode = config.USE_SUPABASE ? 'Supabase (Permanent Free Cloud)' : 'SQLite (Local)';
    console.log(`سوق عين الملح يعمل الآن [${mode}] على: http://localhost:${config.PORT}`);
  });
}

boot();
