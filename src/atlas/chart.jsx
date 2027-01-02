/**
 * 交互式地图主控制器（Canvas 底图 + 矢量街道瓦片 + DOM 国旗与城市点标）：
 * 负责相机动画、缩放与边界约束、状态同步、悬浮提示及每帧合成绘制调度。
 */
import { RES } from './resources.jsx';
import { allDestinations } from '../destinationDirectory.ts';
import {
  find,
  flagURL,
  shortName,
  within,
  small,
  day,
  nameOf,
  reduce,
  regionalChildrenByParent,
} from './shared.jsx';
import { StreetTiles } from './tiles';
import { paintStreets } from './streets.jsx';
import { project, unproj, proj, anchors, wrap, shapes, shapesByCode } from './geometry.jsx';
import { featuredBy } from './catalog.jsx';
import { journeyRoutes } from '../journeyMap.ts';
import { trim } from './briefing.jsx';
import { bindChartInput } from './chartInput.jsx';
import { drawBaseMap, drawFavVeil, drawRoutes, drawLabelsAndScale } from './chartRender.jsx';
import { flagFade, townFade, syncPins, plotPins, plotFlags } from './chartPins.jsx';
import {
  cnProvMinScale,
  ensureCities,
  ensureProvinces,
  subscribeCnDivisions,
} from './cnDivisions.jsx';
const ordered = [
  ...new Set([
    'CN',
    'SG',
    'JP',
    'HK',
    'KR',
    'TH',
    'MY',
    'PH',
    'ID',
    'TW',
    'VN',
    'IN',
    'US',
    'GB',
    'FR',
    'IT',
    'ES',
    'CA',
    'AU',
    'BR',
    'EG',
    'ZA',
    'RU',
    'TR',
    'AE',
    'NZ',
    'MX',
    'DE',
    'CH',
    'KE',
    'NG',
    'AR',
    'CL',
    'KZ',
    'MN',
    'PK',
    'BD',
    'LK',
    'NP',
    'SA',
    'IR',
    'IL',
    'MM',
    'KH',
    'LA',
    'PL',
    'SE',
    'NO',
    'PT',
    'GR',
    'UA',
    'IS',
    ...RES.priority,
    ...allDestinations.map((d) => d.code),
  ]),
].filter((c) => find(c) && !find(c)?.parentCode && flagURL(c));
const seas = [
  ['太 平 洋', 155, 16],
  ['印 度 洋', 78, -7],
  ['大 西 洋', -36, 21],
  ['南 太 平 洋', -142, -20],
  ['大 西 洋', -14, -29],
  ['亚 丁 湾', 49, 12],
  ['南 海', 114, 13],
  ['东 海', 124.5, 29],
  ['孟 加 拉 湾', 88, 13],
  ['阿 拉 伯 海', 65, 12],
  ['菲 律 宾 海', 136, 17],
  ['地 中 海', 19, 34],
  ['南 海', 106.2, 3.6],
];
class Atlas {
  constructor(canvas, flags, pop, callbacks) {
    this.repaint = () => {
      if (!this.paintFrame)
        this.paintFrame = requestAnimationFrame(() => {
          this.paintFrame = 0;
          if (!this.frame && this.ready) this.draw();
        });
    };
    this.tiles = new StreetTiles(this.repaint);
    this.c = canvas;
    this.ctx = canvas.getContext('2d');
    this.flags = flags;
    this.pop = pop;
    this.call = callbacks;
    this.ev = new AbortController();
    this.keys = new Map();
    this.nodes = new Map();
    this.pinNodes = new Map();
    this.pins = [];
    this.ready = false;
    this.selected = '';
    this.hover = '';
    this.hoverCn = null;
    this.cnProv = null;
    this.userLoc = null;
    this.locNode = document.createElement('div');
    this.locNode.className = 'geoLocDot';
    this.locNode.hidden = true;
    this.locNode.setAttribute('aria-hidden', 'true');
    flags.append(this.locNode);
    this.cache = {};
    this.mode = 'explore';
    this.unsubCn = subscribeCnDivisions(this.repaint);
    const listen = (el, ev, fn, op = {}) =>
      el.addEventListener(ev, fn, { signal: this.ev.signal, ...op });
    // Unicode-range shards can arrive after initial layout; repaint Canvas
    // and remeasure pin collision boxes once the browser resolves them.
    if (document.fonts) listen(document.fonts, 'loadingdone', this.repaint);
    this.resize = () => {
      const w = canvas.clientWidth,
        h = canvas.clientHeight;
      if (w === this.w && h === this.h) return;
      this.w = w;
      this.h = h;
      this.dpr = Math.min(devicePixelRatio || 1, 2.5);
      canvas.width = Math.round(w * this.dpr);
      canvas.height = Math.round(h * this.dpr);
      this.cursor = null;
      this.hideTip();
      this.pattern = null;
      if (this.ready) {
        this.cache = {};
        if (!this.picking) this.target(this.selected, false);
        else this.draw();
      }
    };
    this.resize();
    this.ro = new ResizeObserver(this.resize);
    this.ro.observe(canvas);
    for (const code of ordered) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'marker';
      b.dataset.code = code;
      const img = new Image();
      img.src = flagURL(code);
      img.draggable = false;
      img.alt = '';
      b.append(img);
      const sign = document.createElement('i');
      sign.textContent = '✓';
      b.append(sign);
      const t = document.createElement('span');
      t.textContent = shortName(code);
      b.append(t);
      b.hidden = true;
      flags.append(b);
      this.nodes.set(code, b);
      listen(b, 'click', (e) => {
        if (e.detail === 0) this.pick(code);
      });
      listen(b, 'pointerenter', (e) => {
        if (e.pointerType === 'mouse') this.showTip(code);
      });
      listen(b, 'pointerleave', () => this.hideTip());
      listen(b, 'focus', () => {
        if (b.matches(':focus-visible')) this.showTip(code);
      });
      listen(b, 'blur', () => this.hideTip());
    }
    bindChartInput(this, canvas, flags, listen);
  }
  dispose() {
    this.unsubCn?.();
    this.tiles.dispose();
    cancelAnimationFrame(this.paintFrame);
    this.ev.abort();
    this.ro.disconnect();
    this.stop();
    this.flags.replaceChildren();
  }
  pick(code) {
    this.hideTip();
    this.call.current.pick(code);
  }
  pickCn(cnHit) {
    this.hideTip();
    if (cnHit.level === 'city') this.call.current.pickCnCity?.(cnHit.item);
    else this.call.current.pickCnProvince?.(cnHit.item);
  }
  focusBounds(bounds, minScale = 12, maxScale = 72) {
    if (!bounds || !this.ready) return;
    const z = this.zone;
    const dx = Math.max(0.5, bounds.maxX - bounds.minX);
    const dy = Math.max(0.5, bounds.maxY - bounds.minY);
    const s = within(Math.min((z.w * 0.78) / dx, (z.h * 0.78) / dy), minScale, maxScale);
    this.fly(
      this.center([(bounds.minX + bounds.maxX) / 2, (bounds.minY + bounds.maxY) / 2], s),
      true,
      620,
    );
  }
  centerPoint() {
    const c = this.goal || this.cam;
    return {
      lng: wrap(c.lng, 0),
      lat: unproj(c.lat),
      code: this.hit(
        this.w / 2 + (c.lng - this.cam.lng) * this.cam.s,
        this.h / 2 + (this.cam.lat - c.lat) * this.cam.s,
      ),
    };
  }
  get zone() {
    if (this.picking) return { x: this.w / 2, y: this.h / 2, w: this.w, h: this.h };
    const top = small() ? 64 : 86,
      right = small() ? 16 : 68;
    let left = small() ? 10 : 22,
      bot = this.h - (small() ? 10 : 62);
    const panel = document.querySelector('#panel');
    if (panel && !this.zen) {
      if (small())
        bot = Math.max(
          top + 40,
          this.h - (document.querySelector('#sheetSize')?.offsetHeight || panel.offsetHeight) - 24,
        );
      else left = panel.offsetWidth + 42;
    }
    if (this.zen) {
      left = 12;
      bot = this.h - 14;
    }
    return {
      x: (left + this.w - right) * 0.5,
      y: (top + bot) * 0.5,
      w: this.w - left - right,
      h: bot - top,
    };
  }
  initial() {
    const zone = this.zone;
    if (this.mode === 'explore' && this.exploreScope === 'cn') {
      return this.center([104.2, proj(35.8)], Math.min(zone.w / 62, zone.h / 46));
    }
    let s = small() ? Math.max(this.w / 63, zone.h / 96) : Math.min(zone.w / 85, zone.h / 61);
    if (this.mode === 'trip')
      s = small() ? Math.min(this.w / 53, zone.h / 54) : Math.min(zone.w / 71, zone.h / 61);
    if (this.mode === 'plan' && this.line?.length) {
      const points = this.homeCity ? [this.homeCity, ...this.line] : this.line;
      const pts = points.map((t) => project([t.lng, t.lat])),
        u = pts.map((t) => t[0]),
        v = pts.map((t) => t[1]),
        hi = Math.max(...u),
        lo = Math.min(...u),
        top = Math.max(...v),
        bottom = Math.min(...v);
      return this.center(
        [(hi + lo) / 2 + (small() ? 2 : 0), (top + bottom) / 2 - (small() ? 3 : 0)],
        Math.min(zone.w / (hi - lo + 18), zone.h / (top - bottom + (small() ? 22 : 17)), 24),
      );
    }
    return this.center(
      [
        this.mode === 'trip' ? 119 : small() ? 114 : 111,
        proj(this.mode === 'trip' ? 21 : small() ? 26 : 24.2),
      ],
      s,
    );
  }
  get min() {
    const south = -proj(62),
      north = proj(83);
    return Math.max(this.w / 368, small() ? 0.84 : this.h / (north - south), 0.84);
  }
  center([lng, lat], scale) {
    const { x, y } = this.zone,
      s = within(scale, this.min, 80000);
    return { lng: lng - (x - this.w / 2) / s, lat: lat + (y - this.h / 2) / s, s };
  }
  target(code, motion = true) {
    if (!this.ready) return;
    if (!code) {
      this.fly(this.initial(), motion);
      return;
    }
    let a = anchors.get(code);
    if (this.city) {
      this.fly(cityFrame(this, this.city, this.place), motion, 730);
      return;
    }
    if (code === 'JP') {
      const z = this.zone;
      this.fly(this.center([137.5, proj(37.65)], Math.min(z.w / 16, z.h / 16.4)), motion, 670);
      return;
    }
    if (code === 'CN') {
      ensureProvinces();
      if (this.cnProv) {
        ensureCities();
        const b = this.cnProv;
        const z = this.zone;
        const dx = Math.max(0.5, b.maxX - b.minX);
        const dy = Math.max(0.5, b.maxY - b.minY);
        const s = within(Math.min((z.w * 0.78) / dx, (z.h * 0.78) / dy), 16, 68);
        this.fly(this.center([(b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2], s), motion, 620);
        return;
      }
      const z = this.zone;
      this.fly(
        this.center(
          [104.5, proj(35.6)],
          Math.max(cnProvMinScale(this) * 1.15, Math.min(z.w / 58, z.h / 40)),
        ),
        motion,
        650,
      );
      return;
    }
    if (regionalChildrenByParent.has(code)) {
      const codes = [code, ...(regionalChildrenByParent.get(code) || []).map((x) => x.code)];
      let minX = Infinity,
        maxX = -Infinity,
        minY = Infinity,
        maxY = -Infinity;
      for (const id of codes) {
        for (const sh of shapesByCode.get(id) || []) {
          minX = Math.min(minX, sh.minX);
          maxX = Math.max(maxX, sh.maxX);
          minY = Math.min(minY, sh.minY);
          maxY = Math.max(maxY, sh.maxY);
        }
      }
      if (minX < maxX && minY < maxY) {
        const z = this.zone;
        const dx = Math.max(1.2, maxX - minX);
        const dy = Math.max(1.2, maxY - minY);
        const s = within(Math.min((z.w * 0.78) / dx, (z.h * 0.78) / dy), 12, 120);
        this.fly(this.center([(minX + maxX) / 2, (minY + maxY) / 2], s), motion, 650);
        return;
      }
    }
    if (this.cards?.length) {
      const pts = this.cards
        .slice(0, Math.max(1, Math.min(6, featuredBy(code).length || 5)))
        .map((t) => project([t.lng, t.lat]));
      let xs = pts.map((p) => p[0]),
        ys = pts.map((p) => p[1]),
        x = Math.min(...xs),
        y = Math.min(...ys),
        z = this.zone;
      const dx = Math.max(...xs) - x,
        dy = Math.max(...ys) - y;
      if (dx < 130 && dx + dy > 0.3) {
        this.fly(
          this.center([x + dx / 2, y + dy / 2], Math.min(z.w / (dx + 4), z.h / (dy + 4), 160)),
          motion,
        );
        return;
      }
      if (pts.length === 1) {
        this.fly(this.center(pts[0], Math.min(z.w / 3, z.h / 3, 140)), motion);
        return;
      }
    }
    if (!a) return;
    const d = find(code);
    const s = within(((512 * 2 ** d.zoom) / 360) * (small() ? 0.62 : 1), small() ? 9 : 14, 120);
    this.fly(this.center(project(a), s), motion);
  }
  // === 同步 React 状态并触发对应相机与过渡动画 ===
  sync(state) {
    const change = this.mode !== state.mode,
      old = this.selected,
      wasZen = this.zen,
      oldStage = this.stage,
      oldCity = this.city,
      oldItin = this.line,
      oldCnProv = this.cnProv,
      oldFavView = Boolean(this.favView);
    if (change && this.ready) this.cache[this.mode] = { ...this.cam };
    const targetBlend = state.mode === 'trip' ? 1 : 0;
    if (this.tripBlend == null) this.tripBlend = targetBlend;
    if (change && this.ready && !reduce() && this.tripBlend !== targetBlend) {
      this.styleAnim = {
        from: this.tripBlend,
        to: targetBlend,
        t0: performance.now(),
        duration: 440,
      };
    } else if (!this.ready || reduce()) {
      this.tripBlend = targetBlend;
      this.styleAnim = null;
    }
    const targetFav = state.favView ? 1 : 0;
    if (this.favBlend == null) this.favBlend = targetFav;
    if (
      oldFavView !== Boolean(state.favView) &&
      this.ready &&
      !reduce() &&
      this.favBlend !== targetFav
    ) {
      this.favAnim = {
        from: this.favBlend,
        to: targetFav,
        t0: performance.now(),
        duration: 380,
      };
    } else if (!this.ready || reduce()) {
      this.favBlend = targetFav;
      this.favAnim = null;
    }
    Object.assign(this, state);
    this.pinSignature = null;
    if (this.mode !== 'explore' || this.citySelect || this.favView) this.syncPins();
    this.hideTip();
    this.visited = new Set(
      this.trips.filter((t) => t.start <= day).map((t) => find(t.code)?.parentCode ?? t.code),
    );
    // 仅在无常住地兜底的已走过模式下才需要基于国家锚点生成历史航线
    if (this.mode === 'trip' && !this.homeCity) {
      const viewAnchors = new Map(anchors);
      if (this.city) viewAnchors.set(this.selected, [this.city.lng, this.city.lat]);
      this.routeData = journeyRoutes(
        { visitedIds: [...this.visited], residenceId: 'CN' },
        viewAnchors,
      ).features;
    } else {
      this.routeData = [];
    }
    for (const [code, b] of this.nodes) {
      b.classList.toggle('chosen', code === this.selected);
      b.classList.toggle(
        'boost',
        this.mode === 'explore' && this.info.stats.addedIds.includes(code),
      );
      b.setAttribute('aria-label', nameOf(code) + '，' + this.status(code));
      b.lastChild.textContent = trim(
        this.city && this.selected === code && this.mode !== 'explore'
          ? this.city.city
          : (this.mode === 'plan' ? this.line.find((z) => z.code === code)?.city : null) ||
              shortName(code),
      );
    }
    if (!this.ready) {
      this.ready = true;
      this.target(this.selected, false);
      return;
    }
    if (this.recenter) {
      this.recenter = false;
      this.restore = null;
      this.target('');
      return;
    }
    if (oldFavView !== Boolean(this.favView)) {
      if (this.favView) {
        this.favReturnCam = { ...(this.goal || this.cam) };
        this.world();
        return;
      }
      const retCam = this.favReturnCam;
      this.favReturnCam = null;
      if (
        !change &&
        old === this.selected &&
        this.city === oldCity &&
        oldCnProv?.adcode === this.cnProv?.adcode
      ) {
        this.fly(retCam ?? this.initial());
        return;
      }
    }
    if (change) {
      this.restore = null;
      this.fly(
        this.mode === 'plan' ? this.initial() : (this.cache[this.mode] ?? this.initial()),
        true,
        this.mode === 'plan' ? 900 : 530,
      );
      if (this.selected) this.target(this.selected);
      return;
    }
    if (this.mode === 'plan' && !this.selected && oldItin !== this.line) {
      this.fly(this.initial());
      this.restore = null;
    } else if (
      old !== this.selected ||
      this.city !== oldCity ||
      oldCnProv?.adcode !== this.cnProv?.adcode
    ) {
      if (this.selected) {
        if (!old) this.restore = { ...(this.goal || this.cam) };
        this.target(this.selected);
      } else {
        this.fly(this.restore ?? this.initial());
        this.restore = null;
      }
    } else if (wasZen !== this.zen || this.stage !== oldStage) {
      if (this.selected) this.target(this.selected);
      else if (this.mode === 'plan') this.fly(this.initial());
      else this.draw();
    } else this.draw();
  }
  status(c) {
    const row = this.info.rows.get(c);
    return this.mode === 'plan'
      ? this.line.some((t) => t.code === c)
        ? '查看行程'
        : '添加到行程'
      : this.mode === 'trip'
        ? this.visited.has(c)
          ? '已到访'
          : '还没有旅迹'
        : c === 'CN'
          ? '国内'
          : (row?.partialFree ? row.listLabel : row?.label) || '暂无数据';
  }
  tone(c) {
    const isHome = this.homeCity && this.homeCity.code === c;
    const row = this.info.rows.get(c);
    if (find(c)?.parentCode) {
      if (this.mode === 'plan') return this.line.some((z) => z.code === c) ? 'free' : 'paper';
      if (this.mode === 'trip') return this.visited.has(c) ? 'visited' : 'paper';
      if (row && (row.state === 'free' || (row.state === 'pending' && row.p?.kind === 'visa_free')))
        return 'free';
      return row?.state || 'unknown';
    }
    return this.mode === 'plan'
      ? isHome
        ? 'origin'
        : this.line.some((z) => z.code === c)
          ? 'free'
          : 'paper'
      : this.mode === 'trip'
        ? isHome
          ? 'origin'
          : this.visited.has(c)
            ? 'visited'
            : 'paper'
        : c === 'CN'
          ? 'home'
          : row?.state || 'unknown';
  }
  world() {
    this.hideTip();
    this.fly(this.center([5, proj(20)], Math.min(this.zone.w / 344, this.zone.h / 184)));
  }
  /** 将地图平滑聚焦至用户当前定位坐标（若当前比例尺已更精细则保持不变） */
  focusPoint(lng, lat, minScale = small() ? 75 : 115) {
    if (!this.ready) return;
    this.hideTip();
    const targetScale = Math.max(this.cam?.s || 0, minScale);
    this.fly(this.center(project([lng, lat]), targetScale), true, 680);
  }
  zoom(factor, x = this.zone.x, y = this.zone.y, wheel = false) {
    const start = this.goal && this.wheelFlight ? this.goal : this.cam;
    if (!wheel && factor > 1 && this.mode === 'explore') {
      // Anchor repeated zoom-in clicks to a nearby pin without moving it.
      let nearest = small() ? 29 : 34;
      const cx = x,
        cy = y;
      for (const p of this.pins) {
        if (p.alpha < 0.45 || this.pinNodes.get(p.key).hidden) continue;
        const px = this.w / 2 + (wrap(p.pt[0], start.lng) - start.lng) * start.s,
          py = this.h / 2 + (start.lat - proj(p.pt[1])) * start.s;
        const d = Math.hypot(cx - px, cy - py);
        if (d < nearest) {
          nearest = d;
          x = px;
          y = py;
        }
      }
    }
    const dest = this.next(factor, x, y, x, y, start);
    this.fly(dest, true, wheel ? 146 : 265, true);
  }
  next(f, x, y, a, b, from = this.cam) {
    const { lng, lat, s } = from,
      px = lng + (x - this.w / 2) / s,
      py = lat - (y - this.h / 2) / s;
    const t = within(f * s, this.min, 80000);
    return { lng: px - (a - this.w / 2) / t, lat: py + (b - this.h / 2) / t, s: t };
  }
  adjust(...args) {
    this.cam = this.next(...args);
    this.queue();
  }
  stop() {
    this.goal = null;
    this.wheelFlight = false;
    this.progress = 1;
    cancelAnimationFrame(this.frame);
    this.frame = 0;
  }
  fly(dest, motion = true, ms = 550, quick = false) {
    this.stop();
    this.hideTip();
    if (!this.cam || !motion || reduce()) {
      this.cam = dest;
      this.draw();
      return;
    }
    const from = { ...this.cam },
      t0 = performance.now(),
      route = ms === 900;
    dest = { ...dest, lng: wrap(dest.lng, from.lng) };
    const logRatio = Math.log(dest.s / from.s);
    const duration = quick ? ms : Math.max(ms, Math.min(1160, 445 + Math.abs(logRatio) * 86));
    this.goal = dest;
    this.wheelFlight = quick;
    const step = (t) => {
      const k = within((t - t0) / duration, 0, 1),
        u = quick ? 1 - (1 - k) ** 3 : k * k * (3 - 2 * k);
      const s = from.s * Math.exp(logRatio * u);
      // Interpolate the camera in inverse scale so that the pivot stays on screen.
      const f = Math.abs(logRatio) < 0.0001 ? u : Math.expm1(-logRatio * u) / Math.expm1(-logRatio);
      this.progress = route ? k : 1;
      this.cam =
        k === 1
          ? dest
          : {
              lng: from.lng + (dest.lng - from.lng) * f,
              lat: from.lat + (dest.lat - from.lat) * f,
              s,
            };
      if (k === 1) {
        this.goal = null;
        this.wheelFlight = false;
      }
      this.draw();
      this.frame = k < 1 ? requestAnimationFrame(step) : 0;
    };
    this.frame = requestAnimationFrame(step);
  }
  queue() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.draw();
    });
  }
  xy([lng, lat]) {
    const c = this.cam;
    return [this.w / 2 + (wrap(lng, c.lng) - c.lng) * c.s, this.h / 2 + (c.lat - proj(lat)) * c.s];
  }
  hit(x, y, precise = false) {
    if (!this.cam || (!precise && !this.picking && this.mode === 'explore' && this.cam.s > 300))
      return '';
    const c = this.cam;
    const lng = wrap(c.lng + (x - this.w / 2) / c.s, 0),
      lat = c.lat - (y - this.h / 2) / c.s;
    this.ctx.save();
    this.ctx.resetTransform();
    let code = '';
    for (let j = shapes.length - 1; j >= 0; j--) {
      const f = shapes[j];
      if (lng < f.minX || lng > f.maxX || lat < f.minY || lat > f.maxY || !find(f.code)) continue;
      if (this.ctx.isPointInPath(f.path, lng, lat, 'evenodd')) {
        code = f.code;
        break;
      }
    }
    this.ctx.restore();
    return code;
  }
  isInsideCountry(code, x, y) {
    const list = shapesByCode.get(code);
    if (!list || !this.cam) return false;
    const c = this.cam;
    const lng = wrap(c.lng + (x - this.w / 2) / c.s, 0),
      lat = c.lat - (y - this.h / 2) / c.s;
    this.ctx.save();
    this.ctx.resetTransform();
    let inside = false;
    for (const f of list) {
      if (lng < f.minX || lng > f.maxX || lat < f.minY || lat > f.maxY) continue;
      if (this.ctx.isPointInPath(f.path, lng, lat, 'evenodd')) {
        inside = true;
        break;
      }
    }
    this.ctx.restore();
    return inside;
  }
  placeFlagOnLand(code, x0, y0, m, halfH, nameOffset, free) {
    if (free(x0, y0 + nameOffset, m, halfH)) return [x0, y0];
    // Search nearby rings on the same country's empty landmass to avoid city dots & labels.
    const dirs = [
      [1, 0],
      [-1, 0],
      [0, -1],
      [0, 1],
      [0.707, -0.707],
      [-0.707, -0.707],
      [0.707, 0.707],
      [-0.707, 0.707],
    ];
    for (const radius of [28, 52, 78, 108, 142]) {
      for (const [dx, dy] of dirs) {
        const cx = x0 + dx * radius,
          cy = y0 + dy * radius;
        if (cx < m + 4 || cx > this.w - m - 4 || cy < halfH + 6 || cy > this.h - halfH - 6)
          continue;
        if (!free(cx, cy + nameOffset, m, halfH)) continue;
        if (this.isInsideCountry(code, cx, cy)) return [cx, cy];
      }
    }
    return null;
  }
  /** 统一更新并定位地图悬浮提示浮层，自动避让画布四边 */
  positionTip(label, point) {
    const [x, y] = point;
    this.c.style.cursor = 'pointer';
    const title = document.createElement('b');
    title.textContent = label;
    this.pop.replaceChildren(title);
    this.pop.hidden = false;
    this.pop.style.left =
      within(x, this.pop.offsetWidth / 2 + 9, this.w - this.pop.offsetWidth / 2 - 9) + 'px';
    this.pop.style.top = (y < 104 ? y + 38 + this.pop.offsetHeight : y - 24) + 'px';
  }
  showTip(code, point) {
    if (
      this.favView ||
      this.cam?.s > 195 ||
      (this.mode === 'explore' && this.flagFade() < 0.35) ||
      !code ||
      code === this.selected ||
      small() ||
      this.keys.size
    ) {
      this.hideTip();
      return;
    }
    if (this.hoverCn) {
      this.hoverCn = null;
      this.queue();
    }
    if (!point) {
      const stop = this.mode === 'plan' && this.line.find((t) => t.code === code);
      point = this.xy(stop ? [stop.lng, stop.lat] : anchors.get(code));
    }
    if (code !== this.hover) {
      this.hover = code;
      this.queue();
    }
    this.positionTip(trim(shortName(code)), point);
  }
  showCnTip(cnHit, point) {
    if (this.favView || !cnHit || small() || this.keys.size || this.cam?.s > 195) {
      this.hideTip();
      return;
    }
    const prevCode = this.hoverCn?.item?.adcode;
    const prevLevel = this.hoverCn?.level;
    if (this.hover || prevCode !== cnHit.item.adcode || prevLevel !== cnHit.level) {
      this.hover = '';
      this.hoverCn = cnHit;
      this.queue();
    }
    this.positionTip(cnHit.item.fullName || cnHit.item.name, point);
  }
  hideTip() {
    const hadHover = Boolean(this.hover || this.hoverCn);
    this.hover = '';
    this.hoverCn = null;
    this.c.style.cursor = '';
    this.pop.hidden = true;
    if (hadHover && this.ready) this.queue();
  }
  draw() {
    if (this.styleAnim) {
      const k = within((performance.now() - this.styleAnim.t0) / this.styleAnim.duration, 0, 1);
      const ease = k * k * (3 - 2 * k);
      this.tripBlend = this.styleAnim.from + (this.styleAnim.to - this.styleAnim.from) * ease;
      if (k >= 1) {
        this.tripBlend = this.styleAnim.to;
        this.styleAnim = null;
      } else {
        this.queue();
      }
    }
    if (this.favAnim) {
      const k = within((performance.now() - this.favAnim.t0) / this.favAnim.duration, 0, 1);
      const ease = k * k * (3 - 2 * k);
      this.favBlend = this.favAnim.from + (this.favAnim.to - this.favAnim.from) * ease;
      if (k >= 1) {
        this.favBlend = this.favAnim.to;
        this.favAnim = null;
      } else {
        this.queue();
      }
    }
    const { ctx: g, cam: c, w, h, dpr: r } = this,
      trip = this.mode === 'trip',
      blend = this.tripBlend ?? (trip ? 1 : 0),
      s = c.s;
    const south = -proj(62),
      north = proj(83),
      halfH = h / 2 / s;
    if (small()) {
      c.lat = within(c.lat, -proj(85) - h / 6 / s, proj(85) + h / 6 / s);
    } else if (north - south >= h / s) {
      c.lat = within(c.lat, south + halfH, north - halfH);
    } else {
      const mid = (south + north) / 2;
      c.lat = within(c.lat, mid - 4, mid + 4);
    }
    const left = c.lng - w / 2 / s,
      right = c.lng + w / 2 / s,
      top = c.lat + h / 2 / s,
      bottom = c.lat - h / 2 / s;
    const step =
      s < 1.8
        ? 45
        : s < 4
          ? 30
          : s < 7
            ? 15
            : s < 15
              ? 10
              : s < 27
                ? 5
                : s < 60
                  ? 2
                  : s < 140
                    ? 1
                    : 0.5;

    drawBaseMap(this, g, c, w, h, r, left, right, top, bottom, step, trip, blend);
    const streets = paintStreets(this, g, c, w, h, r);
    document.getElementById('attr')?.classList.toggle('detailed', streets);
    drawRoutes(this, g, s, trip, blend);
    drawFavVeil(this, g, w, h, r);

    const taken = [];
    const block = (x, y, m, n) => taken.push([x, y, m, n]);
    for (const id of ['panel', 'brand', 'modes', 'accounts', 'rail', 'attr']) {
      const e = document.getElementById(id);
      if (!e || !e.offsetHeight) continue;
      const box = e.getBoundingClientRect();
      block(
        box.x + box.width * 0.5,
        box.y + box.height * 0.5,
        box.width / 2 + 4,
        box.height / 2 + 5,
      );
    }
    const uiBoxes = taken.slice();
    const uiFree = (x, y, m, n) =>
      x >= m &&
      y >= n &&
      x <= w - m &&
      y <= h - n &&
      !uiBoxes.some(([l, t, u, v]) => Math.abs(x - l) < m + u && Math.abs(y - t) < n + v);
    const free = (x, y, m, n) =>
      x >= m &&
      y >= n &&
      x <= w - m &&
      y <= h - n &&
      !taken.some(([l, t, u, v]) => Math.abs(x - l) < m + u && Math.abs(y - t) < n + v);

    const fade = flagFade(this);
    syncPins(this);
    const compactWorld =
      this.favView || (!this.citySelect && this.mode === 'explore' && townFade(this) < 0.15);
    if (!compactWorld) plotPins(this, free, block, uiFree);
    plotFlags(this, s, w, h, trip, ordered, fade, free, block);
    if (compactWorld) plotPins(this, free, block, uiFree);
    if (this.locNode) {
      if (this.userLoc) {
        const [lx, ly] = this.xy([this.userLoc.lng, this.userLoc.lat]);
        const inBounds = lx >= -20 && lx <= w + 20 && ly >= -20 && ly <= h + 20;
        this.locNode.hidden = !inBounds;
        if (inBounds) {
          this.locNode.style.transform =
            'translate3d(' + Math.round(lx) + 'px,' + Math.round(ly) + 'px,0) translate(-50%,-50%)';
        }
      } else {
        this.locNode.hidden = true;
      }
    }
    drawLabelsAndScale(
      this,
      g,
      c,
      w,
      left,
      right,
      top,
      step,
      s,
      trip,
      streets,
      seas,
      free,
      block,
      blend,
    );
  }
  highlight(key) {
    for (const [k, b] of this.pinNodes) b.classList.toggle('active', k === key);
  }
  flagFade() {
    return flagFade(this);
  }
  syncPins() {
    return syncPins(this);
  }
}

function cityFrame(m, city, town) {
  if (city.cityId == null && m.mode !== 'explore')
    return m.center(project([city.lng, city.lat]), 24000);
  const centerPt = project([city.lng, city.lat]);
  const q = m.zone;
  const sites = town?.sites || [];
  const poi = m.poi != null && m.mode === 'explore';
  if (poi) return m.center(centerPt, small() ? 11800 : 14500);
  if (!sites.length) return m.center(centerPt, small() ? 3200 : 5500);

  // 仅纳入距市中心 15 公里以内的主城区景点，避免蓝山、长城、凡尔赛宫等远郊景点把默认视口拉偏到郊区
  const cosLat = Math.max(0.2, Math.cos((city.lat * Math.PI) / 180));
  const corePts = [centerPt];
  for (const s of sites) {
    const km = 111.32 * Math.hypot((s[3] - city.lng) * cosLat, s[4] - city.lat);
    if (km <= 15) corePts.push([s[3], proj(s[4])]);
  }
  if (corePts.length < 2) {
    return m.center(centerPt, small() ? 3200 : 5500);
  }
  const xs = corePts.map((p) => p[0]);
  const ys = corePts.map((p) => p[1]);
  const x1 = Math.min(...xs);
  const x2 = Math.max(...xs);
  const y1 = Math.min(...ys);
  const y2 = Math.max(...ys);
  const s = within(
    Math.min(
      (q.w - (small() ? 125 : 250)) / (x2 - x1 || 0.01),
      (q.h - (small() ? 100 : 170)) / (y2 - y1 || 0.01),
    ),
    small() ? 2200 : 3800,
    small() ? 7100 : 10400,
  );
  // 以市中心坐标为视觉锚点，适度向主城景点重心微偏（35%），确保市中心始终居于画面核心
  const cx = centerPt[0] * 0.65 + ((x1 + x2) / 2) * 0.35;
  const cy = centerPt[1] * 0.65 + ((y1 + y2) / 2) * 0.35;
  return m.center([cx, cy], s);
}

export { Atlas };
