# MailGenie (mobile)

React Native/Expo version of the web app in `../client`. Like the web app, it runs in demo mode only: it reads the bundled sample inbox in `src/demoData.js`, with no sign-in, no server and no personal data.

## Why you can't just use Expo Go

The sphere graph uses `react-native-skia`, `react-native-reanimated` and `react-native-gesture-handler`, which are native modules that aren't in the stock Expo Go app. You need a **development build** instead:

```bash
npx eas build --profile development --platform android
```

This requires an [EAS](https://expo.dev) account; the free tier is fine. Install the resulting APK on the device once. After that, `npx expo start` connects to that development build with full hot reload.

## Setup

1. `npm install`
2. Build and install the development client (see above).
3. `npx expo start`

## Structure

- `src/demoData.js`: the sample inbox, identical to `client/src/demoData.js`
- `src/api.js`: serves the sample inbox in memory, so deletes last until you press **Reset demo**
- `src/theme.js`: colors and spacing ported from the web app's CSS
- `src/sphereMath.js`, `src/sphereDraw.js`, `src/components/EmailSphere.jsx`: the Skia port of the web app's animated node graph
- `src/screens/DashboardScreen.jsx`: mirrors the web app's dashboard state machine

## Differences from the web app

- No keyboard shortcuts, since tablets have no keyboard.
- No hover tooltip on the graph. Tapping a node opens the full detail panel instead.
