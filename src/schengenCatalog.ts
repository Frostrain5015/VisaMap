/** 申根成员国及关联适用地区代码目录 */
export const SCHENGEN_COUNTRIES: readonly string[] = [
  'AT',
  'BE',
  'BG',
  'HR',
  'CZ',
  'DK',
  'EE',
  'FI',
  'FR',
  'DE',
  'GR',
  'HU',
  'IS',
  'IT',
  'LV',
  'LI',
  'LT',
  'LU',
  'MT',
  'NL',
  'NO',
  'PL',
  'PT',
  'RO',
  'SK',
  'SI',
  'ES',
  'SE',
  'CH',
];
export const SCHENGEN_SOURCE =
  'https://home-affairs.ec.europa.eu/policies/schengen/visa-policy/applying-schengen-visa_en';
export function isSchengenCountry(code: string): boolean {
  return SCHENGEN_COUNTRIES.includes(code);
}
