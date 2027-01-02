// 生成服务端的精简目录增量，复用网页的城市合并、别名、区域政策与景点顺序。
import { readFileSync, writeFileSync } from 'node:fs';
import { allDestinations } from '../src/destinationDirectory.ts';
import { regionNames } from '../src/regionNames.ts';
import { indexCities } from '../src/atlas/cityIndex.js';
import { PAYMENT_PROFILES } from '../src/atlas/paymentProfiles.js';
import { MFA_ADVISORIES } from '../src/atlas/advisories.js';

const atlas = JSON.parse(readFileSync('data/atlas/directory.json', 'utf8'));
const records = Object.entries(atlas.gaz).flatMap(([code, rows]) =>
  rows.map(([id, en, name]) => ({ id, en, name: name || en, code })),
);
const destinations = Object.fromEntries(
  allDestinations.map(({ code, name, english, aliases, region }) => [
    code,
    { name: regionNames.get(code) ?? name, english, aliases, region },
  ]),
);
const { cityIndex } = indexCities(
  atlas,
  (c) => destinations[c],
  (c) => destinations[c]?.name ?? c,
);
const cities = {};
for (const { id, name, en, code } of records) {
  const city = cityIndex.get(id);
  if (!city || city.id !== id) {
    cities[id] = { redirect: city?.id ?? 0 };
    continue;
  }
  const aliases = [...new Set(city.aliases.filter((x) => x && x !== city.name && x !== city.en))];
  if (
    name !== city.name ||
    en !== city.en ||
    code !== city.code ||
    city.policyCode ||
    city.sites.length ||
    aliases.length ||
    city.featured
  ) {
    cities[id] = {
      name: city.name,
      en: city.en,
      code: city.policyCode || city.code,
      aliases,
      sites: city.sites,
      featured: !!city.featured,
    };
  }
}
const content =
  JSON.stringify({ destinations, cities, payments: PAYMENT_PROFILES, advisories: MFA_ADVISORIES }) +
  '\n';
const file = 'data/atlas/guide.json';
if (process.argv.includes('--check')) {
  if (readFileSync(file, 'utf8') !== content) throw Error('目录有变更，请执行 npm run data:guide');
} else writeFileSync(file, content);
