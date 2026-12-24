import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { FeatureCollection, MultiPolygon } from 'geojson';
import {
  allDestinations,
  findDestination,
  flagCodeFor,
  regionalDestinations,
} from '../src/destinations';
import { getEligibility, seedData } from '../src/domain';
import { isPersistentFlag, MAP_LEGEND_ORDER } from '../src/mapPresentation';

const data = seedData('2026-10-03');
const passport = data.passports[0];
const korea = findDestination('KR')!;
const jeju = findDestination('KR-49')!;
test('regional identity is distinct, searchable and retains the parent flag', () => {
  assert.equal(jeju.parentCode, 'KR');
  assert.equal(flagCodeFor(jeju.code), 'KR');
  assert.ok(jeju.aliases?.includes('CJU'));
  assert.equal(
    new Set(allDestinations.map((destination) => destination.code)).size,
    allDestinations.length,
  );
  assert.equal(regionalDestinations.length, 2);
});
test('Jeju uses a regional rule without changing the nationwide requirement', () => {
  assert.equal(getEligibility(korea, passport, [], data.trip, true).status, 'required');
  assert.equal(getEligibility(jeju, passport, [], data.trip, true).status, 'free');
  assert.equal(jeju.stay, 30);
  assert.ok(jeju.policy?.conditions.some((condition) => condition.includes('韩国其他地区转机')));
  assert.equal(
    getEligibility(jeju, passport, [], { ...data.trip, endsOn: '2026-11-20' }, true).status,
    'unknown',
  );
  assert.equal(
    getEligibility(jeju, passport, [], { ...data.trip, purpose: 'business' }, true).status,
    'unknown',
  );
});
test('national visa can cover its region but a regional visa cannot cover the country', () => {
  const nationalVisa = { ...data.visas[0], isDemo: false, destination: 'KR', typeId: 'KR:C-3-9' };
  const regionalVisa = { ...nationalVisa, destination: 'KR-49' };
  assert.equal(getEligibility(jeju, passport, [nationalVisa], data.trip, true).status, 'owned');
  assert.equal(getEligibility(korea, passport, [nationalVisa], data.trip, true).status, 'owned');
  assert.equal(getEligibility(korea, passport, [regionalVisa], data.trip, true).status, 'required');
  assert.equal(getEligibility(jeju, passport, [regionalVisa], data.trip, true).status, 'owned');
  assert.equal(getEligibility(jeju, passport, [nationalVisa], data.trip, false).status, 'free');
});
test('regional map partitions preserve every parent polygon exactly once', () => {
  type World = FeatureCollection<MultiPolygon, { code: string }>;
  const original = JSON.parse(readFileSync('public/data/world.geojson', 'utf8')) as World;
  const split = JSON.parse(
    readFileSync('public/data/world-policy-regions.geojson', 'utf8'),
  ) as World;
  const originalPolygons = original.features.find((feature) => feature.properties.code === 'KR')!
    .geometry.coordinates;
  const parentPolygons = split.features.find((feature) => feature.properties.code === 'KR')!
    .geometry.coordinates;
  const regionalPolygons = split.features.find((feature) => feature.properties.code === 'KR-49')!
    .geometry.coordinates;
  const serialize = (polygons: MultiPolygon['coordinates']) =>
    polygons.map((polygon) => JSON.stringify(polygon)).sort();
  assert.deepEqual(
    serialize([...parentPolygons, ...regionalPolygons]),
    serialize(originalPolygons),
  );
  assert.equal(
    new Set(serialize([...parentPolygons, ...regionalPolygons])).size,
    originalPolygons.length,
  );
  assert.equal(regionalPolygons.length, 1);
  assert.ok(regionalPolygons.flat(2).every((point) => point[1] < 34));
  original.features.forEach((feature, index) => {
    if (!['KR', 'VN'].includes(feature.properties.code))
      assert.deepEqual(split.features[index], feature);
  });
  const originalVietnam = original.features.find((feature) => feature.properties.code === 'VN')!
    .geometry.coordinates;
  const vietnam = split.features.find((feature) => feature.properties.code === 'VN')!.geometry
    .coordinates;
  const phuQuoc = split.features.find((feature) => feature.properties.code === 'VN-PQ')!.geometry
    .coordinates;
  assert.deepEqual(serialize([...vietnam, ...phuQuoc]), serialize(originalVietnam));
  assert.equal(phuQuoc.length, 1);
  assert.ok(
    phuQuoc
      .flat(2)
      .every((point) => point[0] > 103.8 && point[0] < 104.12 && point[1] > 10 && point[1] < 10.46),
  );
});
test('Phu Quoc exemption stays regional and checks duration, passport validity and visa scope', () => {
  const island = findDestination('VN-PQ')!;
  const mainland = findDestination('VN')!;
  assert.equal(island.parentCode, 'VN');
  assert.equal(flagCodeFor(island.code), 'VN');
  assert.ok(island.aliases?.includes('PQC'));
  assert.equal(getEligibility(island, passport, [], data.trip, true).status, 'free');
  assert.equal(getEligibility(mainland, passport, [], data.trip, true).status, 'required');
  assert.equal(
    getEligibility(island, passport, [], { ...data.trip, endsOn: '2026-11-20' }, true).status,
    'unknown',
  );
  assert.equal(
    getEligibility(island, { ...passport, expiresOn: '2027-03-01' }, [], data.trip, true).status,
    'unknown',
  );
  assert.equal(
    getEligibility(island, passport, [], { ...data.trip, purpose: 'business' }, true).status,
    'unknown',
  );
  const visa = { ...data.visas[0], isDemo: false, destination: 'VN', typeId: 'VN:EVISA' };
  assert.equal(getEligibility(island, passport, [visa], data.trip, true).status, 'owned');
  assert.equal(
    getEligibility(mainland, passport, [{ ...visa, destination: 'VN-PQ' }], data.trip, true).status,
    'required',
  );
});
test('priority destinations and matched personal visas keep flags regardless of policy category', () => {
  assert.ok(isPersistentFlag('JP', 'required'));
  assert.ok(isPersistentFlag('CN', 'home'));
  assert.ok(isPersistentFlag('KR-49', 'free'));
  assert.ok(isPersistentFlag('MN', 'owned'));
  for (const status of [
    'free',
    'arrival',
    'required',
    'evisa',
    'eta',
    'unknown',
    'home',
    'permit',
  ] as const)
    assert.equal(isPersistentFlag('MN', status), false);
  assert.ok(!MAP_LEGEND_ORDER.some((status: string) => status === 'evisa'));
  assert.ok(MAP_LEGEND_ORDER.indexOf('arrival') < MAP_LEGEND_ORDER.indexOf('required'));
});
test('electronic visas share the advance-visa category while retaining application metadata', () => {
  const vietnam = findDestination('VN')!;
  assert.equal(vietnam.base, 'evisa');
  assert.equal(getEligibility(vietnam, passport, [], data.trip, true).status, 'required');
  assert.equal(getEligibility(vietnam, passport, [], data.trip, true).label, '需提前办理签证');
});
