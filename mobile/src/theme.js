// Ported from client/src/index.css / App.css custom properties, so the
// mobile app matches the web app's dark visual language exactly.
export const colors = {
  text: '#9ca3af',
  textHigh: '#f3f4f6',
  bg: '#08080c',
  panelBg: '#101018',
  border: '#26262f',
  accent: '#c084fc',
  accentBg: 'rgba(192, 132, 252, 0.15)',
  accentText: '#150a1f',
  danger: '#e5484d',
  dangerBg: 'rgba(229, 72, 77, 0.12)',
  dangerBorder: 'rgba(229, 72, 77, 0.22)',
  glassBg: 'rgba(16, 16, 24, 0.92)',
  warnBg: 'rgba(234, 179, 8, 0.14)',
  warnBorder: 'rgba(234, 179, 8, 0.35)',
};

// Per-category node/badge colors (client/src/EmailGraph.jsx CATEGORY_COLOR).
export const categoryColor = {
  REJECTION: '#ef4444',
  INTERVIEW: '#22c55e',
  RECEIVED: '#eab308',
  NOT_JOB_RELATED: '#64748b',
  UNKNOWN: '#f59e0b',
};

export const categoryOrder = ['REJECTION', 'INTERVIEW', 'RECEIVED', 'NOT_JOB_RELATED', 'UNKNOWN'];

export const highlightColor = '#c084fc';

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
};

export const radius = {
  sm: 6,
  md: 8,
  lg: 10,
  xl: 16,
  pill: 999,
};

export const fontSize = {
  xs: 11,
  sm: 12,
  body: 13,
  md: 14,
  lg: 15,
  h1: 24,
  h1Large: 28,
};
