import { useEffect, useState, useCallback, useMemo } from 'react';
import EmailGraph, { CATEGORY_COLOR, CATEGORY_ORDER } from './EmailGraph';
import GraphErrorBoundary from './GraphErrorBoundary';
import './App.css';

const FILTER_KEYS = ['ALL', 'REJECTION', 'INTERVIEW', 'RECEIVED', 'NOT_JOB_RELATED', 'UNKNOWN'];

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

function stripEmailBrackets(from) {
  return from.replace(/<[^>]+>/g, '').trim() || from;
}

export default function App() {
  const [authChecked, setAuthChecked] = useState(false);
  const [userEmail, setUserEmail] = useState(null);
  const [authError, setAuthError] = useState(null);

  useEffect(() => {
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
        fetch('/auth/logout', { method: 'POST' }).finally(() => setUserEmail(null));
      }}
    />
  );
}

function Dashboard({ userEmail, onLogout }) {
  const [view, setView] = useState('today'); // 'today' | 'history'
  const [emails, setEmails] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [filter, setFilter] = useState('ALL');
  const [selected, setSelected] = useState(null);
  const [deleteFromGmail, setDeleteFromGmail] = useState(false);

  // Fast, DB-only paint: shows whatever's already classified immediately,
  // so there's something to look at and click on the moment the page opens.
  const loadCached = useCallback(async () => {
    try {
      const res = await fetch('/api/emails/cached');
      const data = await res.json();
      if (res.ok && data.emails.length > 0) setEmails(data.emails);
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
      const res = await fetch('/api/emails/today');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Request failed');
      setEmails(data.emails);
      setSelected((prev) => (prev ? data.emails.find((e) => e.id === prev.id) || null : null));
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  // Every classified email ever stored for this account — DB-only, no Gmail
  // or Gemini calls, so it's fast even though it can cover many days.
  const loadHistory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/emails/history');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Request failed');
      setEmails(data.emails);
      setSelected(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setSelected(null);
    if (view === 'today') {
      loadCached().then(load);
    } else {
      loadHistory();
    }
  }, [view, loadCached, load, loadHistory]);

  const refresh = view === 'today' ? load : loadHistory;

  // Optimistic delete: the node vanishes from the graph the instant you
  // click/press a key, before the network round-trip even starts — no
  // confirmation dialog. The DELETE call (and the optional Gmail Trash call
  // inside it) runs in the background; it's only rolled back — node
  // restored, error shown — if that call actually fails, which should be rare.
  const deleteNode = useCallback((target, withGmailTrash) => {
    if (!target) return;
    setEmails((prev) => prev.filter((e) => e.id !== target.id));
    setSelected((prev) => (prev?.id === target.id ? null : prev));

    fetch(`/api/emails/${target.id}?fromGmail=${withGmailTrash}`, { method: 'DELETE' })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Delete failed');
      })
      .catch((err) => {
        setEmails((prev) => (prev.some((e) => e.id === target.id) ? prev : [...prev, target]));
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

  const visible = filter === 'ALL' ? emails : emails.filter((e) => e.category === filter);

  // Same ordering the helix itself lays nodes out in (grouped by category),
  // so Left/Right walk to the visually closest node — through the rest of
  // the current category first, then spilling into the next one.
  const sortedVisible = useMemo(
    () => [...visible].sort((a, b) => CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category)),
    [visible]
  );

  // Keyboard: Left/Right step through sortedVisible; Enter deletes the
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

      if (e.key === 'Enter') {
        if (!selected) return;
        e.preventDefault();
        deleteNode(selected, e.ctrlKey || e.metaKey);
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [sortedVisible, selected, deleteNode]);

  return (
    <div className="page">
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

      <div className="filters">
        {FILTER_KEYS.map((key) => (
          <button
            key={key}
            className={filter === key ? 'filter active' : 'filter'}
            onClick={() => {
              setFilter(key);
              setSelected(null);
            }}
          >
            {key !== 'ALL' && (
              <span className="dot" style={{ background: CATEGORY_COLOR[key] }} />
            )}
            {key === 'ALL' ? `All (${emails.length})` : `${key.replace('_', ' ')} (${counts[key] || 0})`}
          </button>
        ))}
      </div>

      {error && <div className="error">Error: {error}</div>}
      {loading && emails.length === 0 && (
        <div className="loading">{view === 'today' ? "Loading today's emails…" : 'Loading history…'}</div>
      )}
      {!loading && !error && emails.length === 0 && (
        <div className="empty">
          {view === 'today' ? 'No emails found for today.' : 'No history yet — classified emails will show up here over time.'}
        </div>
      )}

      {visible.length > 0 && (
        <div className="graph-wrap">
          <GraphErrorBoundary>
            <EmailGraph emails={visible} selectedId={selected?.id} onSelect={setSelected} />
          </GraphErrorBoundary>

          {selected && (
            <div className="detail-panel">
              <button className="detail-close" onClick={() => setSelected(null)}>
                ×
              </button>
              <span
                className="detail-badge"
                style={{ background: `${CATEGORY_COLOR[selected.category]}22`, color: CATEGORY_COLOR[selected.category] }}
              >
                {selected.categoryLabel}
              </span>
              <h2>{selected.subject}</h2>
              <div className="detail-meta">
                {stripEmailBrackets(selected.from)} · {formatDate(selected.date)}
              </div>
              <p className="detail-reason">{selected.reason}</p>
              <p className="detail-snippet">{selected.snippet}</p>
              <a
                className="detail-link"
                href={`https://mail.google.com/mail/u/0/#all/${selected.threadId}`}
                target="_blank"
                rel="noreferrer"
              >
                Open in Gmail ↗
              </a>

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
