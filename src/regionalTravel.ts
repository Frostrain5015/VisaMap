import type { Destination, Passport } from './domain';
import { PASSPORT_ISSUER_BY_TYPE } from './domain';
import { policyRecordFor } from './destinations';

export const HKMO_CODES = ['CN', 'HK', 'MO'] as const;
export function travelDocumentApplies(destination: Destination, passport: Passport): boolean {
  if (policyRecordFor(passport.type, destination.code)?.travelDocumentApplicable === false)
    return false;
  if (passport.type === 'hkmo') return HKMO_CODES.some((code) => code === destination.code);
  // 'ordinary' and 'hksar' both apply globally.
  return true;
}

// Return a copy of `destination` whose policy/base/stay reflect the passport's
// issuing snapshot. Called by getEligibility and by UI components that render
// destination details, so the overlay must be idempotent.
export function destinationForDocument(destination: Destination, passport: Passport): Destination {
  if (passport.type === 'hksar') return destinationForHksar(destination);
  if (passport.type === 'hkmo' && ['HK', 'MO'].includes(destination.code) && destination.policy) {
    return {
      ...destination,
      policy: {
        ...destination.policy,
        conditions: [],
        tourismReminders: [],
        tourismCredentialNotes: [],
      },
    };
  }
  if (passport.type === 'hkmo' && !HKMO_CODES.some((code) => code === destination.code)) {
    return { ...destination, base: 'unknown', stay: null, policy: undefined };
  }
  if (passport.type === 'ordinary' && destination.code === 'TW' && destination.policy) {
    const notes = [
      '当前护照＋入台证路径：必须从中国大陆境外飞往台湾入境。',
      '入台证须适用于旅居境外大陆居民观光的相应申请资格。',
    ];
    return {
      ...destination,
      policy: {
        ...destination.policy,
        minPassportMonths: 6,
        conditions: notes,
        tourismReminders: notes,
        tourismCredentialNotes: notes.map((text) => ({ text, target: 'visa', stage: 'all' })),
        sources: [
          {
            title: '台湾移民署：大陆居民入出境许可',
            url: 'https://www.immigration.gov.tw/5385/12162/12194/CP_QA?Page=2&PageSize=20&alias=QAClass',
            kind: 'official',
          },
        ],
      },
    };
  }
  if (!['HK', 'MO'].includes(destination.code) || passport.type !== 'ordinary') return destination;
  const notes =
    destination.code === 'HK'
      ? [
          '仅限过境：须持7天内前往第三地的已确认续程车／船／机票及目的地入境资格。',
          '从境外经香港返回中国大陆或澳门的过境行程可免出示续程票；最多逗留7天。仅从香港机场入境不等于符合过境条件。',
        ]
      : [
          '仅限过境：须持7天内经澳门国际机场前往外国，或由外国经澳门返回的已确认机票及适用的入境资格。',
          '未按过境行程离境，30天内再次入境可能只获2天逗留，继续违反可被拒绝入境。',
        ];
  return {
    ...destination,
    base: 'free',
    stay: 7,
    policy: {
      base: 'free',
      stay: 7,
      quality: 'official',
      reviewedOn: '2026-10-03',
      validFrom: null,
      validUntil: null,
      purposes: ['tourism', 'transit'],
      minPassportMonths: null,
      passportValidityFrom: 'entry',
      description: '中国护照仅在真实过境安排下适用最多7天免办进入许可。',
      conditions: notes,
      tourismReminders: notes,
      tourismCredentialNotes: notes.map((text) => ({ text, target: 'passport', stage: 'all' })),
      sources: [
        {
          title:
            destination.code === 'HK'
              ? '香港入境处：中国护照过境安排'
              : '澳门政府：中国护照过境条件',
          url:
            destination.code === 'HK'
              ? 'https://www.immd.gov.hk/hks/services/visas/overseas-chinese-entry-arrangement.html'
              : 'https://www.gov.mo/zh-hans/services/ps-1474/faqs/',
          kind: 'official',
        },
      ],
      upstream: null,
    },
  };
}

function destinationForHksar(destination: Destination): Destination {
  const policy = policyRecordFor('hksar', destination.code);
  if (!policy)
    return {
      ...destination,
      base: 'unknown',
      stay: null,
      policy: undefined,
      description: '暂无该地区的入境规则数据。',
    };
  return {
    ...destination,
    base: policy.base,
    stay: policy.stay,
    description: policy.description,
    policy,
  };
}

// Convenience: the issuer code for a passport, used by callers that need to
// mark the home territory without importing PASSPORT_ISSUER_BY_TYPE directly.
export function issuerForPassport(passport: Passport): string {
  return PASSPORT_ISSUER_BY_TYPE[passport.type] ?? passport.issuer;
}
