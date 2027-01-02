/**
 * 左侧主面板集合：
 * 包含探索主页（Explore）、城市/目的地详情（Detail）、旅程计划与已走过（Travel）、
 * 沉浸式城市选择器（CitySelectPanel）以及收藏夹面板（FavoritesPanel）。
 */
import { default as React, lazy, Suspense, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Star,
  CalendarDays,
  ChevronRight,
  ChevronUp,
  Compass,
  GripVertical,
  Home,
  MapPin,
  Pencil,
  Plus,
  Search,
  SlidersHorizontal,
  Stamp,
  Trash2,
  X,
} from 'lucide-react';
import {
  citiesWithSites,
  cityData,
  cityIndex,
  cityList,
  hasMultipleCities,
  lookup,
  siteKey,
  soleCity,
  territories,
} from './catalog.jsx';
import { region } from './resources.jsx';
import { day, find, FlagImg, isDomestic, match, nameOf, profiles, shortName } from './shared.jsx';
import {
  Entry,
  evaluateEntryAlert,
  evaluateWeatherAlert,
  Payments,
  range,
  SafetyAdvisory,
  SideTitle,
  Summary,
  trim,
  useWeatherForecast,
  Weather,
} from './briefing.jsx';
import { evaluatePaymentAlert, hasPaymentGuide } from './payments.jsx';
import { getMfaAdvisory } from './advisories.js';
import { icon, Icon } from './art.jsx';
import { posters } from './posterCatalog.jsx';
import {
  ChecklistBadge,
  CityRow,
  LocalPrint,
  SEVERITY_ORDER,
  SiteNote,
  SpotList,
} from './places.jsx';
import { allDestinations } from '../destinationDirectory.ts';
import { daysBetween } from '../atlasHelpers.ts';
import { formatQuotaWindow } from '../entryView.ts';

const Hero = lazy(() => import('./posters.jsx').then((m) => ({ default: m.Hero })));

function Explore({ a }) {
  const { info, q, list, exploreScope } = a;
  const isCn = exploreScope === 'cn';
  const all = useMemo(() => allDestinations.filter((d) => !d.parentCode && d.code !== 'CN'), []);
  const domesticCities = useMemo(() => cityList('CN').slice(0, 80), []);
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
  const hasIntlSelected = info.selected.some((d) => !d.domesticOnly);
  const scopeTabs = !q && (!list || list === 'all') && (
    <div className="exploreScopeWrap inset">
      <div
        className="exploreScopeBar"
        role="tablist"
        aria-label="探索范围"
        style={{ '--scope': isCn ? 0 : 1 }}
      >
        <button
          type="button"
          role="tab"
          aria-selected={isCn}
          className={isCn ? 'on' : ''}
          onClick={() => a.switchExploreScope('cn')}
        >
          国内
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={!isCn}
          className={!isCn ? 'on' : ''}
          onClick={() => a.switchExploreScope('intl')}
        >
          国际 / 中国港澳台
        </button>
      </div>
    </div>
  );
  return (
    <>
      <div className="top search">
        {list ? <Icon symbol={ArrowLeft} label="返回" action={a.back} /> : icon(Search, 20)}
        <input
          type="search"
          maxLength={180}
          placeholder={isCn ? '搜索国内城市或景点' : '搜索国家、城市或景点'}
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
        {q && <Icon label="清空搜索" symbol={X} action={() => a.search('')} />}
      </div>
      {scopeTabs}
      {!q && !list ? (
        isCn ? (
          <div className="explore body inset tabSlideFromLeft" key="explore-cn" ref={a.scroll}>
            <div className="deck">
              <h3>热门国内城市</h3>
              <small>点击地图省份可按省浏览</small>
            </div>
            {domesticCities.map((t) => (
              <CityRow key={t.id} a={a} t={t} />
            ))}
          </div>
        ) : (
          <div className="explore body tabSlideFromRight" key="explore-intl" ref={a.scroll}>
            {info.pending ? (
              <div className="totals" role="status">
                {a.failed ? '入境查询失败' : '正在查询入境条件'}
              </div>
            ) : !info.data ? (
              <div className="totals">
                <button onClick={() => a.show('wallet')}>
                  {hasIntlSelected
                    ? '填写证件有效期，查看可达目的地'
                    : '开启护照，查看国际可达目的地'}{' '}
                  {icon(ChevronRight, 15)}
                </button>
              </div>
            ) : (
              <div className="totals">
                <button onClick={() => a.catalog('reach')}>
                  <strong>{info.stats.reachableIds.length}</strong>处说走就走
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
                    已有签证？去录入
                  </button>
                )}
              </div>
            )}
            <button className="expandCities" onClick={() => a.setStage(2)}>
              城市探索 {icon(ChevronUp, 16)}
            </button>
            <section className="discover">
              <Suspense fallback={<div className="hero" />}>
                <Hero a={a} />
              </Suspense>
              {(a.intlPosters || posters.filter((c) => c !== 'CN'))
                .slice(1)
                .map((c) => (c === a.cover ? 'JP' : c))
                .map((c) => (
                  <DestRow a={a} c={c} key={c} />
                ))}
              <button className="discoverMore" onClick={() => a.catalog('all')}>
                更多 {icon(ChevronRight, 15)}
              </button>
            </section>
          </div>
        )
      ) : (
        <>
          <div className="deck inset">
            <h3>
              {q
                ? '搜索结果'
                : list === 'extra'
                  ? '签证新增'
                  : list === 'reach'
                    ? '说走就走'
                    : '全部目的地'}
            </h3>
            {!q && <small>{items.length + found.length}</small>}
          </div>
          <div className="body inset" key={q + list} ref={a.scroll}>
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
      {isDomestic(c) ? (
        <span className="state home">国内</span>
      ) : (
        <Summary row={a.info.rows.get(c)} list />
      )}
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

/** 城市行程下挂靠的景点游玩列表（无需时间，支持拖动排序与地图自选地点） */
function StopSpotsSection({ stop, a, compact = false }) {
  const [dragSpotId, setDragSpotId] = useState(null);
  const [dropHint, setDropHint] = useState(null);
  const spots = stop?.spots ?? [];
  const canDrag = spots.length > 1;
  const clear = () => {
    setDragSpotId(null);
    setDropHint(null);
  };
  if (compact && !spots.length) return null;
  return (
    <div className={compact ? 'stopSpotsCompact' : 'stopSpotsSection'}>
      {!compact && (
        <div className="stopSpotsHead">
          <b>景点游玩顺序</b>
          {spots.length > 0 && <small>{spots.length} 处</small>}
        </div>
      )}
      {spots.length > 0 && (
        <div className="stopSpotList">
          {spots.map((sp) => {
            const isDragging = dragSpotId === sp.id;
            const isBefore = dropHint?.targetId === sp.id && dropHint.pos === 'before';
            const isAfter = dropHint?.targetId === sp.id && dropHint.pos === 'after';
            return (
              <div
                key={sp.id}
                className={
                  'stopSpotRow' +
                  (isDragging ? ' dragging' : '') +
                  (isBefore ? ' dropBefore' : '') +
                  (isAfter ? ' dropAfter' : '')
                }
                draggable={canDrag}
                onDragStart={(e) => {
                  e.stopPropagation();
                  if (!canDrag) return;
                  setDragSpotId(sp.id);
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', 'spot:' + sp.id);
                }}
                onDragOver={(e) => {
                  if (!dragSpotId || dragSpotId === sp.id) return;
                  e.preventDefault();
                  e.stopPropagation();
                  e.dataTransfer.dropEffect = 'move';
                  const rect = e.currentTarget.getBoundingClientRect();
                  const pos = e.clientY - rect.top < rect.height / 2 ? 'before' : 'after';
                  setDropHint((cur) =>
                    cur?.targetId === sp.id && cur.pos === pos ? cur : { targetId: sp.id, pos },
                  );
                }}
                onDrop={(e) => {
                  if (!dragSpotId) return;
                  e.preventDefault();
                  e.stopPropagation();
                  if (dragSpotId !== sp.id) {
                    const pos = dropHint?.targetId === sp.id ? dropHint.pos : 'before';
                    a.reorderStopSpots(stop.id, dragSpotId, sp.id, pos);
                  }
                  clear();
                }}
                onDragEnd={(e) => {
                  e.stopPropagation();
                  clear();
                }}
              >
                {canDrag && (
                  <span className="dragHandle" title="拖动调整游玩顺序" aria-hidden="true">
                    {icon(GripVertical, 14)}
                  </span>
                )}
                <button
                  type="button"
                  className="stopSpotBtn"
                  onClick={() => a.focusStopSpot(stop, sp)}
                >
                  {icon(MapPin, 14)}
                  <span className="grow">{sp.name}</span>
                  {sp.custom && <span className="spotCustomTag">自选</span>}
                </button>
                <button
                  type="button"
                  className="stopSpotDel"
                  aria-label={'移出' + sp.name}
                  title="移出"
                  onClick={(e) => {
                    e.stopPropagation();
                    a.removeStopSpot(stop.id, sp.id);
                  }}
                >
                  {icon(X, 13)}
                </button>
              </div>
            );
          })}
        </div>
      )}
      {!compact && (
        <div className="stopSpotsAddBar">
          {cityIndex.get(stop.cityId)?.sites?.length > 0 && (
            <button type="button" className="stopSpotAddBtn" onClick={() => a.openSub('spots')}>
              {icon(Plus, 14)}
              <span>从热门景点添加</span>
            </button>
          )}
          <button
            type="button"
            className="stopSpotAddBtn"
            onClick={() => a.startCustomSpotPick(stop)}
          >
            {icon(MapPin, 14)}
            <span>地图自选地点</span>
          </button>
        </div>
      )}
    </div>
  );
}

function Detail({ a }) {
  const { sel: c, poi, sub, mode, current: t } = a,
    countryCode = find(c)?.parentCode || c,
    policyCode = a.place?.policyCode || c,
    r = cityData(a.place),
    explore = mode === 'explore',
    log = mode === 'trip',
    s = t?.start ?? a.query.trip.startsOn,
    e = t?.end ?? a.query.trip.endsOn;

  const domestic = isDomestic(countryCode);
  const hasSpots = !!r?.[10]?.length;
  const hasWeather = Boolean(a.place?.id);
  const hasPay = !domestic && (Boolean(r?.[4]) || hasPaymentGuide(countryCode));
  const spot = r?.[10][poi],
    title = spot?.[0] ?? t?.city ?? r?.[0] ?? shortName(c);
  const row = t
    ? (a.assessments.get(t.id) ?? a.info.rows.get(policyCode))
    : a.info.rows.get(policyCode);
  const usedDoc = t?.doc ? profiles.find((p) => p.id === t.doc)?.name : null;
  const savedInCity =
    !explore && !log && a.place
      ? a.place.sites
          .map((site, idx) => ({ site, idx }))
          .filter(({ idx }) => a.favs.includes(siteKey(a.place, idx)))
      : [];

  const weatherState = useWeatherForecast(!spot && !log && hasWeather ? a.place?.id : null);

  const checklistItems = useMemo(() => {
    if (spot || log) return [];
    const list = [];
    if (!domestic) {
      const advisory = getMfaAdvisory(countryCode);
      if (advisory) {
        list.push({
          key: 'safety',
          title: '出境预警',
          severity: advisory.severity,
          summary: advisory.shortGrade,
          detail: advisory.summary,
          onClick: () => a.openSub('safety'),
        });
      }
      const entryCheck = evaluateEntryAlert(a, row, t, a.place);
      list.push({
        key: 'entry',
        title: '入境',
        ...entryCheck,
        onClick: () => a.openSub('entry'),
      });
      if (hasPay) {
        const payCheck = evaluatePaymentAlert(countryCode, a.payAlerts);
        list.push({
          key: 'pay',
          title: '支付',
          ...payCheck,
          onClick: () => a.openSub('pay'),
        });
      }
    } else if (!explore) {
      list.push({
        key: 'domesticTrip',
        title: '出行',
        severity: 'pass',
        summary: '持有有效居民身份证',
        detail: range(s, e) + '（共 ' + (daysBetween(s, e) + 1) + ' 天）',
        onClick: null,
      });
    }
    if (hasWeather) {
      const wxCheck = evaluateWeatherAlert(weatherState.data, s, e, Boolean(t));
      list.push({
        key: 'weather',
        title: '天气',
        ...wxCheck,
        onClick: () => a.openSub('weather'),
      });
    }
    if (hasSpots) {
      list.push({
        key: 'spots',
        title: '热门景点',
        severity: 'explore',
        summary: '',
        detail: '',
        trailing: '去看看',
        onClick: () => a.openSub('spots'),
      });
    }
    return list.sort(
      (l, item) => (SEVERITY_ORDER[l.severity] ?? 9) - (SEVERITY_ORDER[item.severity] ?? 9),
    );
  }, [
    spot,
    log,
    domestic,
    explore,
    countryCode,
    policyCode,
    row,
    t,
    hasPay,
    hasWeather,
    hasSpots,
    a.payAlerts,
    a.info.pending,
    a.info.data,
    a.homeCity,
    a.place,
    weatherState.data,
    s,
    e,
    r,
  ]);

  if (!spot && !log && sub) {
    const subLabels = {
      safety: '出境预警',
      entry: '入境政策',
      pay: '支付方式',
      weather: '天气',
      spots: '热门景点',
    };
    return (
      <>
        <SideTitle a={a} name={trim(title) + '的' + (subLabels[sub] || '')} />
        <div className="body detail inset" key={c + sub + (t?.id || '')} ref={a.scroll}>
          {sub === 'spots' ? (
            <SpotList a={a} />
          ) : sub === 'weather' ? (
            <>
              {t && t.cityId == null && a.place && <small>附近天气　{a.place.name}</small>}
              <Weather cityId={a.place?.id} start={s} end={e} dated={Boolean(t)} />
            </>
          ) : sub === 'pay' ? (
            <Payments a={a} r={r?.[4] ? r : null} c={countryCode} />
          ) : sub === 'safety' ? (
            <SafetyAdvisory code={countryCode} />
          ) : (
            <>
              {a.segment?.visits.length > 1 && (
                <div className="stayRange">
                  {shortName(countryCode)}停留　{range(a.segment.start, a.segment.end)}
                </div>
              )}
              <Entry a={a} row={row} stop={t} place={a.place} />
            </>
          )}
        </div>
        <div className="actions">
          {explore ? (
            <button className="primary" onClick={() => a.show('add', policyCode, a.place?.id)}>
              {icon(Plus)} 添加到行程
            </button>
          ) : (
            <>
              <Icon symbol={Trash2} label="移除行程" action={() => a.show('remove')} />
              {(a.segment?.end || t.end) <= day ? (
                <button className="primary" onClick={() => a.show('convert')}>
                  {icon(Stamp)} 确认到访并归档
                </button>
              ) : (
                <button className="light" onClick={() => a.show('edit')}>
                  {icon(CalendarDays)} 编辑行程
                </button>
              )}
            </>
          )}
        </div>
      </>
    );
  }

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
            <Icon label="编辑行程" symbol={Pencil} action={() => a.show('edit')} />
          ) : null
        }
      />
      <div className="body detail" key={c + poi + (t?.id || '')} ref={a.scroll}>
        {(explore || log) && r && (
          <div className="scene">
            <LocalPrint t={a.place} spot={spot} />
            <div className="grain" />
          </div>
        )}
        <div className="inset">
          <div className="locality">
            <FlagImg code={countryCode} />
            <div>
              <div className="localityTitleRow">
                <h1>{trim(title)}</h1>
                {!spot && a.place?.visaFree && <span className="cityExemptBadge">免签</span>}
              </div>
              <small>
                {spot
                  ? (() => {
                      const cityLabel = trim(r?.[0] || a.place?.name || '');
                      const countryLabel = trim(shortName(countryCode));
                      return cityLabel && countryLabel && cityLabel !== countryLabel
                        ? `${cityLabel}，${countryLabel}`
                        : cityLabel || countryLabel;
                    })()
                  : log
                    ? s.slice(0, 4) + '年 ' + range(s, e)
                    : t
                      ? range(s, e)
                      : trim(r?.[1] ?? find(c)?.english)}
              </small>
            </div>
          </div>
          {spot ? (
            <>
              <SiteNote spot={spot} />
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
              {a.segment?.visits.length > 1 && (
                <div className="stayRange">
                  {shortName(c)}停留　{range(a.segment.start, a.segment.end)}
                </div>
              )}
              {t && !log && <StopSpotsSection stop={t} a={a} />}
              <div className="destChecklist" aria-label="出行核对清单">
                {checklistItems.map((item) =>
                  item.onClick ? (
                    <button
                      key={item.key}
                      type="button"
                      className={'clItem ' + item.severity}
                      onClick={item.onClick}
                    >
                      <ChecklistBadge severity={item.severity} />
                      <div className="clContent">
                        <div className="clTop">
                          <b>{item.title}</b>
                          {item.summary && (
                            <span className={'clSummary ' + item.severity}>{item.summary}</span>
                          )}
                        </div>
                        {item.detail && <small>{item.detail}</small>}
                      </div>
                      {item.trailing && <span className="clTrailing">{item.trailing}</span>}
                      <span className="clChev" aria-hidden="true">
                        {icon(ChevronRight, 16)}
                      </span>
                    </button>
                  ) : (
                    <div key={item.key} className={'clItem static ' + item.severity}>
                      <ChecklistBadge severity={item.severity} />
                      <div className="clContent">
                        <div className="clTop">
                          <b>{item.title}</b>
                          <span className={'clSummary ' + item.severity}>{item.summary}</span>
                        </div>
                        {item.detail && <small>{item.detail}</small>}
                      </div>
                    </div>
                  ),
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
        ) : spot ? (
          (() => {
            const plannedStop = a.allLine?.find((x) => x.cityId === a.place?.id) ?? null;
            const existing = plannedStop?.spots?.find(
              (sp) => sp.poi === poi || sp.name === spot[0],
            );
            if (plannedStop) {
              return existing ? (
                <button
                  className="light"
                  onClick={() => a.removeStopSpot(plannedStop.id, existing.id)}
                >
                  {icon(Check)} 已加入「{trim(plannedStop.city)}」行程（点击移出）
                </button>
              ) : (
                <button
                  className="primary"
                  onClick={() =>
                    a.addStopSpot(plannedStop.id, {
                      id: crypto.randomUUID(),
                      name: spot[0],
                      lng: spot[3],
                      lat: spot[4],
                      poi,
                    })
                  }
                >
                  {icon(Plus)} 加入「{trim(plannedStop.city)}」行程
                </button>
              );
            }
            return (
              <button className="primary" onClick={() => a.show('add', policyCode, a.place?.id)}>
                {icon(Plus)} 添加到行程
              </button>
            );
          })()
        ) : explore ? (
          <button className="primary" onClick={() => a.show('add', policyCode, a.place?.id)}>
            {icon(Plus)} 添加到行程
          </button>
        ) : (
          <>
            <Icon symbol={Trash2} label="移除行程" action={() => a.show('remove')} />
            {(a.segment?.end || t.end) <= day ? (
              <button className="primary" onClick={() => a.show('convert')}>
                {icon(Stamp)} 确认到访并归档
              </button>
            ) : (
              <button className="light" onClick={() => a.show('edit')}>
                {icon(CalendarDays)} 编辑行程
              </button>
            )}
          </>
        )}
      </div>
    </>
  );
}

function spanOf(items) {
  if (!items.length) return '';
  let minStart = items[0].start;
  let maxEnd = items[0].end;
  for (const item of items) {
    if (item.start < minStart) minStart = item.start;
    if (item.end > maxEnd) maxEnd = item.end;
  }
  return range(minStart, maxEnd);
}

function TripStatusBadge({ a, stop }) {
  const weatherState = useWeatherForecast(stop.cityId || null);
  const countryCode = find(stop.code)?.parentCode || stop.code;
  const domestic = isDomestic(countryCode);
  const placeObj = stop.cityId != null ? cityIndex.get(stop.cityId) : null;
  const r = cityData(placeObj);
  const alerts = [];

  if (!domestic) {
    const advisory = getMfaAdvisory(countryCode);
    if (advisory) alerts.push({ severity: advisory.severity, text: advisory.shortGrade });
    const row = a.assessments.get(stop.id) ?? a.info.rows.get(stop.code);
    const entryCheck = evaluateEntryAlert(a, row, stop, placeObj);
    if (entryCheck.severity === 'red' || entryCheck.severity === 'yellow') {
      alerts.push({ severity: entryCheck.severity, text: entryCheck.summary });
    }
    if (Boolean(r?.[4]) || hasPaymentGuide(countryCode)) {
      const payCheck = evaluatePaymentAlert(countryCode, a.payAlerts);
      if (payCheck.severity === 'red' || payCheck.severity === 'yellow') {
        alerts.push({ severity: payCheck.severity, text: payCheck.summary });
      }
    }
  }

  if (weatherState.data) {
    const wxCheck = evaluateWeatherAlert(weatherState.data, stop.start, stop.end, true);
    if (wxCheck.severity === 'red' || wxCheck.severity === 'yellow') {
      alerts.push({ severity: wxCheck.severity, text: wxCheck.summary });
    }
  }

  const hasRed = alerts.some((x) => x.severity === 'red');
  const hasYellow = alerts.some((x) => x.severity === 'yellow');
  const severity = hasRed ? 'red' : hasYellow ? 'yellow' : 'pass';
  const tip = alerts.length ? alerts.map((x) => x.text).join('，') : '各项出行条件已就绪';

  return (
    <span className="tripAlertSlot" title={tip}>
      <ChecklistBadge severity={severity} />
    </span>
  );
}

function Travel({ a }) {
  const isPlan = a.mode === 'plan';
  const [tripScope, setTripScope] = useState('all');
  const [dragId, setDragId] = useState(null);
  const [dropHint, setDropHint] = useState(null);
  const { line, allLine, groupList, activeGroupId, validGroupIds } = a;
  const activeGroup = activeGroupId ? groupList.find((g) => g.id === activeGroupId) : null;
  const canDrag = allLine.length > 1;
  const intlCountries = new Set(a.trips.filter((t) => !isDomestic(t.code)).map((t) => t.code)).size;
  const domesticCities = new Set(
    a.trips.filter((t) => isDomestic(t.code)).map((t) => t.cityId || t.city),
  ).size;
  const visibleTrips = a.trips.filter((t) =>
    tripScope === 'all' ? true : tripScope === 'cn' ? isDomestic(t.code) : !isDomestic(t.code),
  );
  const totalDays = visibleTrips.reduce((sum, t) => sum + daysBetween(t.start, t.end) + 1, 0);
  const quotas = a.info.quotas ?? [];

  const clearDrag = () => {
    setDragId(null);
    setDropHint(null);
  };

  const renderPlanRow = (t, groupIdx = null, prevInGroup = null, sectionGroupId = null) => {
    const isDragging = dragId === t.id;
    const isBefore = dropHint?.targetId === t.id && dropHint.pos === 'before';
    const isAfter = dropHint?.targetId === t.id && dropHint.pos === 'after';
    return (
      <div
        key={t.id}
        className={
          'stationWrap' +
          (isDragging ? ' dragging' : '') +
          (isBefore ? ' dropBefore' : '') +
          (isAfter ? ' dropAfter' : '')
        }
        draggable={canDrag}
        onDragStart={(e) => {
          if (!canDrag) return;
          setDragId(t.id);
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', t.id);
        }}
        onDragOver={(e) => {
          if (!dragId || dragId === t.id) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = 'move';
          const rect = e.currentTarget.getBoundingClientRect();
          const pos = e.clientY - rect.top < rect.height / 2 ? 'before' : 'after';
          setDropHint((cur) =>
            cur?.targetId === t.id && cur.pos === pos ? cur : { targetId: t.id, pos },
          );
        }}
        onDrop={(e) => {
          e.preventDefault();
          const srcId = dragId || e.dataTransfer.getData('text/plain');
          if (srcId && srcId !== t.id) {
            const pos = dropHint?.targetId === t.id ? dropHint.pos : 'before';
            a.reorderLine(srcId, t.id, pos, sectionGroupId);
          }
          clearDrag();
        }}
        onDragEnd={clearDrag}
      >
        <div className="stationMain">
          {canDrag && (
            <span className="dragHandle" title="拖动调整顺序" aria-hidden="true">
              {icon(GripVertical, 15)}
            </span>
          )}
          <button className="station" onClick={() => a.open(t.code, 'plan', t.id)}>
            {groupIdx != null && <span className="index">{groupIdx + 1}</span>}
            <FlagImg code={t.code} />
            <div className="grow">
              <b>{trim(t.city)}</b>
              <small>{range(t.start, t.end)}</small>
            </div>
            <TripStatusBadge a={a} stop={t} />
            {icon(ChevronRight, 15)}
          </button>
        </div>
        <StopSpotsSection stop={t} a={a} compact />
      </div>
    );
  };

  const groupedSections = useMemo(() => {
    if (activeGroupId || !groupList.length) return [];
    return groupList.map((g) => ({
      group: g,
      items: allLine.filter((s) => s.tripId === g.id),
    }));
  }, [activeGroupId, groupList, allLine]);

  const ungroupedItems = useMemo(() => {
    if (activeGroupId) return [];
    return allLine.filter((s) => !s.tripId || !validGroupIds.has(s.tripId));
  }, [activeGroupId, allLine, validGroupIds]);

  return (
    <>
      <SideTitle
        name="我的旅程"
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
          {allLine.length > 0 && <small>{allLine.length}</small>}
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
      {!a.homeCity && (
        <button
          type="button"
          className="homePromptBar"
          onClick={() => a.startCitySelect({ purpose: 'home' })}
        >
          {icon(Home, 16)}
          <span>设置常住地城市，自动串联出发与返程航线</span>
          <span className="homePromptCta">去设置</span>
          {icon(ChevronRight, 14)}
        </button>
      )}
      {isPlan ? (
        <div className="travelTabStage tabSlideFromLeft" key="travel-plan">
          <div className="body inset" ref={a.scroll}>
            {groupList.length > 0 && (
              <div className="journeyBar">
                <div className="journeyPills">
                  <button
                    type="button"
                    className={!activeGroupId ? 'journeyPill on' : 'journeyPill'}
                    onClick={() => a.setActiveGroupId('')}
                  >
                    全部
                  </button>
                  {groupList.map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      className={g.id === activeGroupId ? 'journeyPill on' : 'journeyPill'}
                      onClick={() => a.setActiveGroupId(g.id)}
                    >
                      {g.name}
                    </button>
                  ))}
                  <button
                    type="button"
                    className="journeyPill add"
                    onClick={() => a.show('newGroup')}
                  >
                    {icon(Plus, 13)} 新建分组
                  </button>
                </div>
                {activeGroup && (
                  <div className="journeyTools">
                    <button
                      type="button"
                      className="link"
                      onClick={() =>
                        a.show('renameGroup', undefined, undefined, { groupId: activeGroup.id })
                      }
                    >
                      重命名
                    </button>
                    <button
                      type="button"
                      className="link dangerLink"
                      onClick={() =>
                        a.show('deleteGroup', undefined, undefined, { groupId: activeGroup.id })
                      }
                    >
                      解散分组
                    </button>
                  </div>
                )}
              </div>
            )}
            <div className="routeIntro">
              <div>
                <strong>{line.length}</strong> 个行程
                {!activeGroupId && groupList.length > 0 && <small>{groupList.length} 个分组</small>}
              </div>
              {groupList.length === 0 && allLine.length > 0 ? (
                <button type="button" className="link" onClick={() => a.show('newGroup')}>
                  {icon(Plus, 14)} 新建分组
                </button>
              ) : line.length > 0 ? (
                <small>{spanOf(line)}</small>
              ) : null}
            </div>
            {activeGroupId ? (
              line.length ? (
                line.map((t, i) => renderPlanRow(t, i, i > 0 ? line[i - 1] : null, activeGroupId))
              ) : (
                <p className="empty">该分组还没有行程，可在添加或编辑行程时归入此分组</p>
              )
            ) : groupList.length > 0 ? (
              <>
                {groupedSections.map(({ group, items }) => (
                  <div key={group.id} className="tripGroupSection">
                    <div
                      className={
                        'tripGroupHead' + (dropHint?.groupKey === group.id ? ' dropTarget' : '')
                      }
                      onDragOver={(e) => {
                        if (!dragId) return;
                        e.preventDefault();
                        e.dataTransfer.dropEffect = 'move';
                        setDropHint((cur) =>
                          cur?.groupKey === group.id ? cur : { groupKey: group.id },
                        );
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        const srcId = dragId || e.dataTransfer.getData('text/plain');
                        if (srcId) a.reorderLine(srcId, null, 'into-group', group.id);
                        clearDrag();
                      }}
                    >
                      <button
                        type="button"
                        className="tripGroupTitle"
                        onClick={() => a.setActiveGroupId(group.id)}
                      >
                        <b>{group.name}</b>
                        <small>
                          {items.length ? items.length + ' 城　' + spanOf(items) : '暂无行程'}
                        </small>
                      </button>
                      <div className="tripGroupActions">
                        <button
                          type="button"
                          className="link"
                          onClick={() =>
                            a.show('renameGroup', undefined, undefined, { groupId: group.id })
                          }
                        >
                          重命名
                        </button>
                        <button
                          type="button"
                          className="link dangerLink"
                          onClick={() =>
                            a.show('deleteGroup', undefined, undefined, { groupId: group.id })
                          }
                        >
                          解散
                        </button>
                      </div>
                    </div>
                    {items.map((t, i) =>
                      renderPlanRow(t, i, i > 0 ? items[i - 1] : null, group.id),
                    )}
                  </div>
                ))}
                {(ungroupedItems.length > 0 || dragId) && (
                  <div className="tripGroupSection">
                    <div
                      className={
                        'tripGroupLabel' + (dropHint?.groupKey === '__none__' ? ' dropTarget' : '')
                      }
                      onDragOver={(e) => {
                        if (!dragId) return;
                        e.preventDefault();
                        e.dataTransfer.dropEffect = 'move';
                        setDropHint((cur) =>
                          cur?.groupKey === '__none__' ? cur : { groupKey: '__none__' },
                        );
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        const srcId = dragId || e.dataTransfer.getData('text/plain');
                        if (srcId) a.reorderLine(srcId, null, 'into-group', null);
                        clearDrag();
                      }}
                    >
                      独立行程
                    </div>
                    {ungroupedItems.map((t) => renderPlanRow(t, null, null, null))}
                  </div>
                )}
              </>
            ) : line.length ? (
              line.map((t) => renderPlanRow(t, null, null, null))
            ) : (
              <p className="empty">从探索或下方按钮添加你的第一个城市行程</p>
            )}
          </div>
          <div className="actions">
            <button className="primary" onClick={() => a.startCitySelect({ purpose: 'plan' })}>
              {icon(Plus)} 添加到行程
            </button>
          </div>
        </div>
      ) : (
        <div className="travelTabStage tabSlideFromRight" key="travel-trip">
          <div className="body inset" ref={a.scroll}>
            <div className="routeIntro">
              <div>
                <strong>{intlCountries}</strong> 个国家或地区
                {domesticCities > 0 && <small>国内 {domesticCities} 座城市</small>}
              </div>
              <small>
                {visibleTrips.length} 次停留　{totalDays} 天
              </small>
            </div>
            {a.trips.length > 0 && (
              <div className="tripScopeBar" role="group" aria-label="足迹范围">
                {[
                  ['all', '全部'],
                  ['cn', '国内'],
                  ['intl', '出境'],
                ].map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    className={tripScope === key ? 'journeyPill on' : 'journeyPill'}
                    aria-pressed={tripScope === key}
                    onClick={() => setTripScope(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
            {tripScope !== 'cn' && quotas.length > 0 && (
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
            {visibleTrips.map((t, i) => (
              <React.Fragment key={t.id}>
                {(!i || t.start.slice(0, 4) !== visibleTrips[i - 1].start.slice(0, 4)) && (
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
            {!visibleTrips.length && (
              <p className="empty">
                {a.trips.length ? '当前筛选下没有旅迹记录' : '还没有已走过的记录'}
              </p>
            )}
          </div>
          <div className="actions">
            <button className="primary" onClick={() => a.startCitySelect({ purpose: 'history' })}>
              {icon(Plus)} 补录旅迹
            </button>
          </div>
        </div>
      )}
    </>
  );
}

const CITY_SELECT_TITLES = {
  home: '选择常住地',
  plan: '选择行程城市',
  history: '选择到访城市',
  editPlan: '更换行程城市',
  editHistory: '更换到访城市',
};

function CitySelectPanel({ a }) {
  const cs = a.citySelect;
  const q = cs?.q ?? '';
  const filterCode = cs?.filterCode ?? '';
  const cnProv = cs?.cnProv ?? null;

  const setQuery = (val) => a.setCitySelect((cur) => (cur ? { ...cur, q: val } : cur));
  const clearFilter = () => {
    a.setCitySelect((cur) => (cur ? { ...cur, filterCode: '', cnProv: null } : cur));
    a.atlas.current?.target('');
  };
  const pickCountryFilter = (code) => {
    const only = soleCity(code);
    if (only) {
      a.confirmCitySelect(only);
      return;
    }
    a.setCitySelect((cur) => (cur ? { ...cur, filterCode: code, cnProv: null, q: '' } : cur));
    a.atlas.current?.target(code);
  };

  const cityMatches = useMemo(
    () =>
      lookup(q, filterCode || null, true, filterCode === 'CN' ? cnProv?.adcode || '' : '').slice(
        0,
        60,
      ),
    [q, filterCode, cnProv],
  );

  const countryMatches = useMemo(() => {
    if (filterCode) return [];
    const trimmed = q.trim();
    return allDestinations
      .filter(
        (d) =>
          !d.parentCode &&
          (territories[d.code]?.length ?? 0) > 0 &&
          hasMultipleCities(d.code) &&
          (!trimmed ||
            match(d, trimmed) ||
            region[d.code]?.[0].includes(trimmed) ||
            region[d.code]?.[1].toLowerCase().includes(trimmed.toLowerCase())),
      )
      .sort((l, r) => Number(!!region[r.code]) - Number(!!region[l.code]))
      .slice(0, trimmed ? 6 : 12);
  }, [filterCode, q]);

  const title = CITY_SELECT_TITLES[cs?.purpose] || '选择城市';
  const placeholder = cnProv
    ? '搜索' + cnProv.name + '城市'
    : filterCode
      ? '搜索' + shortName(filterCode) + '城市'
      : '搜索城市或国家/地区（如 上海、东京）';

  return (
    <>
      <div className="top">
        <button type="button" className="back" onClick={a.cancelCitySelect}>
          {icon(ArrowLeft, 20)}
          <span>{title}</span>
        </button>
      </div>
      <div className="citySelectHeader inset">
        <div className="citySelectHint">
          {icon(MapPin, 14)}
          <span>在下方搜索，或直接在右侧地图上点选城市</span>
        </div>
        <label className="cityFind citySelectSearch">
          {icon(Search, 17)}
          <input
            type="search"
            autoFocus={!a.mobile}
            placeholder={placeholder}
            aria-label="搜索城市或国家/地区"
            value={q}
            onChange={(ev) => setQuery(ev.target.value)}
            onFocus={() => a.mobile && a.setStage(2)}
            onKeyDown={(ev) => {
              if (ev.key === 'Enter' && !ev.nativeEvent.isComposing) {
                if (cityMatches[0]) a.confirmCitySelect(cityMatches[0].t);
                else if (countryMatches[0]) pickCountryFilter(countryMatches[0].code);
              }
            }}
          />
          {q && <Icon label="清空搜索" symbol={X} action={() => setQuery('')} />}
        </label>
        {(filterCode || cnProv) && (
          <div className="citySelectFilter">
            <span className="citySelectChip">
              {filterCode && <FlagImg code={filterCode} />}
              <span>{cnProv ? cnProv.fullName || cnProv.name : trim(shortName(filterCode))}</span>
              <button type="button" aria-label="清除地区筛选" onClick={clearFilter}>
                {icon(X, 13)}
              </button>
            </span>
          </div>
        )}
      </div>
      <div className="body inset" ref={a.scroll}>
        {countryMatches.length > 0 && q.trim() && (
          <>
            <div className="citySelectSection">国家与地区</div>
            {countryMatches.map((d) => (
              <button
                key={d.code}
                type="button"
                className="row citySelectRow"
                onClick={() => pickCountryFilter(d.code)}
                onMouseEnter={() => a.lit(d.code, true)}
                onMouseLeave={() => a.lit(d.code, false)}
              >
                <FlagImg code={d.code} />
                <b>{trim(shortName(d.code))}</b>
                <div className="grow" />
                <small>{territories[d.code]?.length || 0} 城</small>
                {icon(ChevronRight, 14)}
              </button>
            ))}
          </>
        )}
        {cityMatches.length > 0 && (
          <>
            {countryMatches.length > 0 && q.trim() && <div className="citySelectSection">城市</div>}
            {cityMatches.map(({ t }) => {
              const isCurrentHome = cs?.purpose === 'home' && a.homeCityId === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  className={isCurrentHome ? 'row citySelectRow on' : 'row citySelectRow'}
                  onClick={() => a.confirmCitySelect(t)}
                  onMouseEnter={() => a.atlas.current?.highlight('pick-' + t.id)}
                  onMouseLeave={() => a.atlas.current?.highlight('')}
                >
                  <FlagImg code={t.code} />
                  <div className="grow">
                    <b>{t.name}</b>
                    {(!filterCode || (t.en && t.en !== t.name)) && (
                      <small>{!filterCode ? trim(shortName(t.code)) : t.en}</small>
                    )}
                  </div>
                  {isCurrentHome ? (
                    <span className="citySelectTag">{icon(Check, 13)} 当前</span>
                  ) : (
                    <>
                      {t.visaFree && <span className="cityExemptBadge">免签</span>}
                      {icon(ChevronRight, 14)}
                    </>
                  )}
                </button>
              );
            })}
          </>
        )}
        {!q.trim() && !filterCode && countryMatches.length > 0 && (
          <>
            <div className="citySelectSection">按国家或地区浏览</div>
            {countryMatches.map((d) => (
              <button
                key={d.code}
                type="button"
                className="row citySelectRow"
                onClick={() => pickCountryFilter(d.code)}
                onMouseEnter={() => a.lit(d.code, true)}
                onMouseLeave={() => a.lit(d.code, false)}
              >
                <FlagImg code={d.code} />
                <b>{trim(shortName(d.code))}</b>
                <div className="grow" />
                <small>{territories[d.code]?.length || 0} 城</small>
                {icon(ChevronRight, 14)}
              </button>
            ))}
          </>
        )}
        {!cityMatches.length && !countryMatches.length && (
          <p className="empty">没有匹配的城市，也可以直接在右侧地图上点选</p>
        )}
      </div>
    </>
  );
}

function FavoritesPanel({ a }) {
  const items = useMemo(() => {
    const byKey = new Map();
    for (const city of citiesWithSites) {
      city.sites.forEach((site, idx) => {
        const key = siteKey(city, idx);
        if (key) byKey.set(key, { key, city, site, idx });
      });
    }
    return [...(a.favs || [])]
      .reverse()
      .map((key) => byKey.get(key))
      .filter(Boolean);
  }, [a.favs]);

  return (
    <>
      <div className="top">
        <button type="button" className="back" onClick={a.closeFavView}>
          {icon(ArrowLeft, 20)}
          <span>收藏夹</span>
        </button>
        {items.length > 0 && <span className="favCount">{items.length} 处</span>}
      </div>
      <div className="body inset" ref={a.scroll}>
        <div className="favIntro">
          <h2>我的收藏</h2>
          <p>地图已以五角星标示全部收藏地点，点击可直接前往查看</p>
        </div>
        {items.length > 0 ? (
          <div className="favList">
            {items.map(({ key, city, site, idx }) => (
              <div
                key={key}
                className="favRow"
                role="button"
                tabIndex={0}
                onClick={() => a.openFav(city, idx)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    a.openFav(city, idx);
                  }
                }}
                onMouseEnter={() => a.atlas.current?.highlight('fav-' + key)}
                onMouseLeave={() => a.atlas.current?.highlight('')}
              >
                <span className="favStarBadge" aria-hidden="true">
                  {icon(Star, 15)}
                </span>
                <div className="favRowInfo">
                  <div className="favRowTitle">
                    <b>{site[0]}</b>
                    {site[2] && <span className="favRowKind">{site[2]}</span>}
                  </div>
                  <small>
                    {city.name}{' '}
                    {city.code === 'CN'
                      ? city.cnProvinceName || '中国'
                      : trim(shortName(city.code))}
                  </small>
                </div>
                <button
                  type="button"
                  className="favRemove"
                  aria-label={'取消收藏' + site[0]}
                  title="取消收藏"
                  onClick={(e) => {
                    e.stopPropagation();
                    a.atlas.current?.highlight('');
                    a.star(city, idx);
                  }}
                >
                  {icon(Star, 16)}
                </button>
              </div>
            ))}
          </div>
        ) : (
          <div className="favEmpty">
            <span className="favEmptyIcon" aria-hidden="true">
              {icon(Star, 28)}
            </span>
            <b>还没有收藏地点</b>
            <p>探索城市的热门景点时，点击星标即可收藏并在此集中查看</p>
          </div>
        )}
      </div>
    </>
  );
}

export { Detail, Explore, Travel, CitySelectPanel, FavoritesPanel };
