import { useEffect, useRef } from 'react';
import { Linking, Pressable, StyleSheet, Switch, Text, View, useWindowDimensions } from 'react-native';
import BottomSheet, { BottomSheetScrollView } from '@gorhom/bottom-sheet';
import { colors, fontSize, radius, spacing } from '../theme';
import { formatDate, nodeColor, stripEmailBrackets } from '../emailHelpers';

// Port of client/src/App.jsx's `.detail-panel`. The web CSS already designs
// this as a floating top-right card on wide screens and a bottom sheet on
// narrow ones — the same split is used here: a plain floating View in
// landscape/tablet-wide layouts, @gorhom/bottom-sheet in portrait.
const WIDE_BREAKPOINT = 640;

function DetailContent({ email, deleteFromGmail, onToggleDeleteFromGmail, onDelete, onClose }) {
  return (
    <View style={styles.content}>
      <View style={styles.headerRow}>
        <View style={[styles.badge, { backgroundColor: `${nodeColor(email)}22` }]}>
          <Text style={[styles.badgeText, { color: nodeColor(email) }]}>{email.categoryLabel}</Text>
        </View>
        <Pressable onPress={onClose} hitSlop={8}>
          <Text style={styles.close}>×</Text>
        </Pressable>
      </View>

      <Text style={styles.subject}>{email.subject}</Text>
      <Text style={styles.meta}>
        {stripEmailBrackets(email.from)} · {formatDate(email.date)}
      </Text>
      <Text style={styles.reason}>{email.reason}</Text>
      <Text style={styles.snippet}>{email.snippet}</Text>

      <Pressable onPress={() => Linking.openURL(`https://mail.google.com/mail/u/0/#all/${email.threadId}`)}>
        <Text style={styles.link}>Open in Gmail ↗</Text>
      </Pressable>

      <View style={styles.danger}>
        <View style={styles.checkboxRow}>
          <Switch
            value={deleteFromGmail}
            onValueChange={onToggleDeleteFromGmail}
            trackColor={{ true: colors.danger }}
          />
          <Text style={styles.checkboxLabel}>Also move to Gmail Trash</Text>
        </View>
        <Pressable style={styles.deleteButton} onPress={onDelete}>
          <Text style={styles.deleteButtonText}>Remove from board</Text>
        </Pressable>
      </View>
    </View>
  );
}

export default function DetailSheet({ email, deleteFromGmail, onToggleDeleteFromGmail, onDelete, onClose }) {
  const { width } = useWindowDimensions();
  const wide = width >= WIDE_BREAKPOINT;
  const bottomSheetRef = useRef(null);

  useEffect(() => {
    if (wide || !bottomSheetRef.current) return;
    if (email) bottomSheetRef.current.expand();
    else bottomSheetRef.current.close();
  }, [email, wide]);

  if (wide) {
    if (!email) return null;
    return (
      <View style={styles.floatingCard}>
        <DetailContent
          email={email}
          deleteFromGmail={deleteFromGmail}
          onToggleDeleteFromGmail={onToggleDeleteFromGmail}
          onDelete={onDelete}
          onClose={onClose}
        />
      </View>
    );
  }

  return (
    <BottomSheet
      ref={bottomSheetRef}
      index={-1}
      snapPoints={['68%']}
      enablePanDownToClose
      onClose={onClose}
      backgroundStyle={styles.sheetBackground}
      handleIndicatorStyle={styles.sheetHandle}
    >
      <BottomSheetScrollView contentContainerStyle={styles.sheetScrollContent}>
        {email && (
          <DetailContent
            email={email}
            deleteFromGmail={deleteFromGmail}
            onToggleDeleteFromGmail={onToggleDeleteFromGmail}
            onDelete={onDelete}
            onClose={onClose}
          />
        )}
      </BottomSheetScrollView>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  floatingCard: {
    position: 'absolute',
    top: spacing.lg,
    right: spacing.lg,
    width: 300,
    maxHeight: '90%',
    backgroundColor: colors.glassBg,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: spacing.lg,
    shadowColor: '#000',
    shadowOpacity: 0.5,
    shadowRadius: 30,
    shadowOffset: { width: 0, height: 8 },
    elevation: 12,
  },
  sheetBackground: {
    backgroundColor: colors.glassBg,
  },
  sheetHandle: {
    backgroundColor: colors.border,
  },
  sheetScrollContent: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xl,
  },
  content: {
    gap: spacing.sm,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  badge: {
    borderRadius: radius.sm,
    paddingVertical: 4,
    paddingHorizontal: spacing.sm,
  },
  badgeText: {
    fontSize: fontSize.sm,
    fontWeight: '600',
  },
  close: {
    color: colors.text,
    fontSize: 22,
    lineHeight: 22,
  },
  subject: {
    color: colors.textHigh,
    fontSize: fontSize.lg,
    fontWeight: '600',
  },
  meta: {
    color: colors.text,
    fontSize: fontSize.sm,
  },
  reason: {
    color: colors.textHigh,
    fontSize: fontSize.body,
    lineHeight: 18,
  },
  snippet: {
    color: colors.text,
    fontSize: fontSize.sm,
    lineHeight: 17,
    borderTopColor: colors.border,
    borderTopWidth: 1,
    paddingTop: spacing.sm,
  },
  link: {
    color: colors.accent,
    fontSize: fontSize.body,
  },
  danger: {
    borderTopColor: colors.border,
    borderTopWidth: 1,
    paddingTop: spacing.md,
    gap: spacing.sm,
  },
  checkboxRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  checkboxLabel: {
    color: colors.text,
    fontSize: fontSize.sm,
  },
  deleteButton: {
    backgroundColor: colors.dangerBg,
    borderColor: colors.dangerBorder,
    borderWidth: 1,
    borderRadius: radius.sm,
    paddingVertical: spacing.sm,
    alignItems: 'center',
  },
  deleteButtonText: {
    color: colors.danger,
    fontSize: fontSize.body,
    fontWeight: '600',
  },
});
