import assert from 'node:assert/strict';
import test from 'node:test';
import { residenceViewport } from '../src/mapViewport';
test('residence continent views use the geography catalog, including northern and southern Americas', () => {
  for (const [place, continent] of [
    ['CN', 'asia'],
    ['HK', 'asia'],
    ['KR-49', 'asia'],
    ['GB', 'europe'],
    ['ZA', 'africa'],
    ['AU', 'oceania'],
    ['US', 'north-america'],
    ['BR', 'south-america'],
  ])
    assert.equal(residenceViewport(place).id, continent);
  assert.equal(residenceViewport(null).id, 'world');
  assert.equal(residenceViewport('unknown').id, 'world');
});
