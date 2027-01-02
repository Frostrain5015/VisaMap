// 地图与 Java 服务的目录编译器共用同一份城市合并、区域政策和景点排序规则。
import { cityPrints } from './printIndex.ts';
import { POSTER_CITY_SPOTS } from './spotsPoster.js';
import { POPULAR_CITY_SPOTS } from './spotsPopular.js';
import capitalIds from '../data/capitals.json';
export function indexCities(RES, find, shortName) {
  const { region } = RES;
  const CAPITAL_ID_SET = new Set(capitalIds);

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
    [1642911, '雅加达', ['Jakarta']],
    [287286, '马斯喀特', ['馬斯喀特', 'Muscat']],
    [344979, '亚的斯亚贝巴', ['阿迪斯阿貝巴', 'Addis Ababa']],
    [2538475, '拉巴特', ['剌八', 'Rabat']],
    [2530335, '丹吉尔', ['坦幾亞', 'Tangier']],
    [2463447, '达赫拉', ['Dakhla']],
    [2463029, '布支杜尔', ['Boujdour']],
    [1678008, '金门', ['金门县', '金城镇', 'Kinmen', 'Quemoy', 'Jincheng']],
    [8531735, '富国岛', ['富國島', 'Phu Quoc', 'Phú Quốc', 'PQC']],
    [1846266, '济州', ['济州岛', '济州市', '済州市', 'Jeju', 'Jeju City', 'CJU']],
    [6621166, '西归浦', ['西归浦市', '济州岛', 'Seogwipo']],
    [1701668, '马尼拉', ['馬尼拉', 'Manila', 'NAIA']],
    [1717512, '宿务', ['宿雾', '宿霧', 'Cebu', 'Cebu City', 'MCIA']],
    [3441894, '马尔多纳多', ['馬爾多納多', '埃斯特角城', 'Maldonado', 'Punta del Este']],
    [3443013, '科洛尼亚', ['科洛尼亚德尔萨克拉门托', 'Colonia', 'Colonia del Sacramento']],
    [360502, '卢克索', ['樂蜀', 'Luxor']],
    [360995, '吉萨', ['Giza']],
    [616052, '埃里温', ['葉里溫', 'Yerevan']],
    [1216265, '撒马尔罕', ['撒馬爾罕', 'Samarkand']],
    [1614295, '芭堤雅', ['芭達亞', '芭提雅', 'Pattaya']],
    [1809461, '贵阳', ['貴陽', 'Guiyang']],
    [2510911, '塞维利亚', ['塞維亞', 'Seville', 'Sevilla']],
    [3936456, '利马', ['利馬', 'Lima']],
  ];

  // Cities with regional or port-based visa-free entry (details shown inside Entry checklist).
  const CITY_EXEMPTIONS = {
    8531735: { policyCode: 'VN-PQ', visaFree: true },
    1846266: { policyCode: 'KR-49', visaFree: true },
    6621166: { policyCode: 'KR-49', visaFree: true },
    1701668: { visaFree: true },
    1717512: { visaFree: true },
    3441575: { visaFree: true },
    3441894: { visaFree: true },
    3443013: { visaFree: true },
    3443341: { visaFree: true },
  };

  const REGION_PRIMARY_CITY_ID = {
    'VN-PQ': 8531735,
    'KR-49': 1846266,
  };

  const DUPLICATE_CITY_MERGES = [
    [12253704, 8531735],
    [1675170, 1678008],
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

  const CN_PROVINCE_BY_ADMIN = {
    '01': { adcode: '340000', name: '安徽', aliases: ['安徽', '安徽省'] },
    '02': { adcode: '330000', name: '浙江', aliases: ['浙江', '浙江省', '江南'] },
    '03': { adcode: '360000', name: '江西', aliases: ['江西', '江西省'] },
    '04': { adcode: '320000', name: '江苏', aliases: ['江苏', '江苏省', '江南'] },
    '05': { adcode: '220000', name: '吉林', aliases: ['吉林', '吉林省', '东北'] },
    '06': { adcode: '630000', name: '青海', aliases: ['青海', '青海省', '西北'] },
    '07': { adcode: '350000', name: '福建', aliases: ['福建', '福建省'] },
    '08': { adcode: '230000', name: '黑龙江', aliases: ['黑龙江', '黑龙江省', '东北'] },
    '09': { adcode: '410000', name: '河南', aliases: ['河南', '河南省'] },
    10: { adcode: '130000', name: '河北', aliases: ['河北', '河北省'] },
    11: { adcode: '430000', name: '湖南', aliases: ['湖南', '湖南省'] },
    12: { adcode: '420000', name: '湖北', aliases: ['湖北', '湖北省'] },
    13: { adcode: '650000', name: '新疆', aliases: ['新疆', '新疆维吾尔自治区', '西北'] },
    14: { adcode: '540000', name: '西藏', aliases: ['西藏', '西藏自治区', '藏区'] },
    15: { adcode: '620000', name: '甘肃', aliases: ['甘肃', '甘肃省', '西北'] },
    16: { adcode: '450000', name: '广西', aliases: ['广西', '广西壮族自治区'] },
    18: { adcode: '520000', name: '贵州', aliases: ['贵州', '贵州省', '西南'] },
    19: { adcode: '210000', name: '辽宁', aliases: ['辽宁', '辽宁省', '东北'] },
    20: { adcode: '150000', name: '内蒙古', aliases: ['内蒙古', '内蒙古自治区'] },
    21: { adcode: '640000', name: '宁夏', aliases: ['宁夏', '宁夏回族自治区', '西北'] },
    22: { adcode: '110000', name: '北京', aliases: ['北京', '北京市'] },
    23: { adcode: '310000', name: '上海', aliases: ['上海', '上海市'] },
    24: { adcode: '140000', name: '山西', aliases: ['山西', '山西省'] },
    25: { adcode: '370000', name: '山东', aliases: ['山东', '山东省'] },
    26: { adcode: '610000', name: '陕西', aliases: ['陕西', '陕西省', '西北'] },
    28: { adcode: '120000', name: '天津', aliases: ['天津', '天津市'] },
    29: { adcode: '530000', name: '云南', aliases: ['云南', '云南省', '滇', '西南'] },
    30: { adcode: '440000', name: '广东', aliases: ['广东', '广东省', '粤'] },
    31: { adcode: '460000', name: '海南', aliases: ['海南', '海南省', '海南岛'] },
    32: { adcode: '510000', name: '四川', aliases: ['四川', '四川省', '川西', '西南'] },
    33: { adcode: '500000', name: '重庆', aliases: ['重庆', '重庆市', '西南'] },
  };

  const CN_ADMIN_BY_ADCODE = Object.fromEntries(
    Object.entries(CN_PROVINCE_BY_ADMIN).map(([admin, info]) => [info.adcode, admin]),
  );

  for (const [id, name, extra] of CITY_NAME_OVERRIDES) {
    const c = cityIndex.get(id);
    if (c) {
      c.name = name;
      c.aliases.push(name, ...(extra || []));
    }
  }

  for (const [dupId, targetId] of DUPLICATE_CITY_MERGES) {
    const dup = cityIndex.get(dupId);
    const target = cityIndex.get(targetId);
    if (!dup || !target) continue;
    target.aliases.push(...dup.aliases);
    cityIndex.set(dupId, target);
    if (territories[dup.code]) {
      territories[dup.code] = territories[dup.code].filter((t) => t.id !== dupId);
    }
  }

  // Align cities inside the Moroccan-administered coastal polygon (Natural Earth MA) with MA
  // so city pin colors and visa policies match the green MA landmass without contradiction.
  const EH_EAST_BERM_IDS = new Set([13608369, 13608327]);
  if (territories.EH && territories.MA) {
    const stayEh = [];
    for (const city of territories.EH) {
      if (EH_EAST_BERM_IDS.has(city.id)) {
        stayEh.push(city);
      } else {
        city.code = 'MA';
        territories.MA.push(city);
      }
    }
    territories.EH = stayEh;
  }

  for (const [idStr, meta] of Object.entries(CITY_EXEMPTIONS)) {
    const c = cityIndex.get(Number(idStr));
    if (c) Object.assign(c, meta);
  }

  const kinmenCity = cityIndex.get(1678008);
  if (kinmenCity) {
    kinmenCity.en = 'Kinmen';
    kinmenCity.kinmenSpecial = true;
  }

  const isKinmenEligibleHome = (homeCity) =>
    Boolean(
      homeCity &&
      homeCity.code === 'CN' &&
      (homeCity.cnProvinceCode === '310000' || homeCity.cnProvinceCode === '350000'),
    );

  for (const city of cityIndex.values()) {
    if (CAPITAL_ID_SET.has(city.id)) city.capital = true;
  }

  for (const city of cityIndex.values()) {
    const regionAliases = ADMIN_REGION_ALIASES[city.code + ':' + city.admin];
    if (regionAliases) city.aliases.push(...regionAliases);
    if (city.code === 'CN') {
      const prov = CN_PROVINCE_BY_ADMIN[city.admin];
      if (prov) {
        city.cnProvinceCode = prov.adcode;
        city.cnProvinceName = prov.name;
        city.aliases.push(...prov.aliases);
      }
    }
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
    if (!CITY_STATE_CODES.has(code) && towns.length > 1) {
      if (!primaryCity[code] || !cityIndex.get(primaryCity[code])) {
        const preferred = towns.find((t) => t.featured) ?? towns[0];
        primaryCity[code] = preferred.id;
      }
      continue;
    }
    const center =
      cityIndex.get(primaryCity[code]) ??
      towns.find((t) => t.en === find(code)?.english) ??
      towns[0];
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

  // Expand curated hot spots for all poster cities and popular tourist cities.
  // Existing RES.points spots stay at indices 0..N-1 so saved favorites and trips remain stable.
  for (const bundle of [POSTER_CITY_SPOTS, POPULAR_CITY_SPOTS]) {
    for (const [idStr, extras] of Object.entries(bundle)) {
      const town = cityIndex.get(Number(idStr));
      if (!town || !Array.isArray(extras) || !extras.length) continue;
      const seen = new Set(town.sites.map((s) => foldText(s[0])));
      for (const s of extras) {
        const k = foldText(s[0]);
        if (seen.has(k)) continue;
        seen.add(k);
        town.sites.push([...s]);
      }
      if (town.data) {
        town.data[10] = town.sites;
      } else {
        const b = region[town.code];
        if (b)
          town.data = [town.name, town.en, town.lng, town.lat, ...b.slice(4, 9), [], town.sites];
      }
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

  const citiesWithSites = allCities.filter((c) => c.sites.length > 0);

  return {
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
  };
}
