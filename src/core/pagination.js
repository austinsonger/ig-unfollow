// Clamps rather than returning an empty slice: filters shrink the list under the
// user's feet, and landing on a blank page 7 of 3 reads as "everything vanished".
export function paginate(items, { page = 0, pageSize = 100 } = {}) {
  const size = Math.max(1, Math.floor(pageSize) || 1);
  const pageCount = Math.max(1, Math.ceil(items.length / size));
  const current = Math.min(Math.max(0, Math.floor(page) || 0), pageCount - 1);
  const start = current * size;
  const end = Math.min(start + size, items.length);
  return { page: current, pageCount, pageSize: size, start, end, items: items.slice(start, end) };
}
