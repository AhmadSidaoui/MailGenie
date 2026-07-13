// One-off maintenance script: re-runs Gemini classification against every
// email already stored in the database, using the current category scheme
// (server/src/classify.js) — no Gmail access needed, since it re-classifies
// from the subject/sender/snippet already saved rather than re-fetching mail.
//
// Run with: node src/reclassify.js
import 'dotenv/config';
import { pool } from './db.js';
import { classifyEmails } from './classify.js';

async function main() {
  const { rows } = await pool.query('SELECT * FROM classified_emails ORDER BY email_date DESC');
  console.log(`Re-classifying ${rows.length} stored emails...`);

  const asEmails = rows.map((r) => ({
    id: r.id,
    userId: r.user_id,
    threadId: r.thread_id,
    from: r.from_address,
    subject: r.subject,
    date: r.email_date,
    snippet: r.snippet,
    // Full body was never stored — the snippet is the best substitute we have.
    body: r.snippet,
  }));

  const results = await classifyEmails(asEmails, { concurrency: 3 });

  let updated = 0;
  let skipped = 0;
  for (const e of results) {
    if (e.categoryLabel === 'Could not classify') {
      skipped++;
      continue;
    }
    await pool.query(
      `UPDATE classified_emails
       SET category = $1, category_label = $2, reason = $3, classified_at = now()
       WHERE user_id = $4 AND id = $5`,
      [e.category, e.categoryLabel, e.reason, e.userId, e.id]
    );
    updated++;
  }

  console.log(`Done. Updated ${updated}, skipped ${skipped} (classifier errors, left unchanged).`);
  await pool.end();
}

main().catch((err) => {
  console.error('Reclassify failed:', err);
  process.exit(1);
});
