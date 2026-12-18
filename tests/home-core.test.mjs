import test from 'node:test';
import assert from 'node:assert/strict';
import {
  THEMES, resolveTheme, isDarkTheme, dayKey, recordActiveDay, visibleStreak, nextMilestone,
  greeting, formatSize, relativeTime, mergeRecent, filterCommands,
} from '../ui/home-core.mjs';

test('offers five themes and falls back to the device setting', () => {
  assert.deepEqual(THEMES.map(theme => theme.id), ['light', 'dark', 'contrast', 'paper', 'ocean']);
  assert.equal(resolveTheme('paper', true), 'paper');
  assert.equal(resolveTheme('system', true), 'dark');
  assert.equal(resolveTheme('system', false), 'light');
  assert.equal(resolveTheme('neon', false), 'light');
  assert.equal(isDarkTheme('contrast'), true);
  assert.equal(isDarkTheme('ocean'), false);
});

test('dayKey uses the local calendar day', () => {
  assert.equal(dayKey(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
});

test('streak grows on consecutive days and restarts after a gap', () => {
  let state = recordActiveDay(null, '2026-12-01');
  assert.deepEqual(state, {last: '2026-12-01', current: 1, best: 1, days: 1});
  assert.equal(recordActiveDay(state, '2026-12-01'), state, 'same day changes nothing');
  state = recordActiveDay(state, '2026-12-02');
  state = recordActiveDay(state, '2026-12-03');
  assert.equal(state.current, 3);
  state = recordActiveDay(state, '2026-12-06');
  assert.deepEqual(state, {last: '2026-12-06', current: 1, best: 3, days: 4});
  assert.equal(recordActiveDay(state, '2026-12-05'), state, 'clock moving backwards is ignored');
});

test('streak crosses month and year boundaries', () => {
  const state = recordActiveDay(recordActiveDay(null, '2026-12-31'), '2027-01-01');
  assert.equal(state.current, 2);
});

test('visible streak survives until a full day is missed', () => {
  const state = {last: '2026-12-10', current: 4, best: 6, days: 9};
  assert.deepEqual(visibleStreak(state, '2026-12-10'), {current: 4, best: 6, activeToday: true});
  assert.deepEqual(visibleStreak(state, '2026-12-11'), {current: 4, best: 6, activeToday: false});
  assert.deepEqual(visibleStreak(state, '2026-12-12'), {current: 0, best: 6, activeToday: false});
  assert.deepEqual(visibleStreak(null, '2026-12-12'), {current: 0, best: 0, activeToday: false});
});

test('milestones step up', () => {
  assert.equal(nextMilestone(0), 3);
  assert.equal(nextMilestone(3), 7);
  assert.equal(nextMilestone(400), 500);
});

test('greeting follows the hour', () => {
  assert.equal(greeting(3), 'Working late');
  assert.equal(greeting(9), 'Good morning');
  assert.equal(greeting(13), 'Good afternoon');
  assert.equal(greeting(20), 'Good evening');
});

test('formats sizes and times', () => {
  assert.equal(formatSize(512), '512 B');
  assert.equal(formatSize(2048), '2 KB');
  assert.equal(formatSize(3 * 1024 * 1024), '3 MB');
  const now = Date.UTC(2026, 11, 18, 12);
  assert.equal(relativeTime(now - 20 * 1000, now), 'Just now');
  assert.equal(relativeTime(now - 5 * 60000, now), '5 min ago');
  assert.equal(relativeTime(now - 60 * 60000, now), '1 hour ago');
  assert.equal(relativeTime(now - 26 * 3600000, now), 'Yesterday');
  assert.equal(relativeTime(now - 3 * 86400000, now), '3 days ago');
});

test('recent files keep one entry per name, newest first', () => {
  let list = [];
  for (const name of ['a.pdf', 'b.pdf', 'a.pdf']) list = mergeRecent(list, {name});
  assert.deepEqual(list.map(item => item.name), ['a.pdf', 'b.pdf']);
  for (let index = 0; index < 10; index++) list = mergeRecent(list, {name: index + '.pdf'}, 3);
  assert.equal(list.length, 3);
});

test('command search matches every word and ranks label prefixes first', () => {
  const commands = [
    {label: 'Merge', keywords: 'combine'},
    {label: 'Theme: Dark', keywords: 'appearance'},
    {label: 'Fill & sign', keywords: 'signature form'},
    {label: 'Sign with certificate', keywords: ''},
  ];
  assert.equal(filterCommands(commands, '').length, 4);
  assert.deepEqual(filterCommands(commands, 'sign').map(c => c.label), ['Sign with certificate', 'Fill & sign']);
  assert.deepEqual(filterCommands(commands, 'combine').map(c => c.label), ['Merge']);
  assert.deepEqual(filterCommands(commands, 'theme dark').map(c => c.label), ['Theme: Dark']);
  assert.deepEqual(filterCommands(commands, 'zzz'), []);
});
