import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Header from '../components/Header';
import Tabs from '../components/Tabs';
import FilterBar from '../components/FilterBar';
import DateNav from '../components/DateNav';
import EmailSphere from '../components/EmailSphere';
import DetailSheet from '../components/DetailSheet';
import {
  fetchCached,
  fetchToday,
  fetchDateRange,
  fetchForDate,
  fetchAllHistory,
  deleteEmail,
  localDateStr,
} from '../api';
import { isHighlighted } from '../emailHelpers';
import { colors, spacing } from '../theme';

const ALL_KEY = 'all';

function addDays(dateStr, delta) {
  const d = new Date(`${dateStr}T00:00:00`);
  d.setDate(d.getDate() + delta);
  return localDateStr(d);
}

function yesterdayStr() {
  return addDays(localDateStr(new Date()), -1);
}

// Port of client/src/App.jsx's `Dashboard` component — same state machine,
// same cache-first loading strategy, same optimistic delete. Keyboard
// shortcuts from the web version aren't ported (no keyboard on a tablet).
export default function DashboardScreen({ userEmail, onLogout }) {
  const [view, setView] = useState('today'); // 'today' | 'history'
  const [historyMode, setHistoryMode] = useState('day'); // 'day' | 'all'
  const [emails, setEmails] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [activeFilters, setActiveFilters] = useState(() => new Set());
  const [selected, setSelected] = useState(null);
  const [deleteFromGmail, setDeleteFromGmail] = useState(false);
  const [historyDate, setHistoryDate] = useState(null);
  const [dateRange, setDateRange] = useState(null);

  const cache = useRef(new Map());

  const loadCached = useCallback(async () => {
    try {
      const data = await fetchCached();
      if (data.emails.length > 0) setEmails(data.emails);
    } catch {
      // Silent — the full load() below surfaces any real connectivity error.
    }
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchToday();
      setEmails(data.emails);
      setSelected((prev) => (prev ? data.emails.find((e) => e.id === prev.id) || null : null));
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadCacheKey = useCallback(async (key, fetcher, { force = false } = {}) => {
    if (!force && cache.current.has(key)) {
      setEmails(cache.current.get(key));
      setSelected(null);
      setError(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await fetcher();
      cache.current.set(key, data.emails);
      setEmails(data.emails);
      setSelected(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadForDate = useCallback(
    (dateStr, opts) => loadCacheKey(dateStr, () => fetchForDate(dateStr), opts),
    [loadCacheKey]
  );
  const loadAllHistory = useCallback((opts) => loadCacheKey(ALL_KEY, fetchAllHistory, opts), [loadCacheKey]);

  const enterHistoryDay = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const range = await fetchDateRange();
      setDateRange(range);
      if (!range.earliest) {
        setHistoryDate(null);
        setEmails([]);
        setLoading(false);
        return;
      }
      const yest = yesterdayStr();
      const defaultDate = range.earliest > yest ? range.earliest : yest;
      setHistoryDate(defaultDate);
      await loadForDate(defaultDate);
    } catch (err) {
      setError(err.message);
      setLoading(false);
    }
  }, [loadForDate]);

  useEffect(() => {
    setSelected(null);
    if (view === 'today') {
      loadCached().then(load);
    } else if (historyMode === 'all') {
      loadAllHistory();
    } else if (historyDate) {
      loadForDate(historyDate);
    } else {
      enterHistoryDay();
    }
    // historyDate intentionally excluded — see client/src/App.jsx's Dashboard
    // for the same reasoning; stepDate/jumpToDate load explicitly themselves.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, historyMode, loadCached, load, loadAllHistory, enterHistoryDay]);

  const canGoBack = Boolean(dateRange?.earliest && historyDate && historyDate > dateRange.earliest);
  const canGoForward = Boolean(historyDate && historyDate < yesterdayStr());

  const stepDate = useCallback(
    (delta) => {
      if (!historyDate) return;
      const next = addDays(historyDate, delta);
      setHistoryDate(next);
      loadForDate(next);
    },
    [historyDate, loadForDate]
  );

  const jumpToDate = useCallback(
    (dateStr) => {
      if (!dateStr) return;
      setHistoryDate(dateStr);
      loadForDate(dateStr);
    },
    [loadForDate]
  );

  const refresh = useCallback(() => {
    if (view === 'today') return load();
    if (historyMode === 'all') return loadAllHistory({ force: true });
    if (historyDate) return loadForDate(historyDate, { force: true });
    return enterHistoryDay();
  }, [view, historyMode, historyDate, load, loadAllHistory, loadForDate, enterHistoryDay]);

  const deleteNode = useCallback((target, withGmailTrash) => {
    if (!target) return;
    const dateKey = localDateStr(target.date);

    setEmails((prev) => prev.filter((e) => e.id !== target.id));
    setSelected((prev) => (prev?.id === target.id ? null : prev));
    for (const key of [dateKey, ALL_KEY]) {
      const list = cache.current.get(key);
      if (list) cache.current.set(key, list.filter((e) => e.id !== target.id));
    }

    deleteEmail(target.id, withGmailTrash).catch((err) => {
      setEmails((prev) => (prev.some((e) => e.id === target.id) ? prev : [...prev, target]));
      for (const key of [dateKey, ALL_KEY]) {
        const list = cache.current.get(key);
        if (list && !list.some((e) => e.id === target.id)) cache.current.set(key, [...list, target]);
      }
      Alert.alert('Delete failed', `Couldn't delete "${target.subject}": ${err.message}. It's been restored.`);
    });
  }, []);

  const handleDelete = useCallback(() => {
    deleteNode(selected, deleteFromGmail);
    setDeleteFromGmail(false);
  }, [selected, deleteFromGmail, deleteNode]);

  const counts = emails.reduce((acc, e) => {
    acc[e.category] = (acc[e.category] || 0) + 1;
    return acc;
  }, {});
  counts.HIGHLIGHT = emails.filter(isHighlighted).length;

  const toggleFilter = useCallback((key) => {
    setActiveFilters((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
    setSelected(null);
  }, []);

  const clearFilters = useCallback(() => {
    setActiveFilters(new Set());
    setSelected(null);
  }, []);

  const visible =
    activeFilters.size === 0
      ? emails
      : emails.filter((e) => activeFilters.has(e.category) || (activeFilters.has('HIGHLIGHT') && isHighlighted(e)));

  return (
    <SafeAreaView style={styles.page} edges={['top', 'left', 'right']}>
      <Header
        userEmail={userEmail}
        loading={loading}
        showSyncNote={view === 'today' && loading && emails.length > 0}
        onRefresh={refresh}
        onLogout={onLogout}
      />

      <Tabs
        options={[
          { value: 'today', label: 'Today' },
          { value: 'history', label: 'History' },
        ]}
        value={view}
        onChange={setView}
      />

      {view === 'history' && (
        <>
          <Tabs
            sub
            options={[
              { value: 'day', label: 'By day' },
              { value: 'all', label: 'All history' },
            ]}
            value={historyMode}
            onChange={setHistoryMode}
          />
          {historyMode === 'day' && dateRange?.earliest && historyDate && (
            <DateNav
              date={historyDate}
              minDate={dateRange.earliest}
              maxDate={yesterdayStr()}
              canGoBack={canGoBack}
              canGoForward={canGoForward}
              loading={loading}
              onStep={stepDate}
              onJump={jumpToDate}
            />
          )}
        </>
      )}

      <FilterBar
        counts={counts}
        totalCount={emails.length}
        activeFilters={activeFilters}
        onToggle={toggleFilter}
        onClear={clearFilters}
      />

      {error && (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>Error: {error}</Text>
        </View>
      )}

      {loading && emails.length === 0 && (
        <View style={styles.centerNote}>
          <ActivityIndicator color={colors.text} />
          <Text style={styles.noteText}>
            {view === 'today' ? "Loading today's emails…" : historyMode === 'all' ? 'Loading everything…' : 'Loading…'}
          </Text>
        </View>
      )}

      {!loading && !error && emails.length === 0 && (
        <View style={styles.centerNote}>
          <Text style={styles.noteText}>
            {view === 'today'
              ? 'No emails found for today.'
              : historyMode === 'all'
                ? 'No history yet — classified emails will show up here over time.'
                : dateRange?.earliest
                  ? 'No emails found on this day.'
                  : 'No history yet — classified emails will show up here over time.'}
          </Text>
        </View>
      )}

      {(loading || visible.length > 0) && (
        <View style={styles.graphWrap}>
          <EmailSphere emails={visible} loading={loading} selectedId={selected?.id} onSelect={setSelected} />
        </View>
      )}

      {/* Rendered outside graphWrap (which clips with overflow:hidden) so the
          bottom-sheet variant can slide up from the true screen edge. */}
      <DetailSheet
        email={selected}
        deleteFromGmail={deleteFromGmail}
        onToggleDeleteFromGmail={setDeleteFromGmail}
        onDelete={handleDelete}
        onClose={() => setSelected(null)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: {
    flex: 1,
    backgroundColor: colors.bg,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.lg,
  },
  errorBox: {
    backgroundColor: colors.dangerBg,
    borderColor: colors.dangerBorder,
    borderWidth: 1,
    borderRadius: 8,
    padding: spacing.md,
    marginTop: spacing.md,
  },
  errorText: {
    color: colors.danger,
  },
  centerNote: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  noteText: {
    color: colors.text,
  },
  graphWrap: {
    flex: 1,
    marginTop: spacing.md,
    borderTopLeftRadius: 12,
    borderTopRightRadius: 12,
    borderColor: colors.border,
    borderWidth: 1,
    borderBottomWidth: 0,
    overflow: 'hidden',
  },
});
