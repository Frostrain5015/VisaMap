import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Star,
  BookUser,
  Check,
  ChevronRight,
  CircleUserRound,
  CreditCard,
  FileText,
  LogOut,
  MapPin,
  Plus,
  X,
} from 'lucide-react';
import { PointSearch, PointFields } from './pointPicker.jsx';
import { region } from './resources.jsx';
import { cart, cityIndex, hasMultipleCities, lookup, primaryCity, siteKey } from './catalog.jsx';
import {
  colors,
  dat,
  day,
  DEFAULT_TRIP_ID,
  FlagImg,
  initial,
  labels,
  match,
  profiles,
  shortName,
  toggleItem,
} from './shared.jsx';
import { anchors } from './geometry.jsx';
import { range, trim } from './briefing.jsx';
import { icon, Icon } from './art.jsx';
import { LocalPrint } from './places.jsx';
import { PassportDocumentsTab, VisaSubModule } from './wallet.jsx';
import { allDestinations } from '../destinations.ts';
import { addDays } from '../domain.ts';

const buildStop = (code, start, end, id, poi = null, cityId = primaryCity[code]) => {
  const t = cityIndex.get(cityId);
  return {
    id,
    code,
    start,
    end,
    ...(t
      ? cart(t, null)
      : {
          city: shortName(code),
          lng: anchors.get(code)?.[0] || 0,
          lat: anchors.get(code)?.[1] || 0,
        }),
    poi,
  };
};

function Dates({ s, e, update, past = false, visit = false }) {
  return (
    <div className="dates">
      {[
        [s, visit ? '抵达日期' : '入境日期'],
        [e, visit ? '离开日期' : '离境日期'],
      ].map(([d, l], i) => (
        <label key={l}>
          {l}
          <input
            aria-label={l}
            type="date"
            id={i ? 'end' : 'start'}
            value={d}
            min="1900-01-01"
            max={past ? day : '2100-12-31'}
            required
            onChange={(v) => update(i, v.target.value)}
          />
        </label>
      ))}
    </div>
  );
}

const MODAL_TITLES = {
  wallet: '证件与签证',
  tools: '支付工具',
  add: '加入行程',
  edit: '编辑站点',
  history: '补录旅迹',
  editTrip: '编辑旅迹',
  convert: '确认到访并归档',
  remove: '移除站点',
  removeTrip: '删除旅迹',
  newJourney: '新建行程',
  renameJourney: '重命名行程',
  deleteJourney: '删除行程',
  account: '个人中心',
  choose: '选择目的地',
  chooseHistory: '选择目的地',
  legend: '地图图例',
  exit: '退出登录',
};

const MODAL_PRIMARY_LABELS = {
  wallet: '应用',
  tools: '保存',
  add: '加入行程',
  edit: '保存修改',
  history: '保存旅迹',
  editTrip: '保存修改',
  convert: '确认并归档',
  remove: '移除',
  removeTrip: '删除记录',
  newJourney: '创建行程',
  renameJourney: '保存名称',
  deleteJourney: '删除行程',
  exit: '退出',
};

const DANGER_MODALS = new Set(['remove', 'removeTrip', 'deleteJourney', 'exit']);
const PAYMENT_TOOLS = ['Visa', 'Mastercard', '银联', '支付宝', '微信支付'];
const LEGEND_STATES = [
  'free',
  'owned',
  'arrival',
  'required',
  'pending',
  'unknown',
  'fail',
  'home',
  'permit',
  'eta',
  'excluded',
];

function Modal({ a }) {
  const { kind, code: c, sub } = a.modal,
    t = a.current,
    editing = kind === 'edit' || kind === 'convert' || kind === 'editTrip',
    past = kind === 'convert' || kind === 'history' || kind === 'editTrip';

  const [targetTripId, setTargetTripId] = useState(
    () => (kind === 'edit' ? t?.tripId : null) || a.activeTripId || DEFAULT_TRIP_ID,
  );
  const [newTripName, setNewTripName] = useState('');
  const [journeyName, setJourneyName] = useState(() =>
    kind === 'renameJourney' ? a.tripList.find((j) => j.id === a.activeTripId)?.name || '' : '',
  );

  const stopsInTarget = useMemo(
    () => a.allLine.filter((x) => (x.tripId || DEFAULT_TRIP_ID) === targetTripId),
    [a.allLine, targetTripId],
  );
  const last = targetTripId === '__new__' ? null : stopsInTarget.at(-1);

  const start = editing
    ? t.start
    : past
      ? addDays(day, -5)
      : last
        ? addDays(last.end, 1)
        : addDays(day, 1);
  const end = editing ? t.end : past ? day : addDays(start, 2);

  const [s, ss] = useState(start),
    [e, se] = useState(end),
    [ids, setIds] = useState(a.query.ids),
    [expires, setExpires] = useState(a.query.expires || {}),
    [includeVisas, setIncludeVisas] = useState(a.query.include),
    [walletTab, setWalletTab] = useState(sub === 'visas' ? 'visas' : 'docs'),
    [filter, change] = useState(''),
    [tools, setTools] = useState(a.tools),
    [doc, choose] = useState((editing && t?.doc) || a.query.ids[0]);

  const pending = a.status === 'saving';
  const ref = useRef(null);
  useLayoutEffect(() => {
    const d = ref.current;
    d.showModal();
    return () => d.close();
  }, []);

  const title = kind === 'art' ? (a.place?.sites[a.poi]?.[0] ?? a.place?.name) : MODAL_TITLES[kind];
  const point = a.modal.point ?? (editing && t.cityId == null ? t : null);
  const [pointCode, setPointCode] = useState(point?.code || '');
  const [pointName, setPointName] = useState(point?.city || '');
  const key = point ? pointCode : c || t?.code;
  const same = kind === 'add' && last?.code === key;
  const [continuing, setContinuing] = useState(same);
  const multiple = kind === 'convert' && a.segment?.visits.length > 1;
  const initialCityId =
    a.modal.cityId ??
    (editing ? t?.cityId : a.sel === key ? a.place?.id : null) ??
    primaryCity[key];
  const [pickedCityId, setPickedCityId] = useState(initialCityId);
  const [cityPicking, setCityPicking] = useState(false);
  const [cityQuery, setCityQuery] = useState('');
  const canPickCity =
    !point && ['add', 'edit', 'history', 'editTrip'].includes(kind) && hasMultipleCities(key);
  const loc = point ? null : cityIndex.get(pickedCityId);
  const cityChoices = useMemo(
    () => (canPickCity && cityPicking ? lookup(cityQuery, key, true) : []),
    [canPickCity, cityPicking, cityQuery, key],
  );
  const savedSpotsHere = useMemo(() => {
    if (kind !== 'add' || !loc?.sites) return [];
    return loc.sites
      .map((site, idx) => ({ site, idx }))
      .filter(({ idx }) => a.favs.includes(siteKey(loc, idx)));
  }, [kind, loc, a.favs]);
  const [pickedPoi, setPickedPoi] = useState(() =>
    editing ? (t?.poi ?? null) : a.sel === key && loc?.id === a.place?.id ? a.poi : null,
  );
  const chooseCity = (cityObj) => {
    setPickedCityId(cityObj.id);
    setCityPicking(false);
    setCityQuery('');
    if (cityObj.id !== loc?.id) setPickedPoi(null);
  };

  const selectList = allDestinations
    .filter(
      (d) =>
        !d.parentCode &&
        (match(d, filter) ||
          region[d.code]?.[0].includes(filter) ||
          region[d.code]?.[1].toLowerCase().includes(filter.toLowerCase())),
    )
    .sort((l, r) => Number(!!region[r.code]) - Number(!!region[l.code]));

  const i = kind === 'edit' ? stopsInTarget.findIndex((k) => k.id === t.id) : stopsInTarget.length;
  const err =
    kind === 'wallet'
      ? !ids.length
        ? '至少选择一张证件'
        : ''
      : kind === 'newJourney' || kind === 'renameJourney'
        ? !journeyName.trim()
          ? '请输入行程名称'
          : ''
        : !s || !e
          ? '补全日期'
          : s > e
            ? '离境日期早于入境日期'
            : past && e > day
              ? '实际停留不能晚于今天'
              : !past && targetTripId !== '__new__' && i > 0 && s < stopsInTarget[i - 1]?.end
                ? '入境日期早于上一站离境日'
                : !past && kind === 'edit' && e > stopsInTarget[i + 1]?.start
                  ? '离境日期晚于下一站入境日'
                  : '';

  const send = () => {
    if (pending) return;
    if (kind === 'wallet') {
      a.setQuery({
        ids,
        expires: Object.fromEntries(Object.entries(expires).filter(([, date]) => date)),
        include: includeVisas,
        trip: a.query.trip ?? initial.trip,
      });
      a.close();
      if (a.list) a.catalog('all');
      return;
    }
    if (kind === 'tools') {
      a.setTools(tools);
      a.close();
      return;
    }
    if (kind === 'remove') return a.erase(t);
    if (kind === 'removeTrip') return a.eraseTrip(t);
    if (kind === 'newJourney') return a.createJourney(journeyName);
    if (kind === 'renameJourney') return a.renameJourney(a.activeTripId, journeyName);
    if (kind === 'deleteJourney') return a.deleteJourney(a.activeTripId);
    if (kind === 'exit') return a.logout();
    if (kind === 'editTrip') {
      const updated = point
        ? { ...t, city: pointName.trim(), start: s, end: e, doc }
        : loc
          ? { ...t, ...cart(loc, null), start: s, end: e, doc, poi: undefined }
          : { ...t, start: s, end: e, doc };
      return a.updateTrip(updated);
    }

    const row = point
      ? {
          id: editing ? t.id : crypto.randomUUID(),
          code: key,
          city: pointName.trim(),
          lng: point.lng,
          lat: point.lat,
          start: s,
          end: e,
        }
      : buildStop(key, s, e, editing ? t.id : crypto.randomUUID(), pickedPoi, loc?.id);
    if (editing) row.entryId = t.entryId;
    if (same && continuing && last) row.entryId = last.entryId || last.id;
    if (past) {
      a.commit({ ...row, doc }, kind === 'convert');
    } else {
      if (targetTripId !== '__new__') row.tripId = targetTripId;
      a.save(
        row,
        kind === 'edit',
        targetTripId === '__new__'
          ? newTripName || (pointName.trim().slice(0, 55) || loc?.name || shortName(key)) + '行程'
          : '',
      );
    }
  };

  const destinations = kind.startsWith('choose') && (
    <>
      {' '}
      {lookup(filter, null, true).map(({ t: cityItem }) => (
        <button
          type="button"
          key={cityItem.id}
          className="row"
          onClick={() => a.show(kind === 'choose' ? 'add' : 'history', cityItem.code, cityItem.id)}
        >
          <FlagImg code={cityItem.code} />
          {cityItem.name}
          <div className="grow" />
          <small>{trim(shortName(cityItem.code))}</small>
          {icon(Plus, 16)}
        </button>
      ))}
      {selectList.map((d) => (
        <button
          type="button"
          key={d.code}
          className="row"
          onClick={() => a.show(kind === 'choose' ? 'add' : 'history', d.code)}
        >
          <FlagImg code={d.code} />
          {trim(shortName(d.code))}
          <div className="grow" />
          {hasMultipleCities(d.code) && <small>{region[d.code]?.[0] || ''}</small>}
          {icon(Plus, 16)}
        </button>
      ))}
      {kind === 'chooseHistory' && !selectList.length && !lookup(filter, null, true).length && (
        <p className="empty">未找到目的地</p>
      )}
    </>
  );
  const primary = MODAL_PRIMARY_LABELS[kind];
  const hasDates = ['add', 'edit', 'history', 'editTrip', 'convert'].includes(kind);
  const adjust = (idx, v) => {
    if (!idx && same && last && v > addDays(last.end, 1)) setContinuing(false);
    if (idx) se(v);
    else {
      ss(v);
      if (v && e && e < v) se(v);
    }
  };

  return (
    <dialog
      className={kind === 'art' ? 'geoLightbox' : ''}
      ref={ref}
      aria-label={title}
      onCancel={(ev) => {
        ev.preventDefault();
        a.close();
      }}
      onClick={(ev) => {
        if (ev.target === ref.current) a.close();
      }}
    >
      <form
        aria-busy={pending}
        onSubmit={(ev) => {
          ev.preventDefault();
          if (primary) send();
        }}
      >
        <header>
          <h2>{title}</h2>
          <Icon
            symbol={X}
            label="关闭"
            action={(ev) => {
              ev.preventDefault();
              a.close();
            }}
          />
        </header>
        <div className="dialogbody" inert={pending || undefined}>
          {kind === 'add' && pickedPoi != null && loc && (
            <div className="row">
              {icon(MapPin)}
              {loc.sites[pickedPoi]?.[0]}
            </div>
          )}
          {kind === 'art' && (
            <div className="zoomArt">
              <LocalPrint t={a.place} spot={a.place.sites[a.poi]} />
            </div>
          )}
          {kind === 'wallet' && (
            <>
              <div className="tabs walletTabs">
                <button
                  type="button"
                  className={walletTab === 'docs' ? 'on' : ''}
                  aria-pressed={walletTab === 'docs'}
                  onClick={() => setWalletTab('docs')}
                >
                  护照证件
                </button>
                <button
                  type="button"
                  className={walletTab === 'visas' ? 'on' : ''}
                  aria-pressed={walletTab === 'visas'}
                  onClick={() => setWalletTab('visas')}
                >
                  已有签证
                  {(a.visas ?? []).length > 0 && <small>{a.visas.length}</small>}
                </button>
              </div>
              {walletTab === 'docs' ? (
                <PassportDocumentsTab
                  ids={ids}
                  setIds={setIds}
                  expires={expires}
                  setExpires={setExpires}
                />
              ) : (
                <VisaSubModule
                  a={a}
                  ids={ids}
                  include={includeVisas}
                  setInclude={setIncludeVisas}
                />
              )}
            </>
          )}
          {kind === 'tools' &&
            PAYMENT_TOOLS.map((x) => (
              <label className="choice" key={x}>
                {x}
                <input
                  type="checkbox"
                  checked={tools.includes(x)}
                  onChange={() => setTools(toggleItem(tools, x))}
                />
              </label>
            ))}
          {kind === 'account' && (
            <>
              <label className="choice">
                出发前一天站内提醒
                <input
                  type="checkbox"
                  checked={a.reminders}
                  onChange={(e) => a.setReminders(e.target.checked)}
                />
              </label>
              <div className="identity">
                {icon(CircleUserRound, 34)}
                <b>我的账号</b>
                <small>{dat(day)}</small>
              </div>
              {[
                [BookUser, '证件与签证', 'wallet'],
                [CreditCard, '支付工具', 'tools'],
                [FileText, '法律声明', 'law'],
                [LogOut, '退出登录', 'exit'],
              ].map(([I, l, k]) => (
                <button
                  key={k}
                  type="button"
                  className="row"
                  onClick={() => (k === 'law' ? a.legal() : a.show(k))}
                >
                  {icon(I)}
                  {l}
                  <div className="grow" />
                  {icon(ChevronRight, 16)}
                </button>
              ))}
            </>
          )}
          {kind === 'legend' &&
            LEGEND_STATES.map((z) => (
              <div className="row" key={z}>
                <i className="chip" style={{ background: colors[z] }} />
                {labels[z]}
              </div>
            ))}
          {kind.startsWith('choose') && (
            <>
              {kind === 'choose' ? (
                <PointSearch query={filter} change={change} pick={a.pickPoint}>
                  {destinations}
                </PointSearch>
              ) : (
                <>
                  <input
                    className="lookup"
                    aria-label="搜索目的地"
                    type="search"
                    placeholder="搜索国家或城市"
                    value={filter}
                    onChange={(ev) => change(ev.target.value)}
                  />
                  {destinations}
                </>
              )}
            </>
          )}
          {kind === 'remove' && <p>从当前行程移除{trim(t.city)}，不影响已走过记录</p>}
          {kind === 'removeTrip' && (
            <p>删除{trim(t.city)}的已走过记录，同时重算受影响的累计停留额度</p>
          )}
          {kind === 'deleteJourney' && (
            <p>
              删除行程「{a.tripList.find((j) => j.id === a.activeTripId)?.name}」及其所有未出发站点
            </p>
          )}
          {(kind === 'newJourney' || kind === 'renameJourney') && (
            <label className="field">
              行程名称
              <input
                type="text"
                maxLength={60}
                placeholder="例如 五一关西之旅"
                value={journeyName}
                onChange={(ev) => setJourneyName(ev.target.value)}
                required
              />
            </label>
          )}
          {point && !multiple && (
            <PointFields
              point={point}
              name={pointName}
              rename={setPointName}
              code={key}
              changeCode={
                editing
                  ? null
                  : (code) => {
                      setPointCode(code);
                      setContinuing(last?.code === code);
                    }
              }
            />
          )}
          {hasDates && !point && (
            <div className="identity">
              <FlagImg code={key} />
              <div className="grow">
                <b>{multiple ? shortName(key) : (loc?.name ?? trim(shortName(key)))}</b>
                {past && <small>实际停留</small>}
              </div>
              {canPickCity && (
                <button
                  type="button"
                  className="link"
                  onClick={() => setCityPicking((open) => !open)}
                >
                  {cityPicking ? '收起' : '更换城市'}
                </button>
              )}
            </div>
          )}
          {canPickCity && cityPicking && (
            <div className="cityPicker">
              <input
                className="lookup"
                type="search"
                aria-label="搜索该国城市"
                placeholder={'搜索' + shortName(key) + '城市'}
                value={cityQuery}
                onChange={(ev) => setCityQuery(ev.target.value)}
              />
              <div className="cityOptions">
                {cityChoices.map(({ t: item }) => (
                  <button
                    key={item.id}
                    type="button"
                    className={item.id === pickedCityId ? 'cityOption on' : 'cityOption'}
                    onClick={() => chooseCity(item)}
                  >
                    <b>{item.name}</b>
                    {item.en && item.en !== item.name && <small>{item.en}</small>}
                  </button>
                ))}
                {!cityChoices.length && <p className="empty">没有匹配的城市</p>}
              </div>
            </div>
          )}
          {kind === 'add' && a.tripList.length > 0 && (
            <label className="field">
              加入行程
              <select value={targetTripId} onChange={(ev) => setTargetTripId(ev.target.value)}>
                {a.tripList.map((j) => (
                  <option key={j.id} value={j.id}>
                    {j.name}
                  </option>
                ))}
                <option value="__new__">新建一趟行程</option>
              </select>
            </label>
          )}
          {kind === 'add' && targetTripId === '__new__' && (
            <label className="field">
              新行程名称
              <input
                type="text"
                maxLength={60}
                placeholder={(loc?.name || shortName(key)) + '行程'}
                value={newTripName}
                onChange={(ev) => setNewTripName(ev.target.value)}
              />
            </label>
          )}
          {kind === 'add' && savedSpotsHere.length > 0 && (
            <div className="savedPicker">
              <span>关联本城收藏景点</span>
              <div className="savedChips">
                {savedSpotsHere.map(({ site, idx }) => {
                  const active = pickedPoi === idx;
                  return (
                    <button
                      key={idx}
                      type="button"
                      className={active ? 'chipBtn on' : 'chipBtn'}
                      onClick={() => setPickedPoi(active ? null : idx)}
                    >
                      {active ? icon(Check, 13) : icon(Star, 13)}
                      {site[0]}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          {same && last && (
            <label className="choice">
              与上一站{last.city}同一次入境
              <input
                type="checkbox"
                checked={continuing}
                onChange={() => setContinuing(!continuing)}
              />
            </label>
          )}
          {multiple
            ? a.segment.visits.map((v) => (
                <div className="row" key={v.id}>
                  {v.city}
                  <div className="grow" />
                  {range(v.start, v.end)}
                </div>
              ))
            : hasDates && (
                <>
                  <Dates
                    visit={kind === 'add' || kind === 'edit'}
                    s={s}
                    e={e}
                    update={adjust}
                    past={past}
                  />
                  {!!err && <p className="warn">{err}</p>}
                </>
              )}
          {past && (
            <label className="choice">
              使用证件
              <select value={doc} onChange={(ev) => choose(ev.target.value)}>
                {profiles.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        {primary && (
          <div className="actions">
            <button
              type="submit"
              aria-live="polite"
              disabled={
                pending ||
                (point && (!pointName.trim() || !key)) ||
                (!!err && kind !== 'wallet') ||
                (kind === 'wallet' && !ids.length)
              }
              className={'primary ' + (DANGER_MODALS.has(kind) ? 'danger' : '')}
            >
              {pending ? (
                <>
                  <i className="spin" />
                  保存中
                </>
              ) : (
                primary
              )}
            </button>
          </div>
        )}
      </form>
    </dialog>
  );
}

export { Modal };
