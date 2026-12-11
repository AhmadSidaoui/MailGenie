import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, fontSize, radius, spacing } from '../theme';

// Port of client/src/App.jsx's `.header` — title/sync-note on the left,
// user email + refresh/sign-out on the right.
export default function Header({ userEmail, loading, showSyncNote, onRefresh, onReset }) {
  return (
    <View style={styles.header}>
      <View style={styles.titleBlock}>
        <Text style={styles.title}>Gmail Job Analyzer</Text>
        {showSyncNote && <Text style={styles.syncNote}>Syncing latest emails…</Text>}
      </View>
      <View style={styles.actions}>
        <Text style={styles.userEmail} numberOfLines={1}>
          {userEmail}
        </Text>
        <Pressable style={styles.button} onPress={onRefresh} disabled={loading}>
          {loading ? (
            <ActivityIndicator size="small" color={colors.textHigh} />
          ) : (
            <Text style={styles.buttonText}>Refresh</Text>
          )}
        </Pressable>
        <Pressable style={[styles.button, styles.logoutButton]} onPress={onReset}>
          <Text style={styles.buttonText}>Reset demo</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: spacing.lg,
    gap: spacing.md,
  },
  titleBlock: {
    flexShrink: 1,
  },
  title: {
    color: colors.textHigh,
    fontSize: fontSize.h1,
    fontWeight: '600',
  },
  syncNote: {
    color: colors.text,
    fontSize: fontSize.sm,
    marginTop: spacing.xs,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  userEmail: {
    color: colors.text,
    fontSize: fontSize.body,
    opacity: 0.8,
    maxWidth: 160,
  },
  button: {
    backgroundColor: colors.accentBg,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.sm,
    paddingVertical: spacing.sm - 2,
    paddingHorizontal: spacing.md,
    minWidth: 64,
    alignItems: 'center',
  },
  logoutButton: {
    backgroundColor: 'transparent',
  },
  buttonText: {
    color: colors.textHigh,
    fontSize: fontSize.md,
  },
});
