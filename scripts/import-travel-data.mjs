import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const policyCommit = '3287b1d867d73507e5794f11c17e5df4ed11b36d';
const catalogCommit = 'c2ac0049c14edcf2436c7aa1b2493222a020b462';
const policyRepo = 'https://github.com/maxix7/visa-requirements-dataset';
const catalogRepo = 'https://github.com/mledoze/countries';
const sourceUrls = {
  matrix: `https://raw.githubusercontent.com/maxix7/visa-requirements-dataset/${policyCommit}/data/visa-requirements.csv`,
  policyLicense: `https://raw.githubusercontent.com/maxix7/visa-requirements-dataset/${policyCommit}/LICENSE`,
  catalog: `https://raw.githubusercontent.com/mledoze/countries/${catalogCommit}/countries.json`,
  catalogLicense: `https://raw.githubusercontent.com/mledoze/countries/${catalogCommit}/LICENSE`,
};

// A small RFC 4180 reader: quoted commas, newlines and doubled quotes are supported.
function parseCsv(text) {
  const rows = [];
  let row = [],
    field = '',
    quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === '"') {
      if (quoted && text[i + 1] === '"') {
        field += '"';
        i++;
      } else quoted = !quoted;
    } else if (char === ',' && !quoted) {
      row.push(field);
      field = '';
    } else if (char === '\n' && !quoted) {
      row.push(field.replace(/\r$/, ''));
      rows.push(row);
      row = [];
      field = '';
    } else field += char;
  }
  if (quoted) throw new Error('Unclosed CSV quote');
  if (field || row.length) {
    row.push(field.replace(/\r$/, ''));
    rows.push(row);
  }
  return rows;
}
const hash = (text) => createHash('sha256').update(text).digest('hex');
const json = (data) => `${JSON.stringify(data, null, 2)}\n`;
const cached = process.argv.includes('--cached');
await mkdir(path.join(root, 'data/sources'), { recursive: true });
await mkdir(path.join(root, 'src/data'), { recursive: true });
await mkdir(path.join(root, 'public/data'), { recursive: true });
const files = {
  matrix: 'matrix.csv',
  policyLicense: 'visa-dataset-LICENSE.txt',
  catalog: 'countries.json',
  catalogLicense: 'countries-LICENSE.txt',
};
const downloaded = Object.fromEntries(
  await Promise.all(
    Object.entries(sourceUrls).map(async ([key, url]) => {
      let text;
      if (cached) text = await readFile(path.join(root, 'data/sources', files[key]), 'utf8');
      else {
        const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
        if (!response.ok) throw new Error(`${key}: HTTP ${response.status}`);
        text = await response.text();
        await writeFile(path.join(root, 'data/sources', files[key]), text);
      }
      return [key, text];
    }),
  ),
);
if (
  !downloaded.policyLicense.includes('Creative Commons Attribution 4.0') ||
  !downloaded.catalogLicense.includes('Open Database')
)
  throw new Error('Unexpected upstream licenses. Review before importing.');
const [header, ...rows] = parseCsv(downloaded.matrix);
if (header.join(',') !== 'passport,destination,requirement,max_stay_days,verified,source')
  throw new Error('Unexpected matrix schema');
const china = rows.filter((row) => row[0] === 'CN');
if (china.length !== 196 || new Set(china.map((row) => row[1])).size !== 196)
  throw new Error('China coverage changed or contains duplicates');
const categories = {
  visa_free: 'free',
  visa_on_arrival: 'arrival',
  evisa: 'evisa',
  eta: 'eta',
  visa_required: 'required',
};
const records = {};
for (const row of china) {
  if (row.length !== 6 || !categories[row[2]] || !/^[A-Z]{2}$/.test(row[1]))
    throw new Error(`Invalid China row: ${row}`);
  const stay = row[3] === '' ? null : Number(row[3]);
  if (stay !== null && (!Number.isInteger(stay) || stay < 1))
    throw new Error(`Invalid stay: ${row}`);
  records[row[1]] = {
    base: categories[row[2]],
    stay,
    quality: 'community',
    reviewedOn: null,
    validFrom: null,
    validUntil: null,
    purposes: ['tourism'],
    minPassportMonths: null,
    passportValidityFrom: 'entry',
    conditions: ['适用于普通护照的短期旅游基础查询；口岸、居住地、费用及材料需向官方确认。'],
    tourismReminders: [],
    description: '外部数据集提供的基础分类，尚未在 VisaMap 中逐条进行官方核对。',
    sources: [
      {
        title: 'VisaChecker 开放数据集 · 中国护照记录',
        url: `${policyRepo}/blob/${policyCommit}/data/visa-requirements.csv`,
        kind: 'dataset',
      },
      ...(row[5]
        ? [{ title: '上游附带链接（本轮未逐条核验）', url: row[5], kind: 'upstream' }]
        : []),
    ],
    upstream: { requirement: row[2], stay, verifiedOn: row[4] || null, source: row[5] || null },
  };
}
const overrides = JSON.parse(
  await readFile(path.join(root, 'data/official-overrides.json'), 'utf8'),
);
for (const [code, override] of Object.entries(overrides)) {
  if (!/^(?:[A-Z]{2}|CYN|SOL|KAS)$/.test(code)) throw new Error(`Invalid override: ${code}`);
  const baseline = records[code];
  records[code] = {
    base: 'unknown',
    stay: null,
    quality: 'uncovered',
    reviewedOn: null,
    validFrom: null,
    validUntil: null,
    purposes: ['tourism'],
    minPassportMonths: null,
    passportValidityFrom: 'entry',
    conditions: [],
    description: '',
    sources: [],
    upstream: null,
    ...baseline,
    ...override,
    sources: [
      ...(override.sources ?? []),
      ...(baseline?.sources ?? []).filter((source) => source.kind === 'dataset'),
    ],
  };
}
const isDate = (value) =>
  value === null ||
  (typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(`${value}T00:00:00Z`)) &&
    new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value);
for (const [code, record] of Object.entries(records)) {
  if (
    !['free', 'arrival', 'evisa', 'eta', 'required', 'unknown', 'permit'].includes(record.base) ||
    !['community', 'official', 'special', 'conflict'].includes(record.quality) ||
    ![record.reviewedOn, record.validFrom, record.validUntil].every(isDate) ||
    !Array.isArray(record.purposes) ||
    !record.purposes.length ||
    !record.purposes.every((purpose) =>
      ['tourism', 'business', 'study', 'work', 'residence', 'family', 'transit', 'other'].includes(
        purpose,
      ),
    ) ||
    !['entry', 'exit'].includes(record.passportValidityFrom) ||
    (record.minPassportMonths !== null &&
      (!Number.isInteger(record.minPassportMonths) || record.minPassportMonths < 1)) ||
    (record.minPassportDays !== undefined &&
      (!Number.isInteger(record.minPassportDays) || record.minPassportDays < 1)) ||
    (record.stay !== null && (!Number.isInteger(record.stay) || record.stay < 1)) ||
    (record.arrivalExtensionMonths !== undefined &&
      (!record.arrivalStayMonths ||
        !Number.isInteger(record.arrivalExtensionMonths) ||
        record.arrivalExtensionMonths <= record.arrivalStayMonths)) ||
    (record.arrivalStayMonths !== undefined &&
      (record.base !== 'arrival' ||
        !Number.isInteger(record.arrivalStayMonths) ||
        record.arrivalStayMonths < 1 ||
        record.stay !== null ||
        record.arrivalStayOptions !== undefined)) ||
    (record.arrivalStayOptions !== undefined &&
      (record.base !== 'arrival' ||
        !Array.isArray(record.arrivalStayOptions) ||
        !record.arrivalStayOptions.length ||
        !record.arrivalStayOptions.every((days) => Number.isInteger(days) && days > 0) ||
        Math.max(...record.arrivalStayOptions) !== record.stay)) ||
    !Array.isArray(record.conditions) ||
    (record.ageVisaFree !== undefined &&
      (!record.ageVisaFree ||
        !Number.isInteger(record.ageVisaFree.minAge) ||
        record.ageVisaFree.minAge < 0 ||
        record.ageVisaFree.minAge > 120 ||
        !Number.isInteger(record.ageVisaFree.stay) ||
        record.ageVisaFree.stay < 1 ||
        !record.ageVisaFree.validFrom ||
        !isDate(record.ageVisaFree.validFrom) ||
        typeof record.ageVisaFree.note !== 'string')) ||
    (record.entryVisaFreeWindows !== undefined &&
      (!Array.isArray(record.entryVisaFreeWindows) ||
        !record.entryVisaFreeWindows.every(
          (window) =>
            window &&
            isDate(window.startsOn) &&
            window.startsOn !== null &&
            isDate(window.endsOn) &&
            window.endsOn !== null &&
            window.startsOn <= window.endsOn &&
            Number.isInteger(window.stay) &&
            window.stay > 0 &&
            typeof window.note === 'string',
        ))) ||
    (record.arrivalNotes !== undefined &&
      (record.base !== 'arrival' ||
        !Array.isArray(record.arrivalNotes) ||
        !record.arrivalNotes.every((note) => typeof note === 'string'))) ||
    !record.conditions.every((condition) => typeof condition === 'string') ||
    (record.tourismCredentialRequirement !== undefined &&
      (!record.tourismCredentialRequirement ||
        typeof record.tourismCredentialRequirement.name !== 'string' ||
        typeof record.tourismCredentialRequirement.description !== 'string' ||
        (record.tourismCredentialRequirement.flagCode !== undefined &&
          !/^[A-Z]{2}$/.test(record.tourismCredentialRequirement.flagCode)) ||
        (record.tourismCredentialRequirement.applicationMethod !== undefined &&
          typeof record.tourismCredentialRequirement.applicationMethod !== 'string'))) ||
    (record.tourismReminders !== undefined &&
      (!Array.isArray(record.tourismReminders) ||
        !record.tourismReminders.every((reminder) => typeof reminder === 'string'))) ||
    (record.tourismCredentialNotes !== undefined &&
      (!Array.isArray(record.tourismCredentialNotes) ||
        !record.tourismCredentialNotes.every(
          (note) =>
            note &&
            ['passport', 'visa'].includes(note.target) &&
            ['requirement', 'all'].includes(note.stage) &&
            record.tourismReminders?.includes(note.text),
        ))) ||
    !Array.isArray(record.sources) ||
    !record.sources.length ||
    !record.sources.every(
      (source) =>
        typeof source.title === 'string' &&
        ['official', 'dataset', 'upstream'].includes(source.kind) &&
        ['https:', 'http:'].includes(new URL(source.url).protocol),
    ) ||
    (record.quality === 'official' &&
      (!record.reviewedOn || !record.sources.some((source) => source.kind === 'official')))
  )
    throw new Error(`Invalid policy contract: ${code}`);
  if (record.validFrom && record.validUntil && record.validFrom > record.validUntil)
    throw new Error(`Invalid policy window: ${code}`);
}
const snapshot = {
  schemaVersion: 1,
  issuer: 'CN',
  passportType: 'ordinary',
  sourceVersion: '2026-08-11',
  integratedOn: '2026-12-31',
  attribution:
    'Visa Requirements Dataset, VisaChecker.org, CC BY 4.0, version 2026-08-11. China rows extracted, normalized and supplemented by VisaMap; changes recorded separately.',
  repository: policyRepo,
  commit: policyCommit,
  license: 'CC BY 4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
  baselineCount: china.length,
  records,
};
const countries = JSON.parse(downloaded.catalog);
if (countries.length !== 250 || new Set(countries.map((country) => country.cca2)).size !== 250)
  throw new Error('Unexpected destination catalog');
for (const country of countries)
  if (
    !/^[A-Z]{2}$/.test(country.cca2) ||
    typeof country.name?.common !== 'string' ||
    !Array.isArray(country.latlng) ||
    country.latlng.length !== 2 ||
    !country.latlng.every(Number.isFinite) ||
    typeof country.area !== 'number'
  )
    throw new Error('Invalid catalog contract');
const geometry = JSON.parse(await readFile(path.join(root, 'public/data/world.geojson'), 'utf8'));
const labels = new Map(
  geometry.features.map((feature) => [feature.properties.code, feature.properties]),
);
const names = new Intl.DisplayNames(['zh-Hans'], { type: 'region' });
const regions = {
  Asia: '亚洲',
  Europe: '欧洲',
  Africa: '非洲',
  Americas: '美洲',
  Oceania: '大洋洲',
  Antarctic: '南极洲',
};
const directory = countries.map((country) => {
  const label = labels.get(country.cca2);
  return {
    code: country.cca2,
    name: country.cca2 === 'CN' ? '中国大陆' : names.of(country.cca2),
    english: country.name.common,
    region: regions[country.region] ?? country.region,
    center: label ? [label.labelX, label.labelY] : [country.latlng[1], country.latlng[0]],
    zoom:
      country.area > 4000000 ? 2.8 : country.area > 500000 ? 3.8 : country.area > 50000 ? 4.6 : 5.8,
  };
});
const specialNames = { SOL: '索马里兰', CYN: '塞浦路斯北部', KAS: '锡亚琴地区' };
for (const [code, label] of labels)
  if (!directory.some((country) => country.code === code))
    directory.push({
      code,
      name: specialNames[code] ?? label.name,
      english: label.name,
      region: '特殊地图区域',
      center: [label.labelX, label.labelY],
      zoom: 5,
    });
for (const code of Object.keys(records))
  if (!directory.some((country) => country.code === code))
    throw new Error(`Unmapped policy ${code}`);
const catalog = {
  source: catalogRepo,
  commit: catalogCommit,
  license: 'ODbL 1.0',
  licenseUrl: 'https://opendatacommons.org/licenses/odbl/1-0/',
  attribution:
    'Country/territory catalog derived from mledoze/countries (ODbL 1.0). Coordinates supplemented by Natural Earth (public domain); Chinese labels generated with Intl.DisplayNames. Policy records are a separate CC BY 4.0 database.',
  destinations: directory,
};
let retrievedAt = new Date().toISOString();
if (cached)
  retrievedAt = JSON.parse(
    await readFile(path.join(root, 'public/data/provenance.json'), 'utf8'),
  ).retrievedAt;
const manifest = {
  retrievedAt,
  integratedOn: snapshot.integratedOn,
  upstreamVersion: snapshot.sourceVersion,
  policyCommit,
  catalogCommit,
  hashes: Object.fromEntries(Object.entries(downloaded).map(([key, value]) => [key, hash(value)])),
  sourceUrls,
  baselineCount: china.length,
  policyCount: Object.keys(records).length,
  directoryCount: directory.length,
  qualityCounts: Object.values(records).reduce(
    (counts, record) => ({ ...counts, [record.quality]: (counts[record.quality] ?? 0) + 1 }),
    {},
  ),
  missing: directory
    .filter((country) => country.code !== 'CN' && !records[country.code])
    .map((country) => country.code),
  modifications: Object.keys(overrides),
  overridesSha256: hash(await readFile(path.join(root, 'data/official-overrides.json'), 'utf8')),
};
await writeFile(path.join(root, 'src/data/china-policies.json'), json(snapshot));
await writeFile(path.join(root, 'public/data/china-policies.json'), json(snapshot));
await writeFile(path.join(root, 'public/data/destination-catalog.json'), json(catalog));
await writeFile(path.join(root, 'src/data/destination-catalog.json'), json(catalog));
await writeFile(path.join(root, 'public/data/provenance.json'), json(manifest));
await writeFile(path.join(root, 'public/data/visa-dataset-LICENSE.txt'), downloaded.policyLicense);
await writeFile(path.join(root, 'public/data/countries-LICENSE.txt'), downloaded.catalogLicense);
console.log(
  json({
    baseline: manifest.baselineCount,
    policies: manifest.policyCount,
    directory: manifest.directoryCount,
    quality: manifest.qualityCounts,
    uncovered: manifest.missing.length,
  }),
);
