import { addDays } from '../domain.ts';
import { allDestinations, flagCodeFor } from '../destinations.ts';
import { RES, bundle } from './resources.jsx';
import { summarizePaths, pathPriority } from '../entryPresentation.ts';
import { migrateArchiveV1 } from '../model/migrate.ts';
import { calculateSnapshot } from '../engine/snapshot.ts';
import { summarizeMobility } from '../mobility.ts';
import { icon } from './art.jsx';
import { Globe2 } from 'lucide-react';
const day = new Date().toLocaleDateString('sv-SE');
const profiles = [
  { name: '中国护照', id: 'passport-cn', issuer: 'CN', type: 'ordinary' },
  { name: '香港特区护照', id: 'passport-hk', issuer: 'HK', type: 'hksar' },
  { name: '港澳通行证', id: 'permit', issuer: 'CN', type: 'hkmo' },
];
const initial = {
  ids: ['passport-cn'],
  expires: {},
  include: false,
  trip: { purpose: 'tourism', startsOn: addDays(day, 1), endsOn: addDays(day, 7) },
};
function queryArchive(query) {
  const passports = profiles
    .filter((p) => query.ids.includes(p.id))
    .map((p) => ({ ...p, expiresOn: query.expires?.[p.id] }));
  if (passports.some((p) => !p.expiresOn)) return null;
  return {
    version: 1,
    passports,
    visas: [],
    selectedPassportIds: query.ids,
    defaultPassportId: query.ids[0],
    includeVisas: false,
    trip: query.trip,
    reminders: { enabled: false, days: [] },
  };
}
function entryGroups(stops) {
  const groups = new Map();
  for (const t of stops) {
    const k = t.entryId || t.id;
    let group = groups.get(k);
    if (!group) {
      group = { ...t, entryId: k, visits: [] };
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
  origin: '#d9b779',
};
const labels = {
  free: '免签',
  owned: '签证可用',
  required: '需签证',
  unknown: '暂无数据',
  home: '签发地',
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
const find = (c) => countries.get(c),
  flagURL = (c) => RES.flags[flagCodeFor(c)],
  nameOf = (c) => find(c)?.name ?? c;
const shortName = (c) =>
  ({
    HK: '香港',
    MO: '澳门',
    CN: '中国',
    KR: '韩国',
    KP: '朝鲜',
    GB: '英国',
    US: '美国',
    AE: '阿联酋',
  })[c] || nameOf(c);
const within = (n, a, b) => Math.max(a, Math.min(b, n));
const dat = (s) => s.replaceAll('-', '.'),
  span = (a, b) =>
    a.slice(0, 4) === b.slice(0, 4) ? dat(a) + ' — ' + dat(b).slice(5) : dat(a) + ' — ' + dat(b);
const match = (d, q) =>
  [d.name, d.english, d.code, ...(d.aliases || [])]
    .join(' ')
    .toLowerCase()
    .includes(q.trim().toLowerCase());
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
  return { p, list, state, title: s.label, label: labels[state] ?? s.label };
}
function snapshot(query, stays, facts) {
  const data = queryArchive(query);
  const selected = profiles.filter((d) => query.ids.includes(d.id));
  if (!data)
    return {
      rows: new Map(),
      stats: { reachableIds: [], addedIds: [] },
      selected,
      data,
      issuers: selected.map((d) => d.issuer),
    };
  const arc = migrateArchiveV1(data);
  arc.facts = facts;
  arc.stays = entryGroups(stays).map((t) => ({
    id: t.id,
    travelerId: 'traveler-primary',
    jurisdictionId: t.code,
    status: t.start > day ? 'planned' : 'actual',
    kind: 'visit',
    entryOn: t.start,
    exitOn: t.end,
    documentId: t.doc ?? 'passport-cn',
  }));
  const dest = bundle.destinations.map((d) => d.id),
    exclude = new Set([
      ...allDestinations.filter((d) => d.parentCode).map((d) => d.code),
      ...selected.map((d) => d.issuer),
    ]);
  const result = calculateSnapshot(bundle, arc, dest, query.ids);
  const baseRes = calculateSnapshot(
    bundle,
    {
      ...arc,
      authorizations: [],
      preferences: { ...arc.preferences, includeAuthorizations: false },
    },
    dest,
    query.ids,
  );
  const stats = summarizeMobility(baseRes, result, exclude);
  const rows = new Map(result.results.map((d) => [d.destinationId, pathInfo(d.paths, data)]));
  return { rows, stats, selected, data, issuers: selected.map((d) => d.issuer) };
}
function FlagImg({ code }) {
  return flagURL(code) ? <img className="flag" src={flagURL(code)} alt="" /> : icon(Globe2, 20);
}
const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const small = () => matchMedia('(max-width: 760px)').matches;
const dateText = (q) => span(q.trip.startsOn, q.trip.endsOn);

export {
  initial,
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
  FlagImg,
  dat,
};
