import { fetchTodaysEmails } from './gmail.js';
import { classifyEmails } from './classify.js';
import { getCachedByIds, insertClassified } from './db.js';

// Fetches, classifies (skipping anything already cached), and stores every
// inbox email for one calendar date (YYYY-MM-DD, the caller's local day —
// see server/src/tz.js). Shared by the live "Today" route and the
// historical backfill route below — same pipeline, just parameterized by
// date instead of always "today".
export async function syncDay(authClient, userId, dateStr) {
  const emails = await fetchTodaysEmails(authClient, { dateStr });

  const cached = await getCachedByIds(userId, emails.map((e) => e.id));
  const toClassify = emails.filter((e) => !cached.has(e.id));

  const freshlyClassified = await classifyEmails(toClassify);
  const successful = freshlyClassified.filter((e) => e.categoryLabel !== 'Could not classify');
  await insertClassified(userId, successful);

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

  return { emails: merged, cachedCount: cached.size };
}
