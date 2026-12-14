import { DomainError } from './errors.js';
import { mergeSort } from './sorting.js';

function validation(message) {
  throw new DomainError('VALIDATION', message);
}

function isWholeNumber(value) {
  return typeof value === 'number' && Number.isInteger(value);
}

function parseDate(value, endOfDay = false) {
  if (typeof value !== 'string' || value.trim() === '') {
    validation('Date filters must be ISO date or datetime strings');
  }
  const text = value.trim();

  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  const datePart = dateOnly ?? /^(\d{4})-(\d{2})-(\d{2})T/.exec(text);
  const isIsoDateTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/.test(text);
  if (!datePart || (!dateOnly && !isIsoDateTime)) {
    validation(`Invalid ISO date: ${text}`);
  }

  const year = Number(datePart[1]);
  const month = Number(datePart[2]);
  const day = Number(datePart[3]);
  const calendarDate = new Date(Date.UTC(year, month - 1, day));
  if (
    calendarDate.getUTCFullYear() !== year ||
    calendarDate.getUTCMonth() !== month - 1 ||
    calendarDate.getUTCDate() !== day
  ) {
    validation(`Invalid date: ${text}`);
  }

  if (dateOnly) {
    if (endOfDay) calendarDate.setUTCHours(23, 59, 59, 999);
    return calendarDate.getTime();
  }

  const parsed = new Date(text);
  if (Number.isNaN(parsed.getTime())) validation(`Invalid date: ${text}`);
  return parsed.getTime();
}

function parseDateIfPresent(value, endOfDay = false) {
  if (value === undefined || value === null || value === '') return undefined;
  return parseDate(value, endOfDay);
}

function dateForSorting(value) {
  const timestamp = parseDate(value);
  return new Date(timestamp).toISOString().slice(0, 10);
}

function tiersFor(summary) {
  if (Array.isArray(summary?.tiers)) return summary.tiers;
  if (Array.isArray(summary?.ticketTiers)) return summary.ticketTiers;
  return [];
}

export function cheapestTierPrice(summary) {
  if (isWholeNumber(summary?.cheapestPriceCents)) return summary.cheapestPriceCents;
  const prices = tiersFor(summary)
    .map((tier) => tier.priceCents)
    .filter(isWholeNumber);
  return prices.length > 0 ? Math.min(...prices) : undefined;
}

export function seatsLeftForSummary(summary) {
  if (typeof summary?.seatsLeft === 'number' && Number.isFinite(summary.seatsLeft)) {
    return summary.seatsLeft;
  }
  if (typeof summary?.availableSeats === 'number' && Number.isFinite(summary.availableSeats)) {
    return summary.availableSeats;
  }
  const tiers = tiersFor(summary);
  if (tiers.length === 0) return 0;
  return tiers.reduce((total, tier) => {
    if (typeof tier.seatsLeft === 'number') return total + tier.seatsLeft;
    if (Number.isInteger(tier.capacity) && Number.isInteger(tier.sold)) {
      return total + (tier.capacity - tier.sold);
    }
    return total;
  }, 0);
}

export function filterEvents(summaries, criteria = {}) {
  if (!Array.isArray(summaries)) throw new TypeError('summaries must be an array');
  const q = criteria.q === undefined || criteria.q === null ? '' : String(criteria.q).trim();
  const city = criteria.city === undefined || criteria.city === null ? '' : String(criteria.city).trim();
  const from = parseDateIfPresent(criteria.from, false);
  const to = parseDateIfPresent(criteria.to, true);

  if (criteria.maxPriceCents !== undefined) {
    if (!isWholeNumber(criteria.maxPriceCents)) {
      validation('maxPriceCents must be a whole number');
    }
  }

  if (from !== undefined && to !== undefined && from > to) {
    validation('from must not be after to');
  }

  const qLower = q.toLowerCase();
  const cityLower = city.toLowerCase();
  const filtered = [];

  for (const summary of summaries) {
    if (qLower) {
      const title = typeof summary.title === 'string' ? summary.title.toLowerCase() : '';
      const venue = typeof summary.venue === 'string' ? summary.venue.toLowerCase() : '';
      if (!title.includes(qLower) && !venue.includes(qLower)) continue;
    }
    if (cityLower) {
      const eventCity = typeof summary.city === 'string' ? summary.city.toLowerCase() : '';
      if (eventCity !== cityLower) continue;
    }
    if (from !== undefined || to !== undefined) {
      const startsAt = parseDate(summary.startsAt);
      if (from !== undefined && startsAt < from) continue;
      if (to !== undefined && startsAt > to) continue;
    }
    if (criteria.maxPriceCents !== undefined) {
      const price = cheapestTierPrice(summary);
      if (price === undefined || price > criteria.maxPriceCents) continue;
    }
    if (criteria.onlyAvailable === true && seatsLeftForSummary(summary) < 1) continue;
    filtered.push(summary);
  }

  return filtered;
}

function titleCompare(a, b) {
  const titleA = typeof a.title === 'string' ? a.title : '';
  const titleB = typeof b.title === 'string' ? b.title : '';
  return titleA.localeCompare(titleB);
}

function idCompare(a, b) {
  const idA = typeof a.id === 'string' ? a.id : '';
  const idB = typeof b.id === 'string' ? b.id : '';
  return idA.localeCompare(idB);
}

function tieBreak(a, b) {
  return titleCompare(a, b) || idCompare(a, b);
}

export function sortEvents(summaries, sortBy) {
  if (!Array.isArray(summaries)) throw new TypeError('summaries must be an array');

  let compare;
  if (sortBy === 'date') {
    compare = (a, b) => {
      return dateForSorting(a.startsAt).localeCompare(dateForSorting(b.startsAt)) || tieBreak(a, b);
    };
  } else if (sortBy === 'price') {
    compare = (a, b) => {
      const priceA = cheapestTierPrice(a);
      const priceB = cheapestTierPrice(b);
      if (priceA === undefined && priceB === undefined) return tieBreak(a, b);
      if (priceA === undefined) return 1;
      if (priceB === undefined) return -1;
      return priceA - priceB || tieBreak(a, b);
    };
  } else if (sortBy === 'availability') {
    compare = (a, b) =>
      (seatsLeftForSummary(b) - seatsLeftForSummary(a)) || tieBreak(a, b);
  } else {
    validation(`Unknown sortBy: ${sortBy}`);
  }

  return mergeSort(summaries, compare);
}

export function searchEvents(summaries, criteria = {}, sortBy) {
  const filtered = filterEvents(summaries, criteria);
  return sortEvents(filtered, sortBy);
}
