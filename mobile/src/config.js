// The server's origin — must be set explicitly, there's no safe default.
// In dev this has to be your machine's LAN IP, not localhost (the tablet is
// a separate device), e.g. EXPO_PUBLIC_API_URL=http://192.168.1.23:3901 in
// mobile/.env. In a production build, set it to wherever server/ is deployed.
export const API_URL = process.env.EXPO_PUBLIC_API_URL;

if (!API_URL) {
  throw new Error(
    'EXPO_PUBLIC_API_URL is not set. Add it to mobile/.env (see mobile/.env.example).'
  );
}
