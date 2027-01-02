import { printFor } from './printIndex';
import { PointSearch } from './pointPicker.jsx';
import { default as React, useMemo } from 'react';
import {
  ArrowLeft,
  Star,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Compass,
  Layers,
  MapPin,
  Maximize,
  PanelLeftClose,
  Pencil,
  Plane,
  Plus,
  Search,
  SlidersHorizontal,
  Stamp,
  Trash2,
  X,
} from 'lucide-react';
import { RES } from './resources.jsx';
import { cityData, cityIndex, hasMultipleCities, lookup, siteKey } from './catalog.jsx';
import { day, entryGroups, find, FlagImg, match, nameOf, profiles, shortName } from './shared.jsx';
import { Entry, Payments, range, SideTitle, Summary, trim, Weather } from './briefing.jsx';
import { icon, Icon } from './art.jsx';
import { Hero, posters } from './posters.jsx';
import { CityRow, LocalPrint, SiteNote } from './places.jsx';
import { allDestinations } from '../destinations.ts';
import { daysBetween } from '../domain.ts';
import { formatQuotaWindow } from '../entryView.ts';

function DocBar({ a }) {
  const d = a.info.selected[0];
  const visaCount = a.visas?.length ?? 0;
  return (
    <button className="doc" onClick={() => a.show('wallet')} aria-label="旅行证件与签证">
      <img src={RES.docs[d.type]} alt="" />
      <div className="grow">
        <b>{a.info.selected.length > 1 ? a.info.selected.length + ' 张证件' : d.name}</b>
        <small>
          {visaCount > 0
            ? '已录 ' + visaCount + ' 张签证' + (a.query.include ? '' : '（未启用）')
            : '管理护照与已有签证'}
        </small>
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
      ? match(d, q)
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
          maxLength={180}
          placeholder="搜索国家、城市或景点"
          aria-label="搜索国家、城市或景点"
          value={q}
          onChange={(e) => a.search(e.target.value)}
          onFocus={() => a.mobile && a.setStage(2)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing && !items.length && !found.length)
              a.scroll.current?.querySelector('.pointTools button')?.click();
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
                <button
                  className="link"
                  onClick={() => a.show('wallet', undefined, undefined, { sub: 'visas' })}
                >
                  添加签证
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
                <DestRow a={a} c={c} key={c} />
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
            {!q && <small>{items.length + found.length}</small>}
          </div>
          <div className="body inset" key={q + list} ref={a.scroll}>
            {q.trim() && <PointSearch query={q} pick={a.pickPoint} />}
            {items.slice(0, q ? 5 : items.length).map((d) => (
              <DestRow a={a} key={d.code} c={d.code} />
            ))}
            {found.map(({ t, i }) => (
              <CityRow a={a} key={t.id + '-' + i} t={t} i={i} global />
            ))}
          </div>
        </>
      )}
    </>
  );
}

function DestRow({ a, c }) {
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

function Fave({ a, i }) {
  const on = a.favs.includes(siteKey(a.place, i));
  return (
    <Icon
      symbol={Star}
      label={(on ? '取消收藏' : '收藏') + a.place.sites[i][0]}
      active={on}
      cls={on ? 'marked starMark' : 'starMark'}
      action={() => a.star(a.place, i)}
    />
  );
}

function Places({ a }) {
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
          <Fave a={a} i={i} />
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

  const hasSpots = !!r?.[10]?.length;
  const items = explore
    ? [...(hasSpots ? ['景点'] : []), '入境', ...(r?.[4] ? ['支付'] : [])]
    : r
      ? ['入境', '天气', '支付']
      : ['入境'];
  const show = items.includes(tab) ? tab : items[0];
  const spot = r?.[10][poi],
    title = spot?.[0] ?? t?.city ?? r?.[0] ?? shortName(c);
  const row = t ? (a.assessments.get(t.id) ?? a.info.rows.get(c)) : a.info.rows.get(c);
  const usedDoc = t?.doc ? profiles.find((p) => p.id === t.doc)?.name : null;
  const savedInCity =
    !explore && !log && a.place
      ? a.place.sites
          .map((site, idx) => ({ site, idx }))
          .filter(({ idx }) => a.favs.includes(siteKey(a.place, idx)))
      : [];

  return (
    <>
      <SideTitle
        name={
          spot
            ? r[0]
            : log
              ? '已走过'
              : explore
                ? hasMultipleCities(c)
                  ? shortName(c)
                  : '探索'
                : '计划中'
        }
        a={a}
        extra={
          spot ? (
            <Fave a={a} i={poi} />
          ) : t && log ? (
            <Icon label="编辑记录" symbol={Pencil} action={() => a.show('editTrip')} />
          ) : t && !log ? (
            <Icon label="编辑站点" symbol={Pencil} action={() => a.show('edit')} />
          ) : null
        }
      />
      <div className="body detail" key={c + poi + (t?.id || '')} ref={a.scroll}>
        {(explore || log) && r && (
          <button
            className="scene"
            aria-label={printFor(a.place, spot) ? '打开目的地海报' : '放大位置图'}
            onClick={() => {
              const entry = printFor(a.place, spot);
              if (entry) a.show('gallery', c, a.place.id, { printKey: entry.key });
              else a.show('art');
            }}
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
                      : trim(r?.[1] ?? find(c)?.english)}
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
                    <Fave a={a} i={i} />
                  </div>
                ),
              )}
            </>
          ) : log ? (
            <div className="stampCard">
              <div className="stamp">
                <Stamp size={27} />
                <b>{shortName(c)}</b>
                <span>{daysBetween(s, e) + 1} 天</span>
              </div>
              {usedDoc && (
                <div className="stampMeta">
                  <span>使用证件</span>
                  <b>{usedDoc}</b>
                </div>
              )}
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
              {savedInCity.length > 0 && t && t.poi == null && (
                <div className="savedLinkBar">
                  <span>本城收藏</span>
                  <div className="savedChips">
                    {savedInCity.map(({ site, idx }) => (
                      <button
                        key={idx}
                        type="button"
                        className="chipBtn"
                        onClick={() => a.goCity(a.place, idx)}
                      >
                        {icon(Star, 13)}
                        {site[0]}
                      </button>
                    ))}
                  </div>
                </div>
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
                  <Places a={a} />
                ) : show === '天气' ? (
                  <>
                    {t && t.cityId == null && a.place && <small>附近天气　{a.place.name}</small>}
                    <Weather cityId={a.place?.id} start={s} end={e} />
                  </>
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
          <>
            <Icon symbol={Trash2} label="删除记录" action={() => a.show('removeTrip')} />
            <button
              className="light"
              onClick={() => (a.place ? a.goCity(a.place) : a.open(c, 'explore'))}
            >
              再去探索 {icon(Compass)}
            </button>
          </>
        ) : explore ? (
          <button className="primary" onClick={() => a.show('add', c)}>
            {icon(Plus)} 加入行程
          </button>
        ) : (
          <>
            <Icon symbol={Trash2} label="移除站点" action={() => a.show('remove')} />
            {(a.segment?.end || t.end) <= day ? (
              <button className="primary" onClick={() => a.show('convert')}>
                {icon(Stamp)} 确认到访并归档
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

function Travel({ a }) {
  const isPlan = a.mode === 'plan';
  const { line, tripList, activeTripId } = a;
  const activeJourney = tripList.find((j) => j.id === activeTripId);
  const totalCountries = new Set(a.trips.map((t) => t.code)).size;
  const totalDays = a.trips.reduce((sum, t) => sum + daysBetween(t.start, t.end) + 1, 0);
  const quotas = a.info.quotas ?? [];

  return (
    <>
      <SideTitle
        name="我的旅行"
        a={a}
        extra={
          <Icon symbol={SlidersHorizontal} label="证件与签证" action={() => a.show('wallet')} />
        }
      />
      <div className="travelTabs inset">
        <button
          className={isPlan ? 'on' : ''}
          aria-pressed={isPlan}
          onClick={() => a.reset('plan')}
        >
          计划中
          {a.allLine.length > 0 && <small>{a.allLine.length}</small>}
        </button>
        <button
          className={!isPlan ? 'on' : ''}
          aria-pressed={!isPlan}
          onClick={() => a.reset('trip')}
        >
          已走过
          {a.trips.length > 0 && <small>{a.trips.length}</small>}
        </button>
      </div>
      {isPlan ? (
        <>
          <div className="body inset" ref={a.scroll}>
            <div className="journeyBar">
              <div className="journeyPills">
                {tripList.map((j) => (
                  <button
                    key={j.id}
                    type="button"
                    className={j.id === activeTripId ? 'journeyPill on' : 'journeyPill'}
                    onClick={() => a.setActiveTripId(j.id)}
                  >
                    {j.name}
                  </button>
                ))}
                <button
                  type="button"
                  className="journeyPill add"
                  onClick={() => a.show('newJourney')}
                >
                  {icon(Plus, 13)} 新行程
                </button>
              </div>
              {activeJourney && (
                <div className="journeyTools">
                  <button type="button" className="link" onClick={() => a.show('renameJourney')}>
                    重命名
                  </button>
                  {(tripList.length > 1 || line.length > 0) && (
                    <button
                      type="button"
                      className="link dangerLink"
                      onClick={() => a.show('deleteJourney')}
                    >
                      删除行程
                    </button>
                  )}
                </div>
              )}
            </div>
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
                {i && t.entryId && t.entryId === (line[i - 1].entryId || line[i - 1].id) ? (
                  <span className="state">境内</span>
                ) : (
                  <Summary row={a.assessments.get(t.id)} />
                )}
                {icon(ChevronRight, 15)}
              </button>
            ))}
            {!line.length && <p className="empty">从探索或下方按钮添加这一趟的第一站</p>}
          </div>
          <div className="actions">
            <button className="primary" onClick={() => a.show('choose')}>
              {icon(Plus)} 添加一站
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="body inset" ref={a.scroll}>
            <div className="routeIntro">
              <div>
                <strong>{totalCountries}</strong> 个国家或地区
              </div>
              <small>
                {entryGroups(a.trips).length} 次停留　{totalDays} 天
              </small>
            </div>
            {quotas.length > 0 && (
              <section className="quotaLedger" aria-label="近期累计停留额度">
                <h3>近期累计额度</h3>
                {quotas.map((q) => {
                  const pct = Math.min(
                    100,
                    Math.round((q.usedDays / Math.max(1, q.maxDays)) * 100),
                  );
                  const warn = q.usedDays > q.maxDays || q.maxDays - q.usedDays <= 15;
                  return (
                    <div key={q.setId} className={warn ? 'quotaRow warnRow' : 'quotaRow'}>
                      <div className="quotaHead">
                        <b>{shortName(q.setId)}</b>
                        <small>
                          {formatQuotaWindow(q.windowKind, q.windowValue)}已用 {q.usedDays} 天 /
                          上限 {q.maxDays} 天
                        </small>
                      </div>
                      <div className="quotaTrack">
                        <i style={{ width: pct + '%' }} />
                      </div>
                    </div>
                  );
                })}
              </section>
            )}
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
            {!a.trips.length && <p className="empty">还没有已走过的记录</p>}
          </div>
          <div className="actions">
            <button className="primary" onClick={() => a.show('chooseHistory')}>
              {icon(Plus)} 补录旅迹
            </button>
          </div>
        </>
      )}
    </>
  );
}

export { Detail, Explore, Travel };
