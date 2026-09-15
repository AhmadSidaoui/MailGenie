import { google } from 'googleapis';
import { DateTime } from 'luxon';

function formatDate(dateStr) {
  return dateStr.replaceAll('-', '/');
}

function decodeBase64Url(data) {
  return Buffer.from(data, 'base64url').toString('utf-8');
}

function stripHtml(html) {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Walks the (possibly nested/multipart) Gmail message payload looking for
// a text/plain part first, falling back to text/html stripped of markup.
function extractBody(payload) {
  if (!payload) return '';

  let plain = '';
  let html = '';

  function walk(part) {
    if (!part) return;
    const mimeType = part.mimeType || '';
    if (mimeType === 'text/plain' && part.body?.data) {
      plain += decodeBase64Url(part.body.data);
    } else if (mimeType === 'text/html' && part.body?.data) {
      html += decodeBase64Url(part.body.data);
    }
    if (part.parts) {
      part.parts.forEach(walk);
    }
  }

  walk(payload);

  if (plain.trim()) return plain.trim();
  if (html.trim()) return stripHtml(html);
  return '';
}

function getHeader(headers, name) {
  const header = headers?.find((h) => h.name.toLowerCase() === name.toLowerCase());
  return header?.value || '';
}

// Fetches inbox messages received on `dateStr` (YYYY-MM-DD, the caller's
// local calendar date — see server/src/tz.js) with bodies decoded to plain
// text, ready to hand to the classifier. `in:inbox` alone (no is:read/
// is:unread) already matches both read and unread messages — Gmail only
// excludes either when a query explicitly asks for one.
export async function fetchTodaysEmails(authClient, { dateStr, maxResults = 500 }) {
  const gmail = google.gmail({ version: 'v1', auth: authClient });

  const tomorrowStr = DateTime.fromISO(dateStr).plus({ days: 1 }).toFormat('yyyy-MM-dd');
  const q = `in:inbox after:${formatDate(dateStr)} before:${formatDate(tomorrowStr)}`;

  // A single list call caps out at 100 results per page even if maxResults
  // asks for more — a busy day used to silently lose everything past that
  // cap since nextPageToken was never followed. Page through until either
  // Gmail says there's nothing left or `maxResults` is reached.
  const messages = [];
  let pageToken;
  do {
    const listRes = await gmail.users.messages.list({
      userId: 'me',
      q,
      maxResults: Math.min(100, maxResults - messages.length),
      pageToken,
    });
    messages.push(...(listRes.data.messages || []));
    pageToken = listRes.data.nextPageToken;
  } while (pageToken && messages.length < maxResults);

  const results = [];
  let index = 0;
  const CONCURRENCY = 5;

  async function worker() {
    while (index < messages.length) {
      const current = messages[index++];
      const msgRes = await gmail.users.messages.get({
        userId: 'me',
        id: current.id,
        format: 'full',
      });
      const msg = msgRes.data;
      const headers = msg.payload?.headers;

      results.push({
        id: msg.id,
        threadId: msg.threadId,
        from: getHeader(headers, 'From'),
        subject: getHeader(headers, 'Subject') || '(no subject)',
        date: getHeader(headers, 'Date'),
        snippet: msg.snippet || '',
        body: extractBody(msg.payload).slice(0, 4000),
      });
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, messages.length) }, worker)
  );

  // Workers finish out of order; restore Gmail's newest-first ordering.
  const order = new Map(messages.map((m, i) => [m.id, i]));
  results.sort((a, b) => order.get(a.id) - order.get(b.id));

  return results;
}

// Moves a message to Gmail's Trash — recoverable there for 30 days, unlike
// a permanent delete (which this app deliberately never does).
export async function trashMessage(authClient, messageId) {
  const gmail = google.gmail({ version: 'v1', auth: authClient });
  await gmail.users.messages.trash({ userId: 'me', id: messageId });
}
