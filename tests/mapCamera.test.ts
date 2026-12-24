import { test } from 'node:test';
import assert from 'node:assert/strict';
import { constrainMapCamera, nearestWorldLongitude } from '../src/mapCamera';
test('horizontal worlds remain unbounded while the entire visible latitude band excludes Antarctica and the poles', () => {
  for (const height of [520, 844, 1200])
    for (const lng of [-800, -220, 220, 800])
      for (const lat of [-89, 0, 89])
        for (const zoom of [0, 2, 7]) {
          const result = constrainMapCamera({ lng, lat }, zoom, height);
          assert.equal(result.center.lng, lng);
          const y =
            (1 - Math.log(Math.tan(Math.PI / 4 + (result.center.lat * Math.PI) / 360)) / Math.PI) /
            2;
          const half = height / (2 * 512 * 2 ** result.zoom);
          const latitude = (v: number) =>
            (Math.atan(Math.sinh(Math.PI * (1 - 2 * v))) * 180) / Math.PI;
          assert.ok(latitude(y + half) >= -60.00001);
          assert.ok(latitude(y - half) <= 80.00001);
        }
});
test('flags use the nearest repeated world without changing canonical destination identity', () => {
  assert.equal(nearestWorldLongitude(105, -220), -255);
  assert.equal(nearestWorldLongitude(105, 580), 465);
  assert.equal(nearestWorldLongitude(-100, 220), 260);
  assert.equal(nearestWorldLongitude(105, 105), 105);
});
