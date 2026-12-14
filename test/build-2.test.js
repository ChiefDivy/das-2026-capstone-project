import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addTier,
  bookTickets,
  createEvent,
  createStore,
  joinWaitlist,
  listEventSummaries,
  publishEvent,
  seatsLeft,
  unpublishEvent,
} from '../src/domain/inventory.js';
import { filterEvents, searchEvents, sortEvents } from '../src/domain/eventSearch.js';
import { mergeSort } from '../src/domain/sorting.js';

function assertDomainCode(code, action) {
  assert.throws(action, (error) => error.name === 'DomainError' && error.code === code);
}

function makeEvent(store, { title = 'Live Show', city = 'Lagos', startsAt = '2026-12-05T17:00:00.000Z' } = {}) {
  return createEvent(store, { title, city, venue: 'Main Hall', startsAt, organizerId: 'organizer-1' });
}

function eventSummary(id, title, startsAt, options = {}) {
  return {
    id,
    title,
    city: options.city ?? 'Lagos',
    venue: options.venue ?? 'Main Hall',
    startsAt,
    tiers: options.tiers ?? [],
    seatsLeft: options.seatsLeft ?? 0,
  };
}

test('S02: creates a new draft event and hides it from the public list', () => {
  const store = createStore();
  const event = makeEvent(store);

  assert.equal(event.status, 'draft');
  assert.ok(event.id);
  assert.equal(event.title, 'Live Show');
  assert.equal(event.city, 'Lagos');
  assert.equal(event.venue, 'Main Hall');
  assert.equal(event.startsAt, '2026-12-05T17:00:00.000Z');
  assert.deepEqual(listEventSummaries(store), []);
  assert.equal(listEventSummaries(store, { publishedOnly: false })[0].id, event.id);
});

test('S02: rejects a missing title, missing city, or impossible date without saving', () => {
  for (const input of [
    { title: '', city: 'Lagos', startsAt: '2026-12-05T17:00:00.000Z' },
    { title: 'Show', city: '  ', startsAt: '2026-12-05T17:00:00.000Z' },
    { title: 'Show', city: 'Lagos', startsAt: '2026-02-30T17:00:00.000Z' },
  ]) {
    const store = createStore();
    assertDomainCode('VALIDATION', () => createEvent(store, { ...input, organizerId: 'organizer-1' }));
    assert.equal(store.events.size, 0);
  }
});

test('S03: adds a tier with zero sold and the requested capacity', () => {
  const store = createStore();
  const event = makeEvent(store);
  const tier = addTier(store, event.id, { name: 'General', priceCents: 500000, capacity: 100 });

  assert.equal(tier.sold, 0);
  assert.equal(seatsLeft(tier), 100);
});

test('S03: rejects fractional prices and capacities below one', () => {
  const store = createStore();
  const event = makeEvent(store);
  assertDomainCode('VALIDATION', () => addTier(store, event.id, {
    name: 'General', priceCents: 10.5, capacity: 100,
  }));
  assertDomainCode('VALIDATION', () => addTier(store, event.id, {
    name: 'General', priceCents: 100, capacity: 0,
  }));
  assert.equal(store.tiers.size, 0);
});

test('S03: reports NOT_FOUND when adding a tier to a missing event', () => {
  const store = createStore();
  assertDomainCode('NOT_FOUND', () => addTier(store, 'missing', {
    name: 'General', priceCents: 100, capacity: 1,
  }));
});

test('S04: publishes an event with tiers and exposes it publicly', () => {
  const store = createStore();
  const event = makeEvent(store);
  addTier(store, event.id, { name: 'General', priceCents: 100, capacity: 5 });

  publishEvent(store, event.id);
  assert.equal(event.status, 'published');
  assert.equal(listEventSummaries(store)[0].id, event.id);
});

test('S04: rejects publishing an event without tiers and leaves it a draft', () => {
  const store = createStore();
  const event = makeEvent(store);

  assertDomainCode('INVALID_STATE', () => publishEvent(store, event.id));
  assert.equal(event.status, 'draft');
});

test('S04: unpublishes a published event and removes it from the public list', () => {
  const store = createStore();
  const event = makeEvent(store);
  addTier(store, event.id, { name: 'General', priceCents: 100, capacity: 5 });
  publishEvent(store, event.id);

  unpublishEvent(store, event.id);
  assert.equal(event.status, 'draft');
  assert.deepEqual(listEventSummaries(store), []);
});

test('S05: searches title and venue case-insensitively', () => {
  const events = [
    eventSummary('1', 'Lagos Tech Meetup', '2026-12-05T17:00:00.000Z'),
    eventSummary('2', 'Abuja Jazz Night', '2026-12-06T17:00:00.000Z'),
  ];
  assert.deepEqual(filterEvents(events, { q: 'JAZZ' }), [events[1]]);
  assert.deepEqual(filterEvents([eventSummary('3', 'Show', '2026-12-05T17:00:00.000Z', {
    venue: 'Jazz Hall',
  })], { q: 'jazz' }).map((event) => event.id), ['3']);
});

test('S05: filters city with exact case-insensitive matching', () => {
  const events = [
    eventSummary('1', 'Lagos One', '2026-12-05T17:00:00.000Z', { city: 'Lagos' }),
    eventSummary('2', 'Lagos Island', '2026-12-05T17:00:00.000Z', { city: 'Lagos Island' }),
    eventSummary('3', 'Abuja', '2026-12-05T17:00:00.000Z', { city: 'Abuja' }),
  ];
  assert.deepEqual(filterEvents(events, { city: 'lagos' }).map((event) => event.id), ['1']);
});

test('S05: filters inclusively by date range and onlyAvailable', () => {
  const events = [
    eventSummary('1', 'Starts on boundary', '2026-12-05T00:00:00.000Z', { seatsLeft: 1 }),
    eventSummary('2', 'Unavailable', '2026-12-06T12:00:00.000Z', { seatsLeft: 0 }),
    eventSummary('3', 'After range', '2026-12-07T00:00:00.000Z', { seatsLeft: 3 }),
  ];
  assert.deepEqual(
    filterEvents(events, { from: '2026-12-05', to: '2026-12-06', onlyAvailable: true })
      .map((event) => event.id),
    ['1'],
  );
});

test('S05: applies maximum price to the cheapest tier and sorts cheapest first', () => {
  const events = [
    eventSummary('1', 'Expensive', '2026-12-05T17:00:00.000Z', {
      tiers: [{ priceCents: 500 }], seatsLeft: 5,
    }),
    eventSummary('2', 'Cheap', '2026-12-05T17:00:00.000Z', {
      tiers: [{ priceCents: 100 }, { priceCents: 200 }], seatsLeft: 5,
    }),
    eventSummary('3', 'No tiers', '2026-12-05T17:00:00.000Z'),
  ];
  assert.deepEqual(searchEvents(events, { maxPriceCents: 200 }, 'price').map((event) => event.id), ['2']);
});

test('S05: sorts availability descending and leaves unpriced events last', () => {
  const events = [
    eventSummary('3', 'Unpriced', '2026-12-05T17:00:00.000Z', { seatsLeft: 20 }),
    eventSummary('2', 'Available', '2026-12-05T17:00:00.000Z', {
      tiers: [{ priceCents: 100 }], seatsLeft: 8,
    }),
    eventSummary('1', 'Few seats', '2026-12-05T17:00:00.000Z', {
      tiers: [{ priceCents: 200 }], seatsLeft: 2,
    }),
  ];
  assert.deepEqual(sortEvents(events, 'availability').map((event) => event.id), ['3', '2', '1']);
  assert.deepEqual(sortEvents(events, 'price').map((event) => event.id), ['2', '1', '3']);
});

test('S05: sorts by date and breaks same-day ties by title', () => {
  const events = [
    eventSummary('1', 'Zulu', '2026-12-05T09:00:00.000Z'),
    eventSummary('2', 'Alpha', '2026-12-05T20:00:00.000Z'),
    eventSummary('3', 'Middle', '2026-12-04T23:00:00.000Z'),
  ];
  assert.deepEqual(sortEvents(events, 'date').map((event) => event.id), ['3', '2', '1']);
  const sameTitle = [
    eventSummary('b', 'Same', '2026-12-05T10:00:00.000Z'),
    eventSummary('a', 'Same', '2026-12-05T11:00:00.000Z'),
  ];
  assert.deepEqual(sortEvents(sameTitle, 'date').map((event) => event.id), ['a', 'b']);
});

test('S05: includes all events on the inclusive date-only end date', () => {
  const evening = eventSummary('1', 'Evening', '2026-12-05T17:00:00.000Z');
  assert.deepEqual(filterEvents([evening], { to: '2026-12-05' }), [evening]);
});

test('S05: rejects invalid dates, non-whole prices, and unknown sort options', () => {
  const events = [eventSummary('1', 'Show', '2026-12-05T17:00:00.000Z')];
  assertDomainCode('VALIDATION', () => filterEvents(events, { from: '2026-02-30' }));
  assertDomainCode('VALIDATION', () => filterEvents(events, { maxPriceCents: 1.5 }));
  assertDomainCode('VALIDATION', () => sortEvents(events, 'random'));
});

test('S05: filtering and sorting leave the input list unchanged', () => {
  const events = [
    eventSummary('2', 'Zulu', '2026-12-06T17:00:00.000Z'),
    eventSummary('1', 'Alpha', '2026-12-05T17:00:00.000Z'),
  ];
  const original = [...events];
  const filtered = filterEvents(events, { city: 'lagos' });
  const sorted = sortEvents(events, 'date');
  assert.deepEqual(events, original);
  assert.notEqual(filtered, events);
  assert.notEqual(sorted, events);
  assert.deepEqual(events.map((event) => event.id), ['2', '1']);
});

test('S05: returns an empty result for an empty list', () => {
  assert.deepEqual(filterEvents([], { q: 'anything' }), []);
  assert.deepEqual(sortEvents([], 'date'), []);
});

test('reports NOT_SOLD_OUT when joining a waitlist while seats remain', () => {
  const store = createStore();
  const event = makeEvent(store);
  const tier = addTier(store, event.id, { name: 'General', priceCents: 100, capacity: 1 });
  assertDomainCode('NOT_SOLD_OUT', () => joinWaitlist(store, tier.id, 'attendee-1', 1));
});

test('mergeSort is stable and returns a new array without mutating its input', () => {
  const items = [
    { key: 1, label: 'first' },
    { key: 0, label: 'middle' },
    { key: 1, label: 'second' },
  ];
  const sorted = mergeSort(items, (a, b) => a.key - b.key);
  assert.deepEqual(sorted.map((item) => item.label), ['middle', 'first', 'second']);
  assert.deepEqual(items.map((item) => item.label), ['first', 'middle', 'second']);
  assert.notEqual(sorted, items);
});

test('S06: books available tickets as a pending booking in whole cents', () => {
  const store = createStore();
  const event = makeEvent(store);
  const tier = addTier(store, event.id, { name: 'General', priceCents: 500, capacity: 3 });
  publishEvent(store, event.id);

  const booking = bookTickets(store, tier.id, 'attendee-1', 2);
  assert.equal(booking.status, 'pending');
  assert.equal(booking.quantity, 2);
  assert.equal(booking.amountCents, 1000);
  assert.equal(seatsLeft(tier), 1);
});

test('S06: rejects an oversell with SOLD_OUT and changes nothing', () => {
  const store = createStore();
  const event = makeEvent(store);
  const tier = addTier(store, event.id, { name: 'General', priceCents: 500, capacity: 1 });
  publishEvent(store, event.id);

  assertDomainCode('SOLD_OUT', () => bookTickets(store, tier.id, 'attendee-1', 2));
  assert.equal(tier.sold, 0);
  assert.equal(store.bookings.size, 0);
  assert.equal(store.bookingsByReference.size, 0);
});

test('S06: rejects zero, negative, fractional, and over-limit quantities', () => {
  const store = createStore();
  const event = makeEvent(store);
  const tier = addTier(store, event.id, { name: 'General', priceCents: 500, capacity: 20 });
  publishEvent(store, event.id);

  for (const quantity of [0, -1, 1.5, 11]) {
    assertDomainCode('VALIDATION', () => bookTickets(store, tier.id, 'attendee-1', quantity));
  }
  assert.equal(tier.sold, 0);
  assert.equal(store.bookings.size, 0);
});
