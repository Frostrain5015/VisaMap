// Build src/data/hksar-policies.json from artifacts/hk_normalized.json.
// This is a one-shot preparation script for the HKSAR passport snapshot; the
// authoritative research notes live in docs/香港特区护照政策-v0.1.md.
//
// Usage:
//   node scripts/build-hksar-snapshot.mjs
//
// The script is intentionally strict: any destination it cannot map is logged
// and skipped, so downstream consumers never see partially-filled records.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const root = fileURLToPath(new URL('../', import.meta.url));
const artifacts = path.join(root, 'artifacts');
const srcData = path.join(root, 'src/data');
mkdirSync(srcData, { recursive: true });

const wikiRows = JSON.parse(readFileSync(path.join(artifacts, 'hk_normalized.json'), 'utf8'));
const catalog = JSON.parse(
  readFileSync(path.join(root, 'public/data/destination-catalog.json'), 'utf8'),
);
const catalogCodes = new Set(catalog.destinations.map((d) => d.code));

// Wikipedia country/territory name -> ISO code used by the project catalog.
const NAME_TO_CODE = {
  Afghanistan: 'AF',
  Albania: 'AL',
  Algeria: 'DZ',
  Andorra: 'AD',
  Angola: 'AO',
  'Antigua and Barbuda': 'AG',
  Argentina: 'AR',
  Armenia: 'AM',
  Australia: 'AU',
  Austria: 'AT',
  Azerbaijan: 'AZ',
  Bahamas: 'BS',
  Bahrain: 'BH',
  Bangladesh: 'BD',
  Barbados: 'BB',
  Belarus: 'BY',
  Belgium: 'BE',
  Belize: 'BZ',
  Benin: 'BJ',
  Bhutan: 'BT',
  Bolivia: 'BO',
  'Bosnia and Herzegovina': 'BA',
  Botswana: 'BW',
  Brazil: 'BR',
  Brunei: 'BN',
  Bulgaria: 'BG',
  'Burkina Faso': 'BF',
  Burundi: 'BI',
  Cambodia: 'KH',
  Cameroon: 'CM',
  Canada: 'CA',
  'Cape Verde': 'CV',
  'Central African Republic': 'CF',
  Chad: 'TD',
  Chile: 'CL',
  Colombia: 'CO',
  Comoros: 'KM',
  'Republic of the Congo': 'CG',
  'Democratic Republic of the Congo': 'CD',
  'Costa Rica': 'CR',
  "Côte d'Ivoire": 'CI',
  Croatia: 'HR',
  Cuba: 'CU',
  Cyprus: 'CY',
  'Czech Republic': 'CZ',
  Denmark: 'DK',
  Djibouti: 'DJ',
  Dominica: 'DM',
  'Dominican Republic': 'DO',
  Ecuador: 'EC',
  Egypt: 'EG',
  'El Salvador': 'SV',
  'Equatorial Guinea': 'GQ',
  Eritrea: 'ER',
  Estonia: 'EE',
  Eswatini: 'SZ',
  Ethiopia: 'ET',
  Fiji: 'FJ',
  Finland: 'FI',
  France: 'FR',
  Gabon: 'GA',
  Gambia: 'GM',
  Georgia: 'GE',
  Germany: 'DE',
  Ghana: 'GH',
  Greece: 'GR',
  Grenada: 'GD',
  Guatemala: 'GT',
  Guinea: 'GN',
  'Guinea-Bissau': 'GW',
  Guyana: 'GY',
  Haiti: 'HT',
  Honduras: 'HN',
  Hungary: 'HU',
  Iceland: 'IS',
  India: 'IN',
  Indonesia: 'ID',
  Iran: 'IR',
  Iraq: 'IQ',
  Ireland: 'IE',
  Israel: 'IL',
  Italy: 'IT',
  Jamaica: 'JM',
  Japan: 'JP',
  Jordan: 'JO',
  Kazakhstan: 'KZ',
  Kenya: 'KE',
  Kiribati: 'KI',
  'North Korea': 'KP',
  'South Korea': 'KR',
  Kuwait: 'KW',
  Kyrgyzstan: 'KG',
  Laos: 'LA',
  Latvia: 'LV',
  Lebanon: 'LB',
  Lesotho: 'LS',
  Liberia: 'LR',
  Libya: 'LY',
  Liechtenstein: 'LI',
  Lithuania: 'LT',
  Luxembourg: 'LU',
  Madagascar: 'MG',
  Malawi: 'MW',
  Malaysia: 'MY',
  Maldives: 'MV',
  Mali: 'ML',
  Malta: 'MT',
  'Marshall Islands': 'MH',
  Mauritania: 'MR',
  Mauritius: 'MU',
  Mexico: 'MX',
  'Federated States of Micronesia': 'FM',
  Moldova: 'MD',
  Monaco: 'MC',
  Mongolia: 'MN',
  Montenegro: 'ME',
  Morocco: 'MA',
  Mozambique: 'MZ',
  Myanmar: 'MM',
  Namibia: 'NA',
  Nauru: 'NR',
  Nepal: 'NP',
  Netherlands: 'NL',
  'New Zealand': 'NZ',
  Nicaragua: 'NI',
  Niger: 'NE',
  Nigeria: 'NG',
  'North Macedonia': 'MK',
  Norway: 'NO',
  Oman: 'OM',
  Pakistan: 'PK',
  Palau: 'PW',
  Panama: 'PA',
  'Papua New Guinea': 'PG',
  Paraguay: 'PY',
  Peru: 'PE',
  Philippines: 'PH',
  Poland: 'PL',
  Portugal: 'PT',
  Qatar: 'QA',
  Romania: 'RO',
  Russia: 'RU',
  Rwanda: 'RW',
  'Saint Kitts and Nevis': 'KN',
  'Saint Lucia': 'LC',
  'Saint Vincent and the Grenadines': 'VC',
  Samoa: 'WS',
  'San Marino': 'SM',
  'São Tomé and Príncipe': 'ST',
  'Saudi Arabia': 'SA',
  Senegal: 'SN',
  Serbia: 'RS',
  Seychelles: 'SC',
  'Sierra Leone': 'SL',
  Singapore: 'SG',
  Slovakia: 'SK',
  Slovenia: 'SI',
  'Solomon Islands': 'SB',
  Somalia: 'SO',
  'South Africa': 'ZA',
  'South Sudan': 'SS',
  Spain: 'ES',
  'Sri Lanka': 'LK',
  Sudan: 'SD',
  Suriname: 'SR',
  Sweden: 'SE',
  Switzerland: 'CH',
  Syria: 'SY',
  Tajikistan: 'TJ',
  Tanzania: 'TZ',
  Thailand: 'TH',
  'Timor-Leste': 'TL',
  Togo: 'TG',
  Tonga: 'TO',
  'Trinidad and Tobago': 'TT',
  Tunisia: 'TN',
  Turkey: 'TR',
  Turkmenistan: 'TM',
  Tuvalu: 'TV',
  Uganda: 'UG',
  Ukraine: 'UA',
  'United Arab Emirates': 'AE',
  'United Kingdom': 'GB',
  'United States': 'US',
  Uruguay: 'UY',
  Uzbekistan: 'UZ',
  Vanuatu: 'VU',
  'Vatican City': 'VA',
  Venezuela: 'VE',
  Vietnam: 'VN',
  Yemen: 'YE',
  Zambia: 'ZM',
  Zimbabwe: 'ZW',
  // Dependencies, partially recognised and special territories
  Abkhazia: 'GE', // not a separate catalog entry; fold into GE with note
  'Turkish Republic of Northern Cyprus': 'CY', // fold into CY with note
  'Faroe Islands': 'FO',
  Gibraltar: 'GI',
  Guernsey: 'GG',
  'Isle of Man': 'IM',
  Jersey: 'JE',
  Kosovo: 'XK',
  'South Ossetia': 'GE',
  Transnistria: 'MD',
  'British Indian Ocean Territory': 'IO',
  Mayotte: 'YT',
  Réunion: 'RE',
  'Saint Helena': 'SH',
  'Tristan da Cunha': 'SH',
  Somaliland: 'SO',
  Palestine: 'PS',
  Anguilla: 'AI',
  Aruba: 'AW',
  Bermuda: 'BM',
  'British Virgin Islands': 'VG',
  'Cayman Islands': 'KY',
  Curacao: 'CW',
  Greenland: 'GL',
  Montserrat: 'MS',
  'Puerto Rico': 'PR',
  'Saint Pierre and Miquelon': 'PM',
  'Sint Maarten': 'SX',
  'Turks and Caicos Islands': 'TC',
  'U.S. Virgin Islands': 'VI',
  'American Samoa': 'AS',
  'Cook Islands': 'CK',
  'French Polynesia': 'PF',
  Guam: 'GU',
  'New Caledonia': 'NC',
  'Northern Mariana Islands': 'MP',
  Niue: 'NU',
  'Pitcairn Islands': 'PN',
  'Wallis and Futuna': 'WF',
  'Falkland Islands': 'FK',
  'South Georgia and the South Sandwich Islands': 'GS',
};

// Conflicts are evidence-backed reviewed records in data/official-overrides-hksar.json.
// An old manual country list is not evidence of a policy conflict.

// Territories with special sovereignty/recognition status; quality='special'.
const SPECIAL = new Set([
  'Kosovo',
  'Turkish Republic of Northern Cyprus',
  'Somaliland',
  'Palestine',
  'Vatican City',
  'Abkhazia',
  'South Ossetia',
  'Transnistria',
  'Falkland Islands',
  'South Georgia and the South Sandwich Islands',
  'Pitcairn Islands',
  'Guam',
  'Northern Mariana Islands',
  'British Indian Ocean Territory',
  'Saint Helena',
  'Tristan da Cunha',
]);

// Destinations where HKSAR passport cannot be used alone; handled as permit.
const PERMIT_DESTINATIONS = new Set([
  'British Indian Ocean Territory',
  'Saint Helena',
  'Tristan da Cunha',
  'South Georgia and the South Sandwich Islands',
  'Eritrea', // travel permit for outside Asmara
  'Sudan', // travel permit for outside Khartoum
  'India', // PAP/RAP for protected areas (base is 'required' but note the permit)
  'Kazakhstan', // Baikonur special permission
  'Yemen', // special permission outside Sana'a/Aden
]);

// Parse a "30 days" / "3 months" / "6 months" / "90/180" style stay into days.
function parseStay(text) {
  if (!text) return null;
  const t = text.toLowerCase().trim();
  // Multi-option stays like "15 days/90 days" — take the higher.
  if (t.includes('/')) return null; // Ambiguous alternatives require a reviewed override.
  return parseSingleStay(t);
}
function parseSingleStay(t) {
  const clean = t.toLowerCase().replace(/[,;]/g, '').trim();
  // Skip non-duration text.
  if (
    /(permit|permission|visitor|card|migration|special|not|less|more|via|upon|must|arrive|holders|include|exclude|allowed|registration|fee|usd|us\$|pound|sterling|nakfa|note|valid|proof|advis|security|conflict|multiple|single|entry|extend|extendable|registration|residence|resident|purposes|business|tourism|transit|other|unless|except|within|through|per|each|every|rolling|annually|calendar|year|years|month|months|week|weeks|day|days)/.test(
      clean,
    )
  ) {
    // Still try to extract a leading number + unit.
  }
  // "90 days within any 180 day period" -> 90
  // Calendar periods require a reviewed stayMonths override.
  const m = clean.match(/(\d+)\s*(day|month|year|week)s?/);
  if (!m) return null;
  const n = Number(m[1]);
  const unit = m[2];
  if (unit === 'day') return n;
  if (unit === 'week') return n * 7;
  if (unit === 'month' || unit === 'year') return null; // Calendar periods are not fixed days.
  return null;
}

// Convert a Wikipedia row into a PolicyRecord.
function toRecord(row) {
  const base = row.base;
  // 'required' destinations don't have a visa-free stay; the parsed cell may
  // carry a visa-holder note (e.g. US B1/B2 "6 months per entry") which must
  // not be mistaken for a visa-free duration.
  const stay = base === 'required' ? null : parseStay(row.stay);
  const quality =
    SPECIAL.has(row.country) || (PERMIT_DESTINATIONS.has(row.country) && base === 'permit')
      ? 'special'
      : 'community';
  const conditions = [];
  const tourismReminders = [];
  const tourismCredentialNotes = [];
  // Schengen 90/180 reminder.
  const isSchengen =
    row.notes &&
    /schengen/i.test(row.notes) &&
    !['GB', 'IE', 'CY', 'RO', 'BG'].includes(NAME_TO_CODE[row.country] || '');
  if (isSchengen) {
    tourismReminders.push('申根区每180天累计最多90天；需扣除既往停留天数。');
  }
  const sources = [
    {
      title: '英文维基百科：Visa requirements for Chinese citizens of Hong Kong',
      url: 'https://en.wikipedia.org/wiki/Visa_requirements_for_Chinese_citizens_of_Hong_Kong',
      kind: 'upstream',
    },
    {
      title: '香港入境事务处：HKSAR 护照免签证或落地签证情况一览表',
      url: 'https://www.immd.gov.hk/hkt/service/travel_document/visa_free_access.html',
      kind: 'official',
    },
  ];
  const code = NAME_TO_CODE[row.country];
  const record = {
    base,
    stay,
    quality,
    reviewedOn: null,
    validFrom: null,
    validUntil: null,
    purposes: ['tourism'],
    minPassportMonths: null,
    passportValidityFrom: 'entry',
    conditions,
    tourismReminders,
    description: `HKSAR 护照：${row.label || base}${stay ? `，最长停留 ${stay} 天` : ''}。来源为维基与入境处双基线，尚未逐条官方核对。`,
    sources,
    upstream: {
      requirement: row.label || base,
      stay,
      verifiedOn: null,
      source: row.label || null,
    },
  };
  if (tourismCredentialNotes.length) record.tourismCredentialNotes = tourismCredentialNotes;
  return record;
}

const records = {};
const skipped = [];
for (const row of wikiRows) {
  const code = NAME_TO_CODE[row.country];
  if (!code) {
    skipped.push(row.country);
    continue;
  }
  if (!catalogCodes.has(code)) {
    skipped.push(`${row.country} -> ${code} (not in catalog)`);
    continue;
  }
  // Skip folded duplicates (Abkhazia/South Ossetia -> GE, TRNC -> CY, etc.).
  // The first occurrence wins; subsequent ones are appended as notes if useful.
  if (records[code]) continue;
  records[code] = toRecord(row);
}

// Reviewed policy data is separate from the importer and raw community notes.
const overrides = JSON.parse(
  readFileSync(path.join(root, 'data/official-overrides-hksar.json'), 'utf8'),
);
for (const [code, patch] of Object.entries(overrides)) {
  if (!catalogCodes.has(code)) throw new Error('Unknown HKSAR override destination: ' + code);
  records[code] = { ...records[code], ...patch };
}

const snapshot = {
  schemaVersion: 1,
  issuer: 'HK',
  passportType: 'hksar',
  sourceVersion: 'research-v0.1',
  integratedOn: '2026-10-04',
  attribution:
    'Visa requirements for Chinese citizens of Hong Kong, Wikipedia (CC BY-SA 4.0), local research import; selected routes reviewed against official destination and Hong Kong Immigration sources on 2026-10-04. Normalized by VisaMap; conflicts and special paths recorded separately.',
  repository: 'https://en.wikipedia.org/wiki/Visa_requirements_for_Chinese_citizens_of_Hong_Kong',
  commit: 'local-research-v0.1',
  license: 'CC BY-SA 4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
  baselineCount: Object.keys(records).length,
  records,
};

writeFileSync(
  path.join(srcData, 'hksar-policies.json'),
  JSON.stringify(snapshot, null, 2) + '\n',
  'utf8',
);

writeFileSync(
  path.join(root, 'public/data/hksar-policies.json'),
  JSON.stringify(snapshot, null, 2) + '\n',
  'utf8',
);

console.log(`Wrote ${Object.keys(records).length} records to src/data/hksar-policies.json`);
if (skipped.length) {
  console.log(`Skipped ${skipped.length} entries:`);
  for (const s of skipped) console.log(`  - ${s}`);
}
const byQuality = {};
for (const r of Object.values(records)) byQuality[r.quality] = (byQuality[r.quality] || 0) + 1;
console.log('By quality:', byQuality);
const byBase = {};
for (const r of Object.values(records)) byBase[r.base] = (byBase[r.base] || 0) + 1;
console.log('By base:', byBase);

const hash = (value) => createHash('sha256').update(value).digest('hex');
writeFileSync(
  path.join(root, 'public/data/hksar-provenance.json'),
  JSON.stringify(
    {
      issuer: 'HK',
      passportType: 'hksar',
      integratedOn: snapshot.integratedOn,
      rawSha256: hash(readFileSync(path.join(artifacts, 'hk_normalized.json'))),
      overridesSha256: hash(readFileSync(path.join(root, 'data/official-overrides-hksar.json'))),
      snapshotSha256: hash(readFileSync(path.join(srcData, 'hksar-policies.json'))),
      byQuality,
      byBase,
    },
    null,
    2,
  ) + '\n',
  'utf8',
);
