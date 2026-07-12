import { google } from 'googleapis';

// modify (not readonly) is required to trash a message; it still does not
// grant permanent deletion, which needs the much broader mail.google.com scope.
// userinfo.email/profile are needed separately — a token scoped only to
// gmail.modify can't call the userinfo endpoint used to identify the signed-in user.
export const SCOPES = [
  'https://www.googleapis.com/auth/gmail.modify',
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/userinfo.profile',
];

// One client, reused for both generateAuthUrl and the token exchange —
// building two clients with different redirect URIs is an easy way to break
// the exchange, since Google validates redirect_uri matches exactly.
export function buildOAuthClient() {
  return new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    process.env.GOOGLE_REDIRECT_URI
  );
}

export function generateAuthUrl(state) {
  const client = buildOAuthClient();
  return client.generateAuthUrl({
    access_type: 'offline',
    // Forces Google to reissue a refresh_token even for a returning user —
    // without this, only the very first consent ever returns one.
    prompt: 'consent',
    scope: SCOPES,
    state,
  });
}

export async function exchangeCodeForTokens(code) {
  const client = buildOAuthClient();
  const { tokens } = await client.getToken(code);
  return tokens;
}

export async function getGoogleProfile(accessToken) {
  const client = buildOAuthClient();
  client.setCredentials({ access_token: accessToken });
  const oauth2 = google.oauth2({ version: 'v2', auth: client });
  const { data } = await oauth2.userinfo.get();
  return { googleId: data.id, email: data.email };
}

// Builds a per-request client from a stored refresh token — googleapis
// silently exchanges it for a fresh access token as needed.
export function getClientForUser(refreshToken) {
  const client = buildOAuthClient();
  client.setCredentials({ refresh_token: refreshToken });
  return client;
}
