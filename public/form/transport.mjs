// How the form reaches the tools: one function, `request(path, { body, as })`, which answers the JSON of the tool (`as: 'json'`, the default) or an image
// (`as: 'blob'`), and throws an error with the message of the tool, and the field it is about when it names one. The package's own page uses this one, which
// speaks to the package's server with its key; SCMS gives the form a transport of its own, so the form knows nothing of keys, ports or addresses.
export function fetchTransport({ token, base = '' }) {
  return {
    async request(path, { body, as = 'json' } = {}) {
      const res = await fetch(base + path, { method: body === undefined ? 'GET' : 'POST', headers: { 'x-content-tools-token': token, ...(body === undefined ? {} : { 'content-type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      if (as === 'blob') { if (!res.ok) throw new Error('A saved image could not be loaded.'); return res.blob(); }
      const data = await res.json();
      if (!res.ok) { const e = new Error(data.error || 'The operation failed.'); e.fields = data.fields; e.field = data.field; throw e; }
      return data;
    }
  };
}
