import { categoryColor, highlightColor } from './theme';

// Cross-cutting highlight: emails tied to specific people/companies of
// interest render in this color instead of their category's, regardless of
// classification — ported verbatim from client/src/EmailGraph.jsx so the
// same emails highlight on both platforms.
const HIGHLIGHT_TERMS = ['darsol', 'nikolaev'];

// 'worklet' so these can also be called from the graph's UI-thread physics
// worklets (EmailSphere.jsx / sphereMath.js), not just plain JS/React code —
// a worklet-tagged function still works normally when called from JS too.
export function isHighlighted(email) {
  'worklet';
  const haystack = `${email.from || ''} ${email.subject || ''} ${email.snippet || ''} ${email.reason || ''}`.toLowerCase();
  return HIGHLIGHT_TERMS.some((term) => haystack.includes(term));
}

export function nodeColor(email) {
  'worklet';
  return isHighlighted(email) ? highlightColor : categoryColor[email.category] || '#999999';
}

export function stripEmailBrackets(from) {
  return from.replace(/<[^>]+>/g, '').trim() || from;
}

export function formatDate(dateStr) {
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    month: 'short',
    day: 'numeric',
  });
}
