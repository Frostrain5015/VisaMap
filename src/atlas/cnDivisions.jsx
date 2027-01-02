/**
 * 中国大陆省级与地市级行政区划渲染与命中检测模块：
 * 在地图放大至中国主体视图时按比例尺无缝拆分省/市多边形，裁剪于 CN 国界内防止双层重影，
 * 并支持探索模式高亮、行程计划着色、已走过足迹统计与常住地咖啡色区分。
 */
import { mapFontStack } from './fonts';
import { gateway } from './gateway';
import { proj, project, shapesByCode, wrap } from './geometry.jsx';
import { cityIndex, territories } from './catalog.jsx';
import { soften } from './streets.jsx';
import { small } from './shared.jsx';

const CN_SPAN_X = 62;
const CN_SPAN_Y = proj(53.5) - proj(18.2);
// Fade out cleanly before Protomaps street vectors fade in (s = 115..215) to avoid double-layer ghosting.
const CN_FADE_START_S = 88;
const CN_FADE_END_S = 122;
const CN_MIN_X = 72;
const CN_MAX_X = 136;
const CN_MIN_Y = proj(17);
const CN_MAX_Y = proj(54);

// Split China into provinces only when China is clearly the primary subject of the viewport
// (filling ~84%+ of the visible map zone), keeping world & continental views as whole China + flag.
function cnProvMinScale(atlas) {
  const z = atlas?.zone;
  if (!z) return 13.5;
  if (small()) return Math.max(7.2, Math.min((z.w * 0.96) / CN_SPAN_X, (z.h * 0.84) / CN_SPAN_Y));
  return Math.max(12.5, Math.min((z.w * 0.84) / CN_SPAN_X, (z.h * 0.84) / CN_SPAN_Y));
}

function cnProvFullScale(atlas) {
  return cnProvMinScale(atlas) * 1.32;
}

function cnCityMinScale(atlas) {
  return Math.max(26, cnProvMinScale(atlas) * 2.1);
}

function hasCnProvinces() {
  return Boolean(provinces);
}

let provinces = null;
let provBordersPath = null;
let cities = null;
let cityBordersPath = null;
let provPromise = null;
let cityPromise = null;
let cnClipPath = null;
const listeners = new Set();

function notify() {
  for (const fn of listeners) fn();
}

function getCnClipPath() {
  if (cnClipPath) return cnClipPath;
  const list = shapesByCode.get('CN') || [];
  const merged = new Path2D();
  for (const sh of list) merged.addPath(sh.path);
  cnClipPath = merged;
  return cnClipPath;
}

function compilePolygons(rings) {
  const path = new Path2D();
  let minX = Infinity,
    maxX = -Infinity,
    minY = Infinity,
    maxY = -Infinity;
  for (const part of rings) {
    for (const ring of part) {
      let first = true;
      for (const pair of ring) {
        const [x, y] = project(pair);
        if (first) path.moveTo(x, y);
        else path.lineTo(x, y);
        first = false;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
      path.closePath();
    }
  }
  return { path, minX, maxX, minY, maxY, area: Math.max(0, (maxX - minX) * (maxY - minY)) };
}

function compileArcs(arcs) {
  const path = new Path2D();
  for (const line of arcs || []) {
    if (line.length < 2) continue;
    const [x0, y0] = project(line[0]);
    path.moveTo(x0, y0);
    for (let i = 1; i < line.length; i++) {
      const [x, y] = project(line[i]);
      path.lineTo(x, y);
    }
  }
  return path;
}

function ensureProvinces() {
  if (provinces || provPromise) return provPromise;
  provPromise = gateway
    .cnProvinces()
    .then((payload) => {
      const rows = Array.isArray(payload) ? payload : payload.items || [];
      provinces = rows
        .map(([adcode, name, fullName, center, rings]) => ({
          adcode,
          name,
          fullName,
          cx: center[0],
          cy: center[1],
          projCenter: project(center),
          ...compilePolygons(rings),
        }))
        .sort((a, b) => b.area - a.area);
      provBordersPath = Array.isArray(payload) ? null : compileArcs(payload.borders);
      notify();
      return provinces;
    })
    .catch(() => {
      provPromise = null;
      return null;
    });
  return provPromise;
}

const CN_ETHNIC_SUFFIX_RE =
  /(?:回族|藏族|羌族|彝族|苗族|侗族|布依族|土家族|壮族|瑶族|白族|傣族|景颇族|傈僳族|哈尼族|纳西族|朝鲜族|蒙古族|蒙古|黎族|哈萨克族|哈萨克|柯尔克孜族|柯尔克孜|维吾尔族|维吾尔|锡伯族|锡伯|自治州|自治县|地区|盟|市)+$/;

function shortCnCityName(name) {
  return (
    String(name || '')
      .replace(CN_ETHNIC_SUFFIX_RE, '')
      .trim() || name
  );
}

function ensureCities() {
  if (cities || cityPromise) return cityPromise;
  cityPromise = gateway
    .cnCities()
    .then((payload) => {
      const rows = Array.isArray(payload) ? payload : payload.items || [];
      cities = rows.map(([adcode, provCode, name, fullName, center, rings]) => ({
        adcode,
        provCode,
        name: shortCnCityName(name),
        fullName,
        cx: center[0],
        cy: center[1],
        projCenter: project(center),
        ...compilePolygons(rings),
      }));
      cityBordersPath = Array.isArray(payload) ? null : compileArcs(payload.borders);
      notify();
      return cities;
    })
    .catch(() => {
      cityPromise = null;
      return null;
    });
  return cityPromise;
}

function subscribeCnDivisions(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function chinaInView(left, right, top, bottom) {
  if (CN_MAX_Y < bottom || CN_MIN_Y > top) return false;
  for (let off = Math.floor((left + 180) / 360) * 360; off < right + 180; off += 360) {
    if (CN_MAX_X + off >= left && CN_MIN_X + off <= right) return true;
  }
  return false;
}

function cnDivisionLevel(atlas) {
  const s = typeof atlas === 'number' ? atlas : atlas?.cam?.s;
  if (!s) return null;
  const provMin = typeof atlas === 'number' ? 13.5 : cnProvMinScale(atlas);
  const cityMin = typeof atlas === 'number' ? 28 : cnCityMinScale(atlas);
  if (s < provMin || s >= CN_FADE_END_S) return null;
  if (s >= cityMin && cities) return 'city';
  if (provinces) return 'province';
  return null;
}

function hitFromList(ctx, list, lng, lat) {
  if (!list) return null;
  ctx.save();
  ctx.resetTransform();
  let found = null;
  for (let i = list.length - 1; i >= 0; i--) {
    const f = list[i];
    if (lng < f.minX || lng > f.maxX || lat < f.minY || lat > f.maxY) continue;
    if (ctx.isPointInPath(f.path, lng, lat, 'evenodd')) {
      found = f;
      break;
    }
  }
  ctx.restore();
  return found;
}

function hitCnDivision(atlas, x, y) {
  if (!atlas.cam) return null;
  const { lng: camLng, lat: camLat, s } = atlas.cam;
  const level = cnDivisionLevel(atlas);
  if (!level) return null;
  const lng = wrap(camLng + (x - atlas.w / 2) / s, 0);
  const lat = camLat - (y - atlas.h / 2) / s;
  if (lng < CN_MIN_X || lng > CN_MAX_X || lat < CN_MIN_Y || lat > CN_MAX_Y) return null;
  // Require click/hover to be inside the clipped Natural Earth CN landmass so border countries win cleanly.
  if (!atlas.isInsideCountry('CN', x, y)) return null;
  const item = hitFromList(atlas.ctx, level === 'city' ? cities : provinces, lng, lat);
  return item ? { level, item } : null;
}

function nearestDivision(list, lng, lat, provCode = '', maxDistDeg = 2.0) {
  if (!list) return null;
  let best = null;
  let bestDist = maxDistDeg * maxDistDeg;
  for (const f of list) {
    if (provCode && f.provCode && f.provCode !== provCode) continue;
    const dx = f.cx - lng;
    const dy = f.cy - lat;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestDist) {
      bestDist = d2;
      best = f;
    }
  }
  return best;
}

function resolveCnStopDivisions(ctx, stop) {
  if (!stop || stop.code !== 'CN') return { provCode: null, cityCode: null };
  const lng = wrap(stop.lng, 0);
  const py = proj(stop.lat);
  let provCode = stop.cityId != null ? (cityIndex.get(stop.cityId)?.cnProvinceCode ?? null) : null;
  if (!provCode && provinces) {
    const p =
      hitFromList(ctx, provinces, lng, py) ?? nearestDivision(provinces, lng, stop.lat, '', 4.0);
    provCode = p?.adcode ?? null;
  }
  let cityCode = null;
  if (cities) {
    const c =
      hitFromList(ctx, cities, lng, py) ??
      nearestDivision(cities, lng, stop.lat, provCode || '', 1.8) ??
      nearestDivision(cities, lng, stop.lat, '', 1.8);
    if (c) {
      cityCode = c.adcode;
      if (!provCode) provCode = c.provCode;
    }
  }
  return { provCode, cityCode };
}

function computeCnCoverage(ctx, stops) {
  const provSet = new Set();
  const citySet = new Set();
  for (const stop of stops) {
    if (stop.code !== 'CN') continue;
    const { provCode, cityCode } = resolveCnStopDivisions(ctx, stop);
    if (provCode) provSet.add(provCode);
    if (cityCode) citySet.add(cityCode);
  }
  return { provinces: provSet, cities: citySet };
}

function matchCnCityObject(division) {
  const list = territories.CN || [];
  if (!list.length || !division) return null;
  const provCode = division.provCode || division.adcode;
  const sameProv = list.filter((t) => t.cnProvinceCode === provCode);
  const pool = sameProv.length ? sameProv : list;
  const exact = pool.find(
    (t) =>
      t.name === division.name ||
      t.name === division.fullName ||
      t.aliases?.includes(division.name),
  );
  if (exact) return exact;
  let best = pool[0];
  let bestDist = Infinity;
  for (const t of pool) {
    const d2 = (t.lng - division.cx) ** 2 + (t.lat - division.cy) ** 2;
    const score = t.featured ? d2 * 0.45 : d2;
    if (score < bestDist) {
      bestDist = score;
      best = t;
    }
  }
  return best;
}

function getCnDivisionCache(atlas) {
  const homeId = atlas.homeCity?.code === 'CN' ? atlas.homeCity.id : '';
  const key =
    (provinces ? provinces.length : 0) +
    ':' +
    (cities ? cities.length : 0) +
    ':' +
    (atlas.trips?.length || 0) +
    ':' +
    (atlas.line?.length || 0) +
    ':' +
    homeId;
  if (
    atlas._cnCov &&
    atlas._cnCov.key === key &&
    atlas._cnCov.trips === atlas.trips &&
    atlas._cnCov.line === atlas.line &&
    atlas._cnCov.homeCity === atlas.homeCity
  ) {
    return atlas._cnCov;
  }
  const visited = computeCnCoverage(atlas.ctx, atlas.trips || []);
  const planned = computeCnCoverage(atlas.ctx, atlas.line || []);
  const home =
    atlas.homeCity?.code === 'CN'
      ? resolveCnStopDivisions(atlas.ctx, {
          code: 'CN',
          cityId: atlas.homeCity.id,
          lng: atlas.homeCity.lng,
          lat: atlas.homeCity.lat,
        })
      : { provCode: null, cityCode: null };
  atlas._cnCov = {
    key,
    trips: atlas.trips,
    line: atlas.line,
    homeCity: atlas.homeCity,
    visited,
    planned,
    home,
  };
  return atlas._cnCov;
}

function drawCnDivisions(atlas, g, c, r, left, right, top, bottom, trip, blend = trip ? 1 : 0) {
  const s = c.s;
  const provMin = cnProvMinScale(atlas);
  const provStart = provMin * 0.84;
  const provFull = cnProvFullScale(atlas);
  const cityMin = cnCityMinScale(atlas);
  const cityStart = cityMin * 0.84;
  const cityFull = cityMin * 1.34;
  const inView = chinaInView(left, right, top, bottom);
  if ((s >= provMin * 0.6 && inView) || atlas.cnProv || trip) ensureProvinces();
  if ((s >= cityMin * 0.6 && inView) || (atlas.cnProv && s >= provMin * 0.8)) ensureCities();
  if (!inView || s < provStart || s >= CN_FADE_END_S || !provinces) return false;

  const provT = soften(provStart, provFull, s);
  const cityT = cities ? soften(cityStart, cityFull, s) : 0;
  const fadeOut = 1 - soften(CN_FADE_START_S, CN_FADE_END_S, s);
  const masterAlpha = provT * fadeOut;
  if (masterAlpha <= 0.015) return false;

  const cov = getCnDivisionCache(atlas);
  const activeLevel = cityT >= 0.5 ? 'city' : 'province';
  const hoverCode = atlas.hoverCn?.level === activeLevel ? atlas.hoverCn.item.adcode : '';
  const selectedProvCode = atlas.cnProv?.adcode || '';
  const clipPath = getCnClipPath();
  const transform = (off) => g.setTransform(r * s, 0, 0, -r * s, (off - left) * s * r, top * s * r);

  const fillFor = (f, lv) => {
    const isHomeDiv =
      (trip || atlas.mode === 'plan') &&
      (lv === 'city' ? f.adcode === cov.home.cityCode : f.adcode === cov.home.provCode);
    if (isHomeDiv) return '#9c6b43';
    if (trip) {
      const hit =
        lv === 'city' ? cov.visited.cities.has(f.adcode) : cov.visited.provinces.has(f.adcode);
      return hit ? '#649c89' : '#f7f1df';
    }
    if (atlas.mode === 'plan') {
      const hit =
        lv === 'city' ? cov.planned.cities.has(f.adcode) : cov.planned.provinces.has(f.adcode);
      return hit ? '#8ed1b7' : '#f7f1df';
    }
    const inSelectedProv =
      selectedProvCode &&
      (lv === 'province' ? f.adcode === selectedProvCode : f.provCode === selectedProvCode);
    if (lv === activeLevel && f.adcode === hoverCode) return '#f4edd8';
    if (inSelectedProv) return lv === 'province' ? '#efe4c6' : '#f5eedb';
    return '#faf7ed';
  };

  const paintFillPass = (list, lv, off, layerAlpha) => {
    if (layerAlpha <= 0.01) return;
    g.save();
    g.globalAlpha = layerAlpha;
    for (const f of list) {
      if (f.maxY < bottom || f.minY > top || f.maxX + off < left || f.minX + off > right) continue;
      const fill = fillFor(f, lv);
      g.fillStyle = fill;
      g.fill(f.path, 'evenodd');
      g.strokeStyle = fill;
      g.lineWidth = (lv === 'city' ? 2.2 : 1.4) / s;
      g.stroke(f.path);
    }
    g.restore();
  };

  g.save();
  g.lineJoin = 'round';
  g.lineCap = 'round';

  for (let off = Math.floor((left + 180) / 360) * 360; off < right + 180; off += 360) {
    if (CN_MAX_X + off < left || CN_MIN_X + off > right) continue;
    transform(off);

    // Clip all China division fills & interior strokes strictly inside the Natural Earth CN landmass
    // so national borders & coastlines NEVER produce double lines or spill over neighboring countries.
    g.save();
    g.clip(clipPath, 'evenodd');

    // Fill the clipped CN base with neutral land tone once provT is active so coastline deltas
    // never leak the whole-country color underneath; scales cleanly with masterAlpha.
    g.save();
    g.globalAlpha = masterAlpha;
    g.fillStyle = trip || atlas.mode === 'plan' ? '#f7f1df' : '#faf7ed';
    g.fill(clipPath, 'evenodd');
    g.restore();

    // Smoothly cross-fade Country -> Province (provT) and Province -> City (cityT):
    // Selected province/city stays constant color while non-selected areas gently dissolve to cream.
    if (cityT < 0.99) {
      paintFillPass(provinces, 'province', off, masterAlpha);
    }
    if (cities && cityT > 0.01) {
      paintFillPass(cities, 'city', off, masterAlpha * cityT);
    }

    // Interior borders pass: stroke topologically shared arcs ONCE with smooth fade-in!
    if (cityT > 0.01 && cityBordersPath) {
      g.save();
      g.globalAlpha = masterAlpha * cityT;
      g.strokeStyle = trip ? '#c3b290' : '#d4cab2';
      g.lineWidth = 0.72 / s;
      g.stroke(cityBordersPath);
      g.restore();
    }
    if (provBordersPath) {
      g.save();
      g.globalAlpha = masterAlpha;
      g.strokeStyle = trip ? '#ab956c' : '#b7a88a';
      g.lineWidth = (0.9 + 0.35 * cityT) / s;
      g.stroke(provBordersPath);
      g.restore();
    }

    // Subtle highlight stroke for hovered / selected division (kept inside clip)
    const activeItems = activeLevel === 'city' && cities ? cities : provinces;
    g.save();
    g.globalAlpha = masterAlpha;
    for (const f of activeItems) {
      const isHover = f.adcode === hoverCode;
      const isSel = activeLevel === 'province' && f.adcode === selectedProvCode;
      if (!isHover && !isSel) continue;
      if (isHover && !isSel) {
        g.fillStyle = '#ffffff40';
        g.fill(f.path, 'evenodd');
      }
      if (isSel) {
        g.strokeStyle = trip ? '#81552b' : '#00675c';
        g.lineWidth = 1.9 / s;
        g.stroke(f.path);
      }
    }
    g.restore();

    g.restore();

    // Re-stroke Natural Earth CN outer boundary ONCE cleanly on top of clipped fills
    g.save();
    g.globalAlpha = masterAlpha;
    g.strokeStyle = trip ? '#b8a47e' : '#9bafae';
    g.lineWidth = 0.85 / s;
    g.stroke(clipPath);
    g.restore();
  }

  g.restore();
  g.setTransform(r, 0, 0, r, 0, 0);
  return provT >= 0.5;
}

function drawCnDivisionLabels(atlas, g, s, trip, free, block) {
  const level = cnDivisionLevel(atlas);
  if (!level) return;
  const items = level === 'city' ? cities : provinces;
  if (!items) return;
  const cov = getCnDivisionCache(atlas);
  const provMin = cnProvMinScale(atlas);
  const cityMin = cnCityMinScale(atlas);
  const provT = soften(provMin * 0.88, cnProvFullScale(atlas), s);
  const cityT = cities ? soften(cityMin * 0.88, cityMin * 1.34, s) : 0;
  const fadeOut = 1 - soften(CN_FADE_START_S, CN_FADE_END_S, s);
  const alpha = (level === 'city' ? cityT : provT * (1 - cityT * 0.7)) * fadeOut;
  if (alpha <= 0.05) return;

  g.save();
  g.globalAlpha = alpha;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const fs = level === 'city' ? (small() ? 10 : 11) : small() ? 10.5 : 12;
  g.font = (level === 'province' ? '560 ' : '500 ') + fs + 'px ' + mapFontStack;

  // items 已在加载阶段按面积降序预排序；足迹模式下以线性拆分优先绘制已到访区域
  const orderedItems = trip
    ? [
        ...items.filter((f) =>
          level === 'city' ? cov.visited.cities.has(f.adcode) : cov.visited.provinces.has(f.adcode),
        ),
        ...items.filter(
          (f) =>
            !(level === 'city'
              ? cov.visited.cities.has(f.adcode)
              : cov.visited.provinces.has(f.adcode)),
        ),
      ]
    : items;

  for (const f of orderedItems) {
    const [x, y] = atlas.xy([f.cx, f.cy]);
    if (x < 16 || x > atlas.w - 16 || y < 16 || y > atlas.h - 16) continue;
    const spanPx = Math.max((f.maxX - f.minX) * s, (f.maxY - f.minY) * s);
    if (spanPx < (level === 'city' ? 24 : 20)) continue;
    const halfW = f.name.length * (fs * 0.56) + 6;
    const halfH = fs * 0.72 + 4;
    if (!free(x, y, halfW, halfH)) continue;
    const isHomeLit =
      (trip || atlas.mode === 'plan') &&
      (level === 'city' ? f.adcode === cov.home.cityCode : f.adcode === cov.home.provCode);
    const isLit =
      isHomeLit ||
      (trip &&
        (level === 'city'
          ? cov.visited.cities.has(f.adcode)
          : cov.visited.provinces.has(f.adcode)));
    g.lineWidth = 2.6;
    g.strokeStyle = isHomeLit
      ? '#5b391fb8'
      : isLit
        ? '#1e5242b8'
        : trip
          ? '#f7f1dfe8'
          : '#faf7edeb';
    g.strokeText(f.name, x, y);
    g.fillStyle = isLit ? '#ffffff' : trip ? '#6f5c3a' : '#5e5340';
    g.fillText(f.name, x, y);
    block(x, y, halfW, halfH);
  }
  g.restore();
}

function getCnProvinceByCode(adcode) {
  return provinces?.find((p) => p.adcode === adcode) ?? null;
}

export {
  cnProvMinScale,
  cnProvFullScale,
  cnCityMinScale,
  hasCnProvinces,
  CN_FADE_END_S,
  ensureProvinces,
  ensureCities,
  subscribeCnDivisions,
  cnDivisionLevel,
  hitCnDivision,
  matchCnCityObject,
  getCnDivisionCache,
  getCnProvinceByCode,
  drawCnDivisions,
  drawCnDivisionLabels,
};
