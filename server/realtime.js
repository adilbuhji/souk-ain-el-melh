// Real-time Server-Sent Events (SSE) hub keyed by userId
const clients = new Map();

function addClient(userId, res) {
  let set = clients.get(userId);
  if (!set) {
    set = new Set();
    clients.set(userId, set);
  }
  set.add(res);
  res.write(': connected\n\n');

  const cleanup = () => {
    const s = clients.get(userId);
    if (s) {
      s.delete(res);
      if (s.size === 0) clients.delete(userId);
    }
  };
  res.on('close', cleanup);
  res.on('error', cleanup);
}

function pushToUser(userId, event, data) {
  const set = clients.get(userId);
  if (!set || set.size === 0) return;
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of set) {
    try {
      res.write(payload);
    } catch {
      set.delete(res);
    }
  }
}

// Heartbeat ping every 25s to keep connections alive behind proxies
setInterval(() => {
  for (const set of clients.values()) {
    for (const res of set) {
      try {
        res.write(': ping\n\n');
      } catch {
        set.delete(res);
      }
    }
  }
}, 25000).unref();

module.exports = { addClient, pushToUser };
