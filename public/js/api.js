// API client & real-time SSE listener
window.SoukAPI = (function () {
  let eventSource = null;
  const listeners = new Map();

  async function request(method, path, body = null) {
    const opts = {
      method,
      credentials: 'same-origin',
      headers: {}
    };
    if (body !== null) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    const res = await fetch(path, opts);
    let data = {};
    try { data = await res.json(); } catch {}
    if (!res.ok) {
      const err = new Error(data.error || 'تعذر تنفيذ الطلب');
      err.status = res.status;
      throw err;
    }
    return data;
  }

  function on(event, handler) {
    if (!listeners.has(event)) listeners.set(event, new Set());
    listeners.get(event).add(handler);
    return () => listeners.get(event).delete(handler);
  }

  function emit(event, data) {
    const set = listeners.get(event);
    if (!set) return;
    for (const fn of set) fn(data);
  }

  function connectStream() {
    disconnectStream();
    try {
      eventSource = new EventSource('/api/events');
      eventSource.addEventListener('new_message', e => {
        try { emit('new_message', JSON.parse(e.data)); } catch {}
      });
    } catch {}
  }

  function disconnectStream() {
    if (eventSource) {
      eventSource.close();
      eventSource = null;
    }
  }

  return {
    get: path => request('GET', path),
    post: (path, body) => request('POST', path, body),
    patch: (path, body) => request('PATCH', path, body),
    del: path => request('DELETE', path),
    on,
    connectStream,
    disconnectStream
  };
})();
