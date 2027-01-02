import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { cityPrints, printFor, prints, posters } from '../src/atlas/printIndex';

interface Atlas {
  gaz: Record<string, [number, ...unknown[]][]>;
  points: { id: number; sites: [string, ...unknown[]][] }[];
}
const directory: Atlas = JSON.parse(readFileSync('data/atlas/directory.json', 'utf8'));
test('每张海报只绑定一幅作品，城市和景点存在于本地目录', () => {
  const keys = prints.map((p) => p.key);
  assert.equal(new Set(keys).size, keys.length);
  assert.deepEqual(
    readdirSync('src/atlas/prints')
      .filter((name) => name.endsWith('.svg'))
      .sort(),
    keys
      .filter((k) => k !== 'tokyo')
      .map((k) => k + '.svg')
      .sort(),
  );
  assert.equal(posters.length, prints.filter((p) => p.isCover).length);
  for (const entry of prints) {
    const id = entry.cityId;
    if (id === null) {
      assert.ok(entry.isCover);
      continue;
    }
    assert.ok(
      directory.gaz[entry.code].some(([cityId]) => cityId === id),
      entry.key,
    );
    if (!entry.isSight) assert.equal(cityPrints.get(id), entry);
    if (entry.isSight || (entry.site && directory.points.some((point) => point.id === id))) {
      const site = directory.points
        .find((p) => p.id === id)
        ?.sites.find(([name]) => name === (entry.site || entry.scene));
      assert.ok(site, entry.key);
      assert.equal(printFor({ id }, site), entry);
    }
  }
});
test('景点独立匹配，无专画时不套用其他地点的海报', () => {
  assert.equal(printFor({ id: 3451190 })?.key, 'rio');
  assert.equal(printFor({ id: 524901 })?.key, 'moscow');
  assert.equal(printFor({ id: 1857910 }, ['金阁寺'])?.key, 'kinkakuji');
  assert.equal(printFor({ id: 1853909 }, ['通天阁'])?.key, 'tsutenkaku');
  assert.equal(printFor({ id: 1850147 }, ['浅草寺']), undefined);
  assert.equal(printFor({ id: 1853909 }, ['金阁寺']), undefined);
  assert.equal(printFor({ id: 1622846 })?.key, 'ubud');
  assert.equal(printFor({ id: 1282027 })?.key, 'male');
});
