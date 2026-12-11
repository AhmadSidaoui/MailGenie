import { DEMO_EMAILS } from './demoData';

// MailGenie runs in demo mode only: every call below is served from the
// bundled sample inbox in demoData.js. Nothing is sent to a server and no
// personal data is read or stored anywhere.
export const DEMO = true;

// Mutable in-memory copy so deletes persist for the rest of the session
// without ever touching the bundled DEMO_EMAILS constant.
let demoStore = null;
function getDemoStore() {
  if (!demoStore) demoStore = DEMO_EMAILS.map((e) => ({ ...e }));
  return demoStore;
}

// Restores the original sample inbox (undoes any deletes).
export function resetDemo() {
  demoStore = null;
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function localDateStr(dateInput) {
  const d = new Date(dateInput);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export async function fetchCached() {
  return { emails: getDemoStore() };
}

// Simulates the slower "sync + classify" round trip of the original app.
export async function fetchToday() {
  await delay(500);
  return { emails: getDemoStore() };
}

// Bounds for the History day-navigator.
export async function fetchDateRange() {
  const dates = getDemoStore().map((e) => localDateStr(e.date)).sort();
  return { earliest: dates[0] || null, latest: dates[dates.length - 1] || null };
}

// One specific day's emails — what History browses, one day at a time.
export async function fetchForDate(dateStr) {
  await delay(200);
  return { emails: getDemoStore().filter((e) => localDateStr(e.date) === dateStr) };
}

// Everything at once — the alternative to browsing day by day.
export async function fetchAllHistory() {
  await delay(300);
  return { emails: getDemoStore() };
}

export async function deleteEmail(id) {
  await delay(150);
  demoStore = getDemoStore().filter((e) => e.id !== id);
  return { ok: true };
}
