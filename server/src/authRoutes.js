import crypto from 'node:crypto';
import express from 'express';
import { generateAuthUrl, exchangeCodeForTokens, getGoogleProfile, getClientForUser, SCOPES } from './auth.js';
import {
  upsertUser,
  getUserById,
  createMobileSession,
  getUserByMobileToken,
  deleteMobileSession,
  updateUserTimezone,
} from './db.js';

export const authRouter = express.Router();

// Redirects an errored/failed mobile sign-in back into the app via the same
// custom-scheme deep link a successful one uses, carrying the same error
// codes the web flow already uses (client/src/App.jsx has copy for both).
function redirectMobileError(res, code) {
  res.redirect('mailgenie://auth?error=' + encodeURIComponent(code));
}

function getBearerToken(req) {
  const header = req.get('authorization') || '';
  return header.startsWith('Bearer ') ? header.slice(7).trim() : null;
}

authRouter.get('/google', (req, res) => {
  const state = crypto.randomBytes(16).toString('hex');
  req.session.oauthState = state;
  req.session.oauthPlatform = req.query.platform === 'mobile' ? 'mobile' : 'web';
  res.redirect(generateAuthUrl(state));
});

authRouter.get('/google/callback', async (req, res) => {
  const { code, state, error } = req.query;
  const platform = req.session.oauthPlatform === 'mobile' ? 'mobile' : 'web';

  if (error) {
    if (platform === 'mobile') return redirectMobileError(res, String(error));
    return res.redirect('/?auth_error=' + encodeURIComponent(String(error)));
  }
  if (!state || state !== req.session.oauthState) {
    if (platform === 'mobile') return redirectMobileError(res, 'sign_in_failed');
    return res.status(400).send('Invalid OAuth state. Please try signing in again.');
  }
  delete req.session.oauthState;
  delete req.session.oauthPlatform;

  try {
    const tokens = await exchangeCodeForTokens(code);

    // Google can grant a *subset* of the requested scopes (e.g. a Workspace
    // admin blocking third-party Gmail access, or the consent screen letting
    // the user deny just the Gmail permission) without treating that as an
    // error — the exchange still succeeds, just with a token that can't
    // actually call the Gmail API. Catch that here rather than silently
    // creating a session that will fail the moment it tries to fetch mail.
    const grantedScopes = (tokens.scope || '').split(' ');
    const missingScopes = SCOPES.filter((s) => !grantedScopes.includes(s));
    if (missingScopes.length > 0) {
      console.error('OAuth granted incomplete scopes, missing:', missingScopes);
      if (platform === 'mobile') return redirectMobileError(res, 'missing_scopes');
      return res.redirect('/?auth_error=' + encodeURIComponent('missing_scopes'));
    }

    const profile = await getGoogleProfile(tokens.access_token);
    const user = await upsertUser({
      googleId: profile.googleId,
      email: profile.email,
      refreshToken: tokens.refresh_token,
    });

    if (platform === 'mobile') {
      // No cookie session is needed for a mobile sign-in — the bearer token
      // is the only credential the app will use from here on.
      const token = await createMobileSession(user.id);
      return req.session.destroy(() => res.redirect('mailgenie://auth?token=' + token));
    }

    req.session.userId = user.id;
    res.redirect('/');
  } catch (err) {
    console.error('OAuth callback failed:', err);
    if (platform === 'mobile') return redirectMobileError(res, 'sign_in_failed');
    res.redirect('/?auth_error=' + encodeURIComponent('sign_in_failed'));
  }
});

authRouter.post('/logout', (req, res) => {
  const bearer = getBearerToken(req);
  if (bearer) {
    return deleteMobileSession(bearer).then(() => res.json({ ok: true }));
  }
  req.session.destroy(() => {
    res.json({ ok: true });
  });
});

authRouter.get('/me', async (req, res) => {
  const bearer = getBearerToken(req);
  const user = bearer ? await getUserByMobileToken(bearer) : req.session.userId ? await getUserById(req.session.userId) : null;
  if (!user) return res.status(401).json({ error: 'Not signed in' });
  res.json({ email: user.email });
});

// Attaches req.user + req.authClient (an authenticated OAuth2 client built
// from the user's stored refresh token) or 401s. Accepts either the web
// cookie session or a mobile `Authorization: Bearer <token>` header — both
// resolve to the same user row, so every /api/emails/* route works
// unchanged for either caller. Gmail calls that fail with invalid_grant
// (access revoked from the user's Google account) should be caught by the
// route handler and turned into a 401 too, so the client re-prompts login
// instead of showing a generic error.
export async function requireAuth(req, res, next) {
  const bearer = getBearerToken(req);
  const user = bearer ? await getUserByMobileToken(bearer) : req.session.userId ? await getUserById(req.session.userId) : null;
  if (!user || !user.refresh_token) return res.status(401).json({ error: 'Not signed in' });
  req.user = user;
  req.authClient = getClientForUser(user.refresh_token);
  // Fire-and-forget: keeps the stored timezone current for the background
  // scheduler (server/src/scheduler.js) without making every request wait
  // on it. A stale/missing value just falls back to UTC there, so losing an
  // occasional update here is harmless.
  if (req.query.tz) updateUserTimezone(user.id, req.query.tz).catch(() => {});
  next();
}
