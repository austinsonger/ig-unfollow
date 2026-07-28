// The one canonical key for an account. Every Set (selection, whitelist) holds
// this form, never the raw display username — otherwise an imported "@Alice"
// and an API "alice" would be two different accounts.
export function normalizeUsername(value) {
  return String(value == null ? '' : value).trim().replace(/^@+/, '').toLowerCase();
}
