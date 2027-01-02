/**
 * Tropic 回归线应用主入口组件：
 * 统筹登录门户、工作区状态同步、层级导航、地图交互事件与弹窗/侧栏渲染。
 */
import { displayStops } from '../regionNames.ts';
import { daysBetween } from '../atlasHelpers.ts';
import { Icon, Brand, icon, Legal } from './art.jsx';
import { NotifyHost, useNotify } from './notify.jsx';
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
  Star,
  UserRound,
} from 'lucide-react';
import { useWorkspace, normalizeWorkspace, isEvaluationReady } from './useWorkspace';
import {
  DEFAULT_TRIP_ID,
  day,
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
import { useEffect, useState, useRef, useMemo, useLayoutEffect, lazy, Suspense } from 'react';
import { gateway } from './gateway';
import { posters } from './posterCatalog.jsx';

const Gallery = lazy(() => import('./posters.jsx').then((m) => ({ default: m.Gallery })));
import {
  cityIndex,
  cart,
  lookup,
  nearestCity,
  siteKey,
  hasMultipleCities,
  soleCity,
  regionCity,
  territories,
} from './catalog.jsx';
import { trim } from './briefing.jsx';
import { Detail, Explore, Travel, CitySelectPanel, FavoritesPanel } from './panels.jsx';
import { PointPicker, nearbyCity } from './pointPicker.jsx';
import { Modal } from './modals.jsx';
import { Atlas } from './chart.jsx';
import { Country } from './places.jsx';
import { ensureCities, ensureProvinces, matchCnCityObject } from './cnDivisions.jsx';

const emptyNav = {
  mode: 'explore',
  sel: '',
  cnProv: null,
  cid: null,
  filter: '',
  id: null,
  poi: null,
  sub: '',
  list: '',
  q: '',
  stage: 0,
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
        <Icon
          label="定位当前位置"
          symbol={LocateFixed}
          cls={a.locating ? 'locating' : ''}
          action={a.locateMe}
        />
        <Icon label="世界地图" symbol={Globe2} action={() => m()?.world()} />
      </div>
    </div>
  );
}

const defaultWorkspace = {
  query: initial,
  facts: [],
  tools: [],
  line: [],
  trips: [],
  favs: [],
  reminders: false,
  journeys: [],
  visas: [],
  homeCityId: null,
};

/**
 * 首屏主体数据预加载：在撤除启动海报前并行拉取入境评估、支付适配提示并等待字体就绪，
 * 确保主地图首帧直接以完整配色呈现，不出现未着色灰斜线闪烁。
 */
async function preloadWork(snapshotData) {
  const normalized = normalizeWorkspace(snapshotData?.state ?? null, defaultWorkspace);
  const shouldEvaluate = Boolean(snapshotData?.revision) && isEvaluationReady(normalized);
  const evalPromise = shouldEvaluate
    ? gateway.evaluate(snapshotData.revision).catch(() => null)
    : Promise.resolve(null);
  const payPromise = gateway.post('briefings/payments', normalized.tools).catch(() => ({}));
  const fontsPromise =
    typeof document !== 'undefined' && document.fonts?.ready
      ? Promise.race([document.fonts.ready, new Promise((resolve) => setTimeout(resolve, 800))])
      : Promise.resolve();
  const [initialEvaluation, initialPayAlerts] = await Promise.all([
    evalPromise,
    payPromise,
    fontsPromise,
  ]);
  return { initialEvaluation, initialPayAlerts };
}

function Work({
  snapshotData,
  accountProfile = null,
  initialEvaluation = null,
  initialPayAlerts = null,
}) {
  const { state, setter, toggleFavorite, status, retry, result, failed, retryEvaluation } =
    useWorkspace(snapshotData, defaultWorkspace, initialEvaluation);
  const { query, tools, favs, reminders } = state;
  const line = useMemo(() => displayStops(state.line), [state.line]);
  const trips = useMemo(() => displayStops(state.trips), [state.trips]);
  const journeys = state.journeys ?? [];
  const visas = state.visas ?? [];
  const homeCityId = state.homeCityId ?? null;
  const homeCity = useMemo(
    () => (homeCityId != null ? (cityIndex.get(homeCityId) ?? null) : null),
    [homeCityId],
  );
  const setQuery = setter('query'),
    setFacts = setter('facts'),
    setTools = setter('tools'),
    setLine = setter('line'),
    setTrips = setter('trips'),
    setFavs = setter('favs'),
    setJourneys = setter('journeys'),
    setVisas = setter('visas'),
    setHomeCityId = setter('homeCityId');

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

  // One city = one planned trip; preserve user's manual order in `line`.
  const plannedStops = useMemo(() => line.filter((s) => !s.recorded), [line]);
  const groupList = useMemo(
    () => (journeys ?? []).filter((j) => j && j.id && j.id !== DEFAULT_TRIP_ID),
    [journeys],
  );
  const validGroupIds = useMemo(() => new Set(groupList.map((g) => g.id)), [groupList]);
  const [activeGroupId, setActiveGroupId] = useState('');
  const resolvedGroupId = useMemo(
    () => (activeGroupId && validGroupIds.has(activeGroupId) ? activeGroupId : ''),
    [activeGroupId, validGroupIds],
  );

  const activeLine = useMemo(
    () =>
      resolvedGroupId ? plannedStops.filter((s) => s.tripId === resolvedGroupId) : plannedStops,
    [plannedStops, resolvedGroupId],
  );

  const [travelSub, setTravelSub] = useState('plan');
  const [exploreScope, setExploreScopeState] = useState('intl');
  const intlPosters = useMemo(() => posters.filter((c) => c !== 'CN'), []);
  const [cover, chooseCover] = useState('JP'),
    touch = useRef(0);
  const shift = (dir) =>
    chooseCover(
      (c) => intlPosters[(intlPosters.indexOf(c) + dir + intlPosters.length) % intlPosters.length],
    );
  const [nav, navTo] = useState(emptyNav),
    { mode, sel, cid, id, poi, sub, list, q, zen, stage } = nav;
  const [picking, setPicking] = useState(null);
  const [citySelect, setCitySelect] = useState(null);
  const [favView, setFavView] = useState(false);
  const [userLoc, setUserLoc] = useState(null);
  const [locating, setLocating] = useState(false);
  const stopReminders = useMemo(
    () =>
      Object.fromEntries(line.filter((t) => t.reminderDays > 0).map((t) => [t.id, t.reminderDays])),
    [line],
  );
  // 旧版本仅在浏览器记录提前天数，只迁移当前账号仍存在且从未设置过的计划。
  useEffect(() => {
    try {
      const legacy = JSON.parse(localStorage.getItem('tropic-stop-reminders-v1') || '{}');
      const imported = line.map((t) =>
        t.reminderDays == null && [1, 3, 7].includes(legacy?.[t.id])
          ? { ...t, reminderDays: legacy[t.id] }
          : t,
      );
      if (imported.some((t, i) => t !== line[i])) {
        setLine(imported);
        setter('reminders')(true);
      }
    } catch {
      /* 浏览器禁止访问本地存储时保留服务端设置 */
    }
  }, []);
  const [payAlerts, setPayAlerts] = useState(initialPayAlerts);
  const preloadedToolsRef = useRef(initialPayAlerts !== null ? tools : null);
  useEffect(() => {
    if (preloadedToolsRef.current === tools) {
      preloadedToolsRef.current = null;
      return;
    }
    let active = true;
    setPayAlerts(null);
    gateway
      .post('briefings/payments', tools)
      .then((data) => {
        if (active) setPayAlerts(data);
      })
      .catch(() => {
        if (active) setPayAlerts({});
      });
    return () => {
      active = false;
    };
  }, [tools]);
  const notify = useNotify();
  const say = (text, opts) =>
    notify.light(typeof text === 'string' ? { text, tone: 'success', ...opts } : text);
  const [modal, popup] = useState(() =>
      location.search === '?connections'
        ? { kind: 'connections' }
        : location.search === '?settings'
          ? { kind: 'notifications' }
          : null,
    ),
    [law, lawTo] = useState(''),
    [mobile, mobileTo] = useState(small),
    [broken, fail] = useState(false);
  const canvas = useRef(null),
    markers = useRef(null),
    tip = useRef(null),
    atlas = useRef(null),
    events = useRef(null),
    scroll = useRef(null),
    pane = useRef(null),
    swipe = useRef(null),
    direction = useRef(1);

  // === 导航、探索域与覆层统一控制 ===
  const change = (patch) => navTo((n) => ({ ...n, ...patch }));
  const clearOverlays = () => {
    setCitySelect(null);
    setFavView(false);
    setPicking(null);
  };
  const switchExploreScope = (nextScope) => {
    setExploreScopeState(nextScope);
    if (nav.list) change({ list: '' });
    if (scroll.current) scroll.current.scrollTop = 0;
    if (nextScope === 'cn') {
      ensureProvinces();
      atlas.current?.target('CN');
    } else {
      atlas.current?.world();
    }
  };
  const push = (patch) => {
    direction.current = 1;
    change({ stage: 1, zen: false, ...patch });
  };
  const close = () => popup(null),
    show = (kind, code, cityId, extra) => popup({ kind, code, cityId, ...extra });
  const setStage = (stage) => change({ stage });

  const startCitySelect = (opts) => {
    close();
    setFavView(false);
    direction.current = 1;
    const next = {
      purpose: opts.purpose,
      filterCode: opts.filterCode || '',
      cnProv: opts.cnProv || null,
      q: '',
      returnModal: opts.returnModal || null,
    };
    setCitySelect(next);
    if (mobile) setStage(1);
    if (next.filterCode) {
      requestAnimationFrame(() => atlas.current?.target(next.filterCode));
    }
  };

  const cancelCitySelect = () => {
    const ret = citySelect?.returnModal;
    direction.current = -1;
    setCitySelect(null);
    if (ret) popup(ret);
  };

  const confirmCitySelect = (pickedCity) => {
    if (!pickedCity || !citySelect) return;
    const { purpose, returnModal } = citySelect;
    direction.current = -1;
    setCitySelect(null);
    if (purpose === 'home') {
      setHomeCityId(pickedCity.id);
      say('常住地已设为 ' + pickedCity.name);
      if (returnModal) popup(returnModal);
      return;
    }
    if (purpose === 'plan') {
      show(
        'add',
        pickedCity.policyCode || pickedCity.code,
        pickedCity.id,
        returnModal?.draft ? { draft: returnModal.draft } : undefined,
      );
      return;
    }
    if (purpose === 'history') {
      show(
        'history',
        pickedCity.policyCode || pickedCity.code,
        pickedCity.id,
        returnModal?.draft ? { draft: returnModal.draft } : undefined,
      );
      return;
    }
    if (purpose === 'editPlan') {
      show('edit', pickedCity.policyCode || pickedCity.code, pickedCity.id, {
        draft: returnModal?.draft,
      });
      return;
    }
    if (purpose === 'editHistory') {
      show('editTrip', pickedCity.policyCode || pickedCity.code, pickedCity.id, {
        draft: returnModal?.draft,
      });
      return;
    }
  };

  const toggleFavView = () => {
    if (favView) {
      closeFavView();
      return;
    }
    close();
    setCitySelect(null);
    direction.current = 1;
    setFavView(true);
    if (zen) change({ zen: false, stage: 1 });
    else if (mobile) setStage(1);
  };

  const closeFavView = () => {
    direction.current = -1;
    setFavView(false);
    atlas.current?.highlight('');
  };

  const openFav = (t, i) => {
    if (!t) return;
    setFavView(false);
    atlas.current?.highlight('');
    goCity(t, i);
  };

  /** 调用浏览器定位 API，在地图上以呼吸点标记当前位置并按需轻提示设置常住地 */
  const locateMe = () => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      notify.light({ text: '当前浏览器不支持定位', tone: 'warn' });
      return;
    }
    if (locating) return;
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const lng = pos.coords.longitude;
        const lat = pos.coords.latitude;
        setUserLoc({ lng, lat });
        atlas.current?.focusPoint(lng, lat);
        // 仅在用户尚未设置常住地且本设备尚未弹出过该轻提示时提示一次
        if (!homeCityId) {
          let prompted = false;
          try {
            prompted = Boolean(localStorage.getItem('tropic-home-loc-prompted'));
          } catch {}
          if (!prompted) {
            const hit = nearestCity(lng, lat);
            if (hit) {
              const regionName = hit.code === 'CN' ? '中国' : trim(shortName(hit.code));
              const label = regionName === hit.name ? hit.name : regionName + hit.name;
              try {
                localStorage.setItem('tropic-home-loc-prompted', '1');
              } catch {}
              notify.light({
                id: 'home-loc',
                tone: 'info',
                text: '检测到您当前正位于' + label + '，是否将其设置为您的常住地？',
                secondary: { label: '暂不' },
                action: {
                  label: '设为常住地',
                  onClick: () => {
                    setHomeCityId(hit.id);
                    say('常住地已设为 ' + hit.name);
                  },
                },
                sticky: true,
              });
            }
          }
        }
      },
      (err) => {
        setLocating(false);
        if (err.code === 1)
          notify.light({ text: '未获得定位权限，请在浏览器中允许定位', tone: 'warn' });
        else if (err.code === 3) notify.light({ text: '定位超时，请稍后重试', tone: 'warn' });
        else notify.light({ text: '暂时无法获取当前位置', tone: 'warn' });
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 },
    );
  };

  const reset = (nextMode) => {
    clearOverlays();
    const resolved = nextMode === 'travel' ? travelSub : nextMode;
    if (resolved === 'plan' || resolved === 'trip') setTravelSub(resolved);
    if (resolved === 'explore' && atlas.current) {
      atlas.current.recenter = true;
      atlas.current.restore = null;
      if (!sel && nav.mode === resolved) {
        atlas.current.recenter = false;
        atlas.current.target('');
      }
    }
    direction.current = 1;
    navTo({ ...emptyNav, mode: resolved, stage: resolved === 'explore' ? 0 : 1 });
    close();
  };

  const back = () => {
    if (picking) return setPicking(null);
    if (citySelect) return cancelCitySelect();
    if (favView) return closeFavView();
    direction.current = -1;
    if (law) {
      lawTo('');
      show('account');
      return;
    }
    if (modal) {
      close();
      return;
    }
    if (zen) {
      change({ zen: false });
      return;
    }
    // 严格按信息层级向上一级返回，不回跳此前浏览过的其他城市
    if (poi != null) {
      change({ poi: null, sub: '', stage: 1 });
      return;
    }
    if (sub) {
      change({ sub: '', stage: 1 });
      return;
    }
    if (mode === 'explore') {
      if (cid != null) {
        if (hasMultipleCities(sel)) {
          navTo({
            ...emptyNav,
            mode: 'explore',
            sel,
            cnProv: sel === 'CN' ? nav.cnProv : null,
            stage: 1,
          });
        } else {
          navTo({ ...emptyNav, mode: 'explore', stage: 0 });
        }
        return;
      }
      if (sel === 'CN' && nav.cnProv) {
        navTo({ ...emptyNav, mode: 'explore', sel: 'CN', cnProv: null, stage: 1 });
        return;
      }
      if (sel) {
        navTo({ ...emptyNav, mode: 'explore', stage: 0 });
        return;
      }
      if (q || list) {
        navTo({ ...emptyNav, mode: 'explore', stage: 0 });
        return;
      }
    } else if (sel || id != null) {
      navTo({ ...emptyNav, mode, stage: 1 });
      return;
    }
    if (mobile && stage) {
      setStage(0);
      return;
    }
  };

  const depth =
      (favView ? 1 : 0) +
      (citySelect ? 1 : 0) +
      (picking ? 1 : 0) +
      (sel ? 1 : q || list ? 1 : 0) +
      (sel === 'CN' && nav.cnProv && cid == null ? 1 : 0) +
      (cid != null && hasMultipleCities(sel) ? 1 : 0) +
      (sub ? 1 : 0) +
      (poi != null ? 1 : 0),
    backRef = useRef(null),
    prior = useRef(0),
    popping = useRef(false);
  backRef.current = back;
  useEffect(() => {
    const handle = () => {
      if (prior.current > 0) {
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

  const openSub = (nextSub) => push({ sub: nextSub });
  const search = (q) => change({ q, stage: 2 });
  const catalog = (list) => {
    if (nav.list) change({ list });
    else push({ list, stage: 2, q: '' });
  };
  const open = (sel, m = 'explore', id = null, poi = null) => {
    close();
    clearOverlays();
    document.activeElement?.blur();
    if (m === 'plan' || m === 'trip') setTravelSub(m);
    if (m === 'explore') {
      const subCity = regionCity(sel);
      if (subCity) return goCity(subCity, poi);
      const onlyCity = soleCity(sel);
      if (onlyCity) return goCity(onlyCity, poi);
    }
    if (sel === nav.sel && m === nav.mode && nav.cid == null && nav.id === id) {
      atlas.current?.target(sel);
      return;
    }
    direction.current = 1;
    navTo({ ...emptyNav, mode: m, sel, id, poi, stage: 1 });
  };
  const goCity = (t, i = null) => {
    if (!t) return;
    close();
    clearOverlays();
    document.activeElement?.blur();
    direction.current = 1;
    if (mode === 'explore' && cid === t.id) {
      if (poi === i && !sub) {
        atlas.current?.target(sel);
        return;
      }
      change({ poi: i, sub: '', stage: 1, zen: false });
      return;
    }
    navTo({
      ...emptyNav,
      mode: 'explore',
      sel: t.code,
      cnProv: t.code === 'CN' && sel === 'CN' ? nav.cnProv : null,
      cid: t.id,
      poi: i,
      stage: 1,
    });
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
    () =>
      sel && !city && mode === 'explore'
        ? lookup(nav.filter, sel, true, sel === 'CN' ? nav.cnProv?.adcode || '' : '').map(
            (x) => x.t,
          )
        : [],
    [sel, city, mode, nav.filter, nav.cnProv],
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
    if (favView) return;
    const subCity = regionCity(code);
    if (citySelect) {
      if (subCity) {
        confirmCitySelect(subCity);
        return;
      }
      const only = soleCity(code);
      if (only) {
        confirmCitySelect(only);
        return;
      }
      if (territories[code]?.length) {
        setCitySelect((cur) => (cur ? { ...cur, filterCode: code, cnProv: null, q: '' } : cur));
        atlas.current?.target(code);
      }
      return;
    }
    if (mode === 'explore' && place && code === sel) {
      back();
      return;
    }
    if (mode === 'plan') {
      if (subCity) show('add', subCity.policyCode || subCity.code, subCity.id);
      else {
        const only = soleCity(code);
        if (only) show('add', code, only.id);
        else if (territories[code]?.length) startCitySelect({ purpose: 'plan', filterCode: code });
      }
    } else if (mode === 'trip') {
      const r = trips.find((t) => t.code === code);
      if (r) openRecord(r.id);
      else open(code);
    } else if (subCity) goCity(subCity);
    else if (code !== sel || poi != null) open(code);
    else atlas.current?.target(sel);
  };

  const pickCnProvince = (prov) => {
    if (favView) return;
    ensureProvinces();
    ensureCities();
    if (citySelect) {
      setCitySelect((cur) => (cur ? { ...cur, filterCode: 'CN', cnProv: prov, q: '' } : cur));
      atlas.current?.focusBounds(prov, 28, 68);
      return;
    }
    if (mode === 'plan') {
      startCitySelect({ purpose: 'plan', filterCode: 'CN', cnProv: prov });
      atlas.current?.focusBounds(prov, 28, 68);
      return;
    }
    if (mode === 'trip') {
      atlas.current?.focusBounds(prov, 28, 68);
      return;
    }
    if (sel === 'CN' && !cid && nav.cnProv?.adcode === prov.adcode) {
      atlas.current?.target('CN');
      return;
    }
    push({ ...emptyNav, mode: 'explore', sel: 'CN', cnProv: prov, stage: 1 });
  };

  const pickCnCity = (cityDiv) => {
    if (favView) return;
    const matched = matchCnCityObject(cityDiv);
    if (citySelect) {
      if (matched) confirmCitySelect(matched);
      return;
    }
    if (mode === 'plan') {
      if (matched) show('add', 'CN', matched.id);
      return;
    }
    if (mode === 'trip') {
      const found = trips.find(
        (t) =>
          t.code === 'CN' &&
          ((matched && t.cityId === matched.id) ||
            t.city === cityDiv.name ||
            t.city === cityDiv.fullName ||
            Math.hypot(t.lng - cityDiv.cx, t.lat - cityDiv.cy) < 0.7),
      );
      if (found) openRecord(found.id);
      else if (matched) goCity(matched);
      return;
    }
    if (matched) goCity(matched);
    else open('CN');
  };

  const clearCnProv = () => change({ cnProv: null, filter: '' });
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

  const createGroup = (name, memberIds = []) => {
    const clean = name.trim();
    if (!clean) return;
    const item = { id: crypto.randomUUID(), name: clean };
    setJourneys((arr) => [...(arr ?? []).filter((j) => j.id !== DEFAULT_TRIP_ID), item]);
    if (memberIds.length) {
      const pickSet = new Set(memberIds);
      setLine((arr) => arr.map((s) => (pickSet.has(s.id) ? { ...s, tripId: item.id } : s)));
    }
    setActiveGroupId(item.id);
    close();
    say('已创建分组 ' + clean);
  };

  const renameGroup = (groupId, name) => {
    const clean = name.trim();
    if (!clean) return;
    setJourneys((arr) => (arr ?? []).map((j) => (j.id === groupId ? { ...j, name: clean } : j)));
    close();
    say('已重命名分组');
  };

  const dissolveGroup = (groupId) => {
    setLine((arr) => arr.map((s) => (s.tripId === groupId ? { ...s, tripId: null } : s)));
    setJourneys((arr) => (arr ?? []).filter((j) => j.id !== groupId));
    if (activeGroupId === groupId) setActiveGroupId('');
    close();
    say('已解散分组，行程已保留');
  };

  const addStopSpot = (stopId, spotItem) => {
    if (!stopId || !spotItem?.name) return;
    let added = false;
    let targetCity = '';
    setLine((arr) =>
      arr.map((x) => {
        if (x.id !== stopId) return x;
        targetCity = x.city || '';
        const list = x.spots ?? [];
        const dup = list.some(
          (sp) =>
            (spotItem.poi != null && sp.poi === spotItem.poi) ||
            (sp.name === spotItem.name &&
              Math.abs(sp.lng - spotItem.lng) < 0.0002 &&
              Math.abs(sp.lat - spotItem.lat) < 0.0002),
        );
        if (dup) return x;
        added = true;
        return { ...x, spots: [...list, spotItem] };
      }),
    );
    if (added) say(`已将「${spotItem.name}」加入${targetCity ? targetCity + '行程' : '行程'}`);
  };

  const removeStopSpot = (stopId, spotId) => {
    if (!stopId || !spotId) return;
    setLine((arr) =>
      arr.map((x) =>
        x.id === stopId ? { ...x, spots: (x.spots ?? []).filter((sp) => sp.id !== spotId) } : x,
      ),
    );
  };

  const reorderStopSpots = (stopId, dragSpotId, targetSpotId, position = 'before') => {
    if (!stopId || !dragSpotId || !targetSpotId || dragSpotId === targetSpotId) return;
    setLine((arr) =>
      arr.map((x) => {
        if (x.id !== stopId) return x;
        const list = x.spots ?? [];
        const fromIdx = list.findIndex((sp) => sp.id === dragSpotId);
        if (fromIdx < 0) return x;
        const item = list[fromIdx];
        const next = list.filter((sp) => sp.id !== dragSpotId);
        const toIdx = next.findIndex((sp) => sp.id === targetSpotId);
        if (toIdx < 0) {
          next.push(item);
        } else {
          next.splice(position === 'after' ? toIdx + 1 : toIdx, 0, item);
        }
        return { ...x, spots: next };
      }),
    );
  };

  const startCustomSpotPick = (stop) => {
    if (!stop) return;
    clearOverlays();
    setPicking({
      lng: stop.lng,
      lat: stop.lat,
      code: stop.code,
      city: stop.city,
      customForStopId: stop.id,
    });
  };

  const focusStopSpot = (stop, sp) => {
    if (!stop || !sp) return;
    const cityObj = stop.cityId != null ? cityIndex.get(stop.cityId) : null;
    if (cityObj && sp.poi != null && cityObj.sites?.[sp.poi]) {
      goCity(cityObj, sp.poi);
      return;
    }
    if (sp.lng != null && sp.lat != null) {
      atlas.current?.fly({
        lng: sp.lng,
        lat: Math.log(Math.tan(Math.PI / 4 + (sp.lat * Math.PI) / 360)),
        s: Math.max(atlas.current?.cam?.s || 0, 28000),
      });
    }
  };

  const reorderLine = (dragId, targetId, position = 'before', targetGroupId = undefined) => {
    if (!dragId) return;
    if (position !== 'into-group' && dragId === targetId) return;
    setLine((arr) => {
      const fromIdx = arr.findIndex((x) => x.id === dragId);
      if (fromIdx < 0) return arr;
      const item =
        targetGroupId !== undefined
          ? { ...arr[fromIdx], tripId: targetGroupId || null }
          : arr[fromIdx];
      const next = arr.filter((x) => x.id !== dragId);
      if (position === 'into-group' || !targetId) {
        next.push(item);
        return next;
      }
      const toIdx = next.findIndex((x) => x.id === targetId);
      if (toIdx < 0) {
        next.push(item);
        return next;
      }
      next.splice(position === 'after' ? toIdx + 1 : toIdx, 0, item);
      return next;
    });
  };

  const save = (t, edit, newGroupName) => {
    let targetGroupId = t.tripId && validGroupIds.has(t.tripId) ? t.tripId : null;
    if (newGroupName && newGroupName.trim()) {
      const created = { id: crypto.randomUUID(), name: newGroupName.trim() };
      targetGroupId = created.id;
      setJourneys((arr) => [...(arr ?? []).filter((j) => j.id !== DEFAULT_TRIP_ID), created]);
    }
    const row = { ...t, tripId: targetGroupId };
    setter('reminders')(
      row.reminderDays > 0 || line.some((v) => v.id !== row.id && v.reminderDays > 0),
    );
    setLine((arr) => (edit ? arr.map((x) => (x.id === row.id ? row : x)) : [...arr, row]));
    if (resolvedGroupId && resolvedGroupId !== targetGroupId) {
      setActiveGroupId(targetGroupId || '');
    }
    close();
    if (!edit) {
      reset('plan');
      say('已添加到行程：' + row.city);
    } else say('行程已更新');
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
      setter('reminders')(line.some((v) => !archivedIds.has(v.id) && v.reminderDays > 0));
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
    setter('reminders')(line.some((v) => v.id !== t.id && v.reminderDays > 0));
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
    const starred = toggleFavorite(key);
    say(starred ? '已收藏' + t.sites[i][0] : '已取消收藏');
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
    clearCnProv,
    filterCities,
    cover,
    intlPosters,
    exploreScope,
    switchExploreScope,
    chooseCover,
    touch,
    shift,
    modal,
    show,
    close,
    openSub,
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
    assessments,
    scroll,
    mobile,
    star,
    favs,
    favView,
    toggleFavView,
    closeFavView,
    openFav,
    trips,
    line: activeLine,
    allLine: plannedStops,
    groupList,
    validGroupIds,
    activeGroupId: resolvedGroupId,
    setActiveGroupId,
    createGroup,
    renameGroup,
    dissolveGroup,
    reorderLine,
    addStopSpot,
    removeStopSpot,
    reorderStopSpots,
    startCustomSpotPick,
    focusStopSpot,
    visas,
    saveVisa,
    deleteVisa,
    save,
    commit,
    updateTrip,
    eraseTrip,
    erase,
    homeCityId,
    homeCity,
    citySelect,
    setCitySelect,
    startCitySelect,
    cancelCitySelect,
    confirmCitySelect,
    legal: (tab = 'terms') => {
      close();
      lawTo(tab);
    },
    account: accountProfile,
    logout,
    reminders,
    setReminders: setter('reminders'),
    stopReminders,
    payAlerts,
    notify,
    status,
    toggleZen,
    locateMe,
    locating,
    atlas,
    lit,
  };

  events.current = {
    pick,
    pickCnProvince,
    pickCnCity,
    pin: setPicking,
    goCity: (t, i) => (citySelect ? confirmCitySelect(t) : goCity(t, i)),
    openFav,
    selectCity: confirmCitySelect,
    addCityToPlan: (t) => show('add', t.code, t.id),
    openStop: (t) => open(t.code, mode, t.id),
    blank: () => {
      if (citySelect || favView) return;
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
        cnProv: nav.cnProv,
        city,
        place,
        cards,
        poi,
        info,
        stage,
        zen,
        exploreScope,
        trips,
        line: activeLine,
        favs,
        favView,
        homeCity,
        userLoc,
        citySelect,
      });
    } catch (e) {
      console.error(e);
      fail(true);
    }
  }, [
    mode,
    sel,
    nav.cnProv,
    city,
    place,
    cards,
    poi,
    info,
    stage,
    zen,
    exploreScope,
    trips,
    activeLine,
    favs,
    favView,
    homeCity,
    userLoc,
    citySelect,
    mobile,
  ]);

  const viewBucket = mode === 'explore' ? 'explore' : 'travel';
  const key =
    (citySelect ? 'pick:' + citySelect.purpose + ':' + citySelect.filterCode : '') +
    (favView ? 'favs' : '') +
    ':' +
    viewBucket +
    ':' +
    cid +
    ':' +
    sel +
    ':' +
    id +
    ':' +
    poi +
    ':' +
    sub +
    ':' +
    list;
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
    if (scroll.current) scroll.current.scrollTop = 0;
    const p = pane.current;
    if (!p || reduce()) return;
    const anim = p.animate(
      [
        { transform: 'translateX(' + direction.current * 24 + 'px)', opacity: 0.2 },
        { transform: 'none', opacity: 1 },
      ],
      { duration: 240, easing: 'cubic-bezier(.16,1,.3,1)' },
    );
    return () => anim.cancel();
  }, [key, zen]);
  // 统一将工作区同步异常、冲突与地图降级状态交由站内通知系统呈现
  useEffect(() => {
    if (status === 'conflict') {
      notify.strong({
        id: 'sync-conflict',
        tone: 'warn',
        title: '内容已在其他窗口更新',
        text: '为避免覆盖最新的行程与证件配置，请重新载入页面后再继续操作。',
        confirmLabel: '重新载入',
        onConfirm: () => location.reload(),
        dismissible: false,
      });
    } else if (status === 'error') {
      notify.light({
        id: 'sync-error',
        tone: 'error',
        text: '数据暂未同步至云端',
        action: { label: '重试', onClick: retry },
        sticky: true,
      });
    } else if (status === 'saved' && failed) {
      notify.light({
        id: 'eval-error',
        tone: 'warn',
        text: '入境政策查询失败',
        action: { label: '重试', onClick: retryEvaluation },
        sticky: true,
      });
    } else if (status === 'saved' && broken) {
      notify.light({
        id: 'map-broken',
        tone: 'warn',
        text: '地图暂不可用，仍可正常浏览列表与行程',
        sticky: true,
      });
    } else {
      notify.dismissLight('sync-error');
      notify.dismissLight('eval-error');
      notify.dismissLight('map-broken');
    }
  }, [status, failed, broken]);

  // 扫描已开启单程提醒的计划行程，临近出发时通过强提示弹窗提醒（每程每日仅提醒一次）
  useEffect(() => {
    for (const stop of plannedStops) {
      const daysBefore = Number(stopReminders?.[stop.id] || 0);
      if (!daysBefore) continue;
      const left = daysBetween(day, stop.start);
      if (left < 0 || left > daysBefore) continue;
      const seenKey = 'tropic-reminded-' + stop.id + '-' + day;
      try {
        if (localStorage.getItem(seenKey)) continue;
        localStorage.setItem(seenKey, '1');
      } catch {}
      const whenText = left === 0 ? '今日' : left === 1 ? '明天' : `${left}天后`;
      notify.strong({
        id: 'trip-due-' + stop.id,
        tone: 'bell',
        title: '即将启程',
        text: `${whenText}前往${stop.city}`,
        linkLabel: '点击查看详情 >',
        onLink: () => open(stop.code, 'plan', stop.id),
        confirmLabel: '知道了',
      });
      break;
    }
  }, [plannedStops, stopReminders]);
  // 全局快捷键：仅注册一次监听，通过 ref 读取最新回调避免每次渲染反复解绑
  const keyHandlerRef = useRef(null);
  keyHandlerRef.current = (e) => {
    if (modal || (picking && e.key !== 'Escape')) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      back();
    }
    if (!law && e.key === '/' && !e.ctrlKey && !e.metaKey && !e.target.matches('input,textarea')) {
      e.preventDefault();
      reset('explore');
      requestAnimationFrame(() => document.querySelector('.search input')?.focus());
    }
  };
  useEffect(() => {
    const fn = (e) => keyHandlerRef.current?.(e);
    window.addEventListener('keydown', fn);
    return () => window.removeEventListener('keydown', fn);
  }, []);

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
                旅程
              </button>
            </nav>
            <div id="accounts" className="surface">
              <Icon
                label={favView ? '退出收藏夹' : '收藏夹'}
                symbol={Star}
                cls={favView ? 'favToggle marked' : 'favToggle'}
                active={favView}
                action={toggleFavView}
              />
              <Icon label="个人中心" symbol={UserRound} action={() => show('account')} />
            </div>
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
                {citySelect ? (
                  <CitySelectPanel a={a} />
                ) : favView ? (
                  <FavoritesPanel a={a} />
                ) : sel && (!id || current) ? (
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
          </>
        )}
        {picking && (
          <PointPicker
            seed={picking}
            map={atlas.current}
            cancel={() => setPicking(null)}
            confirm={(point) => {
              setPicking(null);
              if (point.customForStopId) {
                addStopSpot(point.customForStopId, {
                  id: crypto.randomUUID(),
                  name: point.customName || '自定义地点',
                  lng: point.lng,
                  lat: point.lat,
                  custom: true,
                });
              } else {
                show('add', point.code, null, { point });
              }
            }}
          />
        )}
        {!broken && <Rail a={a} />}
        <div id="scale" />
        <div id="attr">
          <a href="https://protomaps.com/" target="_blank" rel="noreferrer">
            Protomaps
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
        <NotifyHost notify={notify} />
        {modal?.kind === 'gallery' || modal?.kind === 'grid' ? (
          <Suspense fallback={null}>
            <Gallery a={a} />
          </Suspense>
        ) : (
          modal && (
            <Modal
              key={
                ['account', 'profile', 'notifications', 'connections', 'wallet', 'tools'].includes(
                  modal.kind,
                )
                  ? 'account-hub'
                  : modal.kind + (modal.code || '') + (modal.sub || '')
              }
              a={a}
            />
          )
        )}
      </main>
      {law && <Legal initialTab={law} close={back} />}
    </>
  );
}

export { Work, preloadWork };
