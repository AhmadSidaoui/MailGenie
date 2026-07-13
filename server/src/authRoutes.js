import crypto from 'node:crypto';
import express from 'express';
import { generateAuthUrl, exchangeCodeForTokens, getGoogleProfile, getClientForUser, SCOPES } from './auth.js';
import { upsertUser, getUserById } from './db.js';

export const authRouter = express.Router();

authRouter.get('/google', (req, res) => {
  const state = crypto.randomBytes(16).toString('hex');
  req.session.oauthState = state;
  res.redirect(generateAuthUrl(state));
});

authRouter.get('/google/callback', async (req, res) => {
  const { code, state, error } = req.query;

  if (error) {
    return res.redirect('/?auth_error=' + encodeURIComponent(String(error)));
  }
  if (!state || state !== req.session.oauthState) {
    return res.status(400).send('Invalid OAuth state. Please try signing in again.');
  }
  delete req.session.oauthState;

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
      return res.redirect('/?auth_error=' + encodeURIComponent('missing_scopes'));
    }

    const profile = await getGoogleProfile(tokens.access_token);
    const user = await upsertUser({
      googleId: profile.googleId,
      email: profile.email,
      refreshToken: tokens.refresh_token,
    });
    req.session.userId = user.id;
    res.redirect('/');
  } catch (err) {
    console.error('OAuth callback failed:', err);
    res.redirect('/?auth_error=' + encodeURIComponent('sign_in_failed'));
  }
});

authRouter.post('/logout', (req, res) => {
  req.session.destroy(() => {
    res.json({ ok: true });
  });
});

authRouter.get('/me', async (req, res) => {
  if (!req.session.userId) return res.status(401).json({ error: 'Not signed in' });
  const user = await getUserById(req.session.userId);
  if (!user) return res.status(401).json({ error: 'Not signed in' });
  res.json({ email: user.email });
});

// Attaches req.user + req.authClient (an authenticated OAuth2 client built
// from the user's stored refresh token) or 401s. Gmail calls that fail with
// invalid_grant (access revoked from the user's Google account) should be
// caught by the route handler and turned into a 401 too, so the frontend
// re-prompts login instead of showing a generic error.
export async function requireAuth(req, res, next) {
  if (!req.session.userId) return res.status(401).json({ error: 'Not signed in' });
  const user = await getUserById(req.session.userId);
  if (!user || !user.refresh_token) return res.status(401).json({ error: 'Not signed in' });
  req.user = user;
  req.authClient = getClientForUser(user.refresh_token);
  next();
}
