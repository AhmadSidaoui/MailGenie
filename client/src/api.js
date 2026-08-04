import { DEMO_EMAILS } from './demoData';

export const DEMO = import.meta.env.MODE === 'demo';

// Sent on every date-bounded request so the server resolves "today"/day
// boundaries in the browser's calendar, not its own (Render runs UTC,
// which silently disagreed with anyone not near UTC around midnight).
const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone;

// Mutable in-memory copy so deletes persist for the rest of the session
// without ever touching the bundled DEMO_EMAILS constant.
let demoStore = null;
function getDemoStore() {
  if (!demoStore) demoStore = DEMO_EMAILS.map((e) => ({ ...e }));
  return demoStore;
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function fetchCached() {
  if (DEMO) return { emails: getDemoStore() };
  const res = await fetch(`/api/emails/cached?tz=${encodeURIComponent(TZ)}`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

export async function fetchToday() {
  if (DEMO) {
    await delay(500);
    return { emails: getDemoStore() };
  }
  const res = await fetch(`/api/emails/today?tz=${encodeURIComponent(TZ)}`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

export function localDateStr(dateInput) {
  const d = new Date(dateInput);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// Bounds for the History day-navigator.
export async function fetchDateRange() {
  if (DEMO) {
    const dates = getDemoStore().map((e) => localDateStr(e.date)).sort();
    return { earliest: dates[0] || null, latest: dates[dates.length - 1] || null };
  }
  const res = await fetch(`/api/emails/date-range?tz=${encodeURIComponent(TZ)}`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

// One specific day's emails — what History now browses, one day at a time.
export async function fetchForDate(dateStr) {
  if (DEMO) {
    await delay(200);
    return { emails: getDemoStore().filter((e) => localDateStr(e.date) === dateStr) };
  }
  const res = await fetch(`/api/emails/by-date?date=${dateStr}&tz=${encodeURIComponent(TZ)}`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

// Everything at once, capped — the alternative to browsing day by day.
export async function fetchAllHistory() {
  if (DEMO) {
    await delay(300);
    return { emails: getDemoStore() };
  }
  const res = await fetch('/api/emails/all');
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

export async function deleteEmail(id, fromGmail) {
  if (DEMO) {
    await delay(150);
    demoStore = getDemoStore().filter((e) => e.id !== id);
    return { ok: true, trashedInGmail: false };
  }
  const res = await fetch(`/api/emails/${id}?fromGmail=${fromGmail}`, { method: 'DELETE' });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Delete failed');
  return data;
}
