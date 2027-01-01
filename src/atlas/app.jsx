import { displayStops } from '../regionNames.ts';
import { Icon, Brand, icon, Legal } from './art.jsx';
import {
  Minimize,
  Maximize,
  Layers,
  Plus,
  Minus,
  LocateFixed,
  Globe2,
  Compass,
  Briefcase,
  BookUser,
  UserRound,
  PanelLeftOpen,
} from 'lucide-react';
import { useWorkspace } from './useWorkspace';
import {
  DEFAULT_TRIP_ID,
  toggleItem,
  initial,
  small,
  reduce,
  snapshot,
  entryGroups,
  pathInfo,
  within,
  shortName,
} from './shared.jsx';
import { useEffect, useState, useRef, useMemo, useLayoutEffect } from 'react';
import { gateway } from './gateway';
import { posters, Gallery } from './posters.jsx';
import { cityIndex, cart, lookup, siteKey, hasMultipleCities, soleCity } from './catalog.jsx';
import { Detail, Explore, Travel } from './panels.jsx';
import { PointPicker, nearbyCity } from './pointPicker.jsx';
import { Modal } from './modals.jsx';
import { Atlas } from './chart.jsx';
import { Country } from './places.jsx';

const emptyNav = {
  mode: 'explore',
  sel: '',
  cid: null,
  filter: '',
  id: null,
  poi: null,
  tab: '',
  list: '',
  q: '',
  stage: 0,
  fold: false,
  zen: false,
};

function Rail({ a }) {
  const m = () => a.atlas.current;
  return (
    <div id="rail">
      <div className="surface">
        <Icon
          label={a.zen ? '退出沉浸浏览' : '沉浸浏览'}
          symbol={a.zen ? Minimize : Maximize}
          action={a.toggleZen}
        />
        {!a.zen && <Icon label="地图图例" symbol={Layers} action={() => a.show('legend')} />}
      </div>
      <div className="surface">
        <Icon label="放大" symbol={Plus} action={() => m()?.zoom(1.5)} />
        <Icon label="缩小" symbol={Minus} action={() => m()?.zoom(1 / 1.5)} />
      </div>
      <div className="surface">
        <Icon label="重新定位" symbol={LocateFixed} action={() => m()?.target(a.sel)} />
        <Icon label="世界地图" symbol={Globe2} action={() => m()?.world()} />
      </div>
    </div>
  );
}

function Work({ snapshotData }) {
  const { state, setter, status, retry, result, failed, retryEvaluation } = useWorkspace(
    snapshotData,
    {
      query: initial,
      facts: [],
      tools: [],
      line: [],
      trips: [],
      favs: [],
      reminders: false,
      journeys: [],
      visas: [],
    },
  );
  const { query, tools, favs, reminders } = state;
  const line = useMemo(() => displayStops(state.line), [state.line]);
  const trips = useMemo(() => displayStops(state.trips), [state.trips]);
  const journeys = state.journeys ?? [];
  const visas = state.visas ?? [];
  const setQuery = setter('query'),
    setFacts = setter('facts'),
    setTools = setter('tools'),
    setLine = setter('line'),
    setTrips = setter('trips'),
    setFavs = setter('favs'),
    setJourneys = setter('journeys'),
    setVisas = setter('visas');

  useEffect(() => {
    if (!reminders) return;
    gateway
      .inbox()
      .then((item) => {
        if (item.due) say('即将出发　' + item.departure);
      })
      .catch(() => {});
  }, [reminders]);

  const logout = async () => {
    close();
    if (status !== 'saved') {
      say('请先完成同步');
      return;
    }
    try {
      await gateway.logout();
    } catch {
      say('退出失败，请重试');
    }
  };

  // Multi-trip organization: group planned stops (excluding legacy already-recorded stubs) by tripId
  const plannedStops = useMemo(() => line.filter((s) => !s.recorded), [line]);
  const tripList = useMemo(() => {
    const list = journeys.map((j) => ({ ...j }));
    const known = new Set(list.map((j) => j.id));
    for (const s of plannedStops) {
      const tid = s.tripId || DEFAULT_TRIP_ID;
      if (!known.has(tid)) {
        known.add(tid);
        list.push({
          id: tid,
          name: tid === DEFAULT_TRIP_ID ? '默认行程' : s.city + '行程',
        });
      }
    }
    return list;
  }, [journeys, plannedStops]);

  const [activeTripId, setActiveTripId] = useState(() => tripList[0]?.id ?? DEFAULT_TRIP_ID);
  const resolvedTripId = useMemo(() => {
    if (tripList.some((j) => j.id === activeTripId)) return activeTripId;
    return tripList[0]?.id ?? DEFAULT_TRIP_ID;
  }, [tripList, activeTripId]);

  const activeLine = useMemo(
    () => plannedStops.filter((s) => (s.tripId || DEFAULT_TRIP_ID) === resolvedTripId),
    [plannedStops, resolvedTripId],
  );

  const [travelSub, setTravelSub] = useState('plan');
  const [cover, chooseCover] = useState('JP'),
    touch = useRef(0);
  const shift = (dir) =>
    chooseCover((c) => posters[(posters.indexOf(c) + dir + posters.length) % posters.length]);
  const [nav, navTo] = useState(emptyNav),
    { mode, sel, cid, id, poi, tab, list, q, fold, zen, stage } = nav;
  const [picking, setPicking] = useState(null);
  const [modal, popup] = useState(null),
    [law, lawTo] = useState(false),
    [toast, say] = useState(''),
    [mobile, mobileTo] = useState(small),
    [broken, fail] = useState(false);
  const canvas = useRef(null),
    markers = useRef(null),
    tip = useRef(null),
    atlas = useRef(null),
    events = useRef(null),
    scroll = useRef(null),
    stack = useRef([]),
    restore = useRef(0),
    pane = useRef(null),
    swipe = useRef(null),
    direction = useRef(1);

  const change = (patch) => navTo((n) => ({ ...n, ...patch }));
  const push = (patch) => {
    direction.current = 1;
    stack.current.push([
      nav,
      scroll.current?.scrollTop ?? 0,
      atlas.current?.goal || atlas.current?.cam,
    ]);
    change({ stage: 1, fold: false, zen: false, ...patch });
  };
  const close = () => popup(null),
    show = (kind, code, cityId, extra) => popup({ kind, code, cityId, ...extra });
  const setStage = (stage) => change({ stage });

  const reset = (nextMode) => {
    const resolved = nextMode === 'travel' ? travelSub : nextMode;
    if (resolved === 'plan' || resolved === 'trip') setTravelSub(resolved);
    if (resolved === 'explore' && atlas.current) {
      atlas.current.recenter = true;
      atlas.current.restore = null;
      atlas.current.returnTo = null;
      if (!sel && nav.mode === resolved) {
        atlas.current.recenter = false;
        atlas.current.target('');
      }
    }
    direction.current = 1;
    restore.current = 0;
    stack.current = [];
    navTo({ ...emptyNav, mode: resolved, stage: resolved === 'explore' ? 0 : 1 });
    close();
  };

  const back = () => {
    if (picking) return setPicking(null);
    direction.current = -1;
    if (law) {
      lawTo(false);
      show('account');
      return;
    }
    if (modal) {
      close();
      return;
    }
    if (zen || fold) {
      change({ zen: false, fold: false });
      return;
    }
    if (stack.current.length) {
      const [old, y, cam] = stack.current.pop();
      if (atlas.current && cam) atlas.current.returnTo = cam;
      restore.current = y;
      if (old.mode === 'plan' || old.mode === 'trip') setTravelSub(old.mode);
      navTo(old);
      return;
    }
    if (q || list) {
      change({ q: '', list: '', stage: 0 });
      return;
    }
    if (sel) {
      reset(mode);
      return;
    }
    if (mobile && stage) {
      setStage(0);
      return;
    }
    change({ fold: true });
  };

  const depth = stack.current.length,
    backRef = useRef(null),
    prior = useRef(0),
    popping = useRef(false);
  backRef.current = back;
  useEffect(() => {
    const handle = () => {
      if (stack.current.length) {
        popping.current = true;
        backRef.current();
      }
    };
    window.addEventListener('popstate', handle);
    return () => window.removeEventListener('popstate', handle);
  }, []);
  useEffect(() => {
    try {
      if (!popping.current) {
        for (let i = prior.current + 1; i <= depth; i++) history.pushState({ depth: i }, '');
      }
      prior.current = depth;
      popping.current = false;
    } catch {}
  }, [depth]);

  const foldPanel = () => {
    if (mobile && stage > 0) setStage(0);
    else change({ fold: true });
    document.activeElement?.blur();
  };
  const search = (q) => change({ q, stage: 2 });
  const catalog = (list) => {
    if (nav.list) change({ list });
    else push({ list, stage: 2, q: '' });
  };
  const open = (sel, m = 'explore', id = null, poi = null) => {
    close();
    document.activeElement?.blur();
    if (m === 'plan' || m === 'trip') setTravelSub(m);
    const onlyCity = m === 'explore' ? soleCity(sel) : null;
    if (onlyCity) return goCity(onlyCity, poi);
    if (sel === nav.sel && m === nav.mode && nav.cid == null && nav.id === id) {
      atlas.current?.target(sel);
      return;
    }
    push({ ...emptyNav, mode: m, sel, id, poi, stage: 1 });
  };
  const goCity = (t, i = null) => {
    if (!t) return;
    close();
    document.activeElement?.blur();
    direction.current = 1;
    const country = { ...emptyNav, mode: 'explore', sel: t.code, stage: 1 };
    const v = { ...country, cid: t.id };
    const isParent = mode === 'explore' && sel === t.code && !cid;
    if (mode === 'explore' && cid === t.id) {
      if (poi === i) {
        atlas.current?.target(sel);
        return;
      }
      if (poi == null && i != null) push({ poi: i, stage: 1, fold: false, zen: false });
      else change({ poi: i, stage: 1, fold: false, zen: false });
      return;
    }
    stack.current.push([
      nav,
      scroll.current?.scrollTop ?? 0,
      atlas.current?.goal || atlas.current?.cam,
    ]);
    if (!isParent && hasMultipleCities(t.code)) stack.current.push([country, 0]);
    if (i != null) stack.current.push([v, 0]);
    navTo({ ...v, poi: i });
  };
  const filterCities = (filter) => {
    if (scroll.current) scroll.current.scrollTop = 0;
    change({ filter, stage: 2 });
  };
  const openRecord = (id) => {
    const t = trips.find((t) => t.id === id);
    if (t) open(t.code, 'trip', id);
  };
  const focus = (i) => goCity(place, i);
  const changeTab = (tab) => {
    if (scroll.current)
      scroll.current.scrollTo({ top: 0, behavior: reduce() ? 'instant' : 'smooth' });
    change({ tab, stage: stage === 0 ? 1 : stage });
  };
  const current =
    mode === 'plan'
      ? plannedStops.find((t) => t.id === id)
      : mode === 'trip'
        ? trips.find((t) => t.id === id)
        : null;
  const place = useMemo(
    () =>
      current && current.cityId == null
        ? nearbyCity(current)
        : cityIndex.get(cid ?? current?.cityId),
    [cid, current],
  );
  const city = useMemo(() => current || (place ? cart(place, poi) : null), [current, place, poi]);
  const cards = useMemo(
    () => (sel && !city && mode === 'explore' ? lookup(nav.filter, sel, true).map((x) => x.t) : []),
    [sel, city, mode, nav.filter],
  );
  const info = useMemo(() => snapshot(query, result), [query, result]);
  const assessments = useMemo(() => {
    const rows = new Map();
    if (result && info.data)
      for (const [id, row] of Object.entries(result.itinerary))
        rows.set(id, pathInfo(row.paths, info.data));
    return rows;
  }, [info, result]);

  const pick = (code) => {
    if (mode === 'explore' && place && code === sel) {
      back();
      return;
    }
    if (mode === 'plan') {
      show('add', code);
    } else if (mode === 'trip') {
      const r = trips.find((t) => t.code === code);
      if (r) openRecord(r.id);
      else open(code);
    } else if (code !== sel || poi != null) open(code);
    else atlas.current?.target(sel);
  };

  const segment =
    mode === 'plan' && current
      ? entryGroups(activeLine).find((g) => g.visits.includes(current))
      : null;

  const confirm = (check, path, value) => {
    const key = {
      code: check.input.code,
      routeId: path.routeId,
      documentId: path.documentId,
      authorizationId: path.authorizationId ?? null,
      entryOn: segment?.start ?? current?.start ?? query.trip.startsOn,
      exitOn: segment?.end ?? current?.end ?? query.trip.endsOn,
    };
    setFacts((arr) => [
      ...arr.filter((x) => !Object.keys(key).every((k) => key[k] === x[k])),
      ...(value === null
        ? []
        : [{ ...key, id: crypto.randomUUID(), travelerId: 'traveler-primary', value }]),
    ]);
  };

  const createJourney = (name) => {
    const clean = name.trim();
    if (!clean) return;
    const item = { id: crypto.randomUUID(), name: clean };
    setJourneys((arr) => [...(arr ?? []), item]);
    setActiveTripId(item.id);
    close();
    say('已创建行程 ' + clean);
  };

  const renameJourney = (tripId, name) => {
    const clean = name.trim();
    if (!clean) return;
    setJourneys((arr) => {
      const list = arr ?? [];
      if (list.some((j) => j.id === tripId))
        return list.map((j) => (j.id === tripId ? { ...j, name: clean } : j));
      return [...list, { id: tripId, name: clean }];
    });
    close();
    say('已重命名行程');
  };

  const deleteJourney = (tripId) => {
    setLine((arr) => arr.filter((s) => (s.tripId || DEFAULT_TRIP_ID) !== tripId));
    setJourneys((arr) => (arr ?? []).filter((j) => j.id !== tripId));
    close();
    reset('plan');
    say('已删除行程');
  };

  const save = (t, edit, newJourneyName) => {
    let targetTripId = t.tripId || resolvedTripId;
    if (!edit && newJourneyName) {
      const created = { id: crypto.randomUUID(), name: newJourneyName.trim() || t.city + '行程' };
      targetTripId = created.id;
      setJourneys((arr) => [...(arr ?? []), created]);
    } else if (!edit && !journeys.some((j) => j.id === targetTripId)) {
      setJourneys((arr) => [
        ...(arr ?? []),
        {
          id: targetTripId,
          name: targetTripId === DEFAULT_TRIP_ID ? t.city.slice(0, 55) + '行程' : '新行程',
        },
      ]);
    }
    const row = { ...t, tripId: targetTripId };
    setLine((arr) => (edit ? arr.map((x) => (x.id === row.id ? row : x)) : [...arr, row]));
    setActiveTripId(targetTripId);
    close();
    if (!edit) {
      reset('plan');
      say('已加入' + row.city);
    } else say('日期已更新');
  };

  // Archiving a planned stop moves it cleanly into trips (已走过) and removes the planned stub.
  const commit = (t, convert) => {
    const source = convert && segment?.visits.length > 1 ? segment.visits : [t],
      entryId = crypto.randomUUID();
    const added = source.map((v) => ({
      ...v,
      id: crypto.randomUUID(),
      entryId,
      doc: t.doc,
      poi: undefined,
      tripId: undefined,
    }));
    setTrips((arr) => [...added, ...arr].sort((x, y) => y.start.localeCompare(x.start)));
    if (convert) {
      const archivedIds = new Set(source.map((v) => v.id));
      setLine((arr) => arr.filter((x) => !archivedIds.has(x.id)));
    }
    reset('trip');
    say(added.length > 1 ? added.length + ' 座城市已归档至已走过' : t.city + '已归档至已走过');
  };

  const updateTrip = (updated) => {
    setTrips((arr) =>
      arr
        .map((x) => (x.id === updated.id ? updated : x))
        .sort((x, y) => y.start.localeCompare(x.start)),
    );
    close();
    say('记录已更新');
  };

  const eraseTrip = (t) => {
    setTrips((arr) => arr.filter((x) => x.id !== t.id));
    close();
    reset('trip');
    say('已删除' + t.city + '记录');
  };

  const erase = (t) => {
    setLine((arr) => arr.filter((x) => x.id !== t.id));
    reset('plan');
    say('已移除' + t.city);
  };

  const saveVisa = (visa) => {
    setVisas((arr) => {
      const list = arr ?? [];
      return list.some((v) => v.id === visa.id)
        ? list.map((v) => (v.id === visa.id ? visa : v))
        : [...list, visa];
    });
    if (!query.include) setQuery((q) => ({ ...q, include: true }));
    say('签证已保存');
  };

  const deleteVisa = (visaId) => {
    setVisas((arr) => (arr ?? []).filter((v) => v.id !== visaId));
    say('已移除签证');
  };

  const star = (t, i) => {
    const key = siteKey(t, i);
    setFavs((x) => toggleItem(x, key));
    say(favs.includes(key) ? '已取消收藏' : '已收藏' + t.sites[i][0]);
  };
  const toggleZen = () => change({ zen: !zen, fold: false });
  const lit = (c, on) => atlas.current?.nodes.get(c)?.classList.toggle('lit', on);

  const a = {
    ...nav,
    pickPoint: (point = {}) => {
      close();
      setPicking(point);
    },
    segment,
    goCity,
    place,
    cards,
    filterCities,
    cover,
    chooseCover,
    touch,
    shift,
    modal,
    show,
    close,
    foldPanel,
    back,
    reset,
    search,
    catalog,
    setStage,
    open,
    openRecord,
    current,
    focus,
    info,
    query,
    setQuery,
    tools,
    setTools,
    confirm,
    failed,
    changeTab,
    assessments,
    scroll,
    mobile,
    star,
    favs,
    trips,
    line: activeLine,
    allLine: plannedStops,
    tripList,
    activeTripId: resolvedTripId,
    setActiveTripId,
    createJourney,
    renameJourney,
    deleteJourney,
    visas,
    saveVisa,
    deleteVisa,
    save,
    commit,
    updateTrip,
    eraseTrip,
    erase,
    legal: () => {
      close();
      lawTo(true);
    },
    logout,
    reminders,
    setReminders: setter('reminders'),
    status,
    toggleZen,
    atlas,
    lit,
  };

  events.current = {
    pick,
    pin: setPicking,
    goCity,
    addCityToPlan: (t) => show('add', t.code, t.id),
    openStop: (t) => open(t.code, mode, t.id),
    blank: () => {
      if (sel && !zen) back();
      else if (mobile && stage && !zen) setStage(0);
      document.activeElement?.blur();
    },
  };

  useLayoutEffect(() => {
    let map;
    try {
      map = new Atlas(canvas.current, markers.current, tip.current, events);
      atlas.current = map;
    } catch {
      fail(true);
    }
    const resized = () => mobileTo(small());
    window.addEventListener('resize', resized);
    return () => {
      window.removeEventListener('resize', resized);
      map?.dispose();
    };
  }, []);

  useLayoutEffect(() => {
    try {
      atlas.current?.sync({
        mode,
        selected: sel,
        city,
        place,
        cards,
        poi,
        info,
        stage,
        fold,
        zen,
        showNames: true,
        trips,
        line: activeLine,
        favs,
      });
    } catch (e) {
      console.error(e);
      fail(true);
    }
  }, [mode, sel, city, place, cards, poi, info, stage, fold, zen, trips, activeLine, favs, mobile]);

  const key =
    mode + ':' + cid + ':' + sel + ':' + id + ':' + poi + ':' + list + ':' + resolvedTripId;
  const busyFocus = useRef(null);
  useLayoutEffect(() => {
    const old = busyFocus.current;
    if (old && old !== modal?.kind && modal?.kind && refFocus())
      document.querySelector('dialog header button')?.focus({ preventScroll: true });
    busyFocus.current = modal?.kind;
    function refFocus() {
      return !document.activeElement?.closest('dialog');
    }
  }, [modal]);
  useEffect(() => {
    if (!atlas.current) return;
    let done = false;
    document.fonts.ready.then(() => {
      if (!done) atlas.current.draw();
    });
    return () => {
      done = true;
    };
  }, []);
  useLayoutEffect(() => {
    if (scroll.current) {
      scroll.current.scrollTop = restore.current;
      restore.current = 0;
    }
    const p = pane.current;
    if (!p || reduce()) return;
    const anim = p.animate(
      [
        { transform: 'translateX(' + direction.current * 13 + 'px)', opacity: 0.26 },
        { transform: 'none', opacity: 1 },
      ],
      { duration: 235, easing: 'cubic-bezier(.16,1,.3,1)' },
    );
    return () => anim.cancel();
  }, [key, fold, zen]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => say(''), 1700);
    return () => clearTimeout(t);
  }, [toast]);
  useEffect(() => {
    const fn = (e) => {
      if (modal || (picking && e.key !== 'Escape')) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        back();
      }
      if (
        !law &&
        e.key === '/' &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.target.matches('input,textarea')
      ) {
        e.preventDefault();
        reset('explore');
        requestAnimationFrame(() => document.querySelector('.search input')?.focus());
      }
    };
    window.addEventListener('keydown', fn);
    return () => window.removeEventListener('keydown', fn);
  });

  const gesture = (e) => {
    const box = pane.current.closest('#panel');
    swipe.current = { y: e.clientY, h: box.offsetHeight, box };
    e.currentTarget.setPointerCapture(e.pointerId);
    box.style.transition = 'none';
  };
  const move = (e) => {
    if (!swipe.current) return;
    const { box, y, h } = swipe.current;
    box.style.height = within(h + y - e.clientY, 95, innerHeight - 80) + 'px';
  };
  const release = (e) => {
    if (!swipe.current) return;
    const { y, box } = swipe.current,
      dy = y - e.clientY;
    swipe.current = null;
    box.style.transition = '';
    box.style.height = '';
    if (e.type === 'pointercancel') return;
    if (Math.abs(dy) < 7) setStage(stage === 2 ? 0 : 2);
    else if (dy > 0) setStage(dy > 145 ? 2 : Math.min(stage + 1, 2));
    else if (!stage && dy < -50) change({ fold: true });
    else setStage(dy < -160 ? 0 : Math.max(0, stage - 1));
    if (dy < 0) document.activeElement?.blur();
  };

  const inTravel = mode !== 'explore';

  return (
    <>
      <main
        className={
          'workspace ' +
          mode +
          ' stage' +
          stage +
          (sel ? ' selected' : '') +
          (fold ? ' folded' : '') +
          (picking ? ' zen picking' : zen ? ' zen' : '')
        }
        inert={law || undefined}
        aria-hidden={law || undefined}
      >
        <i id="sheetSize" />
        <canvas ref={canvas} id="chart" aria-label="世界地图" tabIndex={0} />
        <div ref={markers} id="markers" />
        <div className="grain" />
        <div ref={tip} id="tip" hidden />
        {!zen && !picking && (
          <>
            <button
              id="brand"
              aria-label="回到探索"
              onClick={() => {
                reset('explore');
                requestAnimationFrame(() => atlas.current?.target(''));
              }}
            >
              <Brand />
            </button>
            <nav
              className="surface"
              id="modes"
              aria-label="地图模式"
              style={{ '--mode': inTravel ? 1 : 0 }}
            >
              <button aria-pressed={!inTravel} onClick={() => reset('explore')}>
                {icon(Compass, 17)}
                探索
              </button>
              <button aria-pressed={inTravel} onClick={() => reset('travel')}>
                {icon(Briefcase, 17)}
                旅行
              </button>
            </nav>
            <div id="accounts" className="surface">
              <button className="passport" onClick={() => show('wallet')}>
                {icon(BookUser)}证件
              </button>
              <Icon label="个人中心" symbol={UserRound} action={() => show('account')} />
            </div>
            {fold ? (
              <button
                id="mini"
                className="surface"
                aria-label="展开面板"
                onClick={() => change({ fold: false, stage: 1 })}
              >
                {icon(PanelLeftOpen)}
                {sel ? place?.name || shortName(sel) : inTravel ? '旅行' : '探索'}
              </button>
            ) : (
              <aside
                id="panel"
                className="surface"
                onTransitionEnd={(e) => {
                  if (e.target === e.currentTarget && e.propertyName === 'height')
                    atlas.current?.draw();
                }}
              >
                <button
                  className="grip"
                  aria-label="调整面板高度"
                  onPointerDown={gesture}
                  onPointerMove={move}
                  onPointerUp={release}
                  onPointerCancel={release}
                  onClick={(e) => {
                    if (!e.detail) setStage(stage === 2 ? 0 : 2);
                  }}
                >
                  <i />
                </button>
                <div ref={pane} className="inner">
                  {sel && (!id || current) ? (
                    mode === 'explore' && !place && hasMultipleCities(sel) ? (
                      <Country a={a} />
                    ) : (
                      <Detail a={a} />
                    )
                  ) : mode === 'explore' ? (
                    <Explore a={a} />
                  ) : (
                    <Travel a={a} />
                  )}
                </div>
              </aside>
            )}
          </>
        )}
        {picking && (
          <PointPicker
            seed={picking}
            map={atlas.current}
            cancel={() => setPicking(null)}
            confirm={(point) => {
              setPicking(null);
              show('add', point.code, null, { point });
            }}
          />
        )}
        {!broken && <Rail a={a} />}
        <div id="scale" />
        <div id="attr">
          <a href="https://openfreemap.org/" target="_blank" rel="noreferrer">
            OpenFreeMap
          </a>
          <a href="https://www.openmaptiles.org/" target="_blank" rel="noreferrer">
            © OpenMapTiles
          </a>
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
            © OpenStreetMap
          </a>
          <span>Natural Earth</span>
          <button className="tileRetry" onClick={() => atlas.current?.tiles.retry()}>
            重试街道图
          </button>
        </div>
        {status === 'saving' && (
          <div className="sync" role="status">
            正在同步
          </div>
        )}
        {status === 'conflict' && (
          <button className="toast" onClick={() => location.reload()}>
            其他窗口已更新，重新载入
          </button>
        )}
        {status === 'error' && (
          <button className="toast" onClick={retry}>
            未同步，点击重试
          </button>
        )}
        {status === 'saved' && failed && (
          <button className="toast" onClick={retryEvaluation}>
            入境查询失败，点击重试
          </button>
        )}
        {status === 'saved' && !failed && broken && (
          <div className="toast">地图暂不可用，仍可查列表</div>
        )}
        {status === 'saved' && !failed && toast && (
          <div className="toast" role="status" key={toast}>
            {toast}
          </div>
        )}
        {modal?.kind === 'gallery' || modal?.kind === 'grid' ? (
          <Gallery a={a} />
        ) : (
          modal && <Modal key={modal.kind + (modal.code || '') + (modal.sub || '')} a={a} />
        )}
      </main>
      {law && <Legal close={back} />}
    </>
  );
}

export { Work };
