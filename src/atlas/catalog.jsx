import { RES, region } from './resources.jsx';
import { find, shortName, match } from './shared.jsx';
import { proj, wrap } from './geometry.jsx';
const cityIndex = new Map(),
  territories = {},
  features = [],
  foldText = (x) =>
    String(x || '')
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f\s-]/g, '');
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

for (const point of RES.points) {
  const town = cityIndex.get(point.id);
  if (!town) continue;
  const b = region[town.code];
  Object.assign(town, point, { featured: true });
  if (b) town.data = [town.name, town.en, town.lng, town.lat, ...b.slice(4, 9), [], point.sites];
  features.push(town);
}
for (const [id, name] of [
  [5391959, '旧金山'],
  [5368361, '洛杉矶'],
  [2657896, '苏黎世'],
  [6173331, '温哥华'],
  [6167865, '多伦多'],
  [1581130, '河内'],
  [1566083, '胡志明市'],
  [1863967, '福冈'],
  [1862415, '广岛'],
]) {
  let c = cityIndex.get(id);
  if (c) {
    c.name = name;
    c.aliases.push(name);
  }
}
// The gazetteer includes districts and housing estates. Keep their IDs for saved trips,
// but offer only the destination when a city picker would repeat the same place.
const urbanDestinations = new Set([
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
const direct = (code) => urbanDestinations.has(code) || (territories[code]?.length ?? 0) <= 1;
const primaryCity = { ...RES.primaryCity };
for (const [code, towns] of Object.entries(territories)) {
  if (!direct(code) || !towns.length) continue;
  const center =
    cityIndex.get(primaryCity[code]) ?? towns.find((t) => t.en === find(code)?.english) ?? towns[0];
  primaryCity[code] = center.id;
  if (urbanDestinations.has(code)) {
    center.aliases.push(shortName(code));
    center.name = shortName(code);
    center.en = find(code).english;
  }
}
function matchesDestination(d, query) {
  if (match(d, query)) return true;
  const key = foldText(query);
  return !!key && direct(d.code) && territories[d.code]?.some((t) => t.find.includes(key));
}
const featuredBy = (c) => features.filter((x) => x.code === c);
const allCities = Array.from(cityIndex.values()).sort(
  (a, b) => Number(!!b.featured) - Number(!!a.featured),
);
for (let city of allCities) {
  city.find = city.aliases.filter(Boolean).map(foldText);
  city.sites.forEach((s, i) => {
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
  let p = t.sites[idx];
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
function lookup(text, filterCode, onlyCity = false) {
  const key = foldText(text);
  let out = [];
  if (!onlyCity && key)
    for (let t of features)
      if (!filterCode || t.code === filterCode)
        t.sites.forEach((s, i) => {
          if (
            [
              s[0],
              s[6],
              {
                清水寺: 'qingshuisi',
                浅草寺: 'qiancaosi',
                金阁寺: 'jingesi',
                大阪城: 'dabancheng',
                伏见稻荷大社: 'fujiandaohedashe',
              }[s[0]],
            ].some((n) => foldText(n).includes(key))
          )
            out.push({ t, i, rank: [s[0], s[6]].some((n) => foldText(n) === key) ? -1 : 1 });
        });
  let pool = filterCode ? cityList(filterCode) : allCities;
  for (const t of pool) {
    if (direct(t.code)) continue;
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
for (const towns of Object.values(territories))
  towns.forEach((town, rank) => {
    if (direct(town.code) && town.id !== primaryCity[town.code]) return;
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
function mapTowns(m) {
  const { lng, lat, s } = m.cam,
    rx = (m.w / 2 + 24) / s,
    ry = (m.h / 2 + 24) / s,
    list = [];
  const left = Math.floor((lng - rx) / 4),
    right = Math.floor((lng + rx) / 4);
  for (let i = left; i <= right; i++)
    for (let j = Math.floor((lat - ry) / 4); j <= Math.floor((lat + ry) / 4); j++) {
      const group = townCells.get(j * 100 + ((((i + 45) % 90) + 90) % 90) - 45);
      if (!group) continue;
      for (const item of group)
        if (s > item.start && Math.abs(item.y - lat) < ry && Math.abs(wrap(item.x, lng) - lng) < rx)
          list.push(item);
    }
  return list.sort(
    (a, b) =>
      Number(!!b.town.featured) - Number(!!a.town.featured) ||
      a.rank - b.rank ||
      a.town.id - b.town.id,
  );
}

export {
  direct,
  primaryCity,
  matchesDestination,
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
