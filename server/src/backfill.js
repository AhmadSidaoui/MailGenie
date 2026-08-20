// One-off catch-up script: fetches + classifies + stores every inbox email
// for each day in a given range, for one user, using their already-stored
// refresh token. Same purpose as the /api/emails/backfill route, just run
// directly from the CLI for a single account instead of through the API.
//
// Usage: node src/backfill.js <email> <start:YYYY-MM-DD> <end:YYYY-MM-DD>
import 'dotenv/config';
import { DateTime } from 'luxon';
import { pool } from './db.js';
import { getClientForUser } from './auth.js';
import { syncDay } from './sync.js';

const [, , email, start, end] = process.argv;
if (!email || !start || !end) {
  console.error('Usage: node src/backfill.js <email> <start:YYYY-MM-DD> <end:YYYY-MM-DD>');
  process.exit(1);
}

const { rows } = await pool.query('SELECT id, refresh_token FROM users WHERE email = $1', [email]);
if (rows.length === 0) {
  console.error(`No user found for ${email}`);
  process.exit(1);
}
const { id: userId, refresh_token: refreshToken } = rows[0];
if (!refreshToken) {
  console.error(`User ${email} has no stored refresh token — sign in again first.`);
  process.exit(1);
}

const authClient = getClientForUser(refreshToken);

let cursor = DateTime.fromISO(start);
const last = DateTime.fromISO(end);
let totalFetched = 0;

while (cursor <= last) {
  const dateStr = cursor.toFormat('yyyy-MM-dd');
  try {
    const { emails, cachedCount } = await syncDay(authClient, userId, dateStr);
    totalFetched += emails.length;
    console.log(`${dateStr}: ${emails.length} email(s) (${cachedCount} already cached)`);
  } catch (err) {
    console.error(`${dateStr}: FAILED — ${err.message}`);
  }
  cursor = cursor.plus({ days: 1 });
}

console.log(`\nDone. ${totalFetched} total emails seen across the range.`);
await pool.end();
