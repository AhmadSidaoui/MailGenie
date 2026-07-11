import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { getAuthedClient } from './auth.js';
import { fetchTodaysEmails, trashMessage } from './gmail.js';
import { classifyEmails } from './classify.js';
import { ensureSchema, getCachedByIds, insertClassified, deleteById, getTodaysClassified } from './db.js';

const app = express();
const PORT = process.env.PORT || 3001;

app.use(cors());

function rowToEmail(row) {
  return {
    id: row.id,
    threadId: row.thread_id,
    from: row.from_address,
    subject: row.subject,
    date: row.email_date,
    snippet: row.snippet,
    category: row.category,
    categoryLabel: row.category_label,
    reason: row.reason,
  };
}

// DB-only read, no Gmail/Gemini calls — lets the frontend paint instantly
// with whatever's already classified while it kicks off the slower
// /api/emails/today fetch in the background.
app.get('/api/emails/cached', async (req, res) => {
  try {
    const rows = await getTodaysClassified();
    const emails = rows.map(rowToEmail);
    res.json({ count: emails.length, emails });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/emails/today', async (req, res) => {
  try {
    const authClient = getAuthedClient();
    const emails = await fetchTodaysEmails(authClient);

    const cached = await getCachedByIds(emails.map((e) => e.id));
    const toClassify = emails.filter((e) => !cached.has(e.id));

    const freshlyClassified = await classifyEmails(toClassify);
    const successful = freshlyClassified.filter((e) => e.categoryLabel !== 'Could not classify');
    await insertClassified(successful);

    const merged = emails.map((e) => {
      const row = cached.get(e.id);
      if (row) {
        return {
          ...e,
          category: row.category,
          categoryLabel: row.category_label,
          reason: row.reason,
        };
      }
      return freshlyClassified.find((f) => f.id === e.id) || e;
    });

    res.json({ count: merged.length, emails: merged, cachedCount: cached.size });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

// Always removes the classification record. If `fromGmail=true` is passed,
// also moves the underlying message to Gmail's Trash (recoverable there for
// 30 days) — this endpoint never permanently deletes anything.
app.delete('/api/emails/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const fromGmail = req.query.fromGmail === 'true';

    if (fromGmail) {
      const authClient = getAuthedClient();
      await trashMessage(authClient, id);
    }
    await deleteById(id);

    res.json({ ok: true, trashedInGmail: fromGmail });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

ensureSchema()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`Gmail Analyzer server running at http://localhost:${PORT}`);
    });
  })
  .catch((err) => {
    console.error('Failed to set up the database:', err.message);
    process.exit(1);
  });
