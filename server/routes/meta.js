const repo = require('../repo');

async function handleMetaRoutes(ctx) {
  if (ctx.method === 'GET' && ctx.pathname === '/api/meta') {
    const meta = await repo.getMeta();
    return ctx.sendJson(200, meta);
  }
  return false;
}

module.exports = handleMetaRoutes;
