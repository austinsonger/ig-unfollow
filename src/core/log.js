export function createLogEntry({ username, ok, message = '', at = Date.now() }) {
  return {
    username: String(username || ''),
    ok: !!ok,
    message: String(message || ''),
    at,
  };
}

export function filterLogEntries(entries, { status = 'all', search = '' } = {}) {
  const q = String(search || '').trim().toLowerCase();
  return entries.filter((entry) => {
    if (status === 'ok' && !entry.ok) return false;
    if (status === 'failed' && entry.ok) return false;
    if (!q) return true;
    return entry.username.toLowerCase().includes(q) || entry.message.toLowerCase().includes(q);
  });
}

export function formatLogEntry(entry) {
  return `${entry.ok ? '✓' : '✗'} @${entry.username}${entry.message ? ` — ${entry.message}` : ''}`;
}

export function logCounts(entries) {
  let ok = 0;
  for (const entry of entries) if (entry.ok) ok++;
  return { total: entries.length, ok, failed: entries.length - ok };
}
