# MailGenie (mobile)

React Native/Expo port of the web app in `../client`, talking to the same
Express/Postgres backend in `../server`. See `../.claude/plans` (or ask
Claude) for the full design writeup.

## Why you can't just use Expo Go

This app uses `react-native-skia`, `react-native-reanimated`, and
`react-native-gesture-handler` for the sphere graph — native modules that
aren't in the stock Expo Go app. You need a **development build** instead:

```bash
npx eas build --profile development --platform android
```

(requires an [EAS](https://expo.dev) account — free tier is fine). Install
the resulting APK on the tablet once; after that, `npx expo start` and
scanning the QR code (or pressing `a`) connects to that dev build with full
hot reload, same as Expo Go would.

## Setup

1. `npm install`
2. Copy `.env.example` to `.env` and set `EXPO_PUBLIC_API_URL` to your
   server's address. In dev this must be your computer's **LAN IP**, not
   `localhost` — the tablet is a separate device on the network (e.g.
   `http://192.168.1.23:3901`, matching `server/.env`'s `PORT`).
3. Make sure `server/src/authRoutes.js`'s mobile OAuth branch redirects to
   `mailgenie://auth` — already wired up, no config needed on the server
   side beyond it being reachable from the tablet.
4. Build and install the dev client (see above), then `npx expo start`.

## Structure

- `src/theme.js` — colors/spacing ported from the web app's CSS.
- `src/api.js`, `src/auth.js` — talk to the shared backend; auth uses a
  bearer token (from a mobile-specific OAuth redirect) stored in
  `expo-secure-store`, instead of the web app's cookie session.
- `src/sphereMath.js`, `src/sphereDraw.js`, `src/components/EmailSphere.jsx`
  — the Skia port of `client/src/EmailGraph.jsx`'s animated node graph.
- `src/screens/` — `AuthScreen` and `DashboardScreen` (the latter mirrors
  `client/src/App.jsx`'s `Dashboard` state machine almost exactly).

## Known gaps vs. the web app (by design, not oversight)

- No demo mode (`client/src/demoData.js` isn't ported).
- No keyboard shortcuts — there's no keyboard on a tablet.
- No hover tooltip on the graph — touch has no hover; tap-to-select already
  opens the full detail panel, which covers the same info.
