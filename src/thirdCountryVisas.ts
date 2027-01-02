/** 持第三国有效签证免签/简化入境条件匹配表（如持美加日申根签免签多国） */
import type { Destination, Eligibility, Passport, Trip, Visa, TravelPurpose } from './domain';
import { addMonths, dateValue, daysBetween } from './domain';
import { resolveVisaType } from './visaTypes';
import { SCHENGEN_COUNTRIES } from './schengenCatalog';

const issuerNames: Readonly<Record<string, string>> = {
  US: '美国',
  JP: '日本',
  SCH: '申根',
  KR: '韩国',
  BH: '巴林',
  SA: '沙特',
};

export interface ThirdCountryVisaRule {
  destination: string;
  issuer: string;
  purposes: readonly TravelPurpose[];
  multiple: boolean;
  minVisaMonths: number;
  issuedVisaMonthsMustExceed?: number;
  minPassportMonths: number;
  passportValidityFrom?: 'entry' | 'exit';
  acceptResidence?: boolean;
  excludedCodes: readonly string[];
  maxStay: number;
  note: string;
  source: { title: string; url: string };
  reviewedOn: string;
  validFrom?: string;
  allowedTypeIds?: readonly string[];
  requireEntryConfirmation?: boolean;
  validityBasis?: 'entry' | 'full-trip';
  credentialName?: string;
}

// Explicit destination rules, independent of the visa's permission to stay in its issuer country.
export const thirdCountryVisaRules: readonly ThirdCountryVisaRule[] = [
  {
    destination: 'GL',
    issuer: 'SCH',
    purposes: ['tourism'],
    multiple: false,
    minVisaMonths: 0,
    minPassportMonths: 0,
    acceptResidence: true,
    allowedTypeIds: ['SCH:RESIDENCE-CARD', 'SCH:EU-FAMILY-CARD'],
    requireEntryConfirmation: true,
    validityBasis: 'full-trip',
    excludedCodes: [],
    maxStay: 90,
    credentialName: '申根居留许可 / 欧盟公民家属居留卡',
    note: '凭允许进入丹麦的有效申根国家实体居留卡，或欧盟自由流动规则下的有效公民家属居留卡，可免办格陵兰短期签证，最多90天；须同时携带有效护照。普通C类签证、D类签证及延期受理凭证不能替代实体居留卡。',
    source: {
      title: '丹麦移民局：实体居留卡前往格陵兰',
      url: 'https://www.nyidanmark.dk/en-GB/News-Front-Page/2026/03/New-access-to-entry-to-the-Faroe-Islands-and-Greenland-for-third-country-nationals',
    },
    reviewedOn: '2026-10-04',
    validFrom: '2026-03-20',
  },
  ...['US', 'SCH'].map((issuer): ThirdCountryVisaRule => ({
    destination: 'KG',
    issuer,
    purposes: ['tourism'],
    multiple: false,
    minVisaMonths: 0,
    issuedVisaMonthsMustExceed: 36,
    minPassportMonths: 0,
    excludedCodes: issuer === 'SCH' ? ['C-LTV'] : [],
    maxStay: 7,
    note: `凭原始签发期限超过3年且入境当日有效的${issuerNames[issuer]}签证，可经玛纳斯国际机场免签访问吉尔吉斯斯坦最多7天；离境后须间隔21天才可再次使用此免签路径。`,
    source: {
      title: '吉尔吉斯斯坦内阁：外国公民停留规则',
      url: 'https://www.gov.kg/ru/npa/s/4495',
    },
    reviewedOn: '2026-10-04',
    validFrom: '2023-10-21',
  })),
  ...['US', 'JP', 'SCH', 'KR', 'BH', 'SA'].map((issuer): ThirdCountryVisaRule => ({
    destination: 'GE',
    issuer,
    purposes: ['tourism'],
    multiple: false,
    minVisaMonths: 0,
    minPassportMonths: 0,
    acceptResidence: true,
    excludedCodes: [],
    maxStay: 90,
    note: `凭入境当日有效的${issuer === 'SCH' ? '申根成员国' : issuerNames[issuer]}签证或居留许可，可免办格鲁吉亚旅游签证，每180天累计最多90天；需扣除既往停留天数。`,
    source: {
      title: '格鲁吉亚政府第256号法令：第三国签证及居留许可豁免',
      url: 'https://matsne.gov.ge/en/document/view/2867377',
    },
    reviewedOn: '2026-10-04',
    validFrom: '2015-06-08',
  })),
  ...['JP', 'US', 'SCH'].map((issuer): ThirdCountryVisaRule => ({
    destination: 'PH',
    issuer,
    purposes: ['tourism'],
    multiple: false,
    minVisaMonths: 0,
    minPassportMonths: 6,
    passportValidityFrom: 'exit',
    excludedCodes: issuer === 'SCH' ? ['C-LTV'] : [],
    maxStay: 7,
    note: `凭有效${issuer === 'JP' ? '日本' : issuer === 'SCH' ? '统一申根' : '美国'}签证，可免办菲律宾旅游签证，初次允许停留7天；此路径不沿用普通14天免签的指定机场限制。`,
    source: {
      title: '菲律宾官方签证系统：中国公民签证豁免',
      url: 'https://evisa.gov.ph/page/policy?l1=Non-Immigrant+Visas&l2=Free+to+enter+the+Philippines+without+Visa',
    },
    reviewedOn: '2026-10-03',
  })),
  {
    destination: 'MX',
    issuer: 'US',
    purposes: ['tourism'],
    multiple: true,
    minVisaMonths: 0,
    minPassportMonths: 0,
    excludedCodes: [],
    maxStay: 180,
    note: '凭有效美国多次签证，可免办墨西哥旅游签证。',
    source: {
      title: '墨西哥使馆：第三国签证入境便利',
      url: 'https://embamex.sre.gob.mx/egipto/index.php/en/visas/41-migratory-facilities',
    },
    reviewedOn: '2026-10-03',
  },
  {
    destination: 'PA',
    issuer: 'US',
    purposes: ['tourism'],
    multiple: false,
    minVisaMonths: 0,
    minPassportMonths: 3,
    excludedCodes: [],
    maxStay: 30,
    note: '凭有效美国签证免办巴拿马旅游签证；2024年修订已取消多次、曾使用及剩余6个月要求。',
    source: {
      title: '巴拿马使馆：2024年第196号法令修订',
      url: 'https://www.embassyofpanama.org/visas-1',
    },
    reviewedOn: '2026-10-03',
  },
  {
    destination: 'BZ',
    issuer: 'US',
    purposes: ['tourism'],
    multiple: true,
    minVisaMonths: 0,
    minPassportMonths: 0,
    excludedCodes: [],
    maxStay: 30,
    note: '凭有效美国多次签证，可免办伯利兹入境签证。',
    source: {
      title: '伯利兹移民局：签证豁免',
      url: 'https://immigration.gov.bz/visa/visa-who-qualify/',
    },
    reviewedOn: '2026-10-03',
  },
  {
    destination: 'CL',
    issuer: 'US',
    purposes: ['tourism'],
    multiple: false,
    minVisaMonths: 6,
    minPassportMonths: 6,
    excludedCodes: ['C-1'],
    maxStay: 90,
    note: '凭剩余有效期至少6个月的美国签证免办智利旅游签证；C类过境签证不适用。',
    source: {
      title: '智利驻北京领事处：美国签证免签规则',
      url: 'https://www.chile.gob.cl/beijing/site/artic/20230727/pags/20230727160637.html',
    },
    reviewedOn: '2026-10-03',
  },
  {
    destination: 'PE',
    issuer: 'US',
    purposes: ['tourism'],
    multiple: false,
    minVisaMonths: 6,
    minPassportMonths: 6,
    excludedCodes: [],
    maxStay: 180,
    note: '凭剩余有效期至少6个月的美国签证免办秘鲁签证；护照同样须至少剩余6个月有效期。',
    source: {
      title: '中国领事服务网：秘鲁入境规则',
      url: 'https://cs.mfa.gov.cn/zggmcg/ljmdd/nmz_657827/ml_658015/rjjl_658025/',
    },
    reviewedOn: '2026-10-03',
  },
];

export function thirdCountryRule(
  destination: Destination,
  visa: Visa,
): ThirdCountryVisaRule | undefined {
  return thirdCountryVisaRules.find(
    (rule) =>
      rule.destination === destination.code &&
      rule.issuer === (resolveVisaType(visa)?.destination ?? visa.destination) &&
      !(
        rule.issuer === 'SCH' &&
        !rule.allowedTypeIds &&
        resolveVisaType(visa)?.issuerChoices &&
        !SCHENGEN_COUNTRIES.includes(visa.issuer ?? '')
      ),
  );
}

export function thirdCountryVisaCandidates(
  destination: Destination,
  passport: Passport,
  visas: Visa[],
): Visa[] {
  return visas.filter(
    (visa) =>
      !visa.isDemo && visa.passportId === passport.id && !!thirdCountryRule(destination, visa),
  );
}

export function evaluateThirdCountryVisas(
  destination: Destination,
  passport: Passport,
  visas: Visa[],
  trip: Trip,
): Eligibility | undefined {
  if (trip.purpose !== 'tourism' || passport.issuer !== 'CN') return undefined;
  const reasons: string[] = [];
  for (const visa of thirdCountryVisaCandidates(destination, passport, visas)) {
    const rule = thirdCountryRule(destination, visa);
    if (!rule || !rule.purposes.includes(trip.purpose)) continue;
    const type = resolveVisaType(visa);
    const problems: string[] = [];
    if (rule.validFrom && trip.startsOn < rule.validFrom)
      problems.push('计划入境日早于本条第三国证件豁免的生效日。');
    const residence = type?.kind === 'residence' && rule.acceptResidence;
    if (!type || (type.kind !== 'visa' && !residence))
      problems.push('签证类型待确认，不适用第三国签证豁免。');
    else if (rule.excludedCodes.includes(type.code))
      problems.push('该签证类型不适用于这个目的地的签证豁免。');
    if (rule.allowedTypeIds && (!type || !rule.allowedTypeIds.includes(type.id)))
      problems.push('这条路径需要有效实体居留卡；普通申根C类签证或D类签证不适用。');
    if (type?.issuerChoices && !type.issuerChoices.includes(visa.issuer ?? ''))
      problems.push('请补充居留卡的实际签发国家。');
    if (rule.requireEntryConfirmation && visa.entryPermission !== true)
      problems.push(`请确认${type?.requiresEntryConfirmation ?? '实体居留卡及进入丹麦的资格'}。`);
    if (!residence && visa.entries === 'used') problems.push('签证入境次数已用完。');
    else if (rule.multiple && visa.entries !== 'multiple')
      problems.push('此项豁免要求有效多次入境签证。');
    if (!Number.isFinite(dateValue(visa.startsOn)) || !Number.isFinite(dateValue(visa.expiresOn)))
      problems.push('请补充签证有效期。');
    else if (visa.startsOn > trip.startsOn || visa.expiresOn < trip.startsOn)
      problems.push('签证在计划入境日尚未生效或已过期。');
    else if (visa.expiresOn < addMonths(trip.startsOn, rule.minVisaMonths))
      problems.push(`签证在入境时须至少剩余${rule.minVisaMonths}个月有效期。`);
    if (rule.validityBasis === 'full-trip' && visa.expiresOn < trip.endsOn)
      problems.push('居留卡有效期须覆盖完整旅行日期。');
    else if (
      rule.issuedVisaMonthsMustExceed !== undefined &&
      visa.expiresOn <= addMonths(visa.startsOn, rule.issuedVisaMonthsMustExceed)
    )
      problems.push(
        `此项豁免要求签证原始签发期限超过${rule.issuedVisaMonthsMustExceed / 12}年；不是入境时的剩余有效期。`,
      );
    const passportFrom = rule.passportValidityFrom === 'exit' ? trip.endsOn : trip.startsOn;
    if (passport.expiresOn < addMonths(passportFrom, rule.minPassportMonths))
      problems.push(
        `护照须在计划${rule.passportValidityFrom === 'exit' ? '离境' : '入境'}后至少剩余${rule.minPassportMonths}个月有效期。`,
      );
    if (daysBetween(trip.startsOn, trip.endsOn) + 1 > rule.maxStay)
      problems.push(`计划停留超过本条豁免允许的${rule.maxStay}天。`);
    if (!problems.length)
      return {
        status: 'owned',
        label: `凭${issuerNames[rule.issuer] ?? rule.issuer}${residence ? '居留许可' : '签证'}免签`,
        visa,
        thirdCountryRule: rule,
        maxStay: rule.maxStay,
        reasons: [],
        checks: [rule.note],
      };
    reasons.push(...problems.map((problem) => `${visa.name}：${problem}`));
  }
  return reasons.length
    ? { status: 'required', label: '需提前办理签证', reasons, checks: [] }
    : undefined;
}
