import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {
  buildFlightGraph,
  cityZhName,
  diffFromBeijing,
  hubOptionsToCity,
  landingCities,
  offsetsOf,
  suggestTripOrder,
} from '../src/referenceData';
import type { ReferenceCountriesFile, ReferenceFlightsFile } from '../src/referenceData';

const flights = JSON.parse(
  fs.readFileSync(new URL('../public/data/flights.json', import.meta.url), 'utf8'),
) as ReferenceFlightsFile;
const countries = JSON.parse(
  fs.readFileSync(new URL('../public/data/reference-countries.json', import.meta.url), 'utf8'),
) as ReferenceCountriesFile;

test('reference flight graph ranks landing cities and resolves Chinese city names', () => {
  const graph = buildFlightGraph(flights);
  const japan = landingCities(graph, 'JP', 5);
  assert.equal(japan.length, 5);
  assert.equal(japan[0].city, 'Tokyo');
  assert.ok(japan[0].international > 0);
  assert.equal(cityZhName('Tokyo'), '东京');
  assert.equal(cityZhName('Nagoya'), '名古屋');
  assert.equal(cityZhName('Ko Samui'), '苏梅岛');
  assert.equal(cityZhName('Unlisted City'), 'Unlisted City');
});

test('reference hub options separate direct flights from one-stop hubs', () => {
  const graph = buildFlightGraph(flights);
  const tokyo = hubOptionsToCity(graph, 'PVG', 'JP', 'Tokyo');
  assert.ok(tokyo);
  assert.ok(tokyo.direct.some((airport) => airport.iata === 'NRT'));
  assert.ok(tokyo.hubs.length > 0);
  assert.ok(tokyo.hubs.every((hub) => hub.country !== 'CN' && hub.country !== 'JP'));

  const reykjavik = hubOptionsToCity(graph, 'PVG', 'IS', 'Keflavik');
  assert.ok(reykjavik);
  assert.equal(reykjavik.direct.length, 0);
  assert.ok(reykjavik.hubs.length > 0);
});

test('reference hub options filter absurd detours and prefer major hub airports', () => {
  const graph = buildFlightGraph(flights);
  const tokyo = hubOptionsToCity(graph, 'PVG', 'JP', 'Tokyo');
  assert.ok(tokyo && tokyo.direct.length > 0);
  assert.ok(tokyo.hubs.every((hub) => !['US', 'CA', 'DE', 'AE'].includes(hub.country)));
  assert.equal(tokyo.hubs[0]?.country, 'KR');
  assert.equal(tokyo.hubs[0]?.airports[0]?.city, 'Seoul');
  assert.ok((tokyo.hubs[0]?.detourKm ?? Infinity) < 500);

  const bangkok = hubOptionsToCity(graph, 'NRT', 'TH', 'Bangkok');
  assert.ok(bangkok && bangkok.direct.length > 0);
  assert.ok(bangkok.hubs.every((hub) => !['US', 'CA', 'GB', 'DE'].includes(hub.country)));
  assert.ok((bangkok.hubs[0]?.detourKm ?? Infinity) < 500);
});

test('reference trip order suggestion returns a complete ordering for short trips', () => {
  const graph = buildFlightGraph(flights);
  const suggestion = suggestTripOrder(graph, countries.countries, 'PVG', [
    { code: 'JP' },
    { code: 'TH' },
    { code: 'AE' },
  ]);
  assert.ok(suggestion);
  assert.deepEqual([...suggestion.order].sort(), ['AE', 'JP', 'TH']);
  assert.ok(suggestion.best.transfers >= 0);
  assert.ok(suggestion.best.km > 0);
});

test('reference country profiles include timezone offsets relative to Beijing', () => {
  const japan = countries.countries.JP;
  assert.equal(japan.zh, '日本');
  assert.equal(japan.capital, 'Tokyo');
  const offsets = offsetsOf(japan);
  assert.deepEqual(offsets, [9]);
  assert.equal(diffFromBeijing(offsets[0]), '比北京时间早 1 小时');
  assert.equal(diffFromBeijing(8), '与北京时间相同');
  assert.equal(diffFromBeijing(0), '比北京时间晚 8 小时');
});
