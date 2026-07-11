import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { google } from 'googleapis';
import open from 'open';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TOKEN_PATH = path.join(__dirname, '..', 'token.json');
// modify (not readonly) is required to trash a message; it still does not
// grant permanent deletion, which needs the much broader mail.google.com scope.
const SCOPES = ['https://www.googleapis.com/auth/gmail.modify'];

function createOAuthClient(redirectUri) {
  return new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    redirectUri
  );
}

// One-time interactive flow: opens the consent screen in the browser,
// catches the redirect on a local loopback server, exchanges the code
// for tokens, and persists them to token.json for future runs.
export async function runAuthFlow() {
  const server = http.createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const redirectUri = `http://localhost:${port}`;
  const oAuth2Client = createOAuthClient(redirectUri);

  const authUrl = oAuth2Client.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    scope: SCOPES,
  });

  const codePromise = new Promise((resolve, reject) => {
    server.on('request', (req, res) => {
      const url = new URL(req.url, redirectUri);
      const code = url.searchParams.get('code');
      const error = url.searchParams.get('error');
      if (error) {
        res.end('Authorization failed. You can close this tab and check the terminal.');
        reject(new Error(`OAuth error: ${error}`));
        return;
      }
      if (code) {
        res.end('Authorization successful! You can close this tab and return to the terminal.');
        resolve(code);
      }
    });
  });

  console.log('Opening browser for Google sign-in / consent...');
  console.log('If it does not open automatically, visit this URL:\n', authUrl);
  await open(authUrl);

  const code = await codePromise;
  server.close();

  const { tokens } = await oAuth2Client.getToken({ code, redirect_uri: redirectUri });
  fs.writeFileSync(TOKEN_PATH, JSON.stringify(tokens, null, 2));
  console.log(`Token saved to ${TOKEN_PATH}`);
  return tokens;
}

// Loads a previously saved token and returns an authenticated OAuth2 client.
// Throws a helpful error if the app has never been authorized yet.
export function getAuthedClient() {
  if (!fs.existsSync(TOKEN_PATH)) {
    throw new Error(
      'No saved Gmail authorization found. Run `npm run auth` in server/ first, ' +
      'then restart the server.'
    );
  }
  const tokens = JSON.parse(fs.readFileSync(TOKEN_PATH, 'utf-8'));
  const oAuth2Client = createOAuthClient('http://localhost');
  oAuth2Client.setCredentials(tokens);

  // Persist refreshed access tokens so we don't lose them on restart.
  oAuth2Client.on('tokens', (newTokens) => {
    const merged = { ...tokens, ...newTokens };
    fs.writeFileSync(TOKEN_PATH, JSON.stringify(merged, null, 2));
  });

  return oAuth2Client;
}
