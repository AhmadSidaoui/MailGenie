import { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import EmailGraph, { CATEGORY_COLOR, CATEGORY_ORDER, nodeColor, isHighlighted, HIGHLIGHT_COLOR } from './EmailGraph';
import GraphErrorBoundary from './GraphErrorBoundary';
import {
  DEMO,
  fetchCached,
  fetchToday,
  fetchDateRange,
  fetchForDate,
  fetchAllHistory,
  deleteEmail,
  localDateStr,
} from './api';
import './App.css';

// 'HIGHLIGHT' isn't a classification category — it's the cross-cutting
// purple tag (see EmailGraph's isHighlighted) offered as its own toggle
// alongside the real categories.
const TOGGLE_FILTER_KEYS = ['REJECTION', 'INTERVIEW', 'RECEIVED', 'NOT_JOB_RELATED', 'UNKNOWN', 'HIGHLIGHT'];
const DEMO_EMAIL_ADDRESS = 'demo@example.com';
const ALL_KEY = 'all'; // cache key for the "everything at once" history mode

function formatDate(dateStr) {
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    month: 'short',
    day: 'numeric',
  });
}

function formatDateLabel(dateStr) {
  if (!dateStr) return '';
  const d = new Date(`${dateStr}T00:00:00`);
  return d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
}

function addDays(dateStr, delta) {
  const d = new Date(`${dateStr}T00:00:00`);
  d.setDate(d.getDate() + delta);
  return localDateStr(d);
}

function yesterdayStr() {
  return addDays(localDateStr(new Date()), -1);
}

function stripEmailBrackets(from) {
  return from.replace(/<[^>]+>/g, '').trim() || from;
}

export default function App() {
  const [authChecked, setAuthChecked] = useState(DEMO);
  const [userEmail, setUserEmail] = useState(DEMO ? DEMO_EMAIL_ADDRESS : null);
  const [authError, setAuthError] = useState(null);

  useEffect(() => {
    if (DEMO) return;

    const params = new URLSearchParams(window.location.search);
    const err = params.get('auth_error');
    if (err) {
      const messages = {
        sign_in_failed: 'Sign-in failed. Please try again.',
        missing_scopes:
          "Google didn't grant Gmail access, so sign-in can't continue. When you sign in again, make sure to approve every permission requested — including \"Read, compose, and send email\" — rather than declining any of them. If you're using a work or school Google account, its admin may be blocking third-party Gmail access entirely; try a personal Google account instead.",
      };
      setAuthError(messages[err] || err);
      window.history.replaceState({}, '', window.location.pathname);
    }

    fetch('/auth/me')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => setUserEmail(data?.email || null))
      .finally(() => setAuthChecked(true));
  }, []);

  if (!authChecked) {
    return <div className="auth-screen" />;
  }

  if (!userEmail) {
    return (
      <div className="auth-screen">
        <h1>Gmail Job Analyzer</h1>
        <p>See today's job-application emails classified and mapped as a rotating sphere.</p>
        {authError && <div className="error">{authError}</div>}
        <a className="google-signin" href="/auth/google">
          Sign in with Google
        </a>
      </div>
    );
  }

  return (
    <Dashboard
      userEmail={userEmail}
      onLogout={() => {
        if (DEMO) {
          window.location.reload();
          return;
        }
        fetch('/auth/logout', { method: 'POST' }).finally(() => setUserEmail(null));
      }}
    />
  );
}

function Dashboard({ userEmail, onLogout }) {
  const [view, setView] = useState('today'); // 'today' | 'history'
  const [historyMode, setHistoryMode] = useState('day'); // 'day' | 'all'
  const [emails, setEmails] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  // Empty set = no filters active = show everything ("All"). Any number of
  // category/highlight filters can be active at once; a node is visible if
  // it matches ANY of them.
  const [activeFilters, setActiveFilters] = useState(() => new Set());
  const [selected, setSelected] = useState(null);
  const [deleteFromGmail, setDeleteFromGmail] = useState(false);

  // History is a day-by-day browser, bounded by [dateRange.earliest, yesterday]
  // — "today" always stays on the live Today tab, never shown here — plus an
  // "all at once" mode for anyone who'd rather see everything in one sphere.
  const [historyDate, setHistoryDate] = useState(null);
  const [dateRange, setDateRange] = useState(null);

  // Every day (or the 'all' bucket) already fetched this session, keyed by
  // date string ('all' for the everything-mode) — a repeat visit to a day
  // is instant, no network round-trip. Cleared implicitly on page reload;
  // kept in sync with deletes below so a removed email can't resurface from
  // a stale cache entry.
  const cache = useRef(new Map());

  // Fast, DB-only paint: shows whatever's already classified immediately,
  // so there's something to look at and click on the moment the page opens.
  const loadCached = useCallback(async () => {
    try {
      const data = await fetchCached();
      if (data.emails.length > 0) setEmails(data.emails);
    } catch {
      // Silent — the full load() below will surface any real connectivity error.
    }
  }, []);

  // Slower, authoritative sync: fetches from Gmail and classifies anything
  // new. Runs in the background — it never blocks the graph the user is
  // already looking at, and preserves the current selection if it survives.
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

  // Shared cache-first loader for anything History-related (one day, or
  // everything). `force` bypasses the cache — used by the Refresh button.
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

  // Entering History in "day" mode: find how far back it can go, then
  // default to yesterday (or the earliest available day, if even that's
  // more recent than yesterday) and load that day.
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
    // historyDate is intentionally excluded — switching modes/views shouldn't
    // re-trigger just because a prior day-navigation already changed it;
    // stepDate/jumpToDate load explicitly themselves.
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

  // Optimistic delete: the node vanishes from the graph the instant you
  // click/press a key, before the network round-trip even starts — no
  // confirmation dialog. The DELETE call (and the optional Gmail Trash call
  // inside it) runs in the background; it's only rolled back — node
  // restored, error shown — if that call actually fails, which should be rare.
  // Every cache bucket the email could appear in (its own day, and/or the
  // "all" bucket) is kept in sync too, so navigating away and back can't
  // resurrect something already deleted.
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
      window.alert(`Couldn't delete "${target.subject}": ${err.message}. It's been restored.`);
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
      : emails.filter(
          (e) => activeFilters.has(e.category) || (activeFilters.has('HIGHLIGHT') && isHighlighted(e))
        );

  // Same ordering the helix itself lays nodes out in (grouped by category),
  // so Left/Right walk to the visually closest node — through the rest of
  // the current category first, then spilling into the next one.
  const sortedVisible = useMemo(
    () => [...visible].sort((a, b) => CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category)),
    [visible]
  );

  // Keyboard: Left/Right step through sortedVisible; Up/Down step to the
  // previous/next day while browsing History day-by-day; Enter deletes the
  // selected email from the board only (kept in Gmail); Ctrl/Cmd+Enter also
  // moves it to Gmail Trash. Both delete shortcuts are fixed regardless of
  // the detail panel's "Also move to Gmail Trash" checkbox — the checkbox
  // only governs the on-screen button.
  useEffect(() => {
    function handleKeyDown(e) {
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        if (sortedVisible.length === 0) return;
        e.preventDefault();
        setSelected((prev) => {
          if (!prev) {
            return e.key === 'ArrowRight' ? sortedVisible[0] : sortedVisible[sortedVisible.length - 1];
          }
          const idx = sortedVisible.findIndex((em) => em.id === prev.id);
          if (idx === -1) return sortedVisible[0];
          const nextIdx =
            e.key === 'ArrowRight' ? Math.min(idx + 1, sortedVisible.length - 1) : Math.max(idx - 1, 0);
          return sortedVisible[nextIdx];
        });
        return;
      }

      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        if (view !== 'history' || historyMode !== 'day' || loading) return;
        e.preventDefault();
        if (e.key === 'ArrowUp' && canGoBack) stepDate(-1);
        if (e.key === 'ArrowDown' && canGoForward) stepDate(1);
        return;
      }

      if (e.key === 'Enter') {
        if (!selected) return;
        e.preventDefault();
        deleteNode(selected, e.ctrlKey || e.metaKey);
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [sortedVisible, selected, deleteNode, view, historyMode, loading, canGoBack, canGoForward, stepDate]);

  return (
    <div className="page">
      {DEMO && (
        <div className="demo-banner">
          Demo mode — sample data, not a real inbox.{' '}
          <a href="https://github.com/AhmadSidaoui/MailGenie" target="_blank" rel="noreferrer">
            View source ↗
          </a>
        </div>
      )}
      <header className="header">
        <div>
          <h1>Gmail Job Analyzer</h1>
          {loading && view === 'today' && emails.length > 0 && (
            <p className="sync-note">Syncing latest emails…</p>
          )}
        </div>
        <div className="header-actions">
          <span className="user-email">{userEmail}</span>
          <button onClick={refresh} disabled={loading}>
            {loading ? 'Loading…' : 'Refresh'}
          </button>
          <button className="logout-button" onClick={onLogout}>
            Sign out
          </button>
        </div>
      </header>

      <div className="view-toggle">
        <button
          className={view === 'today' ? 'view-tab active' : 'view-tab'}
          onClick={() => setView('today')}
        >
          Today
        </button>
        <button
          className={view === 'history' ? 'view-tab active' : 'view-tab'}
          onClick={() => setView('history')}
        >
          History
        </button>
      </div>

      {view === 'history' && (
        <div className="history-controls">
          <div className="view-toggle view-toggle-sub">
            <button
              className={historyMode === 'day' ? 'view-tab active' : 'view-tab'}
              onClick={() => setHistoryMode('day')}
            >
              By day
            </button>
            <button
              className={historyMode === 'all' ? 'view-tab active' : 'view-tab'}
              onClick={() => setHistoryMode('all')}
            >
              All history
            </button>
          </div>

          {historyMode === 'day' && dateRange?.earliest && (
            <div className="date-nav">
              <button onClick={() => stepDate(-1)} disabled={!canGoBack || loading}>
                ← Previous day
              </button>
              <div className="date-nav-current">
                <input
                  type="date"
                  value={historyDate || ''}
                  min={dateRange.earliest}
                  max={yesterdayStr()}
                  onChange={(e) => jumpToDate(e.target.value)}
                />
                <span className="date-nav-label">{formatDateLabel(historyDate)}</span>
              </div>
              <button onClick={() => stepDate(1)} disabled={!canGoForward || loading}>
                Next day →
              </button>
            </div>
          )}
        </div>
      )}

      <div className="filters">
        <button
          className={activeFilters.size === 0 ? 'filter active' : 'filter'}
          onClick={clearFilters}
        >
          {`All (${emails.length})`}
        </button>
        {TOGGLE_FILTER_KEYS.map((key) => (
          <button
            key={key}
            className={activeFilters.has(key) ? 'filter active' : 'filter'}
            onClick={() => toggleFilter(key)}
          >
            <span
              className="dot"
              style={{ background: key === 'HIGHLIGHT' ? HIGHLIGHT_COLOR : CATEGORY_COLOR[key] }}
            />
            {key === 'HIGHLIGHT' ? `Purple (${counts.HIGHLIGHT})` : `${key.replace('_', ' ')} (${counts[key] || 0})`}
          </button>
        ))}
      </div>

      {error && <div className="error">Error: {error}</div>}
      {loading && emails.length === 0 && (
        <p className="sync-note loading-label">
          {view === 'today'
            ? "Loading today's emails…"
            : historyMode === 'all'
              ? 'Loading everything…'
              : 'Loading…'}
        </p>
      )}
      {!loading && !error && emails.length === 0 && (
        <div className="empty">
          {view === 'today'
            ? 'No emails found for today.'
            : historyMode === 'all'
              ? 'No history yet — classified emails will show up here over time.'
              : dateRange?.earliest
                ? `No emails found on ${formatDateLabel(historyDate)}.`
                : 'No history yet — classified emails will show up here over time.'}
        </div>
      )}

      {(loading || visible.length > 0) && (
        <div className="graph-wrap">
          <GraphErrorBoundary>
            <EmailGraph emails={visible} loading={loading} selectedId={selected?.id} onSelect={setSelected} />
          </GraphErrorBoundary>

          {selected && (
            <div className="detail-panel">
              <button className="detail-close" onClick={() => setSelected(null)}>
                ×
              </button>
              <span
                className="detail-badge"
                style={{ background: `${nodeColor(selected)}22`, color: nodeColor(selected) }}
              >
                {selected.categoryLabel}
              </span>
              <h2>{selected.subject}</h2>
              <div className="detail-meta">
                {stripEmailBrackets(selected.from)} · {formatDate(selected.date)}
              </div>
              <p className="detail-reason">{selected.reason}</p>
              <p className="detail-snippet">{selected.snippet}</p>
              {DEMO ? (
                <span className="detail-link detail-link-disabled" title="Not a real inbox in demo mode">
                  Open in Gmail ↗
                </span>
              ) : (
                <a
                  className="detail-link"
                  href={`https://mail.google.com/mail/u/0/#all/${selected.threadId}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  Open in Gmail ↗
                </a>
              )}

              <div className="detail-danger">
                <label className="delete-checkbox">
                  <input
                    type="checkbox"
                    checked={deleteFromGmail}
                    onChange={(e) => setDeleteFromGmail(e.target.checked)}
                  />
                  Also move to Gmail Trash
                </label>
                <button className="detail-delete" onClick={handleDelete}>
                  Remove from board
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
