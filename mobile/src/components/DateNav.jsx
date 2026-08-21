import { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { colors, fontSize, radius, spacing } from '../theme';
import { localDateStr } from '../api';

function formatDateLabel(dateStr) {
  if (!dateStr) return '';
  const d = new Date(`${dateStr}T00:00:00`);
  return d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
}

// Port of client/src/App.jsx's `.date-nav` — Previous/Next buttons plus a
// tappable date label that opens the platform's native date picker
// (replacing the web's `<input type="date">`).
export default function DateNav({ date, minDate, maxDate, canGoBack, canGoForward, loading, onStep, onJump }) {
  const [showPicker, setShowPicker] = useState(false);

  function openPicker() {
    if (!date) return;
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({
        value: new Date(`${date}T00:00:00`),
        mode: 'date',
        minimumDate: minDate ? new Date(`${minDate}T00:00:00`) : undefined,
        maximumDate: maxDate ? new Date(`${maxDate}T00:00:00`) : undefined,
        onChange: (event, selected) => {
          if (event.type === 'set' && selected) onJump(localDateStr(selected));
        },
      });
      return;
    }
    setShowPicker(true);
  }

  return (
    <View style={styles.row}>
      <Pressable style={styles.navButton} onPress={() => onStep(-1)} disabled={!canGoBack || loading}>
        <Text style={[styles.navButtonText, (!canGoBack || loading) && styles.disabledText]}>← Previous day</Text>
      </Pressable>

      <Pressable style={styles.current} onPress={openPicker}>
        <Text style={styles.currentLabel}>{formatDateLabel(date)}</Text>
      </Pressable>

      <Pressable style={styles.navButton} onPress={() => onStep(1)} disabled={!canGoForward || loading}>
        <Text style={[styles.navButtonText, (!canGoForward || loading) && styles.disabledText]}>Next day →</Text>
      </Pressable>

      {Platform.OS === 'ios' && showPicker && (
        <DateTimePicker
          value={new Date(`${date}T00:00:00`)}
          mode="date"
          display="inline"
          minimumDate={minDate ? new Date(`${minDate}T00:00:00`) : undefined}
          maximumDate={maxDate ? new Date(`${maxDate}T00:00:00`) : undefined}
          onChange={(event, selected) => {
            setShowPicker(false);
            if (event.type === 'set' && selected) onJump(localDateStr(selected));
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  navButton: {
    backgroundColor: colors.panelBg,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.sm,
    paddingVertical: spacing.sm - 2,
    paddingHorizontal: spacing.sm + 2,
  },
  navButtonText: {
    color: colors.textHigh,
    fontSize: fontSize.body,
  },
  disabledText: {
    opacity: 0.4,
  },
  current: {
    flex: 1,
    alignItems: 'center',
  },
  currentLabel: {
    color: colors.text,
    fontSize: fontSize.sm,
  },
});
