import assert from 'node:assert/strict';
import test from 'node:test';
import type { Stay } from '../src/model/v2';
import { groupStaysIntoTrips } from '../src/tripGroups';

function stay(
  partial: Partial<Stay> & Pick<Stay, 'id' | 'jurisdictionId' | 'entryOn' | 'exitOn'>,
): Stay {
  return {
    travelerId: 'traveler-primary',
    ...partial,
  };
}

test('consecutive country stays from one trip are grouped together', () => {
  const groups = groupStaysIntoTrips([
    stay({ id: 'th', jurisdictionId: 'TH', entryOn: '2027-01-03', exitOn: '2027-01-06' }),
    stay({ id: 'jp', jurisdictionId: 'JP', entryOn: '2026-12-31', exitOn: '2027-01-02' }),
  ]);
  assert.equal(groups.length, 1);
  assert.deepEqual(
    groups[0].stays.map((item) => item.id),
    ['jp', 'th'],
  );
  assert.equal(groups[0].entryOn, '2026-12-31');
  assert.equal(groups[0].exitOn, '2027-01-06');
  assert.equal(groups[0].days, 7);
});

test('trips separated by more than two days stay separate', () => {
  const groups = groupStaysIntoTrips([
    stay({ id: 'jp', jurisdictionId: 'JP', entryOn: '2026-06-01', exitOn: '2026-06-07' }),
    stay({ id: 'fr', jurisdictionId: 'FR', entryOn: '2026-08-01', exitOn: '2026-08-07' }),
  ]);
  assert.equal(groups.length, 2);
  assert.deepEqual(
    groups.map((group) => group.id),
    ['jp', 'fr'],
  );
});

test('planned and actual stays never merge even when dates touch', () => {
  const groups = groupStaysIntoTrips([
    stay({ id: 'actual', jurisdictionId: 'JP', entryOn: '2026-12-31', exitOn: '2027-01-02' }),
    stay({
      id: 'planned',
      jurisdictionId: 'TH',
      entryOn: '2027-01-03',
      exitOn: '2027-01-06',
      status: 'planned',
    }),
  ]);
  assert.equal(groups.length, 2);
  assert.deepEqual(
    groups.map((group) => [group.planned, group.stays.map((item) => item.id)]),
    [
      [false, ['actual']],
      [true, ['planned']],
    ],
  );
});

test('stays from different travelers never merge into one trip', () => {
  const groups = groupStaysIntoTrips([
    stay({
      id: 'jp-a',
      travelerId: 'traveler-a',
      jurisdictionId: 'JP',
      entryOn: '2026-12-31',
      exitOn: '2027-01-02',
    }),
    stay({
      id: 'th-b',
      travelerId: 'traveler-b',
      jurisdictionId: 'TH',
      entryOn: '2027-01-03',
      exitOn: '2027-01-06',
    }),
  ]);
  assert.equal(groups.length, 2);
  assert.deepEqual(
    groups.map((group) => group.stays.map((item) => item.id)),
    [['jp-a'], ['th-b']],
  );
});

test('overlapping stays and a short travel day still belong to one trip', () => {
  const groups = groupStaysIntoTrips([
    stay({ id: 'a', jurisdictionId: 'JP', entryOn: '2026-05-01', exitOn: '2026-05-05' }),
    stay({ id: 'b', jurisdictionId: 'KR', entryOn: '2026-05-04', exitOn: '2026-05-07' }),
    stay({ id: 'c', jurisdictionId: 'TH', entryOn: '2026-05-09', exitOn: '2026-05-12' }),
  ]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].entryOn, '2026-05-01');
  assert.equal(groups[0].exitOn, '2026-05-12');
  assert.equal(groups[0].days, 12);
});
