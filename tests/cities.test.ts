import assert from 'node:assert/strict';
import test from 'node:test';
import { exploredCities, searchCities } from '../src/cities';
import type { Stay } from '../src/model/v2';
import { journeyCityRoutes } from '../src/journeyMap';
const city = {
  id: 'tokyo',
  name: '东京',
  english: 'Tokyo',
  countryId: 'JP',
  longitude: 139.69,
  latitude: 35.68,
};
const stay: Stay = {
  id: 'trip',
  travelerId: 'person',
  jurisdictionId: 'JP',
  entryOn: '2026-01-01',
  exitOn: '2026-01-07',
  status: 'actual',
  kind: 'visit',
  cities: [city],
};
test('city stamps exclude planned, future and transit visits; repeat trips aggregate', () => {
  assert.equal(exploredCities([], '2026-10-08').length, 0);
  const found = exploredCities(
    [
      stay,
      { ...stay, id: 'again' },
      { ...stay, id: 'planned', status: 'planned' },
      { ...stay, id: 'future', entryOn: '2027-01-01' },
      { ...stay, id: 'transit', kind: 'transit' },
    ],
    '2026-10-08',
  );
  assert.equal(found.length, 1);
  assert.equal(found[0].visits, 2);
});
test('city search matches local and English names', () => {
  const catalog = [{ ...city, admin: '13', population: 1000, aliases: ['Tokyo'] }];
  assert.equal(searchCities(catalog, 'TOKYO').length, 1);
  assert.equal(searchCities(catalog, '东京').length, 1);
  assert.equal(searchCities(catalog, 'unknown').length, 0);
});
test('city routes depart from residence and retain antimeridian-safe segments', () => {
  const routes = journeyCityRoutes({ visitedIds: ['JP'], residenceId: 'CN', cities: [city] });
  assert.equal(routes.features.length, 1);
  assert.equal(routes.features[0].properties.originId, 'CN');
  assert.equal(routes.features[0].properties.destinationId, 'tokyo');
  assert.equal(
    journeyCityRoutes({ visitedIds: ['JP'], residenceId: null, cities: [city] }).features.length,
    0,
  );
});

test('regional city choices use the policy map boundary, not the whole parent country', async () => {
  const { scopeCities } = await import('../src/cities');
  const original = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        features: [
          {
            properties: { code: 'JP-region' },
            geometry: {
              type: 'Polygon',
              coordinates: [
                [
                  [139, 35],
                  [140, 35],
                  [140, 36],
                  [139, 36],
                  [139, 35],
                ],
              ],
            },
          },
        ],
      }),
    );
  try {
    const found = await scopeCities(
      [
        { ...city, admin: '13', population: 1000, aliases: [] },
        { ...city, id: 'outside', longitude: 135 },
      ],
      'JP-region',
      'JP',
      new AbortController().signal,
    );
    assert.equal(found.length, 1);
    assert.equal(found[0].id, 'tokyo');
  } finally {
    globalThis.fetch = original;
  }
});
