// PDF Studio Pro: pure helpers for themes, the daily streak, recent files and the command bar.
// Nothing here touches the DOM, so it can be unit tested in Node.

export const THEMES = Object.freeze([
  {id: 'light', name: 'Light', dark: false, note: 'Calm indigo'},
  {id: 'dark', name: 'Dark', dark: true, note: 'Easy on the eyes at night'},
  {id: 'contrast', name: 'High contrast', dark: true, note: 'Black, white and yellow'},
  {id: 'paper', name: 'Paper', dark: false, note: 'Warm sepia for long reading'},
  {id: 'ocean', name: 'Ocean', dark: false, note: 'Cool teal'},
]);

export const SYSTEM_THEME = 'system';

/** Turns a stored preference into the theme to show. Unknown values fall back to the device setting. */
export function resolveTheme(preference, prefersDark) {
  if (THEMES.some(theme => theme.id === preference)) return preference;
  return prefersDark ? 'dark' : 'light';
}

export function isDarkTheme(id) {
  return Boolean(THEMES.find(theme => theme.id === id)?.dark);
}

/** Local calendar day as YYYY-MM-DD. */
export function dayKey(date = new Date()) {
  const pad = value => String(value).padStart(2, '0');
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
}

function dayNumber(key) {
  const [year, month, day] = key.split('-').map(Number);
  return Math.round(Date.UTC(year, month - 1, day) / 86400000);
}

/**
 * Records that the person worked on a document on `today`.
 * Consecutive days grow the streak; a missed day starts it again at 1.
 */
export function recordActiveDay(state, today) {
  const previous = state && typeof state.last === 'string' ? state : {last: null, current: 0, best: 0, days: 0};
  if (previous.last === today) return previous;
  const gap = previous.last ? dayNumber(today) - dayNumber(previous.last) : Infinity;
  if (gap < 0) return previous;
  const current = gap === 1 ? previous.current + 1 : 1;
  return {last: today, current, best: Math.max(previous.best || 0, current), days: (previous.days || 0) + 1};
}

/** The streak to show today: it stays alive until a whole day is missed. */
export function visibleStreak(state, today) {
  if (!state?.last) return {current: 0, best: 0, activeToday: false};
  const gap = dayNumber(today) - dayNumber(state.last);
  return {
    current: gap <= 1 ? state.current : 0,
    best: state.best || 0,
    activeToday: gap === 0,
  };
}

/** The next milestone a streak is working towards. */
export function nextMilestone(current) {
  return [3, 7, 14, 30, 60, 100, 365].find(goal => goal > current) ?? current + 100;
}

export function greeting(hour) {
  if (hour < 5) return 'Working late';
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export function formatSize(bytes) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return Math.round(bytes / 1024) + ' KB';
  return (bytes / 1024 / 1024).toFixed(1).replace(/\.0$/, '') + ' MB';
}

export function relativeTime(then, now) {
  const minutes = Math.round((now - then) / 60000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return minutes + ' min ago';
  const hours = Math.round(minutes / 60);
  if (hours < 24) return hours + (hours === 1 ? ' hour ago' : ' hours ago');
  const days = Math.round(hours / 24);
  if (days === 1) return 'Yesterday';
  if (days < 7) return days + ' days ago';
  return new Date(then).toLocaleDateString(undefined, {day: 'numeric', month: 'short'});
}

/** Keeps the newest entry for each file name, newest first, at most `limit`. */
/** What identifies a recent file: the copy the phone app saved, or else its name. */
export const recentKey = entry => entry.path || entry.name;

export function mergeRecent(list, entry, limit = 8) {
  return [entry, ...(list || []).filter(item => recentKey(item) !== recentKey(entry))].slice(0, limit);
}

/**
 * Ranks commands for the command bar. Every word typed must appear in the
 * label or keywords; labels that start with the query come first.
 */
export function filterCommands(commands, query) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return commands.slice();
  const scored = [];
  for (const command of commands) {
    const label = command.label.toLowerCase();
    const haystack = label + ' ' + (command.keywords || '').toLowerCase();
    if (!words.every(word => haystack.includes(word))) continue;
    const score = label.startsWith(words[0]) ? 0 : label.includes(words[0]) ? 1 : 2;
    scored.push([score, command]);
  }
  return scored.sort((a, b) => a[0] - b[0]).map(([, command]) => command);
}
