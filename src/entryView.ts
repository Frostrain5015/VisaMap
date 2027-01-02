/** 入境政策详情页结构化视图构建器：将引擎条件、确认项、材料与额度合并为清晰的核对清单 */
import type { ConditionResult, EvaluatedPath } from './engine/contracts';

export interface QuotaUsage {
  setId: string;
  usedDays: number;
  maxDays: number;
  windowKind: string;
  windowValue: number;
  hasPrior: boolean;
}

export interface PolicySourceRef {
  id: string;
  title: string;
  url: string;
  kind?: string;
}

export interface EntryConfirmationItem {
  condition: ConditionResult;
  label: string;
  checked: boolean;
}

export interface EntryView {
  restriction: string | null;
  stayLimit: string | null;
  policyDeadline: string | null;
  quotaNotice: string | null;
  blockers: string[];
  blockerGroups: {
    doc: string[];
    auth: string[];
    other: string[];
  };
  confirmations: EntryConfirmationItem[];
  preparations: string[];
  details: string[];
  sources: { id: string; title: string; url: string }[];
}

export function cleanText(text: string | null | undefined): string {
  if (!text) return '';
  return text
    .replace(/\s*[·•]\s*/g, ' ')
    .replace(/[。；\s]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function formatCnDate(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return iso;
  return `${Number(m[1])} 年 ${Number(m[2])} 月 ${Number(m[3])} 日`;
}

export function formatQuotaWindow(windowKind: string, windowValue: number): string {
  if (windowKind === 'rolling') return `${windowValue} 天内`;
  if (windowKind === 'rolling-months') return `每 ${windowValue} 个月`;
  if (windowKind === 'calendar-year') return '每个自然年';
  return `首次入境起 ${windowValue} 个月内`;
}

const PREPARATION_RE =
  /Arrival Card|SGAC|MDAC|TDAC|eTravel|EVUS|保单|保险|申报|登记|返程票|往返机票|酒店|资金|旅行社|纸质|打印|复印/i;

const QUOTA_DUPLICATE_RE =
  /(?:180\s*天内|每\s*180\s*天|任意\s*180\s*天|12\s*个月|6\s*个月|自然年).*累计.*(?:不超过|最多).*\d+\s*天/;

const PASSPORT_VALIDITY_NOTE_RE = /护照.*(?:剩余|有效).*?(?:\d+\s*(?:天|个月)|有效期)/;

function extractIsoDate(message: string): string | null {
  const m = message.match(/(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : null;
}

function extractDays(message: string): number | null {
  const m = message.match(/(\d+)\s*天/);
  return m ? Number(m[1]) : null;
}

function extractPolicyDeadline(notes: readonly { text: string }[]): {
  label: string;
  matchedNoteText: string;
} | null {
  for (const note of notes) {
    const m = note.text.match(
      /(?:措施|免签|政策|延长|有效期)至\s*(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/,
    );
    if (m) {
      return {
        label: `政策至 ${Number(m[1])} 年 ${Number(m[2])} 月 ${Number(m[3])} 日`,
        matchedNoteText: note.text,
      };
    }
  }
  return null;
}

function isRedundantWithConfirmations(
  text: string,
  confirmations: EntryConfirmationItem[],
): boolean {
  if (!confirmations.length) return false;
  const compact = text.replace(/[\s，,。；;、（）()]/g, '');
  for (const item of confirmations) {
    const code = item.condition.code;
    if (code === 'journey.ph-airport' && /马尼拉|宿务|NAIA|MCIA|不良记录/.test(compact))
      return true;
    if (code === 'journey.jeju-direct' && /济州|直达|韩国其他地区/.test(compact)) return true;
    if (code === 'journey.phu-quoc' && /富国岛|越南其他地区/.test(compact)) return true;
    if (code === 'journey.hk-transit' && /过境|续程/.test(compact)) return true;
    if (code === 'journey.mo-transit' && /过境|澳门国际机场|澳门机场/.test(compact)) return true;
    if (code === 'journey.mo-hksar-transit' && /过境|特区护照/.test(compact)) return true;
    if (code === 'journey.uy-entry' && /电子芯片|指定.*机场|港口/.test(compact)) return true;
    if (code === 'journey.pn-entry' && /同一艘船|皮特凯恩/.test(compact)) return true;
    if (code === 'journey.tn-entry' && /酒店订单|往返机票/.test(compact)) return true;
    if (code === 'insurance.ge' && /医疗|意外保险|拉里/.test(compact)) return true;
    if (code === 'document.no-israel-record' && /以色列/.test(compact)) return true;
    if (code === 'journey.tw-overseas-departure' && /大陆境外|观光许可/.test(compact)) return true;
    if (code === 'journey.schengen-return' && /申根区往返/.test(compact)) return true;
  }
  return false;
}

function formatBlocker(
  check: ConditionResult,
  quotaUsage: QuotaUsage | null | undefined,
): string | null {
  switch (check.code) {
    case 'document.valid': {
      const iso = extractIsoDate(check.message);
      const exclusive = check.message.includes('之后');
      if (iso) return `护照需有效至 ${formatCnDate(iso)}${exclusive ? '之后' : ''}`;
      return '护照有效期不足';
    }
    case 'document.issued': {
      const m = check.message.match(/(\d+)\s*年/);
      return m ? `护照需为近 ${m[1]} 年内签发` : '需补充护照签发日期';
    }
    case 'document.authorization-buffer': {
      const m = check.message.match(/(\d+)\s*个月/);
      return m ? `护照需在签证到期后仍剩 ${m[1]} 个月有效` : '护照有效期不足以覆盖签证期限';
    }
    case 'document.applicable':
      return '当前证件不适用于此目的地';
    case 'document.identity':
      return '证件类型与签发地不匹配';
    case 'policy.window':
      return '出行日期超出当前政策有效期';
    case 'policy.coverage':
      return '该地区入境细则仍在核对中';
    case 'age.minimum': {
      const m = check.message.match(/(\d+)\s*岁/);
      return m ? `此免签路径仅限年满 ${m[1]} 岁旅客` : '需确认年龄是否满足该路径';
    }
    case 'stay.limit': {
      const limit = extractDays(check.message);
      return limit ? `行程超出 ${limit} 天停留上限` : '需补充签证获准单次停留天数';
    }
    case 'stay.quota': {
      if (check.state === 'unknown') return '需核对累计停留周期的首次入境日';
      if (quotaUsage) {
        const prefix = formatQuotaWindow(quotaUsage.windowKind, quotaUsage.windowValue);
        return `${prefix}累计将达 ${quotaUsage.usedDays} 天，超出 ${quotaUsage.maxDays} 天上限`;
      }
      const max = extractDays(check.message);
      return max ? `累计停留超出 ${max} 天上限` : '累计停留超出限额';
    }
    case 'authorization.present':
      return null;
    case 'authorization.lifecycle':
      return '所选签证当前不可用';
    case 'authorization.dates': {
      const iso = extractIsoDate(check.message);
      return iso ? `签证需在入境前生效且有效至 ${formatCnDate(iso)}` : '签证有效期未覆盖本次行程';
    }
    case 'authorization.binding':
      return '签证未绑定当前所选护照';
    case 'authorization.purpose':
    case 'purpose.in':
      return '该签证不适用于当前出行目的';
    case 'authorization.issuer':
      return '签证签发国不符合该路径要求';
    case 'authorization.scope':
      return '签证适用地区不包含当前目的地';
    case 'authorization.remaining': {
      const m = check.message.match(/(\d+)\s*个月/);
      return m ? `入境时签证剩余有效期需不少于 ${m[1]} 个月` : '签证剩余有效期不足';
    }
    case 'authorization.issued-validity': {
      const m = check.message.match(/(\d+)\s*个月/);
      return m ? `签证总有效期需超过 ${m[1]} 个月` : '需补充签证签发日期以核验总有效期';
    }
    case 'authorization.first-entry':
      return '需在签证规定截止日前完成首次入境';
    case 'authorization.entries':
      if (check.message.includes('已用于此前入境')) return '这张单次签证已用于此前入境';
      if (check.message.includes('多次')) return '需要有效多次入境签证';
      return '签证已无可用入境次数';
    default:
      return cleanText(check.message);
  }
}

export function buildEntryView(
  path: EvaluatedPath | undefined,
  state: string | undefined,
  allSources: readonly PolicySourceRef[],
  quotaUsage?: QuotaUsage | null,
): EntryView {
  if (!path) {
    return {
      restriction: null,
      stayLimit: null,
      policyDeadline: null,
      quotaNotice: null,
      blockers: [],
      blockerGroups: { doc: [], auth: [], other: [] },
      confirmations: [],
      preparations: [],
      details: [],
      sources: [],
    };
  }

  const checks = path.conditions ?? [];
  const notes = path.notes ?? [];

  // 1. Confirmations (interactive checkboxes)
  const confirmations: EntryConfirmationItem[] = [];
  const seenConfirm = new Set<string>();
  for (const check of checks) {
    if (check.input?.kind !== 'confirmation') continue;
    const key = check.input.code;
    if (seenConfirm.has(key)) continue;
    seenConfirm.add(key);
    confirmations.push({
      condition: check,
      label: cleanText(check.message),
      checked: check.state === 'pass',
    });
  }

  // 2. Stay limit (take strictest limit if multiple stay.limit exist)
  const stayChecks = checks.filter((c) => c.code === 'stay.limit');
  const failedStay = stayChecks.find((c) => c.state === 'fail' || c.state === 'unknown');
  const passStayDays = stayChecks
    .filter((c) => c.state === 'pass')
    .map((c) => extractDays(c.message))
    .filter((d): d is number => d !== null);
  const stayLimit =
    !failedStay && passStayDays.length > 0 ? `最多停留 ${Math.min(...passStayDays)} 天` : null;

  // 3. Quota silent check: silent when passing with comfortable headroom; dynamic warning when close; blocker when failed
  const quotaCheck = checks.find((c) => c.code === 'stay.quota');
  let quotaNotice: string | null = null;
  let quotaDetail: string | null = null;
  if (quotaCheck && quotaCheck.state === 'pass') {
    if (quotaUsage) {
      const prefix = formatQuotaWindow(quotaUsage.windowKind, quotaUsage.windowValue);
      const remaining = quotaUsage.maxDays - quotaUsage.usedDays;
      const nearLimit =
        quotaUsage.hasPrior &&
        (quotaUsage.usedDays >= Math.ceil(quotaUsage.maxDays * 0.65) || remaining <= 15);
      if (nearLimit) {
        quotaNotice = `${prefix}将累计停留 ${quotaUsage.usedDays} 天（上限 ${quotaUsage.maxDays} 天）`;
      } else {
        quotaDetail = `${prefix}累计不超过 ${quotaUsage.maxDays} 天`;
      }
    } else {
      const max = extractDays(quotaCheck.message);
      if (max) quotaDetail = `滚动周期内累计不超过 ${max} 天`;
    }
  }

  // 4. Blockers: only non-passing checks, with duplicate document.valid merged to the strictest date
  const blockers: string[] = [];
  const blockerGroups = { doc: [] as string[], auth: [] as string[], other: [] as string[] };
  const seenBlockers = new Set<string>();
  const addBlocker = (code: string, text: string | null) => {
    if (!text || seenBlockers.has(text)) return;
    seenBlockers.add(text);
    blockers.push(text);
    if (code.startsWith('document.')) blockerGroups.doc.push(text);
    else if (code.startsWith('authorization.')) blockerGroups.auth.push(text);
    else blockerGroups.other.push(text);
  };

  const failingDocValid = checks.filter(
    (c) => c.code === 'document.valid' && (c.state === 'fail' || c.state === 'unknown'),
  );
  if (failingDocValid.length > 0) {
    const strictest = [...failingDocValid].sort((a, b) => {
      const da = extractIsoDate(a.message) ?? '';
      const db = extractIsoDate(b.message) ?? '';
      return db.localeCompare(da);
    })[0];
    addBlocker(strictest.code, formatBlocker(strictest, quotaUsage));
  }

  for (const check of checks) {
    if (check.code === 'document.valid') continue;
    if (check.input?.kind === 'confirmation') continue;
    if (check.state === 'pass') continue;
    if (check.state === 'not_applicable' && check.code !== 'document.applicable') continue;
    addBlocker(check.code, formatBlocker(check, quotaUsage));
  }

  // 5. Policy deadline (temporary waiver end date)
  const deadline = extractPolicyDeadline(notes);
  const policyDeadline =
    deadline && !checks.some((c) => c.code === 'policy.window' && c.state !== 'pass')
      ? deadline.label
      : null;

  // 6. Restriction (for permit states like HK/MO/TW)
  const restriction =
    state === 'permit' && path.credentialRequirement?.description
      ? cleanText(path.credentialRequirement.description)
      : null;

  // 7. Split notes into Preparations (front-and-center) vs Details (collapsed), removing duplicates
  const preparations: string[] = [];
  const details: string[] = [];
  const seenNotes = new Set<string>();

  if (quotaDetail) details.push(quotaDetail);

  for (const note of notes) {
    const cleaned = cleanText(note.text);
    if (!cleaned || cleaned === restriction || seenNotes.has(cleaned)) continue;
    if (deadline && note.text === deadline.matchedNoteText) {
      // If the note only mentions the deadline and nothing else, skip it
      const stripped = cleaned
        .replace(/(?:临时措施|免签措施|政策|免签)至\s*\d{4}年\d{1,2}月\d{1,2}日[；，,\s]*/g, '')
        .trim();
      if (!stripped || isRedundantWithConfirmations(stripped, confirmations)) continue;
    }
    if (quotaCheck && QUOTA_DUPLICATE_RE.test(cleaned)) continue;
    if (
      checks.some((c) => c.code === 'document.valid' && c.state === 'pass') &&
      PASSPORT_VALIDITY_NOTE_RE.test(cleaned)
    ) {
      continue;
    }
    if (isRedundantWithConfirmations(cleaned, confirmations)) continue;
    seenNotes.add(cleaned);

    if (note.prominent || PREPARATION_RE.test(cleaned)) {
      preparations.push(cleaned);
    } else {
      details.push(cleaned);
    }
  }

  // 8. Official references (clean titles without middle dot)
  const matchedSources = allSources.filter((s) => path.sourceIds.includes(s.id));
  const official = matchedSources.filter((s) => s.kind === 'official');
  const chosenSources = (official.length ? official : matchedSources).map((s) => ({
    id: s.id,
    title: cleanText(s.title),
    url: s.url,
  }));

  return {
    restriction,
    stayLimit,
    policyDeadline,
    quotaNotice,
    blockers,
    blockerGroups,
    confirmations,
    preparations,
    details,
    sources: chosenSources,
  };
}
