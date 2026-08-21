import { API_URL } from './config';
import { getStoredToken } from './auth';

// Sent on every date-bounded request so the server resolves "today"/day
// boundaries in the device's calendar, not its own — same reasoning as
// client/src/api.js (Render runs UTC, which disagrees with local midnight).
let cachedTz = null;
function deviceTimeZone() {
  if (cachedTz) return cachedTz;
  try {
    cachedTz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    cachedTz = 'UTC';
  }
  return cachedTz;
}

async function authedFetch(path, options = {}) {
  const token = await getStoredToken();
  const res = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      ...(options.headers || {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
  const data = await res.json();
  if (!res.ok) {
    const err = new Error(data.error || 'Request failed');
    err.status = res.status;
    throw err;
  }
  return data;
}

export function localDateStr(dateInput) {
  const d = new Date(dateInput);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export async function fetchMe() {
  return authedFetch('/auth/me');
}

export async function fetchCached() {
  return authedFetch(`/api/emails/cached?tz=${encodeURIComponent(deviceTimeZone())}`);
}

export async function fetchToday() {
  return authedFetch(`/api/emails/today?tz=${encodeURIComponent(deviceTimeZone())}`);
}

// Bounds for the History day-navigator.
export async function fetchDateRange() {
  return authedFetch(`/api/emails/date-range?tz=${encodeURIComponent(deviceTimeZone())}`);
}

// One specific day's emails — what History browses, one day at a time.
export async function fetchForDate(dateStr) {
  return authedFetch(`/api/emails/by-date?date=${dateStr}&tz=${encodeURIComponent(deviceTimeZone())}`);
}

// Everything at once, capped — the alternative to browsing day by day.
export async function fetchAllHistory() {
  return authedFetch('/api/emails/all');
}

export async function deleteEmail(id, fromGmail) {
  return authedFetch(`/api/emails/${id}?fromGmail=${fromGmail}`, { method: 'DELETE' });
}
