import crypto from 'node:crypto';
import pg from 'pg';
import { DateTime } from 'luxon';
import { todayInZone, zonedDayBounds, safeZone } from './tz.js';

const MOBILE_SESSION_TTL_DAYS = 90;

const { Pool } = pg;

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
  max: 5,
  keepAlive: true,
  // Recycle idle connections well before Render's external Postgres (or an
  // intermediate NAT) has a chance to silently drop them — a client sitting
  // on a dead connection hangs the *next* query until it times out, rather
  // than failing fast.
  idleTimeoutMillis: 10000,
  connectionTimeoutMillis: 10000,
});

pool.on('error', (err) => {
  console.error('Unexpected Postgres pool error (idle client likely dropped):', err.message);
});

export async function ensureSchema() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      google_id TEXT UNIQUE NOT NULL,
      email TEXT NOT NULL,
      refresh_token TEXT,
      timezone TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);
  // Added after the table already existed in production — IF NOT EXISTS
  // makes this safe to run on every boot rather than needing a one-off
  // migration step.
  await pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS timezone TEXT');

  await pool.query(`
    CREATE TABLE IF NOT EXISTS classified_emails (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      id TEXT NOT NULL,
      thread_id TEXT NOT NULL,
      from_address TEXT NOT NULL,
      subject TEXT NOT NULL,
      email_date TIMESTAMPTZ,
      snippet TEXT,
      category TEXT NOT NULL,
      category_label TEXT NOT NULL,
      reason TEXT,
      classified_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (user_id, id)
    )
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_classified_emails_user_date
      ON classified_emails (user_id, email_date DESC)
  `);

  // Same shape connect-pg-simple expects. Created here (via the pool we
  // already know is reliable) instead of relying on its own
  // createTableIfMissing — that path was retrying in a tight, failing loop.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS session (
      sid VARCHAR NOT NULL COLLATE "default",
      sess JSON NOT NULL,
      expire TIMESTAMP(6) NOT NULL,
      PRIMARY KEY (sid)
    )
  `);
  await pool.query('CREATE INDEX IF NOT EXISTS "IDX_session_expire" ON session (expire)');

  // Bearer-token sessions for the mobile app, which has no cookie jar to
  // rely on. token_hash stores SHA-256(token), never the raw token, so a DB
  // leak alone can't hand out live credentials.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS mobile_sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      expires_at TIMESTAMPTZ NOT NULL
    )
  `);
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

// Mints a new opaque bearer token for a mobile sign-in and stores its hash.
// The raw token is returned once here and never persisted or logged.
export async function createMobileSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = DateTime.now().plus({ days: MOBILE_SESSION_TTL_DAYS }).toJSDate();
  await pool.query(
    'INSERT INTO mobile_sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)',
    [hashToken(token), userId, expiresAt]
  );
  return token;
}

// Resolves a bearer token to its user, or null if missing/expired. A valid
// token's expiry slides forward on use, so an actively-used install never
// gets logged out while an abandoned one eventually expires.
export async function getUserByMobileToken(token) {
  const tokenHash = hashToken(token);
  const { rows } = await pool.query(
    `SELECT u.* FROM mobile_sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1 AND s.expires_at > now()`,
    [tokenHash]
  );
  if (rows.length === 0) return null;

  const expiresAt = DateTime.now().plus({ days: MOBILE_SESSION_TTL_DAYS }).toJSDate();
  await pool.query('UPDATE mobile_sessions SET expires_at = $1 WHERE token_hash = $2', [expiresAt, tokenHash]);
  return rows[0];
}

export async function deleteMobileSession(token) {
  await pool.query('DELETE FROM mobile_sessions WHERE token_hash = $1', [hashToken(token)]);
}

// Finds or creates a user by their Google account id, keeping whatever
// refresh_token was previously stored if this login didn't return a new one
// (Google only issues one on first consent, or when prompt=consent forces it).
export async function upsertUser({ googleId, email, refreshToken }) {
  const { rows } = await pool.query(
    `INSERT INTO users (google_id, email, refresh_token)
     VALUES ($1, $2, $3)
     ON CONFLICT (google_id) DO UPDATE SET
       email = EXCLUDED.email,
       refresh_token = COALESCE(EXCLUDED.refresh_token, users.refresh_token)
     RETURNING id, google_id, email, refresh_token`,
    [googleId, email, refreshToken || null]
  );
  return rows[0];
}

export async function getUserById(id) {
  const { rows } = await pool.query('SELECT * FROM users WHERE id = $1', [id]);
  return rows[0] || null;
}

// Remembers the browser's IANA timezone against the user's row so the
// background scheduler (server/src/scheduler.js) can resolve "today" for
// them correctly even with no live request to read it from. Cheap to call
// on every authenticated request — skipped entirely when it hasn't changed.
export async function updateUserTimezone(userId, timeZone) {
  if (!timeZone) return;
  await pool.query(
    'UPDATE users SET timezone = $1 WHERE id = $2 AND timezone IS DISTINCT FROM $1',
    [timeZone, userId]
  );
}

// Every user with a usable refresh token — what the scheduler loops over to
// sync each account's "today" on a fixed interval, independent of whether
// anyone has the app open.
export async function getUsersForSync() {
  const { rows } = await pool.query(
    'SELECT id, email, refresh_token, timezone FROM users WHERE refresh_token IS NOT NULL'
  );
  return rows;
}

// Looks up which of today's Gmail message ids have already been classified
// and stored for this user, so we never re-spend a Gemini call on an email
// we've seen.
export async function getCachedByIds(userId, ids) {
  if (ids.length === 0) return new Map();
  const { rows } = await pool.query(
    'SELECT * FROM classified_emails WHERE user_id = $1 AND id = ANY($2::text[])',
    [userId, ids]
  );
  return new Map(rows.map((r) => [r.id, r]));
}

// Persists successful classifications only — transient failures (Gemini
// rate limits, depleted credits) are intentionally never cached, so the
// next fetch retries them instead of getting stuck as "Unclassified" forever.
export async function insertClassified(userId, emails) {
  for (const e of emails) {
    await pool.query(
      `INSERT INTO classified_emails
        (user_id, id, thread_id, from_address, subject, email_date, snippet, category, category_label, reason)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (user_id, id) DO NOTHING`,
      [
        userId,
        e.id,
        e.threadId,
        e.from,
        e.subject,
        e.date ? new Date(e.date) : null,
        e.snippet,
        e.category,
        e.categoryLabel,
        e.reason,
      ]
    );
  }
}

export async function deleteById(userId, id) {
  await pool.query('DELETE FROM classified_emails WHERE user_id = $1 AND id = $2', [userId, id]);
}

// Fast, Gmail-free read of whatever's already classified for today (in the
// caller's timezone — see server/src/tz.js) for this user — lets the
// frontend paint immediately while the slower Gmail+Gemini fetch runs.
export async function getTodaysClassified(userId, timeZone) {
  const { start, end } = zonedDayBounds(todayInZone(timeZone), timeZone);

  const { rows } = await pool.query(
    'SELECT * FROM classified_emails WHERE user_id = $1 AND email_date >= $2 AND email_date < $3 ORDER BY email_date DESC',
    [userId, start, end]
  );
  return rows;
}

// Classified emails for one specific calendar day, as experienced in the
// caller's timezone — powers the History day-by-day browser.
export async function getClassifiedForDate(userId, dateStr, timeZone) {
  const { start, end } = zonedDayBounds(dateStr, timeZone);

  const { rows } = await pool.query(
    'SELECT * FROM classified_emails WHERE user_id = $1 AND email_date >= $2 AND email_date < $3 ORDER BY email_date DESC',
    [userId, start, end]
  );
  return rows;
}

// The earliest and most recent dates this user has any classified email for,
// as calendar dates in the caller's timezone — lets the frontend bound how
// far back the History day-navigator can go.
export async function getClassifiedDateRange(userId, timeZone) {
  const { rows } = await pool.query(
    'SELECT MIN(email_date) AS earliest, MAX(email_date) AS latest FROM classified_emails WHERE user_id = $1',
    [userId]
  );
  const { earliest, latest } = rows[0];
  const zone = safeZone(timeZone);
  return {
    earliest: earliest ? DateTime.fromJSDate(earliest).setZone(zone).toFormat('yyyy-MM-dd') : null,
    latest: latest ? DateTime.fromJSDate(latest).setZone(zone).toFormat('yyyy-MM-dd') : null,
  };
}

// Every classified email this user has ever had stored, most recent first —
// capped so the sphere (and the query) stay reasonable as history grows.
// Sits alongside the day-by-day browser as an explicit "view everything" mode.
export async function getAllClassified(userId, { limit = 400 } = {}) {
  const { rows } = await pool.query(
    'SELECT * FROM classified_emails WHERE user_id = $1 ORDER BY email_date DESC LIMIT $2',
    [userId, limit]
  );
  return rows;
}
