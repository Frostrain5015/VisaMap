/**
 * 中国外交部海外安全提醒与出境预警分级表：
 * 按红色极高风险、橙色高风险、黄色谨慎前往三级映射，供行前综合助手实时标示红/黄预警。
 */
// 中国外交部领事服务网（cs.mfa.gov.cn）海外安全风险等级参考
// level: 'red' = 红色极高风险（暂勿前往，最高等级）
// level: 'orange' = 橙色高风险（谨慎前往）
// level: 'yellow' = 黄色中风险（注意安全）

const MFA_ADVISORIES = {
  // 红色极高风险：暂勿前往（最高等级）
  IR: {
    level: 'red',
    label: '暂勿前往',
    grade: '红色极高风险',
    publishedAt: '2026-10-18',
    summary: '地区局势高度紧张，安全风险极高，外交部提醒中国公民近期暂勿前往。',
  },
  SY: {
    level: 'red',
    label: '暂勿前往',
    grade: '红色极高风险',
    publishedAt: '2026-09-12',
    summary: '当地武装冲突与安全动荡持续，外交部提醒中国公民暂勿前往。',
  },
  YE: {
    level: 'red',
    label: '暂勿前往',
    grade: '红色极高风险',
    publishedAt: '2026-08-25',
    summary: '当地战事与安全形势严峻，外交部提醒中国公民暂勿前往。',
  },
  PS: {
    level: 'red',
    label: '暂勿前往',
    grade: '红色极高风险',
    publishedAt: '2026-10-08',
    summary: '巴以局势高度动荡，存在严重武装冲突风险，外交部提醒暂勿前往。',
  },
  IL: {
    level: 'red',
    label: '暂勿前往',
    grade: '红色极高风险',
    publishedAt: '2026-10-08',
    summary: '地区军事冲突与安全局势复杂严峻，外交部提醒暂勿前往高风险地区。',
  },
  LB: {
    level: 'red',
    label: '暂勿前往',
    grade: '红色极高风险',
    publishedAt: '2026-10-02',
    summary: '黎以边境及周边安全风险极高，外交部提醒暂勿前往。',
  },
  IQ: {
    level: 'red',
    label: '暂勿前往',
    grade: '红色极高风险',
    publishedAt: '2026-09-20',
    summary: '当地安全形势复杂严峻，部分地区存在恐袭与武装冲突风险，外交部提醒暂勿前往高风险省份。',
  },
  AF: {
    level: 'red',
    label: '暂勿前往',
    grade: '红色极高风险',
    publishedAt: '2026-08-15',
    summary: '当地安全局势动荡且恐袭风险高发，外交部提醒中国公民暂勿前往。',
  },
  UA: {
    level: 'red',
    label: '暂勿前往',
    grade: '红色极高风险',
    publishedAt: '2026-11-05',
    summary: '军事冲突持续，安全形势严峻，外交部提醒中国公民暂勿前往。',
  },
  SD: {
    level: 'red',
    label: '暂勿前往',
    grade: '红色极高风险',
    publishedAt: '2026-09-28',
    summary: '当地武装冲突持续且人道局势严峻，外交部提醒暂勿前往。',
  },
  SS: {
    level: 'red',
    label: '暂勿前往',
    grade: '红色极高风险',
    publishedAt: '2026-09-01',
    summary: '当地安全与治安形势严峻，外交部提醒暂勿前往。',
  },
  LY: {
    level: 'red',
    label: '暂勿前往',
    grade: '红色极高风险',
    publishedAt: '2026-08-19',
    summary: '当地政局与安全形势动荡，外交部提醒暂勿前往。',
  },
  SO: {
    level: 'red',
    label: '暂勿前往',
    grade: '红色极高风险',
    publishedAt: '2026-07-30',
    summary: '恐怖袭击与武装冲突频发，外交部提醒中国公民暂勿前往。',
  },
  HT: {
    level: 'red',
    label: '暂勿前往',
    grade: '红色极高风险',
    publishedAt: '2026-10-11',
    summary: '帮派暴力活动猖獗，社会秩序严重失控，外交部提醒暂勿前往。',
  },
  CF: {
    level: 'red',
    label: '暂勿前往',
    grade: '红色极高风险',
    publishedAt: '2026-08-06',
    summary: '武装团体活动频繁，安全风险极高，外交部提醒暂勿前往。',
  },
  ML: {
    level: 'red',
    label: '暂勿前往',
    grade: '红色极高风险',
    publishedAt: '2026-09-14',
    summary: '恐袭及绑架案件频发，安全形势持续恶化，外交部提醒暂勿前往。',
  },
  NE: {
    level: 'red',
    label: '暂勿前往',
    grade: '红色极高风险',
    publishedAt: '2026-08-22',
    summary: '政局动荡且边境恐袭风险高发，外交部提醒暂勿前往。',
  },
  BF: {
    level: 'red',
    label: '暂勿前往',
    grade: '红色极高风险',
    publishedAt: '2026-08-11',
    summary: '安全形势持续严峻，恐袭风险高，外交部提醒暂勿前往。',
  },
  CD: {
    level: 'red',
    label: '暂勿前往',
    grade: '红色极高风险',
    publishedAt: '2026-10-24',
    summary: '东部等地区武装冲突与治安风险极高，外交部提醒暂勿前往高风险省份。',
  },
  SZ: {
    level: 'red',
    label: '暂勿前往',
    grade: '红色极高风险',
    publishedAt: '2026-09-05',
    summary: '当地社会治安风险高，针对外国人的犯罪活动频发，外交部提醒暂勿前往。',
  },

  // 橙色高风险：谨慎前往
  MM: {
    level: 'orange',
    label: '谨慎前往',
    grade: '橙色高风险',
    publishedAt: '2026-11-12',
    summary: '部分地区武装冲突频发且电诈治安风险突出，外交部提醒谨慎前往并远离北部高风险区。',
  },
  PK: {
    level: 'orange',
    label: '谨慎前往',
    grade: '橙色高风险',
    publishedAt: '2026-10-29',
    summary: '部分地区面临恐袭与局部安全威胁，外交部提醒谨慎前往并避开俾路支省、开普省等高风险区。',
  },
  PW: {
    level: 'orange',
    label: '谨慎前往',
    grade: '橙色高风险',
    publishedAt: '2026-08-03',
    summary: '当地涉水及针对游客的治安风险较高，医疗搜救条件有限，外交部提醒谨慎前往。',
  },
  NG: {
    level: 'orange',
    label: '谨慎前往',
    grade: '橙色高风险',
    publishedAt: '2026-10-16',
    summary: '部分州治安形势严峻且绑架抢劫频发，外交部提醒谨慎前往并避开北部高风险州。',
  },
  CM: {
    level: 'orange',
    label: '谨慎前往',
    grade: '橙色高风险',
    publishedAt: '2026-09-09',
    summary: '西南、西北及极北大区安全风险突出，外交部提醒谨慎前往并远离冲突区域。',
  },
  ET: {
    level: 'orange',
    label: '谨慎前往',
    grade: '橙色高风险',
    publishedAt: '2026-09-25',
    summary: '局部地区安全局势不稳，外交部提醒谨慎前往并避开高风险州。',
  },
  MZ: {
    level: 'orange',
    label: '谨慎前往',
    grade: '橙色高风险',
    publishedAt: '2026-11-01',
    summary: '北部局部地区存在恐袭与治安风险，外交部提醒谨慎前往。',
  },
  BI: {
    level: 'orange',
    label: '谨慎前往',
    grade: '橙色高风险',
    publishedAt: '2026-07-18',
    summary: '当地安全与社会治安形势复杂，外交部提醒谨慎前往。',
  },
  TD: {
    level: 'orange',
    label: '谨慎前往',
    grade: '橙色高风险',
    publishedAt: '2026-08-29',
    summary: '边境及局部地区存在武装冲突与治安风险，外交部提醒谨慎前往。',
  },
  PG: {
    level: 'orange',
    label: '谨慎前往',
    grade: '橙色高风险',
    publishedAt: '2026-10-04',
    summary: '社会治安形势严峻，盗抢案件多发，外交部提醒谨慎前往。',
  },
  CO: {
    level: 'orange',
    label: '谨慎前往',
    grade: '橙色高风险',
    publishedAt: '2026-09-17',
    summary: '部分省份治安形势严峻且武装团伙活动活跃，外交部提醒谨慎前往。',
  },
  EC: {
    level: 'orange',
    label: '谨慎前往',
    grade: '橙色高风险',
    publishedAt: '2026-10-21',
    summary: '多地涉黑暴力犯罪频发，治安形势复杂，外交部提醒谨慎前往。',
  },
  VE: {
    level: 'orange',
    label: '谨慎前往',
    grade: '橙色高风险',
    publishedAt: '2026-09-30',
    summary: '当地治安与社会形势复杂，外交部提醒谨慎前往。',
  },
  MX: {
    level: 'orange',
    label: '谨慎前往',
    grade: '橙色高风险',
    publishedAt: '2026-11-08',
    summary: '部分州帮派治安形势严峻，外交部提醒谨慎前往并加强安全防范。',
  },
  PE: {
    level: 'orange',
    label: '谨慎前往',
    grade: '橙色高风险',
    publishedAt: '2026-10-12',
    summary: '部分地区社会治安及示威风险较高，外交部提醒谨慎前往。',
  },
  AO: {
    level: 'orange',
    label: '谨慎前往',
    grade: '橙色高风险',
    publishedAt: '2026-08-14',
    summary: '社会治安形势复杂，盗抢案件多发，外交部提醒谨慎前往。',
  },
  DZ: {
    level: 'orange',
    label: '谨慎前往',
    grade: '橙色高风险',
    publishedAt: '2026-07-26',
    summary: '南部及边境部分省份安全风险较高，外交部提醒谨慎前往。',
  },

  // 黄色中风险：注意安全
  ZA: {
    level: 'yellow',
    label: '注意安全',
    grade: '黄色中风险',
    publishedAt: '2026-11-15',
    summary: '社会治安形势较复杂，盗抢案件多发，出行需结伴并避免夜间单独外出。',
  },
  BR: {
    level: 'yellow',
    label: '注意安全',
    grade: '黄色中风险',
    publishedAt: '2026-10-27',
    summary: '部分大城市街头盗抢案件较多，出行需妥善保管财物并避开治安薄弱区域。',
  },
  KE: {
    level: 'yellow',
    label: '注意安全',
    grade: '黄色中风险',
    publishedAt: '2026-09-22',
    summary: '部分边境区域存在安全风险，大城市需留意财物安全与夜间出行安全。',
  },
  PH: {
    level: 'yellow',
    label: '注意安全',
    grade: '黄色中风险',
    publishedAt: '2026-11-18',
    summary: '需远离南部棉兰老岛等局部高风险区域，并留意日常治安与涉水安全。',
  },
  KH: {
    level: 'yellow',
    label: '注意安全',
    grade: '黄色中风险',
    publishedAt: '2026-11-21',
    summary: '需高度警惕高薪招聘与电诈陷阱，选择正规渠道出行与住宿。',
  },
  LA: {
    level: 'yellow',
    label: '注意安全',
    grade: '黄色中风险',
    publishedAt: '2026-11-10',
    summary: '需警惕北部特区电诈风险，出行注意交通安全并保管好证件财物。',
  },
  TH: {
    level: 'yellow',
    label: '注意安全',
    grade: '黄色中风险',
    publishedAt: '2026-11-04',
    summary: '泰南北大年、也拉、陶公府等地存在局部安全风险，常规旅游区请注意涉水与交通安全。',
  },
};

const MFA_URL = 'https://cs.mfa.gov.cn/';

const SHORT_GRADE_BY_LEVEL = {
  red: '极高风险',
  orange: '高风险',
  yellow: '中风险',
};

function getMfaAdvisory(code) {
  if (!code) return null;
  const item =
    MFA_ADVISORIES[code] ?? (code.includes('-') ? MFA_ADVISORIES[code.split('-')[0]] : null);
  if (!item) return null;
  return {
    ...item,
    shortGrade: SHORT_GRADE_BY_LEVEL[item.level] || item.grade,
    severity: item.level === 'red' ? 'red' : 'yellow',
    url: MFA_URL,
  };
}

export { MFA_ADVISORIES, getMfaAdvisory, MFA_URL };
