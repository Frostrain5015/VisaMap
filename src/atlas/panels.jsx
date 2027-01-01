import { RES, region } from './resources.jsx';
import { direct, primaryCity, matchesDestination, cityIndex, cart, lookup, siteKey, cityData, features } from './catalog.jsx';
import {
  shortName,
  nameOf,
  FlagImg,
  find,
  day,
  entryGroups,
  initial,
  profiles,
  dat,
  colors,
  labels,
} from './shared.jsx';
import { anchors } from './geometry.jsx';
import { range, trim, Summary, SideTitle, Weather, Payments, Entry } from './briefing.jsx';
import { icon, Icon } from './art.jsx';
import {
  SlidersHorizontal,
  ArrowLeft,
  Search,
  X,
  ChevronDown,
  PanelLeftClose,
  ChevronRight,
  ChevronUp,
  Layers,
  BookmarkCheck,
  Bookmark,
  Pencil,
  Maximize,
  MapPin,
  Stamp,
  Compass,
  Plus,
  Trash2,
  ArrowRight,
  CalendarDays,
  Plane,
  CircleUserRound,
  BookUser,
  CreditCard,
  FileText,
  LogOut,
} from 'lucide-react';
import { allDestinations } from '../destinations.ts';
import { useMemo, default as React, useState, useRef, useLayoutEffect } from 'react';
import { Hero, posters } from './posters.jsx';
import { CityRow, LocalPrint, SiteNote } from './places.jsx';
import { daysBetween, addDays } from '../domain.ts';
const stop = (code, start, end, id, poi = null, cityId = primaryCity[code]) => {
  let t = cityIndex.get(cityId);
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
function DocBar({ a }) {
  const d = a.info.selected[0];
  return (
    <button className="doc" onClick={() => a.show('wallet')} aria-label="查询条件">
      <img src={RES.docs[d.type]} alt="" />
      <div className="grow">
        <b>{a.info.selected.length > 1 ? a.info.selected.length + ' 张证件' : d.name}</b>
        <small>{range(a.query.trip.startsOn, a.query.trip.endsOn)}</small>
      </div>
      {icon(SlidersHorizontal)}
    </button>
  );
}
function Explore({ a }) {
  const { info, q, list } = a;
  const all = allDestinations.filter((d) => q || !info.issuers.includes(d.code));
  const found = useMemo(() => (q.trim() ? lookup(q) : []), [q]);
  const items = all.filter((d) =>
    q
      ? matchesDestination(d, q)
      : list === 'extra'
        ? info.stats.addedIds.includes(d.code)
        : list === 'reach'
          ? info.stats.reachableIds.includes(d.code)
          : true,
  );
  return (
    <>
      <div className="top search">
        {list ? <Icon symbol={ArrowLeft} label="返回" action={a.back} /> : icon(Search, 20)}
        <input
          type="search"
          placeholder="搜索国家、城市或景点"
          aria-label="搜索国家、城市或景点"
          value={q}
          onChange={(e) => a.search(e.target.value)}
          onFocus={() => a.mobile && a.setStage(2)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing && (items[0] || found[0])) {
              if (
                items[0] &&
                (!found.length || [nameOf(items[0].code), shortName(items[0].code)].includes(q))
              )
                a.open(items[0].code);
              else a.goCity(found[0].t, found[0].i);
            }
          }}
        />
        {q ? <Icon label="清空搜索" symbol={X} action={() => a.search('')} /> : <kbd>/</kbd>}
        <Icon
          symbol={a.mobile ? ChevronDown : PanelLeftClose}
          label="收起面板"
          action={a.foldPanel}
        />
      </div>
      {!q && !list ? (
        <div className="explore body" ref={a.scroll}>
          <DocBar a={a} />
          {info.pending ? (
            <div className="totals" role="status">
              {a.failed ? '入境查询失败' : '正在查询入境条件'}
            </div>
          ) : !info.data ? (
            <div className="totals">
              <button onClick={() => a.show('wallet')}>
                填写证件有效期，查看可达目的地 {icon(ChevronRight, 15)}
              </button>
            </div>
          ) : (
            <div className="totals">
              <button onClick={() => a.catalog('reach')}>
                <strong>{info.stats.reachableIds.length}</strong>个目的地可达
                {icon(ChevronRight, 15)}
              </button>
              {info.stats.addedIds.length > 0 ? (
                <button className="link" onClick={() => a.catalog('extra')}>
                  签证新增 +{info.stats.addedIds.length}
                </button>
              ) : (
                <button className="link" onClick={() => a.show('wallet')}>
                  更换证件
                </button>
              )}
            </div>
          )}
          <button className="expandCities" onClick={() => a.setStage(2)}>
            城市探索 {icon(ChevronUp, 16)}
          </button>
          <section className="discover">
            <div className="deck">
              <button className="seeall" onClick={() => a.show('grid')}>
                {icon(Layers, 16)} 目的地海报
              </button>
              <button onClick={() => a.catalog('all')}>全部目的地 {icon(ChevronRight, 15)}</button>
            </div>
            <Hero a={a} />
            {posters
              .slice(1)
              .map((c) => (c === a.cover ? 'JP' : c))
              .map((c) => (
                <DestRow a={a} c={c} key={c} city />
              ))}
          </section>
        </div>
      ) : (
        <>
          <div className="deck inset">
            <h3>
              {q
                ? '搜索结果'
                : list === 'extra'
                  ? '签证新增'
                  : list === 'reach'
                    ? '可达目的地'
                    : '全部目的地'}
            </h3>
            <small>{items.length + found.length}</small>
          </div>
          <div className="body inset" key={q + list} ref={a.scroll}>
            {items.slice(0, q ? 5 : items.length).map((d) => (
              <DestRow a={a} key={d.code} c={d.code} />
            ))}
            {found.map(({ t, i }) => (
              <CityRow a={a} key={t.id + '-' + i} t={t} i={i} global />
            ))}
            {items.length || found.length ? null : <p className="empty">未找到匹配的目的地</p>}
          </div>
        </>
      )}
    </>
  );
}
function DestRow({ a, c, city }) {
  return (
    <button
      className="row"
      onClick={() => a.open(c)}
      onMouseEnter={() => a.lit(c, true)}
      onMouseLeave={() => a.lit(c, false)}
    >
      <FlagImg code={c} />
      <b>{trim(shortName(c))}</b>
      <div className="grow" />
      <Summary row={a.info.rows.get(c)} />
      {icon(ChevronRight, 14)}
    </button>
  );
}
function Fave({ a, c, i }) {
  const on = a.favs.includes(siteKey(a.place, i));
  return (
    <Icon
      symbol={on ? BookmarkCheck : Bookmark}
      label={(on ? '取消收藏' : '收藏') + a.place.sites[i][0]}
      active={on}
      cls={on ? 'marked' : ''}
      action={() => a.star(a.place, i)}
    />
  );
}
function Places({ a, c }) {
  const r = cityData(a.place);
  return (
    <div className="spots">
      {!r[10].length && <div className="empty">这座城市暂无精选景点</div>}
      {r[10].map(([name, area, kind], i) => (
        <div
          className="spot"
          key={name}
          onMouseEnter={() => a.atlas.current?.highlight('p' + i)}
          onMouseLeave={() => a.atlas.current?.highlight('')}
        >
          <button className="plain" aria-label={name} onClick={() => a.focus(i)}>
            <span className="spotNum">{String(i + 1).padStart(2, '0')}</span>
            <div>
              <b>{name}</b>
              <small>
                {area}　{kind}
              </small>
            </div>
          </button>
          <Fave a={a} c={c} i={i} />
        </div>
      ))}
    </div>
  );
}
function Detail({ a }) {
  const { sel: c, tab, poi, mode, current: t } = a,
    r = cityData(a.place),
    explore = mode === 'explore',
    log = mode === 'trip',
    s = t?.start ?? a.query.trip.startsOn,
    e = t?.end ?? a.query.trip.endsOn;
  const items = direct(c) && explore && !r?.[10]?.length
    ? ['入境', ...(r?.[4] ? ['支付'] : [])]
    : explore && r ? ['景点', '入境', '天气', '支付'] : r ? ['入境', '天气', '支付'] : ['入境'];
  const show = items.includes(tab) ? tab : items[0];
  const spot = r?.[10][poi],
    title = spot?.[0] ?? t?.city ?? (direct(c) ? shortName(c) : r?.[0] ?? shortName(c));
  const row = t ? (a.assessments.get(t.id) ?? a.info.rows.get(c)) : a.info.rows.get(c);
  return (
    <>
      <SideTitle
        name={spot ? r[0] : log ? '我的旅迹' : explore ? (direct(c) ? '探索' : shortName(c)) : '我的行程'}
        a={a}
        extra={
          spot ? (
            <Fave a={a} c={c} i={poi} />
          ) : t && !log ? (
            !t.recorded ? (
              <Icon label="编辑站点" symbol={Pencil} action={() => a.show('edit')} />
            ) : null
          ) : null
        }
      />
      <div className="body detail" key={c + poi} ref={a.scroll}>
        {(explore || log) && r && (
          <button
            className="scene"
            aria-label={a.place.art ? '打开目的地海报' : '放大位置图'}
            onClick={() => a.show(a.place.art === c ? 'gallery' : 'art')}
          >
            <LocalPrint t={a.place} spot={spot} />
            <div className="grain" />
            {icon(Maximize, 17)}
          </button>
        )}
        <div className="inset">
          <div className="locality">
            <FlagImg code={c} />
            <div>
              <h1>{trim(title)}</h1>
              <small>
                {spot
                  ? spot[1] + '　' + spot[2]
                  : log
                    ? s.slice(0, 4) + '年 ' + range(s, e)
                    : t
                      ? range(s, e)
                      : trim(direct(c) ? find(c)?.english : r?.[1] ?? find(c)?.english)}
              </small>
            </div>
            {explore && !spot && show !== '入境' && (
              <button className="link" onClick={() => a.changeTab('入境')}>
                <Summary row={row} />
                {icon(ChevronRight, 15)}
              </button>
            )}
          </div>
          {spot ? (
            <>
              <SiteNote a={a} spot={spot} />
              <div className="deck">
                <h3>{r[0]}的其他地点</h3>
              </div>
              {r[10].map(([name], i) =>
                i === poi ? null : (
                  <div className="spot" key={i}>
                    <button className="plain" onClick={() => a.focus(i)}>
                      {icon(MapPin, 17)}
                      {name}
                    </button>
                    <Fave a={a} c={c} i={i} />
                  </div>
                ),
              )}
            </>
          ) : log ? (
            <div className="stamp">
              <Stamp size={27} />
              <b>{shortName(c)}</b>
              <span>{daysBetween(s, e) + 1} 天</span>
            </div>
          ) : (
            <>
              {t && t.poi != null && a.place && (
                <button className="link inlineSite" onClick={() => a.goCity(a.place, t.poi)}>
                  {icon(MapPin, 16)}
                  {a.place.sites[t.poi]?.[0]}
                  {icon(ChevronRight, 14)}
                </button>
              )}
              {items.length > 1 && (
                <div className="tabs">
                  {items.map((k) => (
                    <button
                      key={k}
                      className={show === k ? 'on' : ''}
                      aria-pressed={show === k}
                      onClick={() => a.changeTab(k)}
                    >
                      {k}
                    </button>
                  ))}
                </div>
              )}
              <div className="async" data-kind={show} key={show + s + e + a.place?.id}>
                {show === '景点' ? (
                  <Places a={a} c={c} />
                ) : show === '天气' ? (
                  <Weather cityId={a.place?.id} start={s} end={e} />
                ) : show === '支付' ? (
                  <Payments a={a} r={r?.[4] ? r : null} c={c} />
                ) : (
                  <>
                    {a.segment?.visits.length > 1 && (
                      <div className="stayRange">
                        {shortName(c)}停留　{range(a.segment.start, a.segment.end)}
                      </div>
                    )}
                    <Entry a={a} row={row} stop={t} />
                  </>
                )}
              </div>
            </>
          )}
        </div>
      </div>
      <div className="actions">
        {log ? (
          <button
            className="light"
            onClick={() => (a.place ? a.goCity(a.place) : a.open(c, 'explore'))}
          >
            再去探索 {icon(Compass)}
          </button>
        ) : explore ? (
          <button className="primary" onClick={() => a.show('add', c)}>
            {icon(Plus)} 加入行程
          </button>
        ) : t.recorded ? (
          <>
            <Icon symbol={Trash2} label="移除站点" action={() => a.show('remove')} />
            <button className="light" onClick={() => a.openRecord(t.recorded)}>
              查看旅迹 {icon(ArrowRight)}
            </button>
          </>
        ) : (
          <>
            <Icon symbol={Trash2} label="移除站点" action={() => a.show('remove')} />
            {(a.segment?.end || t.end) <= day ? (
              <button className="primary" onClick={() => a.show('convert')}>
                {icon(Stamp)} 确认到访
              </button>
            ) : (
              <button className="light" onClick={() => a.show('edit')}>
                {icon(CalendarDays)} 调整日期
              </button>
            )}
          </>
        )}
      </div>
    </>
  );
}
function Plan({ a }) {
  const { line } = a;
  return (
    <>
      <SideTitle
        name="我的行程"
        a={a}
        extra={<Icon symbol={SlidersHorizontal} label="查询条件" action={() => a.show('wallet')} />}
      />
      <div className="body inset" ref={a.scroll}>
        <div className="routeIntro">
          <div>
            <strong>{line.length}</strong> 站<small>{entryGroups(line).length} 段停留</small>
          </div>
          {line.length > 0 && (
            <>
              <div className="routeglyph">
                <i />
                {icon(Plane, 19)}
                <i />
              </div>
              <small>{range(line[0].start, line.at(-1).end)}</small>
            </>
          )}
        </div>
        {line.map((t, i) => (
          <button key={t.id} className="station" onClick={() => a.open(t.code, 'plan', t.id)}>
            <span className="index">{i + 1}</span>
            <FlagImg code={t.code} />
            <div className="grow">
              <b>{trim(t.city)}</b>
              <small>{range(t.start, t.end)}</small>
              {t.poi != null && <small>{cityIndex.get(t.cityId)?.sites[t.poi]?.[0]}</small>}
            </div>
            {t.recorded ? (
              <span className="state">已到访</span>
            ) : i && t.entryId && t.entryId === (line[i - 1].entryId || line[i - 1].id) ? (
              <span className="state">境内</span>
            ) : (
              <Summary row={a.assessments.get(t.id)} />
            )}
            {icon(ChevronRight, 15)}
          </button>
        ))}
        {!line.length && <p className="empty">从地图选择第一站</p>}
      </div>
      <div className="actions">
        <button className="primary" onClick={() => a.show('choose')}>
          {icon(Plus)} 添加一站
        </button>
      </div>
    </>
  );
}
function Journeys({ a }) {
  const total = new Set(a.trips.map((t) => t.code)).size;
  return (
    <>
      <SideTitle name="我的旅迹" a={a} />
      <div className="body inset" ref={a.scroll}>
        <div className="routeIntro">
          <div>
            <strong>{total}</strong> 个国家或地区
          </div>
          <small>{entryGroups(a.trips).length} 次停留</small>
        </div>
        {a.trips.map((t, i) => (
          <React.Fragment key={t.id}>
            {(!i || t.start.slice(0, 4) !== a.trips[i - 1].start.slice(0, 4)) && (
              <h3 className="year">{t.start.slice(0, 4)}</h3>
            )}
            <button className="station" onClick={() => a.openRecord(t.id)}>
              <FlagImg code={t.code} />
              <div className="grow">
                <b>{trim(t.city)}</b>
                <small>{range(t.start, t.end)}</small>
              </div>
              <span>{daysBetween(t.start, t.end) + 1} 天</span>
              {icon(ChevronRight, 16)}
            </button>
          </React.Fragment>
        ))}
      </div>
      <div className="actions">
        <button className="primary" onClick={() => a.show('chooseHistory')}>
          {icon(Plus)} 记录旅行
        </button>
      </div>
    </>
  );
}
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
const includes = (arr, v) => (arr.includes(v) ? arr.filter((z) => z !== v) : [...arr, v]);
function Modal({ a }) {
  const { kind, code: c } = a.modal,
    t = a.current,
    editing = kind === 'edit' || kind === 'convert',
    past = kind === 'convert' || kind === 'history',
    last = a.line.at(-1);
  const start = editing
    ? t.start
    : past
      ? addDays(day, -5)
      : kind === 'wallet'
        ? a.query.trip.startsOn
        : last
          ? addDays(last.end, 1)
          : a.query.trip.startsOn;
  const end = editing
    ? t.end
    : past
      ? day
      : kind === 'wallet'
        ? a.query.trip.endsOn
        : addDays(start, 2);
  const [s, ss] = useState(start),
    [e, se] = useState(end),
    [ids, setIds] = useState(a.query.ids),
    [expires, setExpires] = useState(a.query.expires || {}),
    [filter, change] = useState(''),
    [tools, setTools] = useState(a.tools),
    [doc, choose] = useState(a.query.ids[0]);
  const pending = a.status === 'saving';
  const ref = useRef(null);
  useLayoutEffect(() => {
    let d = ref.current;
    d.showModal();
    return () => d.close();
  }, []);
  const title = {
    art: a.place?.name,
    wallet: '旅行证件',
    tools: '支付工具',
    add: '加入行程',
    edit: '编辑站点',
    history: '记录旅行',
    convert: '确认到访',
    remove: '移除站点',
    account: '个人中心',
    saved: '我的收藏',
    choose: '选择目的地',
    chooseHistory: '选择目的地',
    legend: '地图图例',
    exit: '退出登录',
  }[kind];
  const key = c || t?.code;
  const same = kind === 'add' && last?.code === key && !last?.recorded;
  const [continuing, setContinuing] = useState(same);
  const multiple = kind === 'convert' && a.segment?.visits.length > 1;
  const loc = cityIndex.get(
    a.modal.cityId ??
      (editing ? t?.cityId : a.sel === key ? a.place?.id : null) ??
      primaryCity[key],
  );
  const selectList = allDestinations
    .filter(
      (d) =>
        !d.parentCode &&
        (matchesDestination(d, filter) ||
          region[d.code]?.[0].includes(filter) ||
          region[d.code]?.[1].toLowerCase().includes(filter.toLowerCase())),
    )
    .sort((l, r) => Number(!!region[r.code]) - Number(!!region[l.code]));
  const i = editing ? a.line.findIndex((k) => k.id === t.id) : a.line.length;
  const err =
    !s || !e
      ? '补全日期'
      : s > e
        ? '离境日期早于入境日期'
        : past && e > day
          ? '实际停留不能晚于今天'
          : !past && kind !== 'wallet' && i > 0 && s < a.line[i - 1]?.end
            ? '入境日期早于上一站离境日'
            : !past && kind === 'edit' && e > a.line[i + 1]?.start
              ? '离境日期晚于下一站入境日'
              : '';
  const send = () => {
    if (pending) return;
    if (kind === 'wallet') {
      a.setQuery({
        ids,
        expires: Object.fromEntries(Object.entries(expires).filter(([, date]) => date)),
        include: a.query.include,
        trip: { ...initial.trip, startsOn: s, endsOn: e },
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
    if (kind === 'remove') {
      a.erase(t);
      return;
    }
    if (kind === 'exit') {
      a.logout();
      return;
    }
    const row = stop(
      key,
      s,
      e,
      editing ? t.id : crypto.randomUUID(),
      editing ? t.poi : a.sel === key && loc?.id === a.place?.id ? a.poi : null,
      loc?.id,
    );
    if (editing) row.entryId = t.entryId;
    if (same && continuing) row.entryId = last.entryId || last.id;
    if (past) a.commit({ ...row, doc }, editing);
    else a.save(row, editing);
  };
  const primary = {
    wallet: '应用',
    tools: '保存',
    add: '加入行程',
    edit: '保存修改',
    history: '保存旅迹',
    convert: '保存旅迹',
    remove: '移除',
    exit: '退出',
  }[kind];
  const hasDates = ['wallet', 'add', 'edit', 'history', 'convert'].includes(kind);
  const adjust = (i, v) => {
    if (!i && same && v > addDays(last.end, 1)) setContinuing(false);
    if (i) se(v);
    else {
      ss(v);
      if (v && e && e < v) se(v);
    }
  };
  return (
    <dialog
      className={kind === 'art' && !a.place?.art ? 'geoLightbox' : ''}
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
          {kind === 'add' && a.poi != null && loc && a.sel === key && (
            <div className="row">
              {icon(MapPin)}
              {loc.sites[a.poi]?.[0]}
            </div>
          )}
          {kind === 'art' && (
            <div className="zoomArt">
              <LocalPrint t={a.place} spot={a.place.sites[a.poi]} />
            </div>
          )}
          {kind === 'wallet' && (
            <>
              {profiles.map((d) => (
                <label className="choice" key={d.id}>
                  <img src={RES.docs[d.type]} alt="" />
                  <b>{d.name}</b>
                  <input
                    type="checkbox"
                    checked={ids.includes(d.id)}
                    onChange={() => setIds(includes(ids, d.id))}
                  />
                </label>
              ))}
              {profiles
                .filter((p) => ids.includes(p.id))
                .map((p) => (
                  <label key={p.id} className="choice">
                    {p.name}有效期至
                    <input
                      aria-label={p.name + '有效期至'}
                      type="date"
                      required
                      value={expires[p.id] || ''}
                      onChange={(ev) => setExpires({ ...expires, [p.id]: ev.target.value })}
                    />
                  </label>
                ))}
              <h3>探索日期</h3>
            </>
          )}
          {kind === 'tools' &&
            ['Visa', 'Mastercard', '银联', '支付宝', '微信支付'].map((x) => (
              <label className="choice" key={x}>
                {x}
                <input
                  type="checkbox"
                  checked={tools.includes(x)}
                  onChange={() => setTools(includes(tools, x))}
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
                [BookUser, '旅行证件', 'wallet'],
                [Bookmark, '我的收藏', 'saved'],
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
          {kind === 'saved' &&
            (a.favs.length ? (
              a.favs.map((v) => {
                const t = features.find((t) => t.sites.some((s) => s.uid === v));
                if (!t) return null;
                const idx = t.sites.findIndex((s) => s.uid === v);
                return (
                  <button type="button" className="row" key={v} onClick={() => a.goCity(t, idx)}>
                    <FlagImg code={t.code} />
                    {t.sites[idx][0]}
                    <div className="grow" />
                    <small>{t.name}</small>
                    {icon(ChevronRight, 16)}
                  </button>
                );
              })
            ) : (
              <p className="empty">还没有收藏的景点</p>
            ))}
          {kind === 'legend' &&
            [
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
            ].map((z) => (
              <div className="row" key={z}>
                <i className="chip" style={{ background: colors[z] }} />
                {labels[z]}
              </div>
            ))}
          {kind.startsWith('choose') && (
            <>
              <input
                className="lookup"
                aria-label="搜索目的地"
                type="search"
                placeholder="搜索国家或城市"
                value={filter}
                onChange={(ev) => change(ev.target.value)}
              />
              {lookup(filter, null, true).map(({ t }) => (
                <button
                  type="button"
                  key={t.id}
                  className="row"
                  onClick={() => a.show(kind === 'choose' ? 'add' : 'history', t.code, t.id)}
                >
                  <FlagImg code={t.code} />
                  {t.name}
                  <div className="grow" />
                  <small>{trim(shortName(t.code))}</small>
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
                  {!direct(d.code) && <small>{region[d.code]?.[0] || ''}</small>}
                  {icon(Plus, 16)}
                </button>
              ))}
              {!selectList.length && !lookup(filter, null, true).length && (
                <p className="empty">未找到目的地</p>
              )}
            </>
          )}
          {kind === 'remove' && <p>从行程中移除{trim(t.city)}，保留已有旅迹</p>}
          {hasDates && kind !== 'wallet' && (
            <div className="identity">
              <FlagImg code={key} />
              <b>{multiple ? shortName(key) : (loc?.name ?? trim(shortName(key)))}</b>
              {past && <small>实际停留</small>}
            </div>
          )}
          {same && (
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
                  {kind === 'wallet' && !ids.length && <p className="warn">至少选择一张证件</p>}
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
              disabled={pending || (hasDates && (!!err || !ids.length))}
              className={'primary ' + (kind === 'remove' || kind === 'exit' ? 'danger' : '')}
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

export { includes, Detail, Explore, Plan, Journeys, Modal };
