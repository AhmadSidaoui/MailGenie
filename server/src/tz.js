import { DateTime } from 'luxon';

// Falls back to UTC (the server's own zone on Render) if the client didn't
// send one, or sent something Intl doesn't recognize — better to silently
// use UTC than to 500 the request over a malformed header.
export function safeZone(timeZone) {
  return timeZone && DateTime.local().setZone(timeZone).isValid ? timeZone : 'utc';
}

// "Today" as a YYYY-MM-DD calendar date *in the user's timezone*, not the
// server's — this is what was silently wrong before: Render runs in UTC, so
// a naive `new Date()` on the server could disagree with the user's actual
// calendar day by several hours around midnight in either direction.
export function todayInZone(timeZone) {
  return DateTime.now().setZone(safeZone(timeZone)).toFormat('yyyy-MM-dd');
}

// The [start, end) instant range covering one calendar day (dateStr,
// YYYY-MM-DD) as experienced in timeZone — used to bound the TIMESTAMPTZ
// `email_date` column, which stores a real instant derived from each
// email's own Date header and needs a correctly zoned boundary to match
// against, not a UTC- or server-local one.
export function zonedDayBounds(dateStr, timeZone) {
  const start = DateTime.fromISO(dateStr, { zone: safeZone(timeZone) }).startOf('day');
  return { start: start.toJSDate(), end: start.plus({ days: 1 }).toJSDate() };
}
