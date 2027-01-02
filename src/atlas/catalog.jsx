import { cityPrints } from './printIndex';
import { RES, region } from './resources.jsx';
import { find, shortName } from './shared.jsx';
import { proj, wrap } from './geometry.jsx';

const cityIndex = new Map(),
  territories = {},
  features = [];

const foldText = (x) =>
  String(x || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f\s-]/g, '');

// Build raw city records from the gazetteer.
for (const [code, arr] of Object.entries(RES.gaz)) {
  if (!find(code)) continue;
  territories[code] = arr.map(([id, en, name, lng, lat, admin, zone]) => {
    const x = {
      id,
      code,
      en,
      name: name || en,
      lng,
      lat,
      zone,
      admin,
      aliases: [en, name],
      sites: [],
    };
    cityIndex.set(id, x);
    return x;
  });
}

// Merge featured city metadata and curated sights.
for (const point of RES.points) {
  const town = cityIndex.get(point.id);
  if (!town) continue;
  const b = region[town.code];
  Object.assign(town, point, { featured: true });
  if (b) town.data = [town.name, town.en, town.lng, town.lat, ...b.slice(4, 9), [], point.sites];
  features.push(town);
}

const CITY_NAME_OVERRIDES = [
  [5391959, '旧金山'],
  [5368361, '洛杉矶'],
  [2657896, '苏黎世'],
  [6173331, '温哥华'],
  [6167865, '多伦多'],
  [1581130, '河内'],
  [1566083, '胡志明市'],
  [1863967, '福冈'],
  [1862415, '广岛'],
  [1622846, '乌布'],
  [1645528, '登巴萨', ['丹帕沙']],
  [1639002, '库塔'],
  [1151254, '普吉', ['布吉市']],
];

// Map well-known sub-national regions via GeoNames admin1 codes under the 3-level
// Jurisdiction -> City -> Place model (no separate Destination entity needed).
const ADMIN_REGION_ALIASES = {
  'ID:02': ['巴厘岛', '巴厘', 'Bali'],
  'JP:12': ['北海道', 'Hokkaido'],
  'JP:47': ['冲绳', 'Okinawa'],
  'JP:22': ['关西', 'Kansai'],
  'JP:32': ['关西', 'Kansai'],
  'JP:13': ['关西', 'Kansai'],
  'TH:62': ['普吉岛', 'Phuket'],
};

for (const [id, name, extra] of CITY_NAME_OVERRIDES) {
  const c = cityIndex.get(id);
  if (c) {
    c.name = name;
    c.aliases.push(name, ...(extra || []));
  }
}

for (const city of cityIndex.values()) {
  const regionAliases = ADMIN_REGION_ALIASES[city.code + ':' + city.admin];
  if (regionAliases) city.aliases.push(...regionAliases);
}

// Normalize city-states once at load time: fold district/estate entries into the single
// primary city's aliases while keeping legacy cityIds resolvable in cityIndex.
const CITY_STATE_CODES = new Set([
  'HK',
  'MO',
  'SG',
  'MC',
  'VA',
  'GI',
  'SM',
  'NR',
  'MF',
  'SX',
  'BM',
  'IO',
]);

const primaryCity = { ...RES.primaryCity };
for (const [code, towns] of Object.entries(territories)) {
  if (!towns.length) continue;
  if (!CITY_STATE_CODES.has(code) && towns.length > 1) continue;
  const center =
    cityIndex.get(primaryCity[code]) ?? towns.find((t) => t.en === find(code)?.english) ?? towns[0];
  primaryCity[code] = center.id;
  center.aliases.push(center.name, center.en, shortName(code), find(code).english);
  center.name = shortName(code);
  center.en = find(code).english;
  if (center.data) {
    center.data[0] = center.name;
    center.data[1] = center.en;
  }
  for (const sub of towns) {
    if (sub.id === center.id) continue;
    center.aliases.push(...sub.aliases);
    cityIndex.set(sub.id, center);
  }
  territories[code] = [center];
}

const hasMultipleCities = (code) => (territories[code]?.length ?? 0) > 1;
const soleCity = (code) => (territories[code]?.length === 1 ? territories[code][0] : null);

// A new print can promote an existing gazetteer city without fabricating sites or travel data.
for (const [id, print] of cityPrints) {
  const town = cityIndex.get(id);
  if (!town || town.code !== print.code) continue;
  town.aliases.push(print.name);
  if (!town.featured) {
    town.name = print.name;
    town.featured = true;
    features.push(town);
  }
}

const featuredBy = (c) => features.filter((x) => x.code === c);
const allCities = Object.values(territories)
  .flat()
  .sort((a, b) => Number(!!b.featured) - Number(!!a.featured));

for (const city of allCities) {
  city.find = [...new Set(city.aliases.filter(Boolean).map(foldText))];
  city.sites.forEach((s) => {
    s.uid = 'site-' + city.id + '-' + s[0];
  });
}

const cityList = (code) => [
  ...featuredBy(code),
  ...(territories[code] || []).filter((t) => !t.featured),
];

const siteKey = (t, i) => t?.sites[i]?.uid;

function cityData(t) {
  if (!t) return null;
  if (t.data) return t.data;
  return [t.name, t.en, t.lng, t.lat, '', '', '', '', '', [], t.sites];
}

const cart = (t, idx) => {
  const p = t.sites[idx];
  return {
    code: t.code,
    city: p?.[0] ?? t.name,
    en: t.en,
    lng: p?.[3] ?? t.lng,
    lat: p?.[4] ?? t.lat,
    cityId: t.id,
    poi: !!p,
  };
};

const SITE_PINYIN = {
  清水寺: 'qingshuisi',
  浅草寺: 'qiancaosi',
  金阁寺: 'jingesi',
  大阪城: 'dabancheng',
  伏见稻荷大社: 'fujiandaohedashe',
};

function lookup(text, filterCode, onlyCity = false) {
  const key = foldText(text);
  const out = [];
  if (!onlyCity && key) {
    for (const t of features) {
      if (filterCode && t.code !== filterCode) continue;
      t.sites.forEach((s, i) => {
        if ([s[0], s[6], SITE_PINYIN[s[0]]].some((n) => foldText(n).includes(key))) {
          out.push({ t, i, rank: [s[0], s[6]].some((n) => foldText(n) === key) ? -1 : 1 });
        }
      });
    }
  }
  const pool = filterCode ? cityList(filterCode) : allCities;
  for (const t of pool) {
    if (!key || t.find.some((x) => x.includes(key))) {
      const rank = key
        ? t.find.includes(key)
          ? 0
          : t.find.some((x) => x.startsWith(key))
            ? 2
            : 3
        : 1;
      out.push({ t, rank });
      if (!key && out.length === 24) break;
    }
  }
  return out.sort((a, b) => a.rank - b.rank).slice(0, 25);
}

// Project once. Only query populated cells that intersect the camera.
const townCells = new Map();
for (const towns of Object.values(territories)) {
  towns.forEach((town, rank) => {
    const y = proj(town.lat),
      x = wrap(town.lng, 0),
      id = Math.floor(y / 4) * 100 + Math.floor(x / 4);
    if (!townCells.has(id)) townCells.set(id, []);
    const start =
      town.featured || rank === 0
        ? 0
        : rank < 5
          ? 24
          : rank < 15
            ? 35
            : rank < 60
              ? 94
              : rank < 180
                ? 220
                : 380;
    townCells
      .get(id)
      .push({ town, x, y, rank: town.featured ? features.indexOf(town) - 1000 : rank, start });
  });
}

function mapTowns(m) {
  const { lng, lat, s } = m.cam,
    rx = (m.w / 2 + 24) / s,
    ry = (m.h / 2 + 24) / s,
    list = [];
  const left = Math.floor((lng - rx) / 4),
    right = Math.floor((lng + rx) / 4);
  for (let i = left; i <= right; i++) {
    for (let j = Math.floor((lat - ry) / 4); j <= Math.floor((lat + ry) / 4); j++) {
      const group = townCells.get(j * 100 + ((((i + 45) % 90) + 90) % 90) - 45);
      if (!group) continue;
      for (const item of group) {
        if (s > item.start && Math.abs(item.y - lat) < ry && Math.abs(wrap(item.x, lng) - lng) < rx)
          list.push(item);
      }
    }
  }
  return list.sort(
    (a, b) =>
      Number(!!b.town.featured) - Number(!!a.town.featured) ||
      a.rank - b.rank ||
      a.town.id - b.town.id,
  );
}

export {
  hasMultipleCities,
  soleCity,
  primaryCity,
  cityIndex,
  cart,
  lookup,
  siteKey,
  featuredBy,
  features,
  mapTowns,
  cityData,
  territories,
};
