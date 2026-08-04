import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import session from 'express-session';
import connectPgSimple from 'connect-pg-simple';
import { trashMessage, fetchTodaysEmails } from './gmail.js';
import { classifyEmails } from './classify.js';
import {
  pool,
  ensureSchema,
  getCachedByIds,
  insertClassified,
  deleteById,
  getTodaysClassified,
  getClassifiedForDate,
  getClassifiedDateRange,
  getAllClassified,
} from './db.js';
import { authRouter, requireAuth } from './authRoutes.js';
import { todayInZone } from './tz.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLIENT_DIST = path.join(__dirname, '..', '..', 'client', 'dist');

const app = express();
const PORT = process.env.PORT || 3001;
const isProd = process.env.NODE_ENV === 'production';

// Required behind Render's TLS-terminating proxy so Express's view of
// req.secure/protocol matches reality (affects secure cookies).
app.set('trust proxy', 1);

const PgSession = connectPgSimple(session);
app.use(
  session({
    // createTableIfMissing is deliberately omitted (defaults to false) — the
    // session table is created in ensureSchema() via the same pool instead,
    // since connect-pg-simple's own table-check-and-create path was retrying
    // in a tight, failing loop against this DB.
    store: new PgSession({ pool, tableName: 'session' }),
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      secure: isProd,
      // 'lax' (not 'strict') because the OAuth callback is a cross-site
      // top-level navigation that 'strict' cookies aren't reliably sent on.
      sameSite: 'lax',
      maxAge: 30 * 24 * 60 * 60 * 1000,
    },
  })
);

app.use('/auth', authRouter);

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
// /api/emails/today fetch in the background. `tz` is the browser's IANA
// timezone (see client/src/api.js) — "today" is a calendar concept and has
// to be resolved in the user's zone, not the server's (Render runs UTC).
app.get('/api/emails/cached', requireAuth, async (req, res) => {
  try {
    const rows = await getTodaysClassified(req.user.id, req.query.tz);
    const emails = rows.map(rowToEmail);
    res.json({ count: emails.length, emails });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

// Bounds for the History day-navigator — how far back it can go, and the
// most recent day it has any data for.
app.get('/api/emails/date-range', requireAuth, async (req, res) => {
  try {
    const range = await getClassifiedDateRange(req.user.id, req.query.tz);
    res.json(range);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// One specific day's classified emails, DB-only (no Gmail/Gemini calls) —
// this is what "History" now browses, one day at a time.
app.get('/api/emails/by-date', requireAuth, async (req, res) => {
  try {
    const { date } = req.query;
    if (!DATE_RE.test(date || '')) {
      return res.status(400).json({ error: 'date must be in YYYY-MM-DD format' });
    }
    const rows = await getClassifiedForDate(req.user.id, date, req.query.tz);
    const emails = rows.map(rowToEmail);
    res.json({ count: emails.length, emails, date });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

// Everything at once, DB-only, capped — an alternative to the day-by-day
// browser for anyone who'd rather see the whole picture in one sphere.
app.get('/api/emails/all', requireAuth, async (req, res) => {
  try {
    const rows = await getAllClassified(req.user.id, { limit: 400 });
    const emails = rows.map(rowToEmail);
    res.json({ count: emails.length, emails });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/emails/today', requireAuth, async (req, res) => {
  try {
    const dateStr = todayInZone(req.query.tz);
    const emails = await fetchTodaysEmails(req.authClient, { dateStr });

    const cached = await getCachedByIds(req.user.id, emails.map((e) => e.id));
    const toClassify = emails.filter((e) => !cached.has(e.id));

    const freshlyClassified = await classifyEmails(toClassify);
    const successful = freshlyClassified.filter((e) => e.categoryLabel !== 'Could not classify');
    await insertClassified(req.user.id, successful);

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
    if (err.message?.includes('invalid_grant')) {
      return res.status(401).json({ error: 'Gmail access was revoked. Please sign in again.' });
    }
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

// Always removes the classification record. If `fromGmail=true` is passed,
// also moves the underlying message to Gmail's Trash (recoverable there for
// 30 days) — this endpoint never permanently deletes anything.
app.delete('/api/emails/:id', requireAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const fromGmail = req.query.fromGmail === 'true';

    if (fromGmail) {
      await trashMessage(req.authClient, id);
    }
    await deleteById(req.user.id, id);

    res.json({ ok: true, trashedInGmail: fromGmail });
  } catch (err) {
    if (err.message?.includes('invalid_grant')) {
      return res.status(401).json({ error: 'Gmail access was revoked. Please sign in again.' });
    }
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

if (isProd) {
  app.use(express.static(CLIENT_DIST));
  // Express 5's path-to-regexp rejects a bare '*' route — a no-path
  // catch-all middleware serves the SPA shell for any route not already
  // handled above (auth/api routes and static files take precedence).
  app.use((req, res) => {
    res.sendFile(path.join(CLIENT_DIST, 'index.html'));
  });
}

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
