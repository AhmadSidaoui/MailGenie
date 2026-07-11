import pg from 'pg';

const { Pool } = pg;

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});

export async function ensureSchema() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS classified_emails (
      id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL,
      from_address TEXT NOT NULL,
      subject TEXT NOT NULL,
      email_date TIMESTAMPTZ,
      snippet TEXT,
      category TEXT NOT NULL,
      category_label TEXT NOT NULL,
      reason TEXT,
      classified_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);
}

// Looks up which of today's Gmail message ids have already been classified
// and stored, so we never re-spend a Gemini call on an email we've seen.
export async function getCachedByIds(ids) {
  if (ids.length === 0) return new Map();
  const { rows } = await pool.query(
    'SELECT * FROM classified_emails WHERE id = ANY($1::text[])',
    [ids]
  );
  return new Map(rows.map((r) => [r.id, r]));
}

// Persists successful classifications only — transient failures (Gemini
// rate limits, depleted credits) are intentionally never cached, so the
// next fetch retries them instead of getting stuck as "Unclassified" forever.
export async function insertClassified(emails) {
  for (const e of emails) {
    await pool.query(
      `INSERT INTO classified_emails
        (id, thread_id, from_address, subject, email_date, snippet, category, category_label, reason)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (id) DO NOTHING`,
      [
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

export async function deleteById(id) {
  await pool.query('DELETE FROM classified_emails WHERE id = $1', [id]);
}

// Fast, Gmail-free read of whatever's already classified for today — lets
// the frontend paint immediately while the slower Gmail+Gemini fetch runs.
export async function getTodaysClassified() {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);

  const { rows } = await pool.query(
    'SELECT * FROM classified_emails WHERE email_date >= $1 AND email_date < $2 ORDER BY email_date DESC',
    [today, tomorrow]
  );
  return rows;
}
