import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { signInWithGoogle } from '../auth';
import { colors, fontSize, radius, spacing } from '../theme';

// Port of client/src/App.jsx's `.auth-screen` — same copy, same layout intent.
export default function AuthScreen({ onSignedIn }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function handleSignIn() {
    setBusy(true);
    setError(null);
    try {
      const result = await signInWithGoogle();
      if (result.ok) {
        onSignedIn();
      } else if (result.error) {
        setError(result.error);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.content}>
        <Text style={styles.title}>Gmail Job Analyzer</Text>
        <Text style={styles.description}>
          See today's job-application emails classified and mapped as a rotating sphere.
        </Text>
        {error && (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{error}</Text>
          </View>
        )}
        <Pressable
          style={({ pressed }) => [styles.button, pressed && styles.buttonPressed]}
          onPress={handleSignIn}
          disabled={busy}
        >
          {busy ? (
            <ActivityIndicator color={colors.accentText} />
          ) : (
            <Text style={styles.buttonText}>Sign in with Google</Text>
          )}
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  content: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
    gap: spacing.md,
  },
  title: {
    color: colors.textHigh,
    fontSize: fontSize.h1Large,
    fontWeight: '600',
    textAlign: 'center',
  },
  description: {
    color: colors.text,
    fontSize: fontSize.md,
    lineHeight: 20,
    textAlign: 'center',
    maxWidth: 380,
  },
  errorBox: {
    backgroundColor: colors.dangerBg,
    borderColor: colors.dangerBorder,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
    maxWidth: 380,
  },
  errorText: {
    color: colors.danger,
    fontSize: fontSize.body,
    lineHeight: 18,
  },
  button: {
    backgroundColor: colors.accent,
    paddingVertical: spacing.md - 2,
    paddingHorizontal: spacing.xl - 4,
    borderRadius: radius.md,
    marginTop: spacing.sm,
  },
  buttonPressed: {
    opacity: 0.9,
  },
  buttonText: {
    color: colors.accentText,
    fontSize: fontSize.md,
    fontWeight: '600',
  },
});
