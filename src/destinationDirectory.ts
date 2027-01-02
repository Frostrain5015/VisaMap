/** 全球国家/地区与子区域目的地目录（含别名、优选排序、国旗代码与区域归属） */
import catalog from './data/destination-catalog.json';
import regionalSnapshot from './data/regional-policies.json';

export interface DestinationEntry {
  code: string;
  parentCode?: string;
  flagCode?: string;
  name: string;
  english: string;
  aliases: string[];
  region: string;
  center: [number, number];
  zoom: number;
}

const aliases: Record<string, string[]> = {
  AE: ['阿联酋', 'UAE'],
  HK: ['香港', 'Hongkong'],
  MO: ['澳门', 'Macao'],
  TW: ['台湾地区'],
  GB: ['英国', 'UK', 'Britain'],
  US: ['美国', 'USA'],
  KR: ['韩国', 'South Korea'],
  KP: ['朝鲜', 'North Korea'],
  TR: ['Turkey'],
  CZ: ['捷克'],
  CD: ['刚果金'],
  CG: ['刚果布'],
  CI: ['科特迪瓦'],
};

const displayNames: Record<string, { name: string; english: string }> = {
  HK: { name: '香港特别行政区', english: 'Hong Kong S.A.R' },
  MO: { name: '澳门特别行政区', english: 'Macao S.A.R' },
};

const preferred = [
  'JP',
  'SG',
  'TH',
  'MY',
  'ID',
  'VN',
  'KR',
  'PH',
  'HK',
  'MO',
  'TW',
  'US',
  'CA',
  'GB',
  'FR',
  'AU',
  'NZ',
];

export const destinations: DestinationEntry[] = catalog.destinations.map((country) => ({
  ...country,
  ...displayNames[country.code],
  aliases: aliases[country.code] ?? [],
  center: [country.center[0], country.center[1]],
}));

destinations.sort((a, b) => {
  const rank = (code: string) =>
    preferred.includes(code) ? preferred.indexOf(code) : preferred.length;
  return rank(a.code) - rank(b.code) || a.name.localeCompare(b.name, 'zh-Hans');
});

export const regionalDestinations: DestinationEntry[] = regionalSnapshot.map((region) => {
  const parent = destinations.find((destination) => destination.code === region.parentCode);
  if (!parent) throw new Error(`Missing parent for ${region.code}`);
  return {
    code: region.code,
    parentCode: region.parentCode,
    flagCode: region.parentCode,
    name: region.name,
    english: region.english,
    aliases: region.aliases,
    region: `${parent.region} ${parent.name}`,
    center: [region.center[0], region.center[1]],
    zoom: region.zoom,
  };
});

export const allDestinations: DestinationEntry[] = destinations.flatMap((destination) => [
  destination,
  ...regionalDestinations.filter((region) => region.parentCode === destination.code),
]);

const byCode = new Map<string, DestinationEntry>(
  allDestinations.map((destination) => [destination.code, destination]),
);
byCode.set('SCH', {
  code: 'SCH',
  flagCode: 'EU',
  name: '申根区',
  english: 'Schengen Area',
  aliases: [],
  region: '欧洲',
  center: [10, 48],
  zoom: 3,
});

export function findDestination(code: string): DestinationEntry | undefined {
  return byCode.get(code);
}

export function flagCodeFor(code: string): string {
  return byCode.get(code)?.flagCode ?? code;
}
