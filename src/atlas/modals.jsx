import { Connections, MailPreferences } from './connections.jsx';
/**
 * 应用弹窗容器（Modal）：
 * 承载行程新增/编辑/转化、分组管理、个人中心（我的信息/通知设置）、支付工具与地图图例等二级对话框。
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  Star,
  BookUser,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleUserRound,
  CreditCard,
  ExternalLink,
  FileText,
  Home,
  IdCard,
  LogOut,
  Mail,
  MapPin,
  Plug,
  X,
} from 'lucide-react';
import {
  cart,
  cityIndex,
  hasMultipleCities,
  primaryCity,
  regionCity,
  siteKey,
} from './catalog.jsx';
import {
  colors,
  dat,
  day,
  defaultDocFor,
  find,
  FlagImg,
  initial,
  isDomestic,
  labels,
  profiles,
  shortName,
  toggleItem,
} from './shared.jsx';
import { anchors } from './geometry.jsx';
import { range, trim } from './briefing.jsx';
import { icon, Icon } from './art.jsx';
import { LocalPrint, Locator } from './places.jsx';
import { PassportDocumentsTab, VisaSubModule } from './wallet.jsx';
import { TripDateRangePicker, hasTripOverlap } from './dateRangePicker.jsx';
import { addDays } from '../atlasHelpers.ts';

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

const MODAL_TITLES = {
  wallet: '证件与签证',
  tools: '支付工具',
  add: '添加到行程',
  edit: '编辑行程',
  history: '补录旅迹',
  editTrip: '编辑旅迹',
  convert: '确认到访并归档',
  remove: '移除行程',
  removeTrip: '删除旅迹',
  newGroup: '新建分组',
  renameGroup: '重命名分组',
  deleteGroup: '解散分组',
  account: '个人中心',
  profile: '我的信息',
  notifications: '通知设置',
  connections: '管理 Agent 连接',
  legend: '地图图例',
  exit: '退出登录',
};

const MODAL_PRIMARY_LABELS = {
  wallet: '应用',
  tools: '保存',
  add: '添加到行程',
  edit: '保存修改',
  history: '保存旅迹',
  editTrip: '保存修改',
  convert: '确认并归档',
  remove: '移除',
  removeTrip: '删除记录',
  newGroup: '创建分组',
  renameGroup: '保存名称',
  deleteGroup: '解散分组',
  exit: '退出',
};

const DANGER_MODALS = new Set(['remove', 'removeTrip', 'deleteGroup', 'exit']);
const ACCOUNT_HUB_MODALS = new Set([
  'account',
  'profile',
  'notifications',
  'connections',
  'wallet',
  'tools',
]);
const ACCOUNT_MODAL_DEPTH = {
  account: 0,
  profile: 1,
  notifications: 1,
  connections: 1,
  wallet: 2,
  tools: 2,
};
const PAYMENT_TOOLS = ['Visa / Mastercard', '银联', '支付宝', '微信支付'];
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
  const { kind, code: c, sub, draft } = a.modal,
    t = a.current,
    editing = kind === 'edit' || kind === 'convert' || kind === 'editTrip',
    past = kind === 'convert' || kind === 'history' || kind === 'editTrip';

  const modalGroupId = a.modal.groupId || a.activeGroupId || '';
  const [targetGroupId, setTargetGroupId] = useState(() =>
    draft?.targetGroupId !== undefined
      ? draft.targetGroupId
      : kind === 'edit'
        ? t?.tripId && a.validGroupIds?.has(t.tripId)
          ? t.tripId
          : ''
        : a.activeGroupId || '',
  );
  const [newGroupName, setNewGroupName] = useState(() => draft?.newGroupName ?? '');
  const [reminderDays, setReminderDays] = useState(() =>
    draft?.reminderDays != null
      ? draft.reminderDays
      : editing && t?.id
        ? Number(a.stopReminders?.[t.id] || 0)
        : 0,
  );
  const [groupName, setGroupName] = useState(() =>
    kind === 'renameGroup' ? a.groupList?.find((g) => g.id === modalGroupId)?.name || '' : '',
  );
  const [pickedMemberIds, setPickedMemberIds] = useState([]);

  const stopsInTarget = useMemo(
    () =>
      targetGroupId && targetGroupId !== '__new__'
        ? a.allLine.filter((x) => x.tripId === targetGroupId)
        : [],
    [a.allLine, targetGroupId],
  );
  const last = stopsInTarget.at(-1) ?? null;

  const start =
    draft?.start ??
    (editing ? t.start : past ? addDays(day, -5) : last ? addDays(last.end, 1) : addDays(day, 1));
  const end = draft?.end ?? (editing ? t.end : past ? day : addDays(start, 2));

  const [s, ss] = useState(start),
    [e, se] = useState(end),
    [ids, setIds] = useState(a.query.ids),
    [expires, setExpires] = useState(a.query.expires || {}),
    [includeVisas, setIncludeVisas] = useState(a.query.include),
    [walletTab, setWalletTab] = useState(sub === 'visas' ? 'visas' : 'docs'),
    [tools, setTools] = useState(a.tools),
    [doc, choose] = useState(
      draft?.doc ?? ((editing && t?.doc) || defaultDocFor(c || t?.code, a.query.ids)),
    );

  const pending = a.status === 'saving';
  const ref = useRef(null);
  const bodyRef = useRef(null);
  const prevKindRef = useRef(kind);
  const [returnTarget, setReturnTarget] = useState(null);
  const [slideDir, setSlideDir] = useState(0);
  const [avatarFailed, setAvatarFailed] = useState(false);

  useLayoutEffect(() => {
    const d = ref.current;
    d.showModal();
    return () => d.close();
  }, []);

  useEffect(() => {
    const prev = prevKindRef.current;
    if (prev !== kind) {
      const prevDepth = ACCOUNT_MODAL_DEPTH[prev] ?? 0;
      const nextDepth = ACCOUNT_MODAL_DEPTH[kind] ?? 0;
      setSlideDir(nextDepth > prevDepth ? 1 : nextDepth < prevDepth ? -1 : 0);
      if (prev === 'profile' && (kind === 'wallet' || kind === 'tools')) {
        setReturnTarget('profile');
      } else if (kind === 'profile' || kind === 'notifications' || kind === 'connections') {
        setReturnTarget('account');
      } else {
        setReturnTarget(null);
      }
      if (kind === 'wallet') {
        setIds(a.query.ids);
        setExpires(a.query.expires || {});
        setIncludeVisas(a.query.include);
        setWalletTab(sub === 'visas' ? 'visas' : 'docs');
      } else if (kind === 'tools') {
        setTools(a.tools);
      }
      if (bodyRef.current) bodyRef.current.scrollTop = 0;
      prevKindRef.current = kind;
    }
  }, [kind, sub, a.query.ids, a.query.expires, a.query.include, a.tools]);

  const title = MODAL_TITLES[kind];
  const key = c || t?.code;
  const countryCode = find(key)?.parentCode || key;
  const domestic = isDomestic(countryCode);
  const same = kind === 'add' && !domestic && last?.code === key;
  const [continuing, setContinuing] = useState(same);
  const multiple = kind === 'convert' && a.segment?.visits.length > 1;
  const initialCityId =
    a.modal.cityId ??
    (editing ? t?.cityId : a.sel === countryCode ? a.place?.id : null) ??
    regionCity(key)?.id ??
    primaryCity[countryCode] ??
    null;
  const canPickCity = ['add', 'edit', 'history', 'editTrip'].includes(kind);
  const loc = initialCityId != null ? cityIndex.get(initialCityId) : null;
  const savedSpotsHere = useMemo(() => {
    if (kind !== 'add' || !loc?.sites) return [];
    return loc.sites
      .map((site, idx) => ({ site, idx }))
      .filter(({ idx }) => a.favs.includes(siteKey(loc, idx)));
  }, [kind, loc, a.favs]);
  const [pickedPoi, setPickedPoi] = useState(() =>
    draft
      ? draft.cityId === initialCityId
        ? draft.pickedPoi
        : null
      : editing
        ? (t?.poi ?? null)
        : a.sel === countryCode && loc?.id === a.place?.id
          ? a.poi
          : null,
  );
  const openCitySwitch = () =>
    a.startCitySelect({
      purpose:
        kind === 'edit'
          ? 'editPlan'
          : kind === 'editTrip'
            ? 'editHistory'
            : kind === 'history'
              ? 'history'
              : 'plan',
      filterCode: hasMultipleCities(countryCode) ? countryCode : '',
      returnModal: {
        kind,
        code: key,
        cityId: initialCityId,
        draft: {
          start: s,
          end: e,
          doc,
          targetGroupId,
          newGroupName,
          reminderDays,
          pickedPoi,
          cityId: initialCityId,
        },
      },
    });

  const occupiedStops = useMemo(() => {
    const excludeId = editing ? t?.id : null;
    const pool = past ? a.trips : [...a.allLine, ...a.trips];
    return pool.filter((item) => item && item.id !== excludeId && item.start && item.end);
  }, [editing, t?.id, past, a.allLine, a.trips]);

  const missingExpiryDoc =
    kind === 'wallet'
      ? profiles.find((p) => !p.domesticOnly && ids.includes(p.id) && !expires[p.id])
      : null;
  const requiresCity = ['add', 'edit', 'history', 'editTrip'].includes(kind);
  const validatesDates = requiresCity || kind === 'convert';
  const err =
    kind === 'wallet'
      ? !ids.length
        ? '至少选择一张证件'
        : missingExpiryDoc
          ? '请填写' + missingExpiryDoc.name + '有效期'
          : ''
      : kind === 'newGroup' || kind === 'renameGroup'
        ? !groupName.trim()
          ? '请输入分组名称'
          : ''
        : (kind === 'add' || kind === 'edit') && targetGroupId === '__new__' && !newGroupName.trim()
          ? '请输入分组名称'
          : validatesDates
            ? requiresCity && !loc
              ? '请选择具体城市'
              : !s
                ? '请选择出发日期'
                : !e
                  ? '请选择离开日期'
                  : s > e
                    ? domestic
                      ? '离开日期早于抵达日期'
                      : '离境日期早于入境日期'
                    : past && e > day
                      ? '实际停留不能晚于今天'
                      : hasTripOverlap(s, e, occupiedStops)
                        ? '所选日期与其他行程重叠'
                        : ''
            : '';

  const send = () => {
    if (pending) return;
    if (kind === 'wallet') {
      const normalizedIds = ids.includes('id-cn') ? ids : ['id-cn', ...ids];
      a.setQuery({
        ids: normalizedIds,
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
    if (kind === 'newGroup') return a.createGroup(groupName, pickedMemberIds);
    if (kind === 'renameGroup') return a.renameGroup(modalGroupId, groupName);
    if (kind === 'deleteGroup') return a.dissolveGroup(modalGroupId);
    if (kind === 'exit') return a.logout();
    if (kind === 'editTrip') {
      if (!loc) return;
      return a.updateTrip({ ...t, ...cart(loc, null), start: s, end: e, doc, poi: undefined });
    }

    if (requiresCity && !loc) return;
    const row = buildStop(key, s, e, editing ? t.id : crypto.randomUUID(), pickedPoi, loc?.id);
    if (editing) {
      row.entryId = t.entryId;
      if (t.spots?.length) row.spots = t.spots;
    } else if (pickedPoi != null && loc?.sites?.[pickedPoi]) {
      const sp = loc.sites[pickedPoi];
      row.spots = [
        { id: crypto.randomUUID(), name: sp[0], lng: sp[3], lat: sp[4], poi: pickedPoi },
      ];
    }
    if (same && continuing && last) row.entryId = last.entryId || last.id;
    if (past) {
      a.commit({ ...row, doc }, kind === 'convert');
    } else {
      row.tripId = targetGroupId && targetGroupId !== '__new__' ? targetGroupId : null;
      row.reminderDays = Number(reminderDays || 0);
      a.save(row, kind === 'edit', targetGroupId === '__new__' ? newGroupName.trim() : '');
    }
  };

  const primary = MODAL_PRIMARY_LABELS[kind];
  const hasDates = ['add', 'edit', 'history', 'editTrip', 'convert'].includes(kind);
  const isAccountHub = ACCOUNT_HUB_MODALS.has(kind);
  const backTarget =
    kind === 'profile' || kind === 'notifications' || kind === 'connections'
      ? 'account'
      : returnTarget;
  const dialogClass = kind === 'art' ? 'geoLightbox' : isAccountHub ? 'accountModal' : '';

  return (
    <dialog
      className={dialogClass}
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
          <div className="modalHeadTitle">
            {backTarget && (
              <button
                type="button"
                className="modalBack"
                aria-label="返回上一级"
                title="返回上一级"
                onClick={() => a.show(backTarget)}
              >
                {icon(ChevronLeft, 20)}
              </button>
            )}
            <h2>{title}</h2>
          </div>
          <Icon
            symbol={X}
            label="关闭"
            action={(ev) => {
              ev.preventDefault();
              a.close();
            }}
          />
        </header>
        <div className="dialogbody" ref={bodyRef} inert={pending || undefined}>
          <div
            key={kind + ':' + (sub || '')}
            className={
              slideDir > 0
                ? 'modalViewInNext'
                : slideDir < 0
                  ? 'modalViewInBack'
                  : 'modalViewStatic'
            }
          >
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
                    setIds={setIds}
                    include={includeVisas}
                    setInclude={setIncludeVisas}
                  />
                )}
                {!!err && <p className="warn">{err}</p>}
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
                <div className="identity">
                  {a.account?.avatarUrl && !avatarFailed ? (
                    <img
                      className="identityAvatar"
                      src={a.account.avatarUrl}
                      alt=""
                      referrerPolicy="no-referrer"
                      onError={() => setAvatarFailed(true)}
                    />
                  ) : a.account?.username ? (
                    <span className="identityInitial" aria-hidden="true">
                      {a.account.username.trim().slice(0, 1).toUpperCase()}
                    </span>
                  ) : (
                    icon(CircleUserRound, 34)
                  )}
                  <b dir="auto">{a.account?.username || '我的账号'}</b>
                </div>
                <button type="button" className="row" onClick={() => a.show('profile')}>
                  {icon(IdCard)}
                  我的信息
                  <div className="grow" />
                  {a.homeCity ? (
                    <small>{a.homeCity.name}</small>
                  ) : (
                    <small className="docMissing">请设置常住地</small>
                  )}
                  {icon(ChevronRight, 16)}
                </button>
                <a
                  className="row"
                  href="https://frostrain.tech/dashboard"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {icon(ExternalLink)}
                  管理 Frost ID
                  <div className="grow" />
                  {icon(ChevronRight, 16)}
                </a>
                <button type="button" className="row" onClick={() => a.show('notifications')}>
                  {icon(Bell)}
                  通知设置
                  <div className="grow" />
                  {icon(ChevronRight, 16)}
                </button>
                <button type="button" className="row" onClick={() => a.show('connections')}>
                  {icon(Plug)}
                  管理 Agent 连接
                  <div className="grow" />
                  {icon(ChevronRight, 16)}
                </button>
                <button type="button" className="row" onClick={() => a.legal('terms')}>
                  {icon(FileText)}
                  用户协议与隐私政策
                  <div className="grow" />
                  {icon(ChevronRight, 16)}
                </button>
                <button type="button" className="row" onClick={() => a.show('exit')}>
                  {icon(LogOut)}
                  退出登录
                  <div className="grow" />
                  {icon(ChevronRight, 16)}
                </button>
              </>
            )}
            {kind === 'profile' && (
              <div className="profileSheet">
                <div className="homeCityBox">
                  <div className="row homeCityRow">
                    {icon(Home)}
                    <div className="grow">
                      <b>常住地</b>
                      <small className={a.homeCity ? '' : 'docMissing'}>
                        {a.homeCity
                          ? trim(shortName(a.homeCity.code)) + ' ' + a.homeCity.name
                          : '未设置，填写后用于地图标注与航线起点'}
                      </small>
                    </div>
                    <button
                      type="button"
                      className="link"
                      onClick={() =>
                        a.startCitySelect({
                          purpose: 'home',
                          returnModal: { kind: 'profile' },
                        })
                      }
                    >
                      {a.homeCity ? '更换' : '去设置'}
                    </button>
                  </div>
                </div>
                <button type="button" className="row" onClick={() => a.show('wallet')}>
                  {icon(BookUser)}
                  证件与签证
                  <div className="grow" />
                  {icon(ChevronRight, 16)}
                </button>
                <button type="button" className="row" onClick={() => a.show('tools')}>
                  {icon(CreditCard)}
                  支付工具
                  <div className="grow" />
                  {icon(ChevronRight, 16)}
                </button>
              </div>
            )}
            {kind === 'notifications' && <MailPreferences a={a} />}
            {kind === 'connections' && <Connections a={a} />}
            {kind === 'legend' &&
              LEGEND_STATES.map((z) => (
                <div className="row" key={z}>
                  <i className="chip" style={{ background: colors[z] }} />
                  {labels[z]}
                </div>
              ))}
            {kind === 'remove' && <p>移除{trim(t.city)}的计划行程，不影响已走过记录</p>}
            {kind === 'removeTrip' && (
              <p>删除{trim(t.city)}的已走过记录，同时重算受影响的累计停留额度</p>
            )}
            {kind === 'deleteGroup' && (
              <p>
                解散分组「{a.groupList?.find((g) => g.id === modalGroupId)?.name}
                」，组内行程将保留为独立行程
              </p>
            )}
            {(kind === 'newGroup' || kind === 'renameGroup') && (
              <>
                <label className="field">
                  分组名称
                  <input
                    type="text"
                    maxLength={60}
                    placeholder="例如 东南亚之旅"
                    value={groupName}
                    onChange={(ev) => setGroupName(ev.target.value)}
                    required
                  />
                </label>
                {kind === 'newGroup' && a.allLine.length > 0 && (
                  <div className="groupPickList">
                    <span className="groupPickTitle">编入该分组的行程（可选）</span>
                    {a.allLine.map((item) => (
                      <label key={item.id} className="choice">
                        <FlagImg code={item.code} />
                        <div className="grow">
                          <b>{trim(item.city)}</b>
                          <small>{range(item.start, item.end)}</small>
                        </div>
                        <input
                          type="checkbox"
                          checked={pickedMemberIds.includes(item.id)}
                          onChange={() => setPickedMemberIds(toggleItem(pickedMemberIds, item.id))}
                        />
                      </label>
                    ))}
                  </div>
                )}
              </>
            )}
            {hasDates && (
              <div className="identity">
                <FlagImg code={key} />
                <div className="grow">
                  <b>{multiple ? shortName(key) : (loc?.name ?? trim(shortName(key)))}</b>
                  {!multiple && !loc ? (
                    <small>请选择具体城市</small>
                  ) : past ? (
                    <small>实际停留</small>
                  ) : null}
                </div>
                {canPickCity && (
                  <button type="button" className="link" onClick={openCitySwitch}>
                    {loc ? '更换城市' : '选择城市'}
                  </button>
                )}
              </div>
            )}
            {(kind === 'add' || kind === 'edit') && (
              <label className="field">
                所属分组（可选）
                <select value={targetGroupId} onChange={(ev) => setTargetGroupId(ev.target.value)}>
                  <option value="">不分组（独立行程）</option>
                  {(a.groupList ?? []).map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                  <option value="__new__">+ 新建分组…</option>
                </select>
              </label>
            )}
            {(kind === 'add' || kind === 'edit') && targetGroupId === '__new__' && (
              <label className="field">
                分组名称
                <input
                  type="text"
                  maxLength={60}
                  placeholder="例如 东南亚之旅"
                  value={newGroupName}
                  onChange={(ev) => setNewGroupName(ev.target.value)}
                  required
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
                    <TripDateRangePicker
                      start={s}
                      end={e}
                      occupied={occupiedStops}
                      past={past}
                      startLabel={kind === 'add' || kind === 'edit' || domestic ? '出发' : '入境'}
                      endLabel={kind === 'add' || kind === 'edit' || domestic ? '离开' : '离境'}
                      onChange={(nextStart, nextEnd) => {
                        ss(nextStart);
                        se(nextEnd);
                        if (same && last && nextStart && nextStart > addDays(last.end, 1))
                          setContinuing(false);
                      }}
                    />
                    {!!err && <p className="warn">{err}</p>}
                  </>
                )}
            {(kind === 'add' || kind === 'edit') && (
              <label className="choice">
                <span>出发提醒</span>
                <select
                  value={String(reminderDays)}
                  onChange={(ev) => setReminderDays(Number(ev.target.value))}
                >
                  <option value="0">不提醒</option>
                  <option value="1">出发前 1 天</option>
                  <option value="3">出发前 3 天</option>
                  {reminderDays > 0 && ![1, 3, 7].includes(reminderDays) && (
                    <option value={reminderDays}>出发前 {reminderDays} 天</option>
                  )}
                  <option value="7">出发前 7 天</option>
                </select>
              </label>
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
        </div>
        {primary && (
          <div className="actions">
            <button
              type="submit"
              aria-live="polite"
              disabled={pending || !!err}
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
