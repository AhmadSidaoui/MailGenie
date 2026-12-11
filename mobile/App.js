import { StyleSheet } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import DashboardScreen from './src/screens/DashboardScreen';
import { colors } from './src/theme';

const DEMO_EMAIL_ADDRESS = 'demo@example.com';

// Demo mode only: no sign-in, no server. The dashboard reads the bundled
// sample inbox (src/demoData.js), so no personal data is ever accessed.
export default function App() {
  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <StatusBar style="light" />
        <DashboardScreen userEmail={DEMO_EMAIL_ADDRESS} />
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
