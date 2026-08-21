import { Pressable, StyleSheet, Text, View } from 'react-native';
import { categoryColor, colors, fontSize, highlightColor, radius, spacing } from '../theme';

const TOGGLE_FILTER_KEYS = ['REJECTION', 'INTERVIEW', 'RECEIVED', 'NOT_JOB_RELATED', 'UNKNOWN', 'HIGHLIGHT'];

// Port of client/src/App.jsx's `.filters` pill row — "All" clears every
// filter, each category/highlight pill toggles independently (a node shows
// if it matches ANY active filter, same OR semantics as the web app).
export default function FilterBar({ counts, totalCount, activeFilters, onToggle, onClear }) {
  return (
    <View style={styles.row}>
      <Pressable style={[styles.pill, activeFilters.size === 0 && styles.pillActive]} onPress={onClear}>
        <Text style={[styles.pillText, activeFilters.size === 0 && styles.pillTextActive]}>
          {`All (${totalCount})`}
        </Text>
      </Pressable>
      {TOGGLE_FILTER_KEYS.map((key) => {
        const active = activeFilters.has(key);
        const dotColor = key === 'HIGHLIGHT' ? highlightColor : categoryColor[key];
        const label = key === 'HIGHLIGHT' ? 'Purple' : key.replace('_', ' ');
        const count = key === 'HIGHLIGHT' ? counts.HIGHLIGHT || 0 : counts[key] || 0;
        return (
          <Pressable key={key} style={[styles.pill, active && styles.pillActive]} onPress={() => onToggle(key)}>
            <View style={[styles.dot, { backgroundColor: dotColor }]} />
            <Text style={[styles.pillText, active && styles.pillTextActive]}>
              {`${label} (${count})`}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: spacing.sm - 2,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    borderColor: colors.border,
    borderWidth: 1,
  },
  pillActive: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  pillText: {
    color: colors.text,
    fontSize: fontSize.body,
    textTransform: 'capitalize',
  },
  pillTextActive: {
    color: colors.accentText,
    fontWeight: '600',
  },
});
