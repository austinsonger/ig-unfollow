export function $(selector, root = document) {
  return root.querySelector(selector);
}

export function escapeHtml(str) {
  return String(str === null || str === undefined ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function setText(selector, text) {
  const el = $(selector);
  if (el) el.textContent = text;
}

export function setHtml(selector, html) {
  const el = $(selector);
  if (el) el.innerHTML = html;
}

export function setBar(selector, done, total) {
  const el = $(selector);
  if (el) el.style.width = total ? `${Math.min(100, (done / total) * 100)}%` : '0%';
}

// Object URLs are revoked on the next tick: revoking synchronously can race the
// download in Safari, and never revoking leaks the blob for the page's lifetime.
export function downloadFile(filename, text, mime = 'application/json') {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

// navigator.clipboard is unavailable in some embedded contexts and rejects when
// the document is not focused, so fall back to the textarea + execCommand path.
export async function copyToClipboard(text) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (e) {
    // fall through
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch (e) {
    return false;
  }
}
