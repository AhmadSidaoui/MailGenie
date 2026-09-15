import cron from 'node-cron';
import { getUsersForSync } from './db.js';
import { getClientForUser } from './auth.js';
import { syncDay } from './sync.js';
import { todayInZone } from './tz.js';

const INTERVAL_CRON = '*/15 * * * *'; // every 15 minutes

// Syncs every user's "today" (in their own stored timezone) on a fixed
// interval — this is what actually catches an email that arrives after
// someone's last visit, including the last few minutes before their day
// rolls over: opening the app is no longer the only thing that triggers a
// fetch. One user's failure (revoked access, a transient Gmail/Gemini
// error) is logged and skipped rather than blocking the rest of the run.
//
// Caveat: this only fires while the server process is actually running. A
// Render service on a plan that spins down after inactivity won't run this
// on schedule while asleep — an always-on plan (or an external pinger/cron
// hitting the app to keep it awake) is needed for this to be reliable.
async function runSyncPass() {
  const users = await getUsersForSync();
  for (const user of users) {
    try {
      const zone = user.timezone || 'utc';
      const authClient = getClientForUser(user.refresh_token);
      const { emails } = await syncDay(authClient, user.id, todayInZone(zone));
      console.log(`[scheduler] synced ${user.email}: ${emails.length} email(s) for ${todayInZone(zone)}`);
    } catch (err) {
      console.error(`[scheduler] sync failed for ${user.email}:`, err.message);
    }
  }
}

export function startScheduler() {
  cron.schedule(INTERVAL_CRON, () => {
    runSyncPass().catch((err) => console.error('[scheduler] pass failed:', err.message));
  });
  console.log(`[scheduler] started, running every 15 minutes (cron: ${INTERVAL_CRON})`);
}
