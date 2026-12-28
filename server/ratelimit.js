// Sliding-window in-memory rate limiter for anti-spam & auth protection
const buckets = new Map();

function checkRateLimit(key, maxRequests, windowMs) {
  const now = Date.now();
  let list = buckets.get(key);
  if (!list) {
    list = [];
    buckets.set(key, list);
  }
  const cutoff = now - windowMs;
  while (list.length > 0 && list[0] < cutoff) {
    list.shift();
  }
  if (list.length >= maxRequests) {
    const retryAfterSec = Math.ceil((list[0] + windowMs - now) / 1000);
    return { allowed: false, retryAfterSec };
  }
  list.push(now);
  return { allowed: true, retryAfterSec: 0 };
}

// Periodically prune expired keys to avoid unbounded memory growth
setInterval(() => {
  const cutoff = Date.now() - 10 * 60 * 1000;
  for (const [key, list] of buckets.entries()) {
    while (list.length > 0 && list[0] < cutoff) list.shift();
    if (list.length === 0) buckets.delete(key);
  }
}, 5 * 60 * 1000).unref();

module.exports = { checkRateLimit };
