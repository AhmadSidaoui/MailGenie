import * as WebBrowser from 'expo-web-browser';
import * as Linking from 'expo-linking';
import * as SecureStore from 'expo-secure-store';
import { API_URL } from './config';

const TOKEN_KEY = 'mailgenie_token';

// Same copy the web app shows for these two error codes (client/src/App.jsx)
// — kept in sync so the failure experience matches across platforms.
const AUTH_ERROR_MESSAGES = {
  sign_in_failed: 'Sign-in failed. Please try again.',
  missing_scopes:
    "Google didn't grant Gmail access, so sign-in can't continue. When you sign in again, make sure to approve every permission requested — including \"Read, compose, and send email\" — rather than declining any of them. If you're using a work or school Google account, its admin may be blocking third-party Gmail access entirely; try a personal Google account instead.",
};

export async function getStoredToken() {
  return SecureStore.getItemAsync(TOKEN_KEY);
}

async function storeToken(token) {
  await SecureStore.setItemAsync(TOKEN_KEY, token);
}

async function clearToken() {
  await SecureStore.deleteItemAsync(TOKEN_KEY);
}

// Opens the system browser at the server's OAuth entry point, which does
// the full Google consent flow server-side (unchanged from the web app) and
// redirects back into this app via a custom-scheme deep link carrying
// either a bearer token or an error code — see server/src/authRoutes.js.
export async function signInWithGoogle() {
  const redirectUrl = Linking.createURL('auth');
  const authUrl = `${API_URL}/auth/google?platform=mobile`;

  const result = await WebBrowser.openAuthSessionAsync(authUrl, redirectUrl);
  if (result.type !== 'success' || !result.url) {
    return { ok: false, error: null }; // user cancelled — no message to show
  }

  const { queryParams } = Linking.parse(result.url);
  if (queryParams?.error) {
    const code = String(queryParams.error);
    return { ok: false, error: AUTH_ERROR_MESSAGES[code] || code };
  }
  if (!queryParams?.token) {
    return { ok: false, error: AUTH_ERROR_MESSAGES.sign_in_failed };
  }

  await storeToken(String(queryParams.token));
  return { ok: true };
}

export async function signOut() {
  const token = await getStoredToken();
  await clearToken();
  if (!token) return;
  try {
    await fetch(`${API_URL}/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch {
    // Token is already cleared locally — a failed server-side revoke just
    // means the row expires on its own later, not worth surfacing to the user.
  }
}
