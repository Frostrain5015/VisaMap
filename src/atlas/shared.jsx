/**
 * 图集公共工具与状态快照适配层：
 * 提供日期格式化、目的地检索匹配、连续行程分段聚合以及评估结果到地图着色状态的映射。
 */
import { regionNames } from '../regionNames.ts';
import { addDays } from '../atlasHelpers.ts';
import { allDestinations, flagCodeFor, regionalDestinations } from '../destinationDirectory.ts';
import { RES } from './resources.jsx';
import { summarizePaths, pathPriority } from '../entryPresentation.ts';
import { icon } from './art.jsx';
import { Globe2 } from 'lucide-react';
const DEFAULT_TRIP_ID = 'default-trip';
const toggleItem = (arr, v) => (arr.includes(v) ? arr.filter((z) => z !== v) : [...arr, v]);
const day = new Date().toLocaleDateString('sv-SE');
const profiles = [
  { name: '居民身份证', id: 'id-cn', issuer: 'CN', type: 'idcard', domesticOnly: true },
  { name: '中国护照', id: 'passport-cn', issuer: 'CN', type: 'ordinary' },
  { name: '港澳通行证', id: 'permit', issuer: 'CN', type: 'hkmo' },
];
const initial = {
  ids: ['id-cn', 'passport-cn'],
  expires: {},
  include: true,
  trip: { purpose: 'tourism', startsOn: addDays(day, 1), endsOn: addDays(day, 7) },
};
const isDomestic = (code) => code === 'CN';
function defaultDocFor(code, selectedIds = initial.ids) {
  if (code === 'CN') return 'id-cn';
  if ((code === 'HK' || code === 'MO') && selectedIds.includes('permit')) return 'permit';
  if (selectedIds.includes('passport-cn')) return 'passport-cn';
  return selectedIds.find((id) => id !== 'id-cn') || 'passport-cn';
}
function queryArchive(query) {
  const passports = profiles
    .filter((p) => !p.domesticOnly && query.ids.includes(p.id))
    .map((p) => ({ ...p, expiresOn: query.expires?.[p.id] }));
  if (!passports.length || passports.some((p) => !p.expiresOn)) return null;
  return {
    version: 1,
    passports,
    visas: [],
    selectedPassportIds: passports.map((p) => p.id),
    defaultPassportId: passports[0].id,
    includeVisas: query.include,
    trip: query.trip,
    reminders: { enabled: false, days: [] },
  };
}
function entryGroups(stops) {
  const groups = new Map();
  for (const t of stops) {
    const base = t.entryId || t.id;
    const k = t.tripId ? t.tripId + ':' + base : base;
    let group = groups.get(k);
    if (!group) {
      group = { ...t, entryId: base, visits: [] };
      groups.set(k, group);
    }
    group.visits.push(t);
    if (t.start < group.start) group.start = t.start;
    if (t.end > group.end) group.end = t.end;
  }
  return [...groups.values()];
}
const colors = {
  free: '#8ed1b7',
  owned: '#3baca0',
  required: '#f2e1cc',
  unknown: '#e4e8e4',
  home: '#faf7ed',
  excluded: '#dedfdf',
  pending: '#f6c477',
  eta: '#d8cbea',
  arrival: '#b7cbea',
  permit: '#eac091',
  fail: '#e3c5c4',
  visited: '#649c89',
  origin: '#9c6b43',
};
const labels = {
  free: '免签',
  owned: '签证可用',
  required: '需签证',
  unknown: '暂无数据',
  home: '国内',
  pending: '待确认',
  eta: '需电子授权',
  arrival: '落地签',
  permit: '需许可',
  fail: '未通过',
  excluded: '不适用',
  visited: '已到访',
  origin: '常驻地',
};
const countries = new Map(allDestinations.map((d) => [d.code, d]));
const regionalChildrenByParent = new Map();
for (const child of regionalDestinations) {
  if (!child.parentCode) continue;
  if (!regionalChildrenByParent.has(child.parentCode))
    regionalChildrenByParent.set(child.parentCode, []);
  regionalChildrenByParent.get(child.parentCode).push(child);
}
const find = (c) => countries.get(c),
  flagURL = (c) => RES.flags[flagCodeFor(c)],
  nameOf = (c) => regionNames.get(c) ?? find(c)?.name ?? c;
const shortName = (c) =>
  ({
    CN: '中国',
    KR: '韩国',
    KP: '朝鲜',
    GB: '英国',
    US: '美国',
    AE: '阿联酋',
    SCH: '申根区',
    SCHENGEN: '申根区',
    'DK-GL-FO': '丹麦及格陵兰法罗',
  })[c] || nameOf(c);
const within = (n, a, b) => Math.max(a, Math.min(b, n));
const dat = (s) => s.replaceAll('-', '.'),
  span = (a, b) =>
    a.slice(0, 4) === b.slice(0, 4) ? dat(a) + ' — ' + dat(b).slice(5) : dat(a) + ' — ' + dat(b);
const match = (d, q) =>
  q.trim() === '中国'
    ? d.code === 'CN'
    : [nameOf(d.code), d.name, d.english, d.code, ...(d.aliases || [])]
        .join(' ')
        .toLowerCase()
        .includes(q.trim().toLowerCase());
const conditionalLabels = {
  'journey.hk-transit': '条件免签',
  'journey.mo-transit': '条件免签',
  'journey.ph-airport': '指定机场免签',
  'journey.uy-entry': '指定口岸免签',
  'journey.jeju-direct': '直达免签',
  'journey.phu-quoc': '岛内免签',
  'journey.pn-entry': '同船抵离免签',
};
function pathInfo(list, data) {
  const s = summarizePaths(list, data);
  const p = list.filter((a) => a.enabled).sort((a, b) => pathPriority(a) - pathPriority(b))[0];
  const state =
    s.status === 'unknown'
      ? s.documentApplicable === false
        ? 'excluded'
        : p?.state === 'conditionally_available'
          ? 'pending'
          : p?.state === 'not_applicable'
            ? 'fail'
            : 'unknown'
      : s.status === 'evisa'
        ? 'required'
        : ['study', 'business', 'work', 'visit'].includes(s.status)
          ? 'owned'
          : s.status;
  const missing = p?.conditions.filter((c) => c.state === 'unknown') ?? [];
  let label = state === 'permit' ? p?.credentialRequirement?.name : undefined;
  if (s.status === 'evisa') label = '电子签证';
  if (state === 'pending' && p.kind === 'visa_free' && missing.length === 1) {
    label = conditionalLabels[missing[0].code];
    if (missing[0].code === 'policy.window') label = '政策期外';
  }
  return { p, list, state, title: s.label, label: label ?? labels[state] ?? s.label };
}
function snapshot(query, result) {
  const data = queryArchive(query);
  const selected = profiles.filter((d) => query.ids.includes(d.id));
  if (!data || !result)
    return {
      pending: !!data,
      rows: new Map(),
      stats: { reachableIds: [], addedIds: [] },
      quotas: [],
      stopQuotas: {},
      selected,
      data,
      issuers: selected.map((d) => d.issuer),
    };
  const exclude = new Set([
    ...allDestinations.filter((d) => d.parentCode).map((d) => d.code),
    ...selected.map((d) => d.issuer),
  ]);
  const baselineIds = result.baselineIds.filter((id) => !exclude.has(id));
  const reachableIds = result.results
    .filter((d) => d.suggestedPathId && !exclude.has(d.destinationId))
    .map((d) => d.destinationId);
  const stats = {
    baselineIds,
    reachableIds,
    addedIds: reachableIds.filter((id) => !baselineIds.includes(id)),
  };
  const rows = new Map(result.results.map((d) => [d.destinationId, pathInfo(d.paths, data)]));
  for (const [parentCode, children] of regionalChildrenByParent) {
    const parentRow = rows.get(parentCode);
    if (!parentRow || parentRow.state === 'free' || parentRow.state === 'owned') continue;
    const exemptChildren = children
      .map((ch) => ({ child: ch, row: rows.get(ch.code) }))
      .filter(
        ({ row }) =>
          row && (row.state === 'free' || (row.state === 'pending' && row.p?.kind === 'visa_free')),
      );
    if (exemptChildren.length) {
      rows.set(parentCode, {
        ...parentRow,
        partialFree: true,
        listLabel: '部分免签',
        listState: 'partial',
        exemptChildren: exemptChildren.map(({ child, row }) => ({
          code: child.code,
          name: child.name,
          label: row.label,
          stayDays: row.p?.stayDays ?? null,
        })),
      });
    }
  }
  return {
    rows,
    stats,
    quotas: result.quotas ?? [],
    stopQuotas: result.stopQuotas ?? {},
    selected,
    data,
    issuers: selected.map((d) => d.issuer),
  };
}
function FlagImg({ code }) {
  return flagURL(code) ? <img className="flag" src={flagURL(code)} alt="" /> : icon(Globe2, 20);
}
function DocCover({ type }) {
  if (RES.docs[type]) return <img className="docThumb" src={RES.docs[type]} alt="" />;
  return (
    <span className="docBadge idcard" aria-hidden="true">
      ID
    </span>
  );
}
const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const small = () => matchMedia('(max-width: 760px)').matches;

export {
  DEFAULT_TRIP_ID,
  toggleItem,
  initial,
  isDomestic,
  defaultDocFor,
  small,
  reduce,
  snapshot,
  queryArchive,
  entryGroups,
  find,
  pathInfo,
  within,
  shortName,
  colors,
  labels,
  profiles,
  day,
  flagURL,
  nameOf,
  match,
  regionalChildrenByParent,
  FlagImg,
  DocCover,
  dat,
  span,
};
