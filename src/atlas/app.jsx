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
  Route,
  Stamp,
  Bookmark,
  BookUser,
  UserRound,
  PanelLeftOpen,
  ChevronUp,
} from 'lucide-react';
import { useWorkspace } from './useWorkspace';
import {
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
} from './shared.jsx';
import { useEffect, useState, useRef, useMemo, useLayoutEffect } from 'react';
import { gateway } from './gateway';
import { posters, Gallery } from './posters.jsx';
import { cityIndex, cart, lookup, siteKey } from './catalog.jsx';
import { primaryCity, bundle } from './resources.jsx';
import { migrateArchiveV1 } from '../model/migrate.ts';
import { calculateSnapshot } from '../engine/snapshot.ts';
import { includes, Detail, Explore, Plan, Journeys, Modal } from './panels.jsx';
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
  const { state, setter, status, retry } = useWorkspace(snapshotData, {
    query: initial,
    facts: [],
    tools: [],
    line: [],
    trips: [],
    favs: [],
    reminders: false,
  });
  const { query, facts, tools, line, trips, favs, reminders } = state;
  const setQuery = setter('query'),
    setFacts = setter('facts'),
    setTools = setter('tools'),
    setLine = setter('line'),
    setTrips = setter('trips'),
    setFavs = setter('favs');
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
  const [cover, chooseCover] = useState('JP'),
    touch = useRef(0);
  const shift = (dir) =>
    chooseCover((c) => posters[(posters.indexOf(c) + dir + posters.length) % posters.length]);
  const [nav, navTo] = useState(emptyNav),
    { mode, sel, cid, id, poi, tab, list, q, fold, zen, stage } = nav;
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
    show = (kind, code, cityId) => popup({ kind, code, cityId });
  const setStage = (stage) => change({ stage });
  const reset = (mode) => {
    if (mode === 'explore' && atlas.current) {
      atlas.current.recenter = true;
      atlas.current.restore = null;
      atlas.current.returnTo = null;
      if (!sel && nav.mode === mode) {
        atlas.current.recenter = false;
        atlas.current.target('');
      }
    }
    direction.current = 1;
    restore.current = 0;
    stack.current = [];
    navTo({ ...emptyNav, mode, stage: mode === 'explore' ? 0 : 1 });
    close();
  };
  const back = () => {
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
    if (!isParent) stack.current.push([country, 0]);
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
      ? line.find((t) => t.id === id)
      : mode === 'trip'
        ? trips.find((t) => t.id === id)
        : null;
  const place = cityIndex.get(cid ?? current?.cityId ?? (current ? primaryCity[sel] : null));
  const city = useMemo(() => current || (place ? cart(place, poi) : null), [current, place, poi]);
  const cards = useMemo(
    () => (sel && !city && mode === 'explore' ? lookup(nav.filter, sel, true).map((x) => x.t) : []),
    [sel, city, mode, nav.filter],
  );
  const info = useMemo(() => snapshot(query, trips, facts), [query, trips, facts]);
  const assessments = useMemo(() => {
    const m = new Map();
    const data = queryArchive(query);
    if (!data) return m;
    const arc = migrateArchiveV1(data);
    arc.facts = facts;
    arc.stays = entryGroups(trips).map((t) => ({
      id: t.id,
      travelerId: 'traveler-primary',
      jurisdictionId: t.code,
      entryOn: t.start,
      exitOn: t.end,
      status: 'actual',
      kind: 'visit',
      documentId: t.doc || 'passport-cn',
    }));
    for (const t of entryGroups(line)) {
      if (t.recorded) continue;
      arc.preferences.trip = {
        ...arc.preferences.trip,
        entryOn: t.start,
        exitOn: t.end,
        purposeId: 'tourism',
      };
      const paths = calculateSnapshot(bundle, arc, [t.code], query.ids).results[0].paths;
      if (t.code && find(t.code))
        m.set(
          t.id,
          pathInfo(paths, {
            ...data,
            trip: { purpose: 'tourism', startsOn: t.start, endsOn: t.end },
          }),
        );
      const r = m.get(t.id);
      for (const visit of t.visits) m.set(visit.id, r);
      if (r?.p?.state === 'eligible')
        arc.stays = [
          ...arc.stays,
          {
            id: t.id,
            travelerId: 'traveler-primary',
            jurisdictionId: t.code,
            entryOn: t.start,
            exitOn: t.end,
            status: 'actual',
            kind: 'visit',
            documentId: r.p.documentId,
            authorizationId: r.p.authorizationId,
            usesAuthorizationEntry: !!r.p.authorizationId,
          },
        ];
    }
    return m;
  }, [line, query, trips, facts]);
  const pick = (code) => {
    if (mode === 'explore' && place && code === sel) {
      back();
      return;
    }
    if (mode === 'plan') {
      const z = line.find((t) => t.code === code);
      if (z) open(code, 'plan', z.id);
      else show('add', code);
    } else if (mode === 'trip') {
      const r = trips.find((t) => t.code === code);
      if (r) openRecord(r.id);
      else open(code);
    } else if (code !== sel || poi != null) open(code);
    else atlas.current?.target(sel);
  };
  const segment =
    mode === 'plan' && current ? entryGroups(line).find((g) => g.visits.includes(current)) : null;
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
  const save = (t, edit) => {
    setLine((arr) => (edit ? arr.map((x) => (x.id === t.id ? t : x)) : [...arr, t]));
    close();
    if (!edit) {
      reset('plan');
      say('已加入' + t.city);
    } else say('日期已更新');
  };
  const commit = (t, convert) => {
    const source = convert && segment?.visits.length > 1 ? segment.visits : [t],
      entryId = crypto.randomUUID();
    const added = source.map((v) => ({
      ...v,
      id: crypto.randomUUID(),
      entryId,
      doc: t.doc,
      poi: undefined,
    }));
    setTrips((arr) => [...added, ...arr].sort((x, y) => y.start.localeCompare(x.start)));
    if (convert)
      setLine((arr) =>
        arr.map((x) => {
          const n = source.findIndex((v) => v.id === x.id);
          return n < 0 ? x : { ...x, recorded: added[n].id };
        }),
      );
    reset('trip');
    say(added.length > 1 ? added.length + ' 座城市已记入旅迹' : t.city + '已记入旅迹');
  };
  const erase = (t) => {
    setLine((arr) => arr.filter((x) => x.id !== t.id));
    reset('plan');
    say('已移除' + t.city);
  };
  const star = (t, i) => {
    const key = siteKey(t, i);
    setFavs((x) => includes(x, key));
    say(favs.includes(key) ? '已取消收藏' : '已收藏' + t.sites[i][0]);
  };
  const toggleZen = () => change({ zen: !zen, fold: false });
  const lit = (c, on) => atlas.current?.nodes.get(c)?.classList.toggle('lit', on);
  const a = {
    ...nav,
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
    changeTab,
    assessments,
    scroll,
    mobile,
    star,
    favs,
    trips,
    line,
    save,
    commit,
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
    goCity,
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
        line,
      });
    } catch (e) {
      console.error(e);
      fail(true);
    }
  }, [mode, sel, city, place, cards, poi, info, stage, fold, zen, trips, line, mobile]);
  const key = mode + ':' + cid + ':' + sel + ':' + id + ':' + poi + ':' + list;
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
      if (modal) return;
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
          (zen ? ' zen' : '')
        }
        inert={law || undefined}
        aria-hidden={law || undefined}
      >
        <i id="sheetSize" />
        <canvas ref={canvas} id="chart" aria-label="世界地图" tabIndex={0} />
        <div ref={markers} id="markers" />
        <div className="grain" />
        <div ref={tip} id="tip" hidden />
        {!zen && (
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
              style={{ '--mode': ['explore', 'plan', 'trip'].indexOf(mode) }}
            >
              {[
                [Compass, '探索', 'explore'],
                [Route, '行程', 'plan'],
                [Stamp, '旅迹', 'trip'],
              ].map(([I, text, m]) => (
                <button key={m} aria-pressed={mode === m} onClick={() => reset(m)}>
                  {icon(I, 17)}
                  {text}
                </button>
              ))}
            </nav>
            <div id="accounts" className="surface">
              <Icon label="收藏夹" symbol={Bookmark} action={() => show('saved')} />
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
                {sel
                  ? place?.name || shortName(sel)
                  : mode === 'plan'
                    ? '行程'
                    : mode === 'trip'
                      ? '旅迹'
                      : '探索'}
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
                    mode === 'explore' && !place ? (
                      <Country a={a} />
                    ) : (
                      <Detail a={a} />
                    )
                  ) : mode === 'explore' ? (
                    <Explore a={a} />
                  ) : mode === 'plan' ? (
                    <Plan a={a} />
                  ) : (
                    <Journeys a={a} />
                  )}
                </div>
              </aside>
            )}
            {mode === 'explore' && place ? null : mode === 'explore' ? (
              <button id="legend" className="surface" onClick={() => show('legend')}>
                {['free', 'owned', 'arrival', 'required', 'pending'].map((z) => (
                  <span key={z}>
                    <i className="chip" style={{ background: colors[z] }} />
                    {labels[z]}
                  </span>
                ))}
                {icon(ChevronUp, 14)}
              </button>
            ) : (
              <div id="legend" className="surface">
                <i
                  className="chip"
                  style={{ background: mode === 'trip' ? colors.visited : '#de5024' }}
                />
                {mode === 'plan' ? '行程顺序' : '已到访'}
              </div>
            )}
          </>
        )}
        {!broken && <Rail a={a} />}
        <div id="scale" />
        <div id="attr">
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
            © OpenStreetMap
          </a>
          <span>Natural Earth</span>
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
        {status === 'saved' && broken && <div className="toast">地图暂不可用，仍可查列表</div>}
        {status === 'saved' && toast && (
          <div className="toast" role="status" key={toast}>
            {toast}
          </div>
        )}
        {modal?.kind === 'gallery' || modal?.kind === 'grid' ? (
          <Gallery a={a} />
        ) : (
          modal && <Modal key={modal.kind} a={a} />
        )}
      </main>
      {law && <Legal close={back} />}
    </>
  );
}

export { Work };
