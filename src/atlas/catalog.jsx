/**
 * 全球城市与景点目录索引模块：
 * 整合地名词典、海报城市、首都标注、区域免签特例（如济州/富国岛/金门）、
 * 以及 201 座热门城市的 1,409 处精选景点，并提供空间网格索引用于地图视口快速查询。
 */
import { RES } from './resources.jsx';
import { find, shortName } from './shared.jsx';
import { proj, wrap } from './geometry.jsx';
import { indexCities } from './cityIndex.js';
const {
  CN_PROVINCE_BY_ADMIN,
  CN_ADMIN_BY_ADCODE,
  hasMultipleCities,
  soleCity,
  isKinmenEligibleHome,
  primaryCity,
  cityIndex,
  featuredBy,
  features,
  citiesWithSites,
  territories,
  REGION_PRIMARY_CITY_ID,
  foldText,
  allCities,
} = indexCities(RES, find, shortName);
const regionCity = (code) => {
  const id = REGION_PRIMARY_CITY_ID[code];
  return id != null ? (cityIndex.get(id) ?? null) : null;
};
const exemptCitiesByCode = (code) => (territories[code] || []).filter((t) => Boolean(t.visaFree));
const cityList = (code) => {
  const exempt = (territories[code] || []).filter((t) => t.visaFree && !t.featured);
  const featured = featuredBy(code);
  const curated = (territories[code] || []).filter(
    (t) => t.sites.length > 0 && !t.featured && !t.visaFree,
  );
  const priorityIds = new Set([...featured, ...exempt, ...curated].map((t) => t.id));
  const rest = (territories[code] || []).filter((t) => !priorityIds.has(t.id));
  return [...exempt, ...featured, ...curated, ...rest];
};

const siteKey = (t, i) => t?.sites[i]?.uid;

function cityData(t) {
  if (!t) return null;
  if (t.data) return t.data;
  return [t.name, t.en, t.lng, t.lat, '', '', '', '', '', [], t.sites];
}

const cart = (t, idx) => {
  const p = t.sites[idx];
  return {
    code: t.policyCode || t.code,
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

function lookup(text, filterCode, onlyCity = false, cnProvinceCode = '') {
  const key = foldText(text);
  const out = [];
  if (!onlyCity && key) {
    for (const t of citiesWithSites) {
      if (filterCode && t.code !== filterCode) continue;
      if (cnProvinceCode && t.cnProvinceCode !== cnProvinceCode) continue;
      t.sites.forEach((s, i) => {
        if ([s[0], s[6], SITE_PINYIN[s[0]]].some((n) => foldText(n).includes(key))) {
          out.push({ t, i, rank: [s[0], s[6]].some((n) => foldText(n) === key) ? -1 : 1 });
        }
      });
    }
  }
  let pool = filterCode ? cityList(filterCode) : allCities;
  if (cnProvinceCode) pool = pool.filter((t) => t.cnProvinceCode === cnProvinceCode);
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
      town.featured || town.visaFree || town.capital || rank === 0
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
    townCells.get(id).push({
      town,
      x,
      y,
      rank: town.featured
        ? features.indexOf(town) - 1000
        : town.capital
          ? -800 + rank
          : town.visaFree
            ? -500 + rank
            : rank,
      start,
    });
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

/** 查找距给定经纬度最近的城市（默认 180 公里内，用于浏览器定位反查当前所在城市） */
function nearestCity(lng, lat, maxKm = 180) {
  const cosLat = Math.cos((lat * Math.PI) / 180);
  let best = null,
    bestKm = maxKm;
  for (const c of allCities) {
    const km = 111.32 * Math.hypot((wrap(c.lng, lng) - lng) * cosLat, c.lat - lat);
    if (km < bestKm) {
      bestKm = km;
      best = c;
    }
  }
  return best;
}

export {
  CN_PROVINCE_BY_ADMIN,
  CN_ADMIN_BY_ADCODE,
  hasMultipleCities,
  soleCity,
  regionCity,
  exemptCitiesByCode,
  isKinmenEligibleHome,
  nearestCity,
  cityList,
  primaryCity,
  cityIndex,
  cart,
  lookup,
  siteKey,
  featuredBy,
  features,
  citiesWithSites,
  mapTowns,
  cityData,
  territories,
};
