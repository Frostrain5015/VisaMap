import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addStopToTripPlan,
  loadTripPlan,
  normalizeTripPlan,
  removeStopFromTripPlan,
  saveTripPlan,
} from '../src/tripPlanStorage';

test('manual order flag survives normalization and storage mutations', () => {
  const normalized = normalizeTripPlan({
    origin: 'PVG',
    stops: ['TH', 'JP'],
    cities: { TH: 'Bangkok' },
    manualOrder: true,
  });
  assert.deepEqual(normalized, {
    origin: 'PVG',
    stops: ['TH', 'JP'],
    cities: { TH: 'Bangkok' },
    manualOrder: true,
  });
  assert.equal(
    'manualOrder' in normalizeTripPlan({ origin: 'PVG', stops: ['JP'], cities: {} }),
    false,
  );
  assert.equal(
    'manualOrder' in
      normalizeTripPlan({ origin: 'PVG', stops: ['JP'], cities: {}, manualOrder: false }),
    false,
  );
  const store = new Map<string, string>();
  const previous = (globalThis as { localStorage?: unknown }).localStorage;
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
    },
  });
  try {
    saveTripPlan(normalized);
    assert.deepEqual(loadTripPlan(), normalized);
    addStopToTripPlan('KR');
    assert.equal(loadTripPlan().manualOrder, true);
    removeStopFromTripPlan('JP');
    const after = loadTripPlan();
    assert.equal(after.manualOrder, true);
    assert.deepEqual(after.stops, ['TH', 'KR']);
  } finally {
    if (previous === undefined)
      delete (globalThis as { localStorage?: unknown }).localStorage;
    else
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: previous,
      });
  }
});
