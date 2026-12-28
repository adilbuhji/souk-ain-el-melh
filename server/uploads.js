const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const config = require('./config');
const sb = require('./supabase');
const { httpError } = require('./validation');

const MAX_BYTES = config.MAX_IMAGE_MB * 1024 * 1024;

function ensureUploadsDir() {
  if (!config.USE_SUPABASE) {
    fs.mkdirSync(config.UPLOADS_DIR, { recursive: true });
  }
}

function detectImageInfo(buffer) {
  if (!buffer || buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { ext: 'jpg', mime: 'image/jpeg' };
  }
  if (
    buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47 &&
    buffer[4] === 0x0d && buffer[5] === 0x0a && buffer[6] === 0x1a && buffer[7] === 0x0a
  ) {
    return { ext: 'png', mime: 'image/png' };
  }
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { ext: 'webp', mime: 'image/webp' };
  }
  return null;
}

async function saveDataUrlImage(dataUrl, subdir = '') {
  if (typeof dataUrl !== 'string') {
    throw httpError(400, 'صيغة الصورة غير صالحة');
  }
  const match = dataUrl.match(/^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) {
    throw httpError(400, 'يُسمح فقط برفع صور JPG أو PNG أو WEBP');
  }
  const base64Body = match[2].replace(/\s+/g, '');
  const buffer = Buffer.from(base64Body, 'base64');
  if (buffer.length === 0 || buffer.length > MAX_BYTES) {
    throw httpError(400, `حجم الصورة يجب أن يكون أقل من ${config.MAX_IMAGE_MB} ميغابايت`);
  }
  const info = detectImageInfo(buffer);
  if (!info) {
    throw httpError(400, 'محتوى الملف ليس صورة صالحة');
  }
  const safeSubdir = subdir ? subdir.replace(/[^a-z0-9_-]/gi, '') : '';
  const filename = `${Date.now()}-${crypto.randomBytes(10).toString('hex')}.${info.ext}`;

  // Permanent free cloud storage when Supabase is configured
  if (config.USE_SUPABASE) {
    const objectPath = safeSubdir ? `${safeSubdir}/${filename}` : filename;
    return await sb.uploadStorage(objectPath, buffer, info.mime);
  }

  ensureUploadsDir();
  const targetDir = safeSubdir ? path.join(config.UPLOADS_DIR, safeSubdir) : config.UPLOADS_DIR;
  fs.mkdirSync(targetDir, { recursive: true });
  fs.writeFileSync(path.join(targetDir, filename), buffer);
  return safeSubdir ? `/uploads/${safeSubdir}/${filename}` : `/uploads/${filename}`;
}

async function deleteLocalUpload(url) {
  if (!url || typeof url !== 'string') return;
  if (config.USE_SUPABASE && url.startsWith('http')) {
    await sb.deleteStorageByUrl(url);
    return;
  }
  if (!url.startsWith('/uploads/')) return;
  const rel = url.slice('/uploads/'.length);
  const resolved = path.resolve(config.UPLOADS_DIR, rel);
  if (!resolved.startsWith(config.UPLOADS_DIR + path.sep)) return;
  try {
    if (fs.existsSync(resolved)) fs.unlinkSync(resolved);
  } catch {}
}

module.exports = { ensureUploadsDir, saveDataUrlImage, deleteLocalUpload };
