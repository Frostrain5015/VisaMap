import test from 'node:test';
import assert from 'node:assert/strict';
import { flagAnchor } from '../src/mapGeometry';

test('flag anchor uses largest continuous territory instead of distant islands', () => {
  assert.deepEqual(
    flagAnchor({
      type: 'MultiPolygon',
      coordinates: [
        [
          [
            [20, 20],
            [21, 20],
            [21, 21],
            [20, 21],
            [20, 20],
          ],
        ],
        [
          [
            [0, 0],
            [4, 0],
            [4, 4],
            [0, 4],
            [0, 0],
          ],
        ],
      ],
    }),
    [2, 2],
  );
});
test('concave territory and inner water do not leave the anchor outside land', () => {
  const [x, y] = flagAnchor({
    type: 'Polygon',
    coordinates: [
      [
        [0, 0],
        [4, 0],
        [4, 4],
        [0, 4],
        [0, 0],
      ],
      [
        [1, 1],
        [3, 1],
        [3, 3],
        [1, 3],
        [1, 1],
      ],
    ],
  });
  assert.ok(x > 0 && x < 4 && y > 0 && y < 4);
  assert.ok(x < 1 || x > 3 || y < 1 || y > 3);
});
