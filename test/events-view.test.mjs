import test from 'node:test';
import assert from 'node:assert/strict';
import { eventsView } from '../src/events.mjs';

const at = (title, starts, ends) => ({ data: { title, starts, ...(ends ? { ends } : {}) } });
const now = Date.parse('2026-12-06T12:00:00Z');
const items = [
  at('later', '2027-01-10T10:00:00Z', '2027-01-10T12:00:00Z'),
  at('ended', '2026-12-01T10:00:00Z', '2026-12-01T12:00:00Z'),
  at('today, no end', '2026-12-06T09:00:00Z'),
  at('last year', '2025-05-01T10:00:00Z'),
  at('soon', '2026-12-08T10:00:00Z', '2026-12-08T12:00:00Z'),
  at('running', '2026-12-06T08:00:00Z', '2026-12-06T18:00:00Z')
];
const titles = list => list.map(item => item.data.title);

test('upcoming events run soonest first and the archive most recent first', () => {
  assert.deepEqual(titles(eventsView(items, 'upcoming', now)), ['running', 'today, no end', 'soon', 'later']);
  assert.deepEqual(titles(eventsView(items, 'archive', now)), ['ended', 'last year']);
});
test('every event is on exactly one of the two pages, and no list is not an error', () => {
  assert.equal(eventsView(items, 'upcoming', now).length + eventsView(items, 'archive', now).length, items.length);
  assert.deepEqual(eventsView(undefined, 'archive', now), []);
});
