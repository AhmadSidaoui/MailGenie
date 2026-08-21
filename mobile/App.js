import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import AuthScreen from './src/screens/AuthScreen';
import DashboardScreen from './src/screens/DashboardScreen';
import { getStoredToken, signOut } from './src/auth';
import { fetchMe } from './src/api';
import { colors } from './src/theme';

export default function App() {
  const [checked, setChecked] = useState(false);
  const [userEmail, setUserEmail] = useState(null);

  useEffect(() => {
    (async () => {
      const token = await getStoredToken();
      if (!token) {
        setChecked(true);
        return;
      }
      try {
        const data = await fetchMe();
        setUserEmail(data.email);
      } catch {
        // Token is invalid/expired server-side — drop it and fall back to
        // the sign-in screen rather than getting stuck.
        await signOut();
      } finally {
        setChecked(true);
      }
    })();
  }, []);

  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <StatusBar style="light" />
        {!checked ? (
          <View style={styles.root} />
        ) : userEmail ? (
          <DashboardScreen
            userEmail={userEmail}
            onLogout={() => {
              signOut().finally(() => setUserEmail(null));
            }}
          />
        ) : (
          <AuthScreen
            onSignedIn={async () => {
              const data = await fetchMe();
              setUserEmail(data.email);
            }}
          />
        )}
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.bg,
  },
});
