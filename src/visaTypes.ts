import type { CredentialKind, TravelPurpose, Visa, PassportType } from './domain';
import { isSchengenCountry, SCHENGEN_COUNTRIES, SCHENGEN_SOURCE } from './schengenCatalog';

export interface VisaType {
  id: string;
  destination: string;
  issuer: string;
  code: string;
  label: string;
  displayName?: string;
  kind: CredentialKind;
  purposes: readonly TravelPurpose[];
  source: string;
  reviewedOn: string;
  singleEntryValidity?: ({ months: number } | { days: number }) & { source: string };
  validitySuggestion?: ({ months: number } | { days: number }) & { source: string };
  validityBasis?: 'entry' | 'full-trip';
  defaultStay?: number;
  defaultEntries?: 'single' | 'multiple';
  notes?: readonly string[];
  maxStayLimit?: number;
  maxStayMonths?: number;
  singleEntryStayLimit?: number;
  passportValidityAfterExpiry?: { months: number; source: string };
  minPassportMonths?: number;
  minPassportDays?: number;
  passportValidityFrom?: 'entry' | 'exit';
  allowedEntries?: readonly ('single' | 'multiple')[];
  initialEntryMonths?: number;
  documentTypes?: readonly PassportType[];
  electronicAuthorization?: boolean;
  requiresEntryConfirmation?: string;
  issuerChoices?: readonly string[];
  shortVisitDestinations?: readonly string[];
}
const greenlandSource =
  'https://www.nyidanmark.dk/en-GB/You-want-to-apply/Short-stay-visa/Visa-to-the-Faroe-Island-or-Greenland/';
const residenceSource =
  'https://www.nyidanmark.dk/en-GB/News-Front-Page/2026/03/New-access-to-entry-to-the-Faroe-Islands-and-Greenland-for-third-country-nationals';
const us =
  'https://travel.state.gov/content/travel/en/us-visas/visa-information-resources/all-visa-categories.html';
const jpShort = 'https://www.mofa.go.jp/ca/fna/page23e_000539.html';
const jpLong = 'https://www.mofa.go.jp/j_info/visit/visa/long/index.html';
const jpResidence = 'https://www.moj.go.jp/isa/applications/status/qaq5.html';
const kr = 'https://overseas.mofa.go.kr/cn-shanghai-zh/brd/m_492/list.do';
const vn = 'https://evisa.gov.vn/';
const hkmo = 'https://www.nia.gov.cn/n741445/n741604/n1787214/c1790954/content.html';
function entry(
  destination: string,
  code: string,
  label: string,
  purposes: readonly TravelPurpose[],
  source: string,
  kind: CredentialKind = 'visa',
  suffix = '',
): VisaType {
  return {
    id: `${destination}:${code}${suffix}`,
    destination,
    issuer: destination === 'HK' || destination === 'MO' ? 'CN' : destination,
    code,
    label,
    kind,
    ...(destination === 'JP' && kind === 'visa'
      ? {
          singleEntryValidity: {
            months: 3,
            source: 'https://www.mofa.go.jp/j_info/visit/visa/procedure/validity.html',
          },
        }
      : {}),
    purposes,
    source,
    reviewedOn: '2026-10-03',
  };
}
export const VISA_TYPES: readonly VisaType[] = [
  {
    id: 'GL:SHORT-STAY',
    destination: 'GL',
    issuer: 'DK',
    code: 'GREENLAND',
    label: '格陵兰短期签证（明确注明适用于格陵兰）',
    displayName: '格陵兰短期访问签证',
    kind: 'visa',
    purposes: ['tourism', 'business', 'family'],
    source: greenlandSource,
    reviewedOn: '2026-10-04',
    validityBasis: 'full-trip',
    maxStayLimit: 90,
    minPassportMonths: 3,
    passportValidityFrom: 'exit',
    notes: [
      '签证须明确注明适用于格陵兰；普通丹麦或申根C类签证不能替代。',

      '仅适用于格陵兰的签证不能用于进入申根区。',
    ],
  },
  {
    id: 'GL:ENTRY-PERMIT',
    destination: 'GL',
    issuer: 'DK',
    code: 'ENTRY-PERMIT',
    label: '丹麦移民局格陵兰入境许可',
    displayName: '格陵兰入境许可',
    kind: 'permit',
    purposes: ['tourism', 'business', 'family'],
    source: greenlandSource,
    reviewedOn: '2026-10-04',
    validityBasis: 'full-trip',
    maxStayLimit: 90,
    notes: [
      '已在丹麦持短期签证，或持其他申根国家D类签证，且没有格陵兰适用签证时，可向丹麦移民局申请；仅申请尚未获批不能录为有效许可。',
      '按批准的期限、次数与停留天数使用；本许可不代替申根区入境资格。',
    ],
  },
  {
    id: 'SCH:RESIDENCE-CARD',
    destination: 'SCH',
    issuer: 'EU',
    code: 'RESIDENCE-CARD',
    label: '申根国家居留许可（实体居留卡；短期访问）',
    displayName: '申根国家居留许可',
    kind: 'residence',
    purposes: ['tourism', 'business', 'family'],
    source: residenceSource,
    reviewedOn: '2026-10-04',
    validityBasis: 'full-trip',
    maxStayLimit: 90,
    issuerChoices: SCHENGEN_COUNTRIES,
    shortVisitDestinations: SCHENGEN_COUNTRIES,
    requiresEntryConfirmation:
      '已持有有效实体居留卡，且该许可允许进入丹麦（不是D类签证或延期受理凭证）',
    notes: [
      '此目录项用于短期访问，不代表在目的地具有工作、留学或定居资格；访问其他申根国家每180天合计最多90天，须扣除既往停留。',
    ],
  },
  {
    id: 'SCH:EU-FAMILY-CARD',
    destination: 'SCH',
    issuer: 'EU',
    code: 'EU-FAMILY-CARD',
    label: '欧盟自由流动规则下的公民家属居留卡（格陵兰短访）',
    displayName: '欧盟公民家属居留卡',
    kind: 'residence',
    purposes: ['tourism'],
    source: residenceSource,
    reviewedOn: '2026-10-04',
    validityBasis: 'full-trip',
    maxStayLimit: 90,
    issuerChoices: [...SCHENGEN_COUNTRIES, 'IE', 'CY'],
    requiresEntryConfirmation: '已持有欧盟自由流动规则下的有效实体家属居留卡，且具有进入丹麦的资格',
    notes: [
      '须为Directive 2004/38/EC规则下的公民家属居留卡；普通居民身份证不适用。当前仅接入格陵兰短访路径。',
    ],
  },
  {
    id: 'CI:EVISA',
    destination: 'CI',
    issuer: 'CI',
    code: 'EVISA',
    label: '生物识别电子签证',
    displayName: '科特迪瓦生物识别电子签证',
    kind: 'visa',
    purposes: ['tourism'],
    source: 'https://snedai.com/e-visa/',
    reviewedOn: '2026-10-04',
    defaultEntries: 'multiple',
    validityBasis: 'full-trip',
    requiresEntryConfirmation: '已完成生物识别并取得正式电子签证',
    notes: ['在线预登记获批后，仍须到阿比让机场完成生物识别并签发正式签证。'],
  },
  {
    ...entry(
      'MP',
      'EVS-TAP',
      'EVS-TAP 旅行授权',
      ['tourism'],
      'https://www.cbp.gov/sites/default/files/2025-03/Guam-CNMI%2020250210.pdf',
      'permit',
    ),
    reviewedOn: '2026-12-31',
    displayName: '北马里亚纳群岛 EVS-TAP',
    electronicAuthorization: true,
    documentTypes: ['ordinary'],
    validityBasis: 'entry',
    maxStayLimit: 14,
    notes: ['仅适用于北马里亚纳群岛，不含关岛及美国其他地区'],
  },
  {
    ...entry('MZ', 'eTA', '电子旅行许可', ['tourism'], 'https://evisa.gov.mz/', 'permit'),
    reviewedOn: '2026-12-31',
    displayName: '莫桑比克电子旅行许可',
    electronicAuthorization: true,
    documentTypes: ['ordinary'],
    validityBasis: 'entry',
    maxStayLimit: 30,
  },
  {
    ...entry('ZA', 'ETA', '电子旅行授权', ['tourism'], 'https://eta.dha.gov.za/faq', 'permit'),
    reviewedOn: '2026-12-31',
    displayName: '南非电子旅行授权',
    electronicAuthorization: true,
    documentTypes: ['ordinary'],
    validityBasis: 'entry',
    requiresEntryConfirmation: '经南非电子旅行授权支持的口岸入境',
  },
  {
    ...entry(
      'SO',
      'eTA',
      '电子旅行授权',
      ['tourism'],
      'https://aip.scaa.gov.so/eaip/2026-07-09-AIRAC-AMDT-01-2026/eAIC/HC-eAIC-2026-03-A-en-GB.html',
      'permit',
    ),
    reviewedOn: '2026-12-31',
    displayName: '索马里电子旅行授权',
    electronicAuthorization: true,
    documentTypes: ['ordinary'],
    validityBasis: 'entry',
  },
  {
    id: 'KN:eTA',
    destination: 'KN',
    issuer: 'KN',
    code: 'eTA',
    label: 'eTA电子旅行授权',
    displayName: '圣基茨和尼维斯eTA电子旅行授权',
    kind: 'permit',
    purposes: ['tourism'],
    source: 'https://technology.gov.kn/portfolio/kn-travel-2/',
    reviewedOn: '2026-10-04',
    electronicAuthorization: true,
    validityBasis: 'entry',
    defaultEntries: 'single',
    minPassportMonths: 6,
  },
  {
    id: 'GB:ETA',
    issuer: 'GB',
    kind: 'permit',
    purposes: ['tourism'],
    reviewedOn: '2026-10-04',
    electronicAuthorization: true,
    validityBasis: 'entry',
    defaultEntries: 'multiple',
    destination: 'GB',
    code: 'ETA',
    label: 'ETA电子旅行授权',
    displayName: '英国ETA电子旅行授权',
    source: 'https://www.gov.uk/guidance/apply-for-an-electronic-travel-authorisation-eta',
    documentTypes: ['hksar'],
    maxStayMonths: 6,
    validitySuggestion: {
      months: 24,
      source: 'https://www.gov.uk/guidance/apply-for-an-electronic-travel-authorisation-eta',
    },
  },
  {
    id: 'CA:eTA',
    issuer: 'CA',
    kind: 'permit',
    purposes: ['tourism'],
    reviewedOn: '2026-10-04',
    electronicAuthorization: true,
    validityBasis: 'entry',
    defaultEntries: 'multiple',
    destination: 'CA',
    code: 'eTA',
    label: 'eTA电子旅行授权',
    displayName: '加拿大eTA电子旅行授权',
    source:
      'https://www.canada.ca/en/immigration-refugees-citizenship/services/visit-canada/eta/facts.html',
    documentTypes: ['hksar'],
    maxStayMonths: 6,
    notes: ['仅航空入境或航空转机需要eTA；陆路、海路规则另行适用。'],
    validitySuggestion: {
      months: 60,
      source:
        'https://www.canada.ca/en/immigration-refugees-citizenship/services/visit-canada/eta/facts.html',
    },
  },
  {
    id: 'NZ:NZeTA',
    issuer: 'NZ',
    kind: 'permit',
    purposes: ['tourism'],
    reviewedOn: '2026-10-04',
    electronicAuthorization: true,
    validityBasis: 'entry',
    defaultEntries: 'multiple',
    destination: 'NZ',
    code: 'NZeTA',
    label: 'NZeTA电子旅行授权',
    displayName: '新西兰NZeTA电子旅行授权',
    source: 'https://www.immigration.govt.nz/visas/new-zealand-electronic-travel-authority-nzeta/',
    documentTypes: ['hksar'],
    maxStayMonths: 3,
    minPassportMonths: 3,
    passportValidityFrom: 'exit',
    notes: ['任意12个月累计访问最多6个月，须扣除历史停留。'],
    validitySuggestion: {
      months: 24,
      source:
        'https://www.immigration.govt.nz/visas/new-zealand-electronic-travel-authority-nzeta/',
    },
  },
  {
    id: 'IL:ETA-IL',
    issuer: 'IL',
    kind: 'permit',
    purposes: ['tourism'],
    reviewedOn: '2026-10-04',
    electronicAuthorization: true,
    validityBasis: 'entry',
    defaultEntries: 'multiple',
    destination: 'IL',
    code: 'ETA-IL',
    label: 'ETA-IL电子旅行授权',
    displayName: '以色列ETA-IL电子旅行授权',
    source: 'https://israel-entry.piba.gov.il/',
    documentTypes: ['hksar'],
    maxStayLimit: 90,
    defaultStay: 90,
    validitySuggestion: {
      months: 24,
      source: 'https://israel-entry.piba.gov.il/',
    },
  },
  {
    id: 'AU:ETA-601',
    issuer: 'AU',
    kind: 'permit',
    purposes: ['tourism'],
    reviewedOn: '2026-10-04',
    electronicAuthorization: true,
    validityBasis: 'entry',
    defaultEntries: 'multiple',
    destination: 'AU',
    code: 'ETA-601',
    label: '601类ETA电子旅行授权',
    displayName: '澳大利亚601类ETA电子旅行授权',
    source:
      'https://immi.homeaffairs.gov.au/visas/getting-a-visa/visa-listing/electronic-travel-authority-601',
    documentTypes: ['hksar'],
    maxStayMonths: 3,
    validitySuggestion: {
      months: 12,
      source:
        'https://immi.homeaffairs.gov.au/visas/getting-a-visa/visa-listing/electronic-travel-authority-601',
    },
  },
  {
    id: 'KE:eTA',
    issuer: 'KE',
    kind: 'permit',
    purposes: ['tourism'],
    reviewedOn: '2026-10-04',
    electronicAuthorization: true,
    validityBasis: 'entry',
    defaultEntries: 'single',
    destination: 'KE',
    code: 'eTA',
    label: 'eTA电子旅行授权',
    displayName: '肯尼亚eTA电子旅行授权',
    source: 'https://www.etakenya.go.ke/',
  },
  {
    id: 'SC:TA',
    issuer: 'SC',
    kind: 'permit',
    purposes: ['tourism'],
    reviewedOn: '2026-10-04',
    electronicAuthorization: true,
    validityBasis: 'entry',
    defaultEntries: 'single',
    destination: 'SC',
    code: 'TA',
    label: 'TA旅行授权',
    displayName: '塞舌尔TA旅行授权',
    source: 'https://www.ics.gov.sc/index.php/permits/visitors-permit',
    allowedEntries: ['single'],
    maxStayMonths: 3,
    notes: ['旅行授权用于预审；抵达后仍须签发Visitor’s Permit，实际停留按批准期限。'],
  },
  {
    id: 'LK:ETA-TOURISM',
    issuer: 'LK',
    kind: 'permit',
    purposes: ['tourism'],
    reviewedOn: '2026-10-04',
    electronicAuthorization: true,
    validityBasis: 'entry',
    defaultEntries: 'single',
    destination: 'LK',
    code: 'ETA-TOURISM',
    label: '旅游ETA电子旅行授权',
    displayName: '斯里兰卡旅游ETA电子旅行授权',
    source: 'https://eta.gov.lk/slvisa/visainfo/center.jsp?locale=en_US',
    allowedEntries: ['single'],
    maxStayLimit: 30,
    defaultStay: 30,
    notes: ['批准的第二次入境仅使用自首次抵达起30天内的剩余期限；当前请按实际可用次数和期限记录。'],
  },
  {
    id: 'GU:G-CNMI-ETA',
    issuer: 'US',
    kind: 'permit',
    purposes: ['tourism'],
    reviewedOn: '2026-10-04',
    electronicAuthorization: true,
    validityBasis: 'entry',
    defaultEntries: 'multiple',
    destination: 'GU',
    code: 'G-CNMI-ETA',
    label: 'G-CNMI ETA电子旅行授权',
    displayName: '关岛G-CNMI电子旅行授权',
    source: 'https://g-cnmi-eta.cbp.dhs.gov/faq',
    documentTypes: ['hksar'],
    maxStayLimit: 45,
    defaultStay: 45,
    requiresEntryConfirmation: '已持有有效香港永久性居民身份证',
    notes: ['须同时出示绑定的香港特区护照、香港永久性居民身份证和G-CNMI ETA。'],
  },
  {
    id: 'MP:G-CNMI-ETA',
    issuer: 'US',
    kind: 'permit',
    purposes: ['tourism'],
    reviewedOn: '2026-10-04',
    electronicAuthorization: true,
    validityBasis: 'entry',
    defaultEntries: 'multiple',
    destination: 'MP',
    code: 'G-CNMI-ETA',
    label: 'G-CNMI ETA电子旅行授权',
    displayName: '北马里亚纳G-CNMI电子旅行授权',
    source: 'https://g-cnmi-eta.cbp.dhs.gov/faq',
    documentTypes: ['hksar'],
    maxStayLimit: 45,
    defaultStay: 45,
    requiresEntryConfirmation: '已持有有效香港永久性居民身份证',
    notes: ['须同时出示绑定的香港特区护照、香港永久性居民身份证和G-CNMI ETA。'],
  },
  {
    ...entry(
      'KR',
      'K-ETA',
      '电子旅行授权',
      ['tourism'],
      'https://www.k-eta.go.kr/portal/apply/index.do?locale=EN',
      'permit',
    ),
    displayName: '韩国K-ETA电子旅行授权',
    electronicAuthorization: true,
    documentTypes: ['hksar'],
    validityBasis: 'entry',
    maxStayLimit: 90,
    defaultStay: 90,
  },
  {
    ...entry(
      'TW',
      'HK-TEMPORARY-ENTRY',
      '港澳居民临时入台许可',
      ['tourism'],
      'https://www.immigration.gov.tw/media/114401/396285-%E6%B8%AF%E6%BE%B3%E8%87%A8%E6%99%82%E5%85%A5%E5%A2%83%E5%81%9C%E7%95%99%E4%BD%9C%E6%A5%AD%E8%A6%8F%E5%AE%9A.pdf',
      'permit',
    ),
    displayName: '台湾港澳居民临时入台许可',
    documentTypes: ['hksar'],
    allowedEntries: ['single'],
    defaultEntries: 'single',
    validityBasis: 'entry',
    maxStayLimit: 30,
    minPassportMonths: 3,
    notes: ['网签资格按港澳出生或既往获准入台等条件确认；未符合网签资格者须另行申请适用许可。'],
  },
  ...[
    { code: 'K2', label: '旅游', purpose: 'tourism' as const, stay: 30, passportDays: 180 },
    {
      code: 'K4',
      label: '文化艺术 / 体育活动',
      purpose: 'other' as const,
      stay: 30,
      passportDays: 180,
    },
    { code: 'K6', label: '过境', purpose: 'transit' as const, stay: 10, passportDays: 180 },
    { code: 'K1', label: '短期商务', purpose: 'business' as const, stay: 10 },
  ].map((item): VisaType => ({
    id: `MN:${item.code}-EVISA-SINGLE`,
    destination: 'MN',
    issuer: 'MN',
    code: item.code,
    label: `${item.code}类单次${item.label}电子签证`,
    displayName: `蒙古${item.code}类${item.label}电子签证`,
    kind: 'visa',
    purposes: [item.purpose],
    source:
      item.code === 'K1'
        ? 'https://immigration.gov.mn/en/articles/525/'
        : 'https://www.immigration.gov.mn/en/articles/264/',
    reviewedOn: '2026-10-04',
    defaultEntries: 'single',
    allowedEntries: ['single'],
    maxStayLimit: item.stay,
    ...(item.passportDays ? { minPassportDays: item.passportDays } : {}),
    validityBasis: 'entry',
    singleEntryValidity: {
      days: 150,
      source: 'https://immigration.gov.mn/en/faq/',
    },
    notes: [
      ...(item.code === 'K1' ? ['此10天短期商务路径可自行通过isf.mn申请，无须邀请方。'] : []),
      '150天为签发后允许入境的使用窗口，实际停留期限另按签证批准内容计算。',
      '提供住宿的个人或机构须在入境后48小时内办理外国人登记。',
    ],
  })),
  {
    id: 'BT:TOURIST',
    destination: 'BT',
    issuer: 'BT',
    code: 'TOURIST',
    label: '旅游电子签证',
    displayName: '不丹旅游电子签证',
    kind: 'visa',
    purposes: ['tourism'],
    source: 'https://bhutan.travel/faqs',
    reviewedOn: '2026-10-04',
    maxStayLimit: 90,
    minPassportMonths: 6,
    passportValidityFrom: 'exit',
    validityBasis: 'full-trip',
    notes: ['旅游签最长允许停留90天；实际签证日期与批准停留天数仍须填写。'],
  },
  {
    id: 'BT:STUDY',
    destination: 'BT',
    issuer: 'BT',
    code: 'STUDY',
    label: '短期 / 长期课程学习签证',
    displayName: '不丹课程学习签证',
    kind: 'visa',
    purposes: ['study'],
    source:
      'https://www.doi.gov.bt/wp-content/uploads/2026/05/VisaEntry-Permit-Guideline-for-International-Students-2026.pdf',
    reviewedOn: '2026-10-04',
    minPassportMonths: 6,
    passportValidityFrom: 'exit',
    validityBasis: 'full-trip',
    notes: [
      '适用于由不丹认可院校申请的短期或长期学分课程；有效期与停留按已批准签证填写，不使用旅游90天额度。',
      '学习超过30天，院校须在入境后7天内办理学生卡。',
    ],
  },
  ...[
    {
      code: 'BUSINESS',
      label: '商务签证',
      purpose: 'business' as const,
      entries: 'multiple' as const,
      notes: ['可签发最长5年多次；有效期与每次允许停留天数按实际获批填写。'],
    },
    {
      code: 'STUDY',
      label: '学习签证',
      purpose: 'study' as const,
      notes: ['学习入境签与延期须获批准；不沿用旧页面的3个月入境签或1年延期作为固定期限。'],
    },
    {
      code: 'WORK-ENTRY',
      label: '工作入境签证',
      purpose: 'work' as const,
      entries: 'single' as const,
      stayMonths: 3,
      notes: ['首次工作入境签通常最长3个月、单次；后续延期须另行获批。'],
    },
    {
      code: 'WORK-EXTENSION',
      label: '工作延期签证',
      purpose: 'work' as const,
      entries: 'multiple' as const,
      stayMonths: 24,
      notes: ['仅录入已获批的工作签延期；最长可至2年，不由首次工作签自动取得。'],
    },
  ].map((item): VisaType => ({
    id: `PK:${item.code}`,
    code: item.code,
    destination: 'PK',
    issuer: 'PK',
    label: item.label,
    displayName: `巴基斯坦${item.label}`,
    kind: 'visa',
    purposes: [item.purpose],
    source: 'https://dgip.gov.pk/visa/categories.php',
    reviewedOn: '2026-10-04',
    ...(item.entries ? { defaultEntries: item.entries, allowedEntries: [item.entries] } : {}),
    ...(item.stayMonths ? { maxStayMonths: item.stayMonths } : {}),
    notes: item.notes,
  })),
  ...[3, 6, 12, 60].map((months): VisaType => ({
    id: `JO:TOURIST-EVISA-${months}M`,
    destination: 'JO',
    issuer: 'JO',
    code: `TOURIST-EVISA-${months}M`,
    label: `旅游电子签证（${months < 12 ? `${months}个月` : `${months / 12}年`}${months === 3 ? '单次' : '多次'}）`,
    displayName: '约旦旅游电子签证',
    kind: 'visa',
    purposes: ['tourism'],
    source: 'https://www.moi.gov.jo/AR/Pages/التأشيرة_الالكترونية?View=3329',
    reviewedOn: '2026-10-04',
    defaultEntries: months === 3 ? 'single' : 'multiple',
    allowedEntries: months === 3 ? ['single'] : ['multiple'],
    validityBasis: 'entry',
    validitySuggestion: {
      months,
      source: 'https://www.moi.gov.jo/AR/Pages/التأشيرة_الالكترونية?View=3329',
    },
    minPassportMonths: 6,
    maxStayMonths: 3,
    notes: [
      '每次入境通常签发3个月临时居留，按日历月计算；可停留天数按边检实际批准填写，不固定预填90天。',
      '电子签可在有效期内使用，无签发后两个月内首次入境限制。',
    ],
  })),
  ...[10, 30].map((stay): VisaType => ({
    ...entry(
      'OM',
      stay === 10 ? '26A' : '26B',
      `${stay === 10 ? '26A' : '26B'}类旅游电子签证`,
      ['tourism'],
      'https://evisa.rop.gov.om/types-of-visa',
    ),
    reviewedOn: '2026-10-04',
    defaultStay: stay,
    defaultEntries: 'single',
    allowedEntries: ['single'],
    minPassportMonths: 6,
    validityBasis: 'entry',
    singleEntryValidity: { months: 1, source: 'https://evisa.rop.gov.om/types-of-visa' },
    notes: [
      '须在签发后一个月内入境；入境后按获批停留期限计算，不将入境截止日当作离境期限。',
      '延期须另行获批；录入获批后的停留期限，不能自动将旅游资格转为工作资格。',
    ],
  })),
  {
    ...entry(
      'OM',
      '36B',
      '36B类一年多次旅游电子签证',
      ['tourism'],
      'https://evisa.rop.gov.om/types-of-visa',
    ),
    reviewedOn: '2026-10-04',
    defaultStay: 30,
    maxStayLimit: 30,
    defaultEntries: 'multiple',
    allowedEntries: ['multiple'],
    minPassportMonths: 6,
    initialEntryMonths: 1,
    notes: [
      '一年多次签证另有首次使用期限，按签证注明的首次入境截止日填写；已使用者补充实际首次入境日期。',
      '每次通常最多停留30天，不能延长；旅游签不能在阿曼境内转为工作签。',
    ],
  },
  ...[30, 60].map((stay): VisaType => ({
    ...entry(
      'AE',
      `TOURIST-${stay}`,
      `${stay}天旅游签证`,
      ['tourism'],
      'https://gdrfad.gov.ae/en/services/f9e586fe-0642-11ec-0320-0050569629e8',
    ),
    reviewedOn: '2026-10-04',
    defaultStay: stay,
    minPassportMonths: 6,
    notes: [
      '可签发单次或多次，按实际批准的入境次数、日期和停留期限录入。',
      '旅游签不授予就业或留学资格；延期仅在已获批准后录入延长后的停留期限。',
    ],
  })),
  {
    ...entry(
      'AE',
      'STUDY-TRAINING',
      '学习 / 培训访问签证',
      ['study'],
      'https://gdrfad.gov.ae/en/services/d551ce8d-52e8-11ea-0320-0050569629e8',
    ),
    reviewedOn: '2026-10-04',
    defaultEntries: 'single',
    minPassportMonths: 6,
    allowedEntries: ['single'],
    notes: [
      '须由持牌大学、学院、教育或研究机构担保，用于获批学习或培训项目。',
      '可按项目签发30、60或180天；按实际批准的停留期限录入，不授予工作资格。',
    ],
  },
  {
    ...entry('TJ', 'EVISA', '旅游电子签证', ['tourism'], 'https://consular.tj/en/pages/e-visa/'),
    reviewedOn: '2026-10-04',
    defaultStay: 60,
    maxStayLimit: 60,
    notes: [
      '电子签证有效期90天，最多允许停留60天；不提供一般延期。',
      '前往戈尔诺-巴达赫尚自治州（GBAO / 帕米尔）须另取得地区许可，可在电子签申请时选择申请。',
    ],
  },
  ...[
    entry(
      'TJ',
      'T',
      'T类旅游签证',
      ['tourism'],
      'https://consular.tj/en/pages/pravila-oformlenija-vydachi-vizy-i-jelektronnoj-vizy-respubliki-tadzhikistan-inostrannym-grazhdanam-i-licam-bez-grazhdanstva/',
    ),
    entry(
      'TJ',
      'K',
      'K类商务签证',
      ['business'],
      'https://consular.tj/en/pages/pravila-oformlenija-vydachi-vizy-i-jelektronnoj-vizy-respubliki-tadzhikistan-inostrannym-grazhdanam-i-licam-bez-grazhdanstva/',
    ),
    entry(
      'TJ',
      'M',
      'M类工作签证',
      ['work'],
      'https://consular.tj/en/pages/pravila-oformlenija-vydachi-vizy-i-jelektronnoj-vizy-respubliki-tadzhikistan-inostrannym-grazhdanam-i-licam-bez-grazhdanstva/',
    ),
    entry(
      'TJ',
      'O1',
      'O1类学习签证',
      ['study'],
      'https://consular.tj/en/pages/pravila-oformlenija-vydachi-vizy-i-jelektronnoj-vizy-respubliki-tadzhikistan-inostrannym-grazhdanam-i-licam-bez-grazhdanstva/',
    ),
    entry(
      'TJ',
      'O2',
      'O2类学习签证',
      ['study'],
      'https://consular.tj/en/pages/pravila-oformlenija-vydachi-vizy-i-jelektronnoj-vizy-respubliki-tadzhikistan-inostrannym-grazhdanam-i-licam-bez-grazhdanstva/',
    ),
    entry(
      'TJ',
      'ID',
      'ID类永久居留签证',
      ['residence'],
      'https://consular.tj/en/pages/pravila-oformlenija-vydachi-vizy-i-jelektronnoj-vizy-respubliki-tadzhikistan-inostrannym-grazhdanam-i-licam-bez-grazhdanstva/',
    ),
    entry(
      'TJ',
      'TR',
      'TR类过境签证',
      ['transit'],
      'https://consular.tj/en/pages/pravila-oformlenija-vydachi-vizy-i-jelektronnoj-vizy-respubliki-tadzhikistan-inostrannym-grazhdanam-i-licam-bez-grazhdanstva/',
    ),
  ].map((type): VisaType => ({
    ...type,
    reviewedOn: '2026-10-04',
    ...(type.code === 'T'
      ? { notes: ['前往戈尔诺-巴达赫尚自治州（GBAO / 帕米尔）须另取得地区许可。'] }
      : {}),
  })),
  ...[
    entry(
      'KG',
      'TS',
      'TS类旅游签证',
      ['tourism'],
      'https://www.evisa.e-gov.kg/get_information.php?lng=en&n=1',
    ),
    entry(
      'KG',
      'B',
      'B类商务签证',
      ['business', 'other'],
      'https://www.evisa.e-gov.kg/get_information.php?lng=en&n=1',
    ),
    entry(
      'KG',
      'S',
      'S类学习签证',
      ['study'],
      'https://www.evisa.e-gov.kg/get_information.php?lng=en&n=1',
    ),
    entry(
      'KG',
      'RL',
      'RL类探亲团聚签证',
      ['family'],
      'https://www.evisa.e-gov.kg/get_information.php?lng=en&n=1',
    ),
    entry(
      'KG',
      'FF',
      'FF类外国人家庭签证',
      ['family'],
      'https://www.evisa.e-gov.kg/get_information.php?lng=en&n=1',
    ),
    entry(
      'KG',
      'SW1',
      'SW1类设备安装维修工作签证',
      ['work'],
      'https://www.evisa.e-gov.kg/get_information.php?lng=en&n=1',
    ),
    entry(
      'KG',
      'SW2',
      'SW2类新闻 / 慈善工作签证',
      ['work'],
      'https://www.evisa.e-gov.kg/get_information.php?lng=en&n=1',
    ),
    entry(
      'KG',
      'DN',
      'DN类数字游民签证',
      ['work'],
      'https://www.evisa.e-gov.kg/get_information.php?lng=en&n=1',
    ),
    entry(
      'KG',
      'J',
      'J类Sapar政府邀请访问签证',
      ['business', 'other'],
      'https://www.evisa.e-gov.kg/get_information.php?lng=en&n=1',
    ),
    entry(
      'KG',
      'TR',
      'TR类过境签证',
      ['transit'],
      'https://www.evisa.e-gov.kg/get_information.php?lng=en&n=1',
    ),
    entry(
      'KG',
      'UNIFIED',
      '统一工作许可（含工作签证）',
      ['work'],
      'https://www.evisa.e-gov.kg/get_information.php?lng=en&n=1',
      'permit',
    ),
  ].map((type): VisaType => {
    const termNotes: Record<string, string> = {
      B: '现行短期商务签证最长90天，按实际签发日期和许可停留录入。',
      S: '现行学习签证初始签发期限最多90天，后续停留须使用已获批的签证或许可。',
      RL: '现行探亲或团聚签证签发期限最多90天，按实际获批日期填写。',
      FF: '一般签发期限最多90天；投资签证持有人的配偶及未成年子女可按主申请人投资签证期限签发。',
      SW1: '首次签发期限最多60天，可申请延长至1年；延期须已获批准。',
      SW2: '首次签发期限最多60天，可申请延长至1年；延期须已获批准。',
      DN: '现行签发期限最多1年，按实际获批日期填写。',
      J: '现行签发期限最多1年，可按适用条件申请延期。',
    };
    const notes: Record<string, readonly string[]> = {
      B: ['用于受邀商务、体育或医疗访问，不允许当地就业、经营或其他营利活动；医疗用途选择“其他”。'],
      FF: [
        '须与持适用签证、统一许可或居留资格的在吉外国人具有规定家庭关系；本类别不允许就业或经营。',
      ],
      SW1: [
        '适用于境外企业派遣的设备安装、监装或维修人员，须有对应供货及实施合同；普通雇员应使用适用工作许可。',
      ],
      SW2: ['适用于新闻、慈善等指定人员，须相关国家机构申请；普通雇员应使用适用工作许可。'],
      DN: ['须有数字化主管机构申请或已取得数字游民身份，且从事信息通信或软件开发活动。'],
      J: [
        '须吉方政府或地方自治机构提出有依据的申请，用于相关商务或体育活动；不适用于普通旅游或当地就业。',
      ],
      UNIFIED: [
        '统一许可同时包含工作签证、招用外籍劳工许可及工作许可；按批准的雇主与工作用途使用。',
      ],
    };
    return {
      ...type,
      reviewedOn: '2026-10-04',
      ...(type.kind === 'visa'
        ? {
            passportValidityAfterExpiry: { months: 6, source: type.source },
          }
        : {}),
      ...(type.code === 'TS'
        ? { defaultStay: 30, maxStayLimit: 30 }
        : type.code === 'TR'
          ? { defaultStay: 3, maxStayLimit: 3 }
          : {}),
      notes: [...(termNotes[type.code] ? [termNotes[type.code]] : []), ...(notes[type.code] ?? [])],
    };
  }),
  ...[
    entry(
      'GE',
      'C1',
      'C1类旅游签证',
      ['tourism'],
      'https://matsne.gov.ge/en/document/view/2278806',
    ),
    entry(
      'GE',
      'C2',
      'C2类探亲访友签证',
      ['family'],
      'https://matsne.gov.ge/en/document/view/2278806',
    ),
    entry(
      'GE',
      'C3',
      'C3类商务访问签证',
      ['business'],
      'https://matsne.gov.ge/en/document/view/2278806',
    ),
    entry(
      'GE',
      'C4',
      'C4类医疗 / 人道访问签证',
      ['other'],
      'https://matsne.gov.ge/en/document/view/2278806',
    ),
    entry('GE', 'D1', 'D1类工作签证', ['work'], 'https://matsne.gov.ge/en/document/view/2278806'),
    entry(
      'GE',
      'D3',
      'D3类学习签证（成人）',
      ['study'],
      'https://matsne.gov.ge/en/document/view/2278806',
    ),
    entry(
      'GE',
      'D4',
      'D4类家庭团聚签证',
      ['family', 'residence'],
      'https://matsne.gov.ge/en/document/view/2278806',
    ),
    entry('GE', 'T', 'T类过境签证', ['transit'], 'https://matsne.gov.ge/en/document/view/2278806'),
  ].map((type): VisaType => ({
    ...type,
    reviewedOn: '2026-10-04',
    passportValidityAfterExpiry: {
      months: 3,
      source: 'https://www.evisa.gov.ge/GeoVisa/en/Home/FAQ',
    },
    ...(type.code.startsWith('C')
      ? {
          maxStayLimit: 90,
          singleEntryStayLimit: 30,
          notes: [
            '短期单次签证按获批行程签发，最多30天；多次短期签证每180天累计最多90天，需扣除既往停留。',
          ],
        }
      : type.code === 'T'
        ? {
            defaultStay: 10,
            maxStayLimit: 10,
          }
        : {
            defaultStay: 90,
            maxStayLimit: 90,
            defaultEntries: 'multiple',
            notes:
              type.code === 'D1'
                ? ['工作或经营活动须取得适用的劳动活动资格；D1按获批工作用途使用。']
                : undefined,
          }),
  })),
  ...[
    entry(
      'IR',
      'B',
      'B类旅游签证',
      ['tourism'],
      'https://evisatraveller.mfa.ir/en/request/visa_types/',
    ),
    entry(
      'IR',
      'A',
      'A类访问签证（商务 / 探亲）',
      ['business', 'family'],
      'https://evisatraveller.mfa.ir/en/request/visa_types/',
    ),
    entry(
      'IR',
      'E',
      'E类学习签证',
      ['study'],
      'https://evisatraveller.mfa.ir/en/request/visa_types/',
    ),
    entry(
      'IR',
      'F',
      'F类临时工作签证',
      ['work'],
      'https://evisatraveller.mfa.ir/en/request/visa_types/',
    ),
    entry(
      'IR',
      'G',
      'G类过境签证',
      ['transit'],
      'https://evisatraveller.mfa.ir/en/request/visa_types/',
    ),
    entry(
      'IR',
      'M',
      'M类婚姻家庭签证',
      ['family'],
      'https://evisatraveller.mfa.ir/en/request/visa_types/',
    ),
    entry(
      'IR',
      'T',
      'T类医疗签证',
      ['other'],
      'https://evisatraveller.mfa.ir/en/request/visa_types/',
    ),
    entry(
      'LB',
      'TOURIST-VISIT',
      '个人旅游访问签证（含落地签）',
      ['tourism'],
      'https://www.general-security.gov.lb/ar/posts/159',
    ),
    entry(
      'LB',
      'STUDENT-VISIT',
      '学习访问签证',
      ['study'],
      'https://www.general-security.gov.lb/ar/posts/159',
    ),
    entry('LB', 'WORK', '工作签证', ['work'], 'https://www.general-security.gov.lb/ar/posts/159'),
    entry(
      'LB',
      'FAMILY-VISIT',
      '家庭访问签证',
      ['family'],
      'https://www.general-security.gov.lb/ar/posts/159',
    ),
    entry(
      'LB',
      'BUSINESS-VISIT',
      '商务访问签证',
      ['business'],
      'https://www.general-security.gov.lb/ar/posts/159',
    ),
  ].map((type) => {
    if (type.destination === 'IR' && ['E', 'F'].includes(type.code))
      return { ...type, notes: ['持伊朗学习或工作签证，离境前须向移民警察局申办离境签证。'] };
    if (type.id === 'IR:M')
      return {
        ...type,
        notes: ['M类适用于与伊朗女性结婚的外国男性及其子女；其他家庭关系应选择适用的访问类别。'],
      };
    if (type.id === 'IR:A')
      return { ...type, notes: ['A类需有效邀请函；按实际商务或探亲用途录入。'] };
    return type;
  }),
  {
    ...entry(
      'BD',
      'VOA',
      '落地访问签证',
      ['tourism', 'business'],
      'https://beijing.mofa.gov.bd/pages/static-pages/6952668b35ce18e1c05a9eb1',
    ),
    defaultStay: 30,
    defaultEntries: 'single',
  },
  entry(
    'BD',
    'T',
    'T类旅游签证',
    ['tourism'],
    'https://file.mofa.gov.bd/uploads/4180d7e6-3969-48b6-bd1d-3964d0067f44/690/8a9/587/6908a958764ac064882480.pdf',
  ),
  entry(
    'BD',
    'B',
    'B类商务签证',
    ['business'],
    'https://file.mofa.gov.bd/uploads/4180d7e6-3969-48b6-bd1d-3964d0067f44/690/8a9/587/6908a958764ac064882480.pdf',
  ),
  entry(
    'BH',
    'VOA',
    '旅游落地签证',
    ['tourism'],
    'https://cs.mfa.gov.cn/zggmcg/ljmdd/yz_645708/bl_646082/rjjl_646092/',
  ),
  {
    ...entry(
      'PH',
      '9(a-1)',
      '9(a-1)商务访问签证',
      ['business'],
      'https://evisa.gov.ph/page/policy?l1=Non-Immigrant+Visas',
    ),
    validityBasis: 'entry',
  },
  {
    ...entry(
      'PH',
      '9(a-2)',
      '9(a-2)旅游访问签证',
      ['tourism'],
      'https://evisa.gov.ph/page/policy?l1=Non-Immigrant+Visas',
    ),
    validityBasis: 'entry',
  },
  entry('PH', '9(f)', '9(f)学生签证', ['study'], 'https://immigration.gov.ph/faqs/'),
  entry('PH', '9(g)', '9(g)预安排雇员工作签证', ['work'], 'https://immigration.gov.ph/faqs/'),
  {
    ...entry(
      'KH',
      'T',
      'T类旅游签证（含电子签与落地签）',
      ['tourism'],
      'https://www.evisa.gov.kh/information/visa_type/4?vcode=134',
    ),
    validityBasis: 'entry',
    defaultStay: 30,
    defaultEntries: 'single',
    singleEntryValidity: {
      months: 3,
      source: 'https://www.evisa.gov.kh/information/visa_type/4?vcode=134',
    },
  },
  {
    ...entry('LA', 'EVISA', '旅游电子签证', ['tourism'], 'https://www.laoevisa.gov.la/faq'),
    validityBasis: 'entry',
    defaultStay: 30,
    defaultEntries: 'single',
    singleEntryValidity: { days: 60, source: 'https://www.laoevisa.gov.la/faq' },
  },
  ...[
    entry(
      'LA',
      'B3',
      'B3旅游签证（含落地签）',
      ['tourism'],
      'https://luangprabang.china-consulate.gov.cn/chn/lsfw/flwxz/202601/t20260107_11807949.htm',
    ),
    entry(
      'LA',
      'NI-B2',
      'NI-B2商务签证',
      ['business'],
      'https://luangprabang.china-consulate.gov.cn/chn/lsfw/flwxz/202601/t20260107_11807949.htm',
    ),
    entry(
      'LA',
      'LA-B2',
      'LA-B2工作签证',
      ['work'],
      'https://luangprabang.china-consulate.gov.cn/chn/lsfw/flwxz/202601/t20260107_11807949.htm',
    ),
  ].map((type) =>
    type.code === 'B3' ? { ...type, defaultStay: 30, defaultEntries: 'single' as const } : type,
  ),
  {
    ...entry(
      'TL',
      'I',
      'I类旅游 / 商务签证',
      ['tourism', 'business'],
      'https://customs.gov.tl/travelers/obtaining-a-visa/',
    ),
    defaultStay: 30,
    defaultEntries: 'single',
  },
  {
    ...entry(
      'SA',
      'TOURIST',
      '旅游签证（含电子签与落地签）',
      ['tourism', 'family'],
      'https://visa.visitsaudi.com/Home',
    ),
    defaultStay: 90,
    defaultEntries: 'multiple',
  },
  {
    ...entry(
      'ID',
      'B1',
      'B1 旅游落地签 / e-VOA',
      ['tourism', 'family'],
      'https://bontang.imigrasi.go.id/layanan-publik/kategori/wna/sub/informasi-visa-republik-indonesia',
    ),
    defaultStay: 30,
    defaultEntries: 'single',
    validityBasis: 'entry',
  },
  {
    ...entry(
      'ID',
      'C1',
      'C1 单次旅游访问签证',
      ['tourism'],
      'https://bontang.imigrasi.go.id/layanan-publik/kategori/wna/sub/informasi-visa-republik-indonesia',
    ),
    defaultStay: 60,
    defaultEntries: 'single',
    validityBasis: 'entry',
  },
  {
    ...entry(
      'NP',
      'TOURIST',
      '旅游签证（含落地签）',
      ['tourism'],
      'https://cn.nepalembassy.gov.np/pages/visa/',
    ),
    defaultStay: 30,
    defaultEntries: 'multiple',
  },
  {
    ...entry(
      'SCH',
      'C',
      '申根C类短期签证（全申根区）',
      ['tourism', 'business', 'family'],
      SCHENGEN_SOURCE,
    ),
    issuer: 'EU',
  },
  {
    ...entry(
      'SCH',
      'C-LTV',
      '申根C类短期签证（限定地区）',
      ['tourism', 'business', 'family'],
      SCHENGEN_SOURCE,
    ),
    issuer: 'EU',
  },
  entry('US', 'B-1', 'B-1 商务访问', ['business'], us),
  entry('US', 'B-2', 'B-2 旅游 / 探亲', ['tourism', 'family'], us),
  entry('US', 'B1/B2', 'B1/B2 旅游 / 商务', ['tourism', 'business', 'family'], us),
  entry(
    'US',
    'F-1',
    'F-1 学术学生',
    ['study'],
    'https://travel.state.gov/content/travel/en/us-visas/study/student-visa.html',
  ),
  entry(
    'US',
    'M-1',
    'M-1 职业学生',
    ['study'],
    'https://travel.state.gov/content/travel/en/us-visas/study/student-visa.html',
  ),
  entry(
    'US',
    'J-1',
    'J-1 交流访问',
    ['study', 'work'],
    'https://travel.state.gov/content/travel/en/us-visas/study/exchange.html',
  ),
  entry('US', 'H-1B', 'H-1B 专业工作', ['work'], us),
  entry('US', 'H-2A', 'H-2A 临时农业工作', ['work'], us),
  entry('US', 'H-2B', 'H-2B 临时非农业工作', ['work'], us),
  entry(
    'US',
    'L-1',
    'L-1 公司内部调动',
    ['work'],
    'https://travel.state.gov/content/travel/en/us-visas/employment/temporary-worker-visas.html',
  ),
  entry(
    'US',
    'C-1',
    'C-1 过境',
    ['transit'],
    'https://travel.state.gov/content/travel/en/us-visas/other-visa-categories/transit.html',
  ),
  entry('US', 'IR1', 'IR1 美国公民配偶移民', ['residence'], us),
  entry('US', 'CR1', 'CR1 美国公民配偶条件移民', ['residence'], us),
  entry('JP', '短期滞在-观光', '短期滞在（观光）', ['tourism', 'family'], jpShort),
  entry('JP', '短期滞在-商务', '短期滞在（商务）', ['business'], jpShort),
  entry('JP', '留学', '留学签证', ['study'], jpLong),
  entry('JP', '技術・人文知識・国際業務', '技术 / 人文知识 / 国际业务签证', ['work'], jpLong),
  entry('JP', '家族滞在', '家族滞在签证', ['family'], jpLong),
  entry('JP', '日本人の配偶者等', '日本人配偶等签证', ['residence', 'family'], jpLong),
  entry('JP', '留学', '在留资格：留学', ['study'], jpResidence, 'residence', ':residence'),
  entry(
    'JP',
    '技術・人文知識・国際業務',
    '在留资格：技术 / 人文知识 / 国际业务',
    ['work'],
    jpResidence,
    'residence',
    ':residence',
  ),
  entry('KR', 'C-3-9', 'C-3-9 一般观光', ['tourism'], kr),
  entry('VN', 'EVISA', '电子签证（旅游）', ['tourism'], vn),
  {
    ...entry(
      'TW',
      'ENTRY-TOURISM',
      '入台证（旅居境外大陆居民观光许可）',
      ['tourism'],
      'https://www.immigration.gov.tw/5385/12162/12194/CP_QA?Page=2&PageSize=20&alias=QAClass',
      'permit',
    ),
    documentTypes: ['ordinary'],
    minPassportMonths: 6,
  },
  ...['HK', 'MO'].flatMap((destination) => [
    entry(destination, 'G', '港澳通行证 + G 个人旅游签注', ['tourism'], hkmo, 'permit'),
    entry(destination, 'L', '港澳通行证 + L 团队旅游签注', ['tourism'], hkmo, 'permit'),
    entry(destination, 'S', '港澳通行证 + S 商务签注', ['business'], hkmo, 'permit'),
    entry(destination, 'T', '港澳通行证 + T 探亲签注', ['family'], hkmo, 'permit'),
  ]),
];
export function visaTypesFor(destination: string): readonly VisaType[] {
  const code = isSchengenCountry(destination) ? 'SCH' : destination.split('-')[0];
  return VISA_TYPES.filter((type) => type.destination === code);
}
export function findVisaType(id: string | undefined): VisaType | undefined {
  return VISA_TYPES.find((type) => type.id === id);
}
export function visaTypeName(type: VisaType): string {
  if (type.displayName) return type.displayName;
  if (type.destination === 'SCH')
    return type.code === 'C-LTV' ? '申根C类限定地区签证' : '申根C类短期签证';
  if (type.destination === 'US') {
    const descriptions: Record<string, string> = {
      'B-1': '商务',
      'B-2': '旅游',
      'B1/B2': '旅游',
      'F-1': '留学',
      'M-1': '职业留学',
      'J-1': '交流访问',
      'H-1B': '工作',
      'H-2A': '农业工作',
      'H-2B': '非农业工作',
      'L-1': '公司内部调动工作',
      'C-1': '过境',
      IR1: '移民',
      CR1: '条件移民',
    };
    return `美国${type.code}类${descriptions[type.code] ?? ''}签证`;
  }
  if (type.destination === 'JP') {
    if (type.kind === 'residence') return `日本${type.code}在留证件`;
    if (type.code === '短期滞在-观光') return '日本短期滞在旅游签证';
    if (type.code === '短期滞在-商务') return '日本短期滞在商务签证';
    return `日本${type.label}`;
  }
  if (type.destination === 'KR') return `韩国${type.code}类旅游签证`;
  if (type.destination === 'VN') return '越南旅游电子签证';
  if (type.destination === 'ID')
    return `印度尼西亚${type.code}类${type.code === 'B1' ? '旅游落地签' : '旅游签证'}`;
  if (type.destination === 'NP') return '尼泊尔旅游签证';
  if (type.destination === 'IR') return `伊朗${type.label}`;
  if (type.destination === 'GE') return `格鲁吉亚${type.label}`;
  if (type.destination === 'KG') return `吉尔吉斯斯坦${type.label}`;
  if (type.destination === 'TJ') return `塔吉克斯坦${type.label}`;
  if (type.destination === 'AE') return `阿联酋${type.label}`;
  if (type.destination === 'OM') return `阿曼${type.label}`;
  if (type.destination === 'LB') return `黎巴嫩${type.label}`;
  if (type.destination === 'BD') return `孟加拉国${type.label}`;
  if (type.destination === 'BH') return `巴林${type.label}`;
  if (type.destination === 'PH') return `菲律宾${type.label}`;
  if (type.destination === 'KH') return '柬埔寨T类旅游签证';
  if (type.destination === 'LA') return `老挝${type.label}`;
  if (type.destination === 'TL') return '东帝汶I类旅游 / 商务签证';
  if (type.destination === 'SA') return '沙特阿拉伯旅游签证';
  if (type.destination === 'TW') return '台湾观光入台证';
  const country =
    type.destination === 'HK' ? '香港' : type.destination === 'MO' ? '澳门' : type.destination;
  return `${country}${type.label}`;
}
export function visaDisplayName(visa: Visa): string {
  const type = resolveVisaType(visa);
  return type ? visaTypeName(type) : visa.name;
}
export function visaIssuerCode(visa: Visa): string {
  const type = resolveVisaType(visa);
  return type?.issuerChoices?.includes(visa.issuer ?? '')
    ? visa.issuer!
    : (type?.issuer ?? visa.issuer ?? visa.destination);
}
function normalizedCode(code: string): string {
  return code.toUpperCase().replace(/[\s-]/g, '');
}
export function resolveVisaType(visa: Visa): VisaType | undefined {
  const types = visaTypesFor(visa.destination);
  if (visa.typeId) return types.find((type) => type.id === visa.typeId);
  if (visa.category) {
    const matches = types.filter(
      (type) =>
        normalizedCode(type.code) === normalizedCode(visa.category ?? '') &&
        type.kind === (visa.kind ?? 'visa'),
    );
    if (matches.length === 1) return matches[0];
  }
  // Only explicit legacy names with an unambiguous catalog category migrate automatically.
  if (visa.destination === 'JP' && visa.name === '日本旅游签证')
    return findVisaType('JP:短期滞在-观光');
  if (visa.destination === 'US' && /B[ -]?1\s*\/\s*B[ -]?2/i.test(visa.name))
    return findVisaType('US:B1/B2');
  return undefined;
}
