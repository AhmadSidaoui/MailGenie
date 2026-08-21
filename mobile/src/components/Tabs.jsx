import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, fontSize, radius, spacing } from '../theme';

// Port of client/src/App.jsx's `.view-toggle`/`.view-tab` pill-group —
// reused for both the Today/History toggle and the By day/All history
// sub-toggle.
export default function Tabs({ options, value, onChange, sub = false }) {
  return (
    <View style={[styles.group, sub && styles.subGroup]}>
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <Pressable
            key={opt.value}
            style={[styles.tab, active && styles.tabActive]}
            onPress={() => onChange(opt.value)}
          >
            <Text style={[styles.tabText, active && styles.tabTextActive]}>{opt.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  group: {
    flexDirection: 'row',
    alignSelf: 'flex-start',
    gap: 2,
    padding: 3,
    borderRadius: radius.md,
    backgroundColor: colors.panelBg,
    borderColor: colors.border,
    borderWidth: 1,
  },
  subGroup: {
    marginTop: spacing.sm,
  },
  tab: {
    paddingVertical: spacing.sm - 2,
    paddingHorizontal: spacing.md + 2,
    borderRadius: radius.sm,
  },
  tabActive: {
    backgroundColor: colors.accent,
  },
  tabText: {
    color: colors.text,
    fontSize: fontSize.body,
  },
  tabTextActive: {
    color: colors.accentText,
    fontWeight: '600',
  },
});
