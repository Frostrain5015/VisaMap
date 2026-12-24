import type { Destination, TravelPurpose, Passport } from './domain';
import { PURPOSE_LABELS } from './domain';
import { isSchengenCountry, SCHENGEN_SOURCE } from './schengen';

// Explicit database ownership keeps policy notes out of unrelated UI sections.
export function credentialPolicyNotes(destination: Destination, purpose: TravelPurpose) {
  const notes = purpose === 'tourism' ? (destination.policy?.tourismCredentialNotes ?? []) : [];
  return {
    passport: notes.filter((note) => note.target === 'passport').map((note) => note.text),
    visa: notes.filter((note) => note.target === 'visa'),
  };
}

export interface CredentialRequirement {
  name: string;
  description: string;
  applicationMethod?: string;
  source?: { title: string; url: string };
  flagCode?: string;
}

export function credentialRequirement(
  destination: Destination,
  purpose: TravelPurpose,
  passport?: Passport,
): CredentialRequirement {
  if (purpose === 'tourism' && destination.policy?.tourismCredentialRequirement)
    return destination.policy.tourismCredentialRequirement;
  if (isSchengenCountry(destination.code) && ['tourism', 'business', 'family'].includes(purpose))
    return {
      name: '申根C类短期签证',
      flagCode: 'EU',
      description: `需取得适用于${PURPOSE_LABELS[purpose]}目的的申根短期签证。`,
      source: { title: '欧盟委员会：申根签证申请', url: SCHENGEN_SOURCE },
    };
  if (passport?.type === 'hkmo' && ['HK', 'MO'].includes(destination.code))
    return {
      name: `${destination.code === 'HK' ? '香港' : '澳门'}签注`,
      description: '需取得适用的签注',
    };
  if (passport?.type === 'hksar' && destination.code === 'CN')
    return {
      name: '港澳居民来往内地通行证（回乡证）',
      flagCode: 'CN',
      description: 'HKSAR 护照本身不能用于入境中国大陆，须使用回乡证或中华人民共和国旅行证。',
      source: {
        title: '中华人民共和国出入境管理局',
        url: 'https://s.nia.gov.cn/',
      },
    };
  if (passport?.type === 'hksar' && destination.code === 'MO')
    return {
      name: '澳门入境许可（HKPIC 或护照过境）',
      flagCode: 'MO',
      description:
        '香港永久性居民身份证或香港回港证可适用最长1年逗留；香港特区护照仅适用最多7天的过境路径。',
      source: {
        title: '澳门治安警察局：入境许可',
        url: 'https://www.gov.mo/zh-hant/services/ps-1474/',
      },
    };
  if (passport?.type === 'hksar' && destination.code === 'TW')
    return {
      name: '港澳居民入台许可',
      description: '需取得适用于港澳居民的入台许可。',
      applicationMethod: '符合网签资格的港澳居民可在线申请入台许可；其他申请方式按居民资格确定。',
    };
  const name = `${destination.name}${PURPOSE_LABELS[purpose].replace(' / ', '与')}签证`;
  const applicationMethod =
    destination.base === 'evisa' && destination.policy?.purposes.includes(purpose)
      ? '根据该国政策，签证申请方式为出发前在线申请电子签证。'
      : undefined;
  if (destination.code === 'TW')
    return { name: '台湾观光入台证', description: '需取得适用于当前入境目的的入台证。' };
  if (destination.base === 'permit')
    return {
      name: `${destination.name}旅行许可`,
      description: '尚未录入，需取得适用的通行证 / 许可。',
    };
  if (destination.base === 'eta')
    return {
      name: `${destination.name}电子旅行授权`,
      description: '尚未录入，需取得电子旅行授权。',
    };
  const code = destination.parentCode ?? destination.code;
  if (code === 'KG' && purpose === 'tourism')
    return {
      name: '吉尔吉斯斯坦TS类旅游签证',
      description: '需取得适用于旅游目的的TS类签证。',
      applicationMethod,
      source: {
        title: '吉尔吉斯斯坦官方电子签证门户',
        url: 'https://www.evisa.e-gov.kg/get_information.php?lng=en&n=1',
      },
    };
  if (code === 'US') {
    const description =
      purpose === 'tourism'
        ? '需取得适用于旅游目的的签证（B-2 或 B1/B2 类）。'
        : purpose === 'business'
          ? '需取得适用于商务目的的签证（B-1 或 B1/B2 类）。'
          : purpose === 'study'
            ? '需按课程选择 F / M 类学生签证。'
            : purpose === 'work'
              ? '需适用的工作签证，例如 H-1B；具体类别按工作确定。'
              : purpose === 'residence'
                ? '需适用的移民签证或入境证件，类别按移民途径确定。'
                : '需适用于所选用途的签证，具体类别待确认。';
    return {
      name,
      description,
      source: {
        title: '美国国务院：签证类别',
        url: 'https://travel.state.gov/content/travel/en/us-visas/visa-information-resources/all-visa-categories.html',
      },
    };
  }
  if (code === 'KR' && purpose === 'tourism')
    return {
      name,
      description: '需取得适用于旅游目的的签证（一般观光 C-3-9）。',
      source: {
        title: '韩国驻上海总领事馆：签证公告',
        url: 'https://overseas.mofa.go.kr/cn-shanghai-zh/brd/m_492/list.do',
      },
    };
  return {
    name,
    description: `需取得适用于${PURPOSE_LABELS[purpose]}目的的签证。`,
    applicationMethod,
  };
}
