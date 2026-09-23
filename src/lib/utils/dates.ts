/**
 * The calendar date on the user's own clock, as YYYY-MM-DD.
 *
 * `new Date().toISOString().slice(0, 10)` is the UTC date. For a user in
 * India (UTC+5:30) that is still *yesterday* until 05:30, so tasks created or
 * scheduled after midnight landed on the wrong day. Use this for anything a
 * person thinks of as "today".
 */
export function localDateString(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}
