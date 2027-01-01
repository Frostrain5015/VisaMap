import { RES } from './resources.jsx';
import { allDestinations, flagCodeFor } from '../destinations.ts';
import { find, flagURL, shortName, within, small, day, nameOf, reduce, colors } from './shared.jsx';
import { StreetTiles } from './tiles';
import { paintStreets, streetNames, soften } from './streets.jsx';
import { project, unproj, proj, anchors, wrap, shapes, shapesByCode, pi } from './geometry.jsx';
import { featuredBy, features, mapTowns, siteKey } from './catalog.jsx';
import { journeyRoutes } from '../journeyMap.ts';
import { trim } from './briefing.jsx';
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
].filter((c) => find(c) && flagURL(c));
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
    this.cache = {};
    this.mode = 'explore';
    const listen = (el, ev, fn, op = {}) =>
      el.addEventListener(ev, fn, { signal: this.ev.signal, ...op });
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
    const pointer = (e) => [e.clientX, e.clientY];
    const pinch = () => {
      const [[x, y], [u, v]] = Array.from(this.keys.values());
      return [(x + u) / 2, (y + v) / 2, Math.hypot(u - x, v - y)];
    };
    for (const layer of [canvas, flags])
      listen(layer, 'pointerdown', (e) => {
        this.downPin = e.target.closest('.geoPin')?.dataset.pin;
        this.downCode = e.target.closest('.marker')?.dataset.code;
        if (e.button !== 0) return;
        canvas.setPointerCapture(e.pointerId);
        this.stop();
        this.hideTip();
        this.keys.set(e.pointerId, pointer(e));
        canvas.classList.add('moving');
        this.start = pointer(e);
        this.drag = this.keys.size > 1;
        if (this.keys.size >= 2) this.touch = pinch();
      });
    for (const layer of [flags, canvas])
      listen(layer, 'pointermove', (e) => {
        const [x, y] = pointer(e);
        if (!this.keys.has(e.pointerId)) {
          if (!this.picking && e.pointerType === 'mouse' && !this.keys.size && !this.frame) {
            this.cursor = [x, y];
            this.showTip(this.hit(x, y), [x, y]);
          }
          return;
        }
        const [u, v] = this.keys.get(e.pointerId);
        this.keys.set(e.pointerId, [x, y]);
        if (!this.drag && Math.hypot(x - this.start[0], y - this.start[1]) < 4) return;
        this.drag = true;
        if (this.keys.size > 1) {
          const [a, b, len] = pinch(),
            [ox, oy, old] = this.touch;
          this.adjust(len / Math.max(old, 1), ox, oy, a, b);
          this.touch = [a, b, len];
        } else this.adjust(1, u, v, x, y);
      });
    const release = (e) => {
      if (!this.keys.has(e.pointerId)) return;
      this.keys.delete(e.pointerId);
      if (!this.keys.size) {
        canvas.classList.remove('moving');
        this.repaint();
        if (!this.drag && e.type === 'pointerup') {
          const [tapX, tapY] = pointer(e);
          const landmark = this.landmarks?.find(
            (p) => Math.abs(tapX - p.x) < p.half + 5 && Math.abs(tapY - p.y + 8) < 15,
          );
          if (landmark && this.mode !== 'trip' && !this.downPin) {
            const { x, y, text } = landmark,
              { lng, lat, s } = this.cam;
            this.call.current.pin({
              lng: wrap(lng + (x - this.w / 2) / s, 0),
              lat: unproj(lat - (y - this.h / 2) / s),
              code: this.hit(x, y, true),
              city: text,
            });
            return;
          }
          if (this.picking) {
            const [x, y] = pointer(e);
            const { lng, lat, s } = this.cam;
            this.fly(
              { lng: lng + (x - this.w / 2) / s, lat: lat - (y - this.h / 2) / s, s },
              true,
              230,
              true,
            );
            return;
          }
          if (this.downPin) {
            this.pins.find((p) => p.key === this.downPin)?.action();
            return;
          }
          if (this.mode === 'plan' && this.cam.s >= 1500) {
            const [x, y] = pointer(e),
              { lng, lat, s } = this.cam;
            this.call.current.pin({
              lng: wrap(lng + (x - this.w / 2) / s, 0),
              lat: unproj(lat - (y - this.h / 2) / s),
              code: this.hit(x, y),
              city: '',
            });
            return;
          }
          const code = this.downCode || this.hit(...pointer(e));
          if (code) this.pick(code);
          else this.call.current.blank();
        }
      }
    };
    for (const layer of [flags, canvas]) {
      listen(layer, 'pointerup', release);
      listen(layer, 'pointercancel', release);
    }
    listen(canvas, 'pointerleave', () => this.hideTip());
    for (const wheelTarget of [canvas, flags])
      listen(
        wheelTarget,
        'wheel',
        (e) => {
          e.preventDefault();
          this.hideTip();
          this.zoom(
            Math.exp(
              -within(e.deltaY * (e.deltaMode ? 15 : 1), -320, 320) * (e.ctrlKey ? 0.009 : 0.0026),
            ),
            e.clientX,
            e.clientY,
            true,
          );
        },
        { passive: false },
      );
    listen(canvas, 'keydown', (e) => {
      if (['+', '=', '-', '_'].includes(e.key))
        this.zoom(['+', '='].includes(e.key) ? 1.45 : 1 / 1.45);
      else if (e.key.startsWith('Arrow')) {
        e.preventDefault();
        this.stop();
        this.adjust(
          1,
          0,
          0,
          e.key === 'ArrowLeft' ? 82 : e.key === 'ArrowRight' ? -82 : 0,
          e.key === 'ArrowUp' ? 82 : e.key === 'ArrowDown' ? -82 : 0,
        );
      }
    });
  }
  dispose() {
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
      else if (!panel.classList.contains('folded')) left = panel.offsetWidth + 42;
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
    let s = small() ? Math.max(this.w / 63, zone.h / 96) : Math.min(zone.w / 85, zone.h / 61);
    if (this.mode === 'trip')
      s = small() ? Math.min(this.w / 53, zone.h / 54) : Math.min(zone.w / 71, zone.h / 61);
    if (this.mode === 'plan' && this.line?.length) {
      const pts = this.line.map((t) => project([t.lng, t.lat])),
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
    const s = this.city
      ? this.city.poi
        ? 185
        : small()
          ? 18
          : 32
      : within(((512 * 2 ** d.zoom) / 360) * (small() ? 0.62 : 1), small() ? 9 : 14, 120);
    this.fly(this.center(project(a), s), motion);
  }
  sync(state) {
    const change = this.mode !== state.mode,
      old = this.selected,
      wasZen = this.zen,
      oldFold = this.fold,
      oldStage = this.stage,
      oldCity = this.city,
      oldItin = this.line;
    if (change && this.ready) this.cache[this.mode] = { ...this.cam };
    Object.assign(this, state);
    this.pinSignature = null;
    if (this.mode !== 'explore') this.syncPins();
    this.hideTip();
    this.visited = new Set(
      this.trips.filter((t) => t.start <= day).map((t) => find(t.code)?.parentCode ?? t.code),
    );
    const viewAnchors = new Map(anchors);
    if (this.city) viewAnchors.set(this.selected, [this.city.lng, this.city.lat]);
    this.routeData = journeyRoutes(
      { visitedIds: [...this.visited], residenceId: 'CN' },
      viewAnchors,
    ).features;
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
    if (this.returnTo) {
      if (!this.selected) this.restore = null;
      const dest = this.returnTo;
      this.returnTo = null;
      this.fly(dest, true, 600);
      return;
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
    } else if (old !== this.selected || this.city !== oldCity) {
      if (this.selected) {
        if (!old) this.restore = { ...(this.goal || this.cam) };
        this.target(this.selected);
      } else {
        this.fly(this.restore ?? this.initial());
        this.restore = null;
      }
    } else if (wasZen !== this.zen || oldFold !== this.fold || this.stage !== oldStage) {
      if (this.selected) this.target(this.selected);
      else if (this.mode === 'plan') this.fly(this.initial());
      else this.draw();
    } else this.draw();
  }
  status(c) {
    return this.mode === 'plan'
      ? this.line.some((t) => t.code === c)
        ? '查看这站'
        : '添加一站'
      : this.mode === 'trip'
        ? c === 'CN'
          ? '常驻地'
          : this.visited.has(c)
            ? '已到访'
            : '还没有旅迹'
        : this.info.rows.get(c)?.label || '暂无数据';
  }
  tone(c) {
    return this.mode === 'plan'
      ? this.line.some((z) => z.code === c)
        ? 'free'
        : 'paper'
      : this.mode === 'trip'
        ? c === 'CN'
          ? 'origin'
          : this.visited.has(c)
            ? 'visited'
            : 'paper'
        : this.info.rows.get(c)?.state || 'unknown';
  }
  world() {
    this.hideTip();
    this.fly(this.center([5, proj(20)], Math.min(this.zone.w / 344, this.zone.h / 184)));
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
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.progress = 1;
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
  showTip(code, point) {
    if (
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
    if (!point) {
      const stop = this.mode === 'plan' && this.line.find((t) => t.code === code);
      point = this.xy(stop ? [stop.lng, stop.lat] : anchors.get(code));
    }
    const [x, y] = point;
    if (code !== this.hover) {
      this.hover = code;
      this.c.style.cursor = 'pointer';
      const title = document.createElement('b'),
        desc = document.createElement('span');
      title.textContent = trim(shortName(code));
      desc.textContent = this.status(code);
      this.pop.replaceChildren(title, desc);
      this.pop.hidden = false;
      this.queue();
    }
    this.pop.style.left =
      within(x, this.pop.offsetWidth / 2 + 9, this.w - this.pop.offsetWidth / 2 - 9) + 'px';
    this.pop.style.top = (y < 104 ? y + 38 + this.pop.offsetHeight : y - 24) + 'px';
  }
  hideTip() {
    if (!this.hover) return;
    this.hover = '';
    this.c.style.cursor = '';
    this.pop.hidden = true;
    if (this.ready) this.queue();
  }
  draw() {
    const { ctx: g, cam: c, w, h, dpr: r } = this,
      trip = this.mode === 'trip',
      s = c.s;
    const south = -proj(85),
      north = proj(85),
      halfH = h / 2 / s;
    if (small()) {
      c.lat = within(c.lat, south - h / 6 / s, north + h / 6 / s);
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
    g.setTransform(r, 0, 0, r, 0, 0);
    g.clearRect(0, 0, w, h);
    const gradient = g.createLinearGradient(0, 0, 0.26 * w, h);
    gradient.addColorStop(0, trip ? '#ede2c8' : '#d5ebee');
    gradient.addColorStop(0.55, trip ? '#f1e9d4' : '#bbdfea');
    gradient.addColorStop(1, trip ? '#e8dbbd' : '#9fcfe1');
    g.fillStyle = gradient;
    g.fillRect(0, 0, w, h);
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
    g.strokeStyle = trip ? '#8e734922' : '#397c9019';
    g.lineWidth = 0.75;
    g.beginPath();
    for (let k = Math.ceil(left / step) * step; k < right; k += step) {
      const x = (k - left) * s;
      g.moveTo(x, 0);
      g.lineTo(x, h);
    }
    for (let lat = -80; lat <= 85; lat += step) {
      const y = (top - proj(lat)) * s;
      if (y < 0 || y > h) continue;
      g.moveTo(0, y);
      g.lineTo(w, y);
    }
    g.stroke();
    g.lineJoin = 'round';
    const visible = [];
    for (let off = Math.floor((left + 180) / 360) * 360; off < right + 180; off += 360) {
      for (const f of shapes) {
        if (f.maxY < bottom || f.minY > top || f.maxX + off < left || f.minX + off > right)
          continue;
        visible.push([f, off]);
      }
    }
    const transform = (off) =>
      g.setTransform(r * s, 0, 0, -r * s, (off - left) * s * r, top * s * r);
    if (s > 5.8 && !this.keys.size) {
      g.lineWidth = 3.8 / s;
      g.strokeStyle = trip ? '#a48b4620' : '#497e8d19';
      for (const [f, o] of visible) {
        transform(o);
        g.stroke(f.path);
      }
    }
    for (const [f, o] of visible) {
      transform(o);
      const state = this.tone(f.code);
      g.fillStyle = colors[state] || '#f7f1df';
      g.fill(f.path, 'evenodd');
      if (state === 'unknown' || state === 'excluded') {
        if (!this.pattern) {
          const tile = document.createElement('canvas');
          tile.width = tile.height = 12;
          const t = tile.getContext('2d');
          t.strokeStyle = '#4a68652a';
          t.lineWidth = 1.2;
          t.beginPath();
          t.moveTo(-1, 1);
          t.lineTo(1, -1);
          t.moveTo(0, 12);
          t.lineTo(12, 0);
          t.moveTo(11, 13);
          t.lineTo(13, 11);
          t.stroke();
          this.pattern = g.createPattern(tile, 'repeat');
        }
        this.pattern.setTransform(new DOMMatrix().scale(0.45 / s, -0.45 / s));
        g.fillStyle = this.pattern;
        g.fill(f.path, 'evenodd');
      }
    }
    for (const [f, o] of visible) {
      transform(o);
      g.strokeStyle = trip ? '#b8a47e' : '#9bafae';
      g.lineWidth = 0.82 / s;
      g.stroke(f.path);
    }
    for (const [f, o] of visible) {
      if (f.code !== this.selected && f.code !== this.hover) continue;
      transform(o);
      const sel = f.code === this.selected;
      g.strokeStyle = sel ? (trip ? '#81552b' : '#00675c') : '#365960';
      g.lineWidth = (sel ? 2.1 : 1.4) / s;
      g.fillStyle = sel ? '#28766d0d' : '#fff6';
      g.fill(f.path, 'evenodd');
      g.stroke(f.path);
    }
    g.setTransform(r, 0, 0, r, 0, 0);
    const streets = paintStreets(this, g, c, w, h, r);
    document.getElementById('attr')?.classList.toggle('detailed', streets);
    if (trip) {
      g.setLineDash([5, 5]);
      g.lineWidth = 1.65;
      for (const feat of this.routeData) {
        const code = feat.properties.destinationId;
        g.strokeStyle = !this.selected || this.selected === code ? '#935d2ce6' : '#92572457';
        g.beginPath();
        for (const line of feat.geometry.coordinates) {
          let last = null;
          line.forEach((p) => {
            const [x, y] = this.xy(p);
            if (last === null || Math.abs(x - last) > 180 * s) g.moveTo(x, y);
            else g.lineTo(x, y);
            last = x;
          });
        }
        g.stroke();
      }
      g.setLineDash([]);
    }
    if (this.mode === 'plan') {
      g.lineCap = 'round';
      const pts = this.line.map((p) => this.xy([p.lng, p.lat]));
      for (let i = 1; i < pts.length; i++) {
        const [x, y] = pts[i - 1],
          [u, v] = pts[i];
        if (Math.abs(u - x) > 180 * s) continue;
        let cx = (u + x) / 2 - 0.2 * (v - y),
          cy = (v + y) / 2 + 0.2 * (u - x);
        g.beginPath();
        g.moveTo(x, y);
        g.quadraticCurveTo(cx, cy, u, v);
        const pct = within((this.progress ?? 1) * (pts.length - 1) - i + 1, 0, 1);
        if (pct < 1) {
          const bx = x + (cx - x) * pct,
            by = y + (cy - y) * pct,
            dx = cx + (u - cx) * pct,
            dy = cy + (v - cy) * pct;
          const tipX = bx + (dx - bx) * pct,
            tipY = by + (dy - by) * pct;
          g.beginPath();
          g.moveTo(x, y);
          g.quadraticCurveTo(bx, by, tipX, tipY);
        }
        g.lineWidth = 5;
        g.strokeStyle = '#fff9ea';
        g.stroke();
        g.lineWidth = 2.5;
        g.strokeStyle = '#d44720';
        g.stroke();
        if (pct < 0.5) continue;
        g.save();
        g.translate((x + u + 2 * cx) / 4, (y + v + 2 * cy) / 4);
        g.rotate(Math.atan2(v - y, u - x));
        g.fillStyle = '#d44720';
        g.beginPath();
        g.moveTo(9, 0);
        g.lineTo(-6, 6);
        g.lineTo(-3, 0);
        g.lineTo(-6, -6);
        g.closePath();
        g.fill();
        g.restore();
      }
      for (const [x, y] of pts) {
        g.beginPath();
        g.arc(x, y, 6, 0, 2 * pi);
        g.fillStyle = '#fff';
        g.fill();
        g.beginPath();
        g.arc(x, y, 3, 0, 2 * pi);
        g.fillStyle = '#e54827';
        g.fill();
      }
    }
    const taken = [];
    const block = (x, y, m, n) => taken.push([x, y, m, n]);
    for (const id of ['panel', 'brand', 'modes', 'accounts', 'rail', 'restore', 'attr', 'mini']) {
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
    const free = (x, y, m, n) =>
      x >= m &&
      y >= n &&
      x <= w - m &&
      y <= h - n &&
      !taken.some(([l, t, u, v]) => Math.abs(x - l) < m + u && Math.abs(y - t) < n + v);
    const flagFade = this.flagFade();
    if (this.mode === 'explore' || this.mode === 'plan') this.syncPins();
    const compactWorld = this.mode === 'explore' && this.townFade() < 0.15;
    if (!compactWorld) this.plotPins(free, block);
    const placed = new Set(),
      details = s >= 23 && this.showNames;
    const all =
      this.mode === 'plan'
        ? this.line.map((t) => t.code)
        : trip
          ? ['CN', ...this.visited]
          : [...this.info.stats.addedIds, ...ordered];
    const list = new Set([this.selected, ...all]);
    const shown = new Set();
    let ix = 0;
    for (const code of list) {
      if (this.mode === 'plan' || flagFade < 0.06) continue;
      if (!code || !this.nodes.has(code)) continue;
      const chosen = code === this.selected,
        boost = this.info.stats.addedIds.includes(code);
      if (
        !chosen &&
        !trip &&
        s < 2 &&
        ![
          'CN',
          'US',
          'GB',
          'AU',
          'ZA',
          'BR',
          'RU',
          'EG',
          'IN',
          'JP',
          'CA',
          'AR',
          'TH',
          'KE',
        ].includes(code)
      )
        continue;
      if (
        !chosen &&
        !trip &&
        !boost &&
        ((s < 5.5 && ix >= 31) || (s < 11 && ix >= 45) || (s < 20 && ix >= 76))
      )
        continue;
      ix++;
      const key = flagCodeFor(code);
      if (placed.has(key) && !chosen) continue;
      const b = this.nodes.get(code);
      b.style.opacity = String(flagFade);
      b.style.pointerEvents = flagFade > 0.35 ? 'auto' : 'none';
      const stop = this.mode === 'plan' && this.line.find((t) => t.code === code);
      const [x, y] = this.xy(
        chosen && this.city
          ? [this.city.lng, this.city.lat]
          : stop
            ? [stop.lng, stop.lat]
            : anchors.get(code),
      );
      if (x < 4 || x > w - 4 || y < 6 || y > h - 6) continue;
      const name =
          chosen ||
          (details && this.townFade() < 0.35) ||
          (this.mode === 'plan' && (!small() || code !== 'SG' || this.line.length < 3)),
        fw = small() ? 25 : s < 5.5 ? 25 : 31;
      const m = name
        ? Math.max(29, Math.min(98, b.lastChild.textContent.length * 7 + 10))
        : fw / 2 + (s < 7 ? 8 : 11);
      const halfH = name ? 29 : small() ? 17 : 20;
      const nameOffset = name ? 10 : 0;
      const spotPos = this.placeFlagOnLand(code, x, y, m, halfH, nameOffset, free);
      if (!spotPos) {
        if (!stop || !free(x, y, 20, 13)) continue;
        block(x, y, 21, 16);
        placed.add(key);
        shown.add(code);
        b.style.transform =
          'translate3d(' + Math.round(x) + 'px,' + Math.round(y) + 'px,0) translate(-50%,-50%)';
        b.classList.remove('withname');
        b.hidden = false;
        continue;
      }
      const [fx, fy] = spotPos;
      block(fx, fy + nameOffset, m, name ? 30 : small() ? 17 : 20);
      placed.add(key);
      shown.add(code);
      b.style.transform =
        'translate3d(' + Math.round(fx) + 'px,' + Math.round(fy) + 'px,0) translate(-50%,-50%)';
      b.classList.toggle('withname', name);
      b.classList.toggle('tiny', s < 5.5);
      b.hidden = false;
    }
    for (const [code, b] of this.nodes) if (!shown.has(code) && !b.hidden) b.hidden = true;
    if (compactWorld) this.plotPins(free, block);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = trip ? '#8a794caa' : '#538599bb';
    g.font = '500 ' + (small() ? 11 : 13) + 'px "AtlasSC","Microsoft YaHei", sans-serif';
    this.landmarks = [];
    if (streets) streetNames(this, g, streets, free, block);
    if (s > 4.3 && !streets) {
      for (let j = 0; j < seas.length; j++) {
        if ((j >= 5 && s < 8.8) || (j === seas.length - 1 && s < 40)) continue;
        const [title, x0, y0] = seas[j],
          [x, y] = this.xy([x0, y0]),
          label = title.replaceAll(' ', '　');
        if (!free(x, y, label.length * 7, 13)) continue;
        g.fillText(label, x, y);
        block(x, y, label.length * 7, 16);
      }
    }
    if (!small() && s < 300) {
      g.fillStyle = trip ? '#7f6935a1' : '#355f71aa';
      g.font = '12px Voyage,sans-serif';
      for (let k = Math.ceil(left / step) * step; k < right; k += step) {
        const x = (k - left) * s;
        const t = wrap(k, 0);
        if (free(x, 13, 21, 9))
          g.fillText(Math.abs(t) + '°' + (t === 0 ? '' : t > 0 ? 'E' : 'W'), x, 13);
      }
      for (let lat = -80; lat <= 85; lat += step) {
        const y = (top - proj(lat)) * s;
        if (free(w - 25, y, 21, 9))
          g.fillText(Math.abs(lat) + '°' + (lat === 0 ? '' : lat > 0 ? 'N' : 'S'), w - 25, y);
      }
    }
    const scale = document.querySelector('#scale');
    if (scale) {
      const km = 111.32 / Math.cosh((c.lat * pi) / 180) / s;
      const dist =
        [0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000]
          .filter((v) => v < km * 100)
          .at(-1) ?? 1;
      scale.style.width = dist / km + 'px';
      scale.textContent = dist < 1 ? dist * 1000 + ' m' : dist + ' km';
    }
  }
}

function cityFrame(m, city, town) {
  if (city.cityId == null && m.mode !== 'explore')
    return m.center(project([city.lng, city.lat]), 24000);
  let q = m.zone,
    sites = town?.sites || [],
    poi = m.poi != null && m.mode === 'explore',
    pts = sites.map((s) => [s[3], proj(s[4])]);
  if (!pts.length) return m.center(project([city.lng, city.lat]), 5500);
  let xs = pts.map((p) => p[0]),
    ys = pts.map((p) => p[1]),
    x1 = Math.min(...xs),
    x2 = Math.max(...xs),
    y1 = Math.min(...ys),
    y2 = Math.max(...ys);
  let s = within(
    Math.min(
      (q.w - (small() ? 125 : 250)) / (x2 - x1 || 0.01),
      (q.h - (small() ? 100 : 170)) / (y2 - y1 || 0.01),
    ),
    small() ? 1250 : 3100,
    small() ? 7100 : 10400,
  );
  if (poi) return m.center(project([city.lng, city.lat]), Math.max(11800, s * 2.1));
  return m.center([(x1 + x2) / 2 + (small() ? 0.012 * (x2 - x1) : 0), (y1 + y2) / 2], s);
}
Atlas.prototype.highlight = function (key) {
  for (const [k, b] of this.pinNodes) b.classList.toggle('active', k === key);
};
Atlas.prototype.flagFade = function () {
  if (this.mode !== 'explore' && this.mode !== 'trip') return 1;
  // Keep country flags visible until coarse map transitions into detailed city street tiles (s >= 112).
  return 1 - soften(105, 195, this.cam.s);
};
Atlas.prototype.townFade = function () {
  const s = this.cam.s;
  if (this.selected && !this.place && this.cards.length) return soften(11, 16, s);
  const start = small()
    ? Math.max(9, this.w / 60)
    : Math.max(14, Math.min((this.w - 90) / 85, (this.h - 148) / 61) * 1.06);
  return soften(start, start * 1.37, s);
};
Atlas.prototype.syncPins = function () {
  const favSet = new Set(this.favs || []);
  const pins = [],
    add = (
      key,
      type,
      name,
      pt,
      index,
      action,
      here = false,
      alpha = 1,
      minor = false,
      lead = false,
      starred = false,
    ) => pins.push({ key, type, name, pt, index, action, here, alpha, minor, lead, starred });
  if (this.mode === 'explore') {
    const s = this.cam.s,
      fade = this.townFade(),
      sites = soften(875, 1350, s);
    for (const city of features) {
      city.sites.forEach((site, i) => {
        const isFav = favSet.has(siteKey(city, i));
        if (!isFav && sites <= 0) return;
        const pt = [site[3], site[4]],
          [x, y] = this.xy(pt);
        if (x < -24 || x > this.w + 24 || y < -24 || y > this.h + 24) return;
        const focus = city === this.place;
        add(
          focus ? 'p' + i : 'spot' + city.id + '-' + i,
          'sight',
          site[0],
          pt,
          isFav ? '' : focus ? String(i + 1).padStart(2, '0') : '',
          () => this.call.current.goCity(city, i),
          focus && i === this.poi,
          isFav ? 1 : sites,
          false,
          false,
          isFav,
        );
      });
    }
    if (fade > 0) {
      const seen = new Set(),
        quiet = 1 - soften(740, 1320, s);
      const town = (t, start = 0, priority = false, lead = false) => {
        if (seen.has(t.id)) return;
        seen.add(t.id);
        const [x, y] = this.xy([t.lng, t.lat]);
        if (x < -24 || x > this.w + 24 || y < -24 || y > this.h + 24) return;
        const local = s > 930 && !priority && !t.featured;
        const alpha =
          fade *
          (start ? soften(start, start * 1.42, s) : 1) *
          (t.sites.length ? quiet : local ? 1 - soften(930, 1650, s) : 1);
        if (alpha < 0.03) return;
        add(
          'c' + t.id,
          'town',
          t.name,
          [t.lng, t.lat],
          '',
          () => this.call.current.goCity(t),
          t === this.place,
          alpha,
          !priority && !t.featured,
          lead,
        );
      };
      if (this.place) town(this.place, 0, true);
      this.cards.slice(0, 14).forEach((t, i) => town(t, 0, true, i < 3));
      for (const { town: t, start } of mapTowns(this))
        town(t, start, false, !!t.featured && featuredBy(t.code).indexOf(t) < 3);
    }
  } else if (this.mode === 'plan') {
    const plannedCityIds = new Set();
    this.line.forEach((t, i) => {
      if (t.cityId) plannedCityIds.add(t.cityId);
      add(
        's' + t.id,
        'step',
        t.city,
        [t.lng, t.lat],
        String(i + 1),
        () => this.call.current.openStop(t),
        this.city === t,
      );
    });
    // Also surface clickable cities when zoomed in during itinerary planning so users can add stops directly from the map.
    const s = this.cam.s,
      fade = this.townFade();
    if (fade > 0 && s < 1650) {
      const seen = new Set(plannedCityIds);
      for (const { town: t, start } of mapTowns(this)) {
        if (seen.has(t.id)) continue;
        seen.add(t.id);
        const [x, y] = this.xy([t.lng, t.lat]);
        if (x < -24 || x > this.w + 24 || y < -24 || y > this.h + 24) continue;
        const alpha =
          fade * (1 - soften(930, 1650, s)) * (start ? soften(start, start * 1.42, s) : 1);
        if (alpha < 0.08) continue;
        add(
          'plan-c' + t.id,
          'town',
          t.name,
          [t.lng, t.lat],
          '',
          () => this.call.current.addCityToPlan(t),
          false,
          alpha,
          !t.featured,
          false,
        );
      }
    }
  } else if (this.city)
    add(
      's' + this.city.id,
      'town',
      this.city.city,
      [this.city.lng, this.city.lat],
      '',
      () => this.target(this.selected),
      true,
    );
  const inStreets = this.mode === 'explore' && this.cam.s >= 875;
  this.pins = pins.sort(
    (a, b) =>
      Number(b.here) - Number(a.here) ||
      (inStreets ? Number(b.starred) - Number(a.starred) : Number(a.starred) - Number(b.starred)),
  );
  const signature = pins
    .map((p) => p.key + (p.here ? '!' : '') + (p.minor ? '~' : '') + (p.starred ? '*' : ''))
    .join(',');
  if (this.pinSignature === signature) return;
  this.pinSignature = signature;
  const wanted = new Set(pins.map((p) => p.key));
  for (const [k, b] of this.pinNodes)
    if (!wanted.has(k)) {
      b.remove();
      this.pinNodes.delete(k);
    }
  for (const p of pins) {
    let b = this.pinNodes.get(p.key);
    if (!b) {
      b = document.createElement('button');
      b.type = 'button';
      b.hidden = true;
      b.dataset.pin = p.key;
      b.innerHTML = '<i></i><b></b>';
      this.pinNodes.set(p.key, b);
      this.flags.append(b);
    }
    b.onclick = (e) => {
      if (!e.detail) p.action();
    };
    b.className =
      'geoPin ' +
      p.type +
      (p.here ? ' here' : '') +
      (p.minor ? ' secondary' : '') +
      (p.starred ? ' starred' : '') +
      (p.type === 'sight' && !p.index && !p.starred ? ' local' : '');
    b.setAttribute('aria-label', (p.starred ? '已收藏' : '地图定位') + p.name);
    if (p.starred) {
      b.firstChild.innerHTML =
        '<svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true"><path d="M12 2.4l2.92 6.03 6.65.92-4.84 4.66 1.18 6.61L12 17.46 6.09 20.62l1.18-6.61L2.43 9.35l6.65-.92z"/></svg>';
    } else {
      b.firstChild.textContent = p.index;
    }
    b.lastChild.textContent = p.name;
  }
};
Atlas.prototype.plotPins = function (free, block) {
  let count = 0;
  const budget = small() ? 7 : Math.min(20, Math.max(9, Math.floor((this.w * this.h) / 77500)));
  for (const p of this.pins) {
    const b = this.pinNodes.get(p.key);
    const [x, y] = this.xy(p.pt);
    const alpha = p.alpha;
    if (p.minor && (count >= budget || !free(x, y, small() ? 42 : 59, small() ? 34 : 44))) {
      b.hidden = true;
      continue;
    }
    b.style.opacity = String(alpha);
    b.style.pointerEvents = alpha > 0.34 ? 'auto' : 'none';
    let leader = b.querySelector('em');
    if (leader) leader.hidden = true;
    const compactStar = p.starred && this.mode === 'explore' && this.cam.s < 875;
    b.classList.toggle('compact', compactStar && this.townFade() < 0.15);
    if (compactStar) {
      const showLabel = this.townFade() >= 0.15;
      const tryOffsets = [
        [0, 0],
        [16, -14],
        [-16, -14],
        [16, 14],
        [-16, 14],
        [24, 0],
        [-24, 0],
      ];
      const hit = tryOffsets.find(([u, v]) => free(x + u, y + v, 8, 8));
      if (!hit) {
        b.hidden = true;
        continue;
      }
      const [ox, oy] = hit;
      const sx = x + ox,
        sy = y + oy;
      b.hidden = false;
      b.style.transform =
        'translate3d(' + Math.round(sx) + 'px,' + Math.round(sy) + 'px,0) translate(-50%,-50%)';
      block(sx, sy, 10, 10);
      const label = b.lastChild;
      if (showLabel) {
        const m = Math.min(123, Math.ceil(p.name.length * (small() ? 6 : 7) + 12));
        const pos = [
          [0, -26],
          [m + 14, 0],
          [-(m + 14), 0],
          [0, 26],
        ].find(([u, v]) => free(sx + u, sy + v, m, 15));
        if (pos) {
          label.style.display = 'block';
          label.style.transform = 'translate(' + pos[0] + 'px,' + pos[1] + 'px)';
          block(sx + pos[0], sy + pos[1], m + 2, 16);
        } else {
          label.style.display = 'none';
        }
      } else {
        label.style.display = '';
        label.style.transform = 'translate(0px,-24px)';
      }
      continue;
    }
    // In a cluster, put the large hit target on the offset name and keep the ring on its coordinates.
    const crowded = p.lead && !free(x, y, 13, 13);
    if (
      (crowded ? !free(x, y, 1, 1) : !free(x, y, 10, 10)) ||
      (p.type !== 'step' && alpha < 0.12)
    ) {
      b.hidden = true;
      continue;
    }
    let bx = x,
      by = y;
    const m = Math.min(
        123,
        Math.ceil(
          (p.name.match(/[\u4e00-\u9fff]/)
            ? p.name.length * (small() ? 6 : 7)
            : p.name.length * 4) + 12,
        ),
      ),
      dy = p.type === 'town' ? 21 : p.index ? 35 : 27,
      dx = (p.type === 'town' ? 9 : p.index ? 20 : 14) + m;
    const label = b.lastChild;
    b.firstChild.style.translate = '';
    let ok = false;
    for (const [u, v] of crowded
      ? [
          [-24, 40],
          [24, 40],
          [-24, -40],
          [24, -40],
        ]
      : [
          [0, -dy],
          [dx, 0],
          [-dx, 0],
          [0, dy],
        ]) {
      if (!free(x + u, y + v, m, 15)) continue;
      if (crowded) {
        if (!leader) {
          leader = document.createElement('em');
          b.insertBefore(leader, label);
        }
        bx += u;
        by += v;
        const offset = -u + 'px ' + -v + 'px';
        b.firstChild.style.translate = offset;
        leader.hidden = false;
        leader.style.translate = offset;
        leader.style.transform = 'rotate(' + Math.atan2(v, u) + 'rad)';
        leader.style.width = Math.hypot(u, v) - 13 + 'px';
      }
      label.style.transform = crowded ? 'none' : 'translate(' + u + 'px,' + v + 'px)';
      block(x + u, y + v, m + 2, 16);
      ok = true;
      break;
    }
    if (crowded && !ok) {
      b.hidden = true;
      continue;
    }
    count++;
    b.hidden = false;
    b.style.transform =
      'translate3d(' + Math.round(bx) + 'px,' + Math.round(by) + 'px,0) translate(-50%,-50%)';
    const radius = crowded ? 6 : p.index ? 20 : 13;
    block(x, y, radius, radius);
    label.style.display = ok ? 'block' : 'none';
  }
};

export { Atlas };
