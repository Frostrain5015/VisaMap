/**
 * 地图 Canvas 绘制模块：
 * 负责海洋渐变、经纬网格、国家多边形着色与选中高亮、行程飞行曲线、收藏淡化遮罩、海洋与比例尺标注。
 */
import { mapFontStack } from './fonts';
import { small, within, colors, regionalChildrenByParent } from './shared.jsx';
import { streetNames } from './streets.jsx';
import { proj, wrap, shapes, pi } from './geometry.jsx';
import {
  cnProvFullScale,
  drawCnDivisions,
  drawCnDivisionLabels,
  hasCnProvinces,
} from './cnDivisions.jsx';
import { daysBetween } from '../atlasHelpers.ts';

function parseHex(h) {
  const s = h.slice(1);
  return [
    parseInt(s.slice(0, 2), 16),
    parseInt(s.slice(2, 4), 16),
    parseInt(s.slice(4, 6), 16),
    s.length === 8 ? parseInt(s.slice(6, 8), 16) : 255,
  ];
}

function mixHex(a, b, t) {
  if (t <= 0) return a;
  if (t >= 1) return b;
  const pa = parseHex(a),
    pb = parseHex(b);
  const ch = (i) => Math.round(pa[i] + (pb[i] - pa[i]) * t);
  const alpha = ch(3);
  return alpha >= 254
    ? `rgb(${ch(0)},${ch(1)},${ch(2)})`
    : `rgba(${ch(0)},${ch(1)},${ch(2)},${(alpha / 255).toFixed(3)})`;
}

export function drawBaseMap(
  atlas,
  g,
  c,
  w,
  h,
  r,
  left,
  right,
  top,
  bottom,
  step,
  trip,
  blend = trip ? 1 : 0,
) {
  const s = c.s;
  g.setTransform(r, 0, 0, r, 0, 0);
  g.clearRect(0, 0, w, h);
  const gradient = g.createLinearGradient(0, 0, 0.26 * w, h);
  gradient.addColorStop(0, mixHex('#d5ebee', '#ede2c8', blend));
  gradient.addColorStop(0.55, mixHex('#bbdfea', '#f1e9d4', blend));
  gradient.addColorStop(1, mixHex('#9fcfe1', '#e8dbbd', blend));
  g.fillStyle = gradient;
  g.fillRect(0, 0, w, h);

  g.strokeStyle = mixHex('#397c9019', '#8e734922', blend);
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
      if (f.maxY < bottom || f.minY > top || f.maxX + off < left || f.minX + off > right) continue;
      visible.push([f, off]);
    }
  }
  const transform = (off) => g.setTransform(r * s, 0, 0, -r * s, (off - left) * s * r, top * s * r);

  if (s > 5.8 && !atlas.keys.size) {
    g.lineWidth = 3.8 / s;
    g.strokeStyle = mixHex('#497e8d19', '#a48b4620', blend);
    for (const [f, o] of visible) {
      transform(o);
      g.stroke(f.path);
    }
  }
  // Switch base CN fill to neutral cream only once the province overlay is 100% opaque,
  // so Country -> Province cross-fades seamlessly without flashing AND deep zoom never leaks whole-country color.
  const cnSubScale = hasCnProvinces() && s >= cnProvFullScale(atlas);
  for (const [f, o] of visible) {
    transform(o);
    const state = atlas.tone(f.code);
    g.fillStyle =
      f.code === 'CN' && cnSubScale
        ? trip || atlas.mode === 'plan'
          ? '#f7f1df'
          : '#faf7ed'
        : colors[state] || '#f7f1df';
    g.fill(f.path, 'evenodd');
    if (state === 'unknown' || state === 'excluded') {
      if (!atlas.pattern) {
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
        atlas.pattern = g.createPattern(tile, 'repeat');
      }
      atlas.pattern.setTransform(new DOMMatrix().scale(0.45 / s, -0.45 / s));
      g.fillStyle = atlas.pattern;
      g.fill(f.path, 'evenodd');
    }
  }
  for (const [f, o] of visible) {
    transform(o);
    g.strokeStyle = mixHex('#9bafae', '#b8a47e', blend);
    g.lineWidth = 0.82 / s;
    g.stroke(f.path);
  }
  const cnActive = drawCnDivisions(atlas, g, c, r, left, right, top, bottom, trip, blend);
  const selectedChildren = new Set(
    (regionalChildrenByParent.get(atlas.selected) || []).map((x) => x.code),
  );
  const activePolicyCode = atlas.place?.policyCode || '';
  const hasPartialSelected =
    selectedChildren.size > 0 && Boolean(atlas.info?.rows?.get(atlas.selected)?.partialFree);
  for (const [f, o] of visible) {
    const isChild =
      selectedChildren.has(f.code) || (activePolicyCode && f.code === activePolicyCode);
    if (f.code !== atlas.selected && f.code !== atlas.hover && !isChild) continue;
    if (cnActive && f.code === 'CN') continue;
    transform(o);
    if (isChild && atlas.mode === 'explore') {
      g.fillStyle = '#58c29e';
      g.fill(f.path, 'evenodd');
      g.strokeStyle = '#0c6b58';
      g.lineWidth = 2.4 / s;
      g.stroke(f.path);
      continue;
    }
    const sel = f.code === atlas.selected;
    g.strokeStyle = sel
      ? hasPartialSelected && atlas.mode === 'explore'
        ? '#b56c2c'
        : mixHex('#00675c', '#81552b', blend)
      : '#365960';
    g.lineWidth = (sel ? 2.1 : 1.4) / s;
    g.fillStyle = sel
      ? hasPartialSelected && atlas.mode === 'explore'
        ? '#e89d4e16'
        : '#28766d0d'
      : '#fff6';
    g.fill(f.path, 'evenodd');
    g.stroke(f.path);
  }
  g.setTransform(r, 0, 0, r, 0, 0);
}

// Split stops into continuous round-trip chains. A gap > 3 days between consecutive trips
// returns to the user's home city before departing on the next leg.
function splitJourneyChains(stops, groupAware = true) {
  const chains = [];
  const pushRuns = (list) => {
    let run = [];
    for (const stop of list) {
      if (!run.length) {
        run.push(stop);
        continue;
      }
      const prev = run[run.length - 1];
      const gap = daysBetween(prev.end, stop.start);
      if (gap >= -1 && gap <= 3) {
        run.push(stop);
      } else {
        chains.push(run);
        run = [stop];
      }
    }
    if (run.length) chains.push(run);
  };

  if (groupAware) {
    const byGroup = new Map();
    const ungrouped = [];
    for (const stop of stops) {
      if (stop.tripId) {
        if (!byGroup.has(stop.tripId)) byGroup.set(stop.tripId, []);
        byGroup.get(stop.tripId).push(stop);
      } else {
        ungrouped.push(stop);
      }
    }
    for (const list of byGroup.values()) pushRuns(list);
    pushRuns(ungrouped);
  } else {
    pushRuns(stops);
  }
  return chains;
}

/** 为一组连续行程拼接「常住地出发 -> 各站 -> 返回常住地」的屏幕坐标序列 */
function buildChainPoints(atlas, stops, home) {
  const homeXY = home ? atlas.xy([home.lng, home.lat]) : null;
  const pts = [];
  if (home && !sameLoc(stops[0], home)) pts.push({ xy: homeXY, isReturn: false });
  for (const st of stops) pts.push({ xy: atlas.xy([st.lng, st.lat]), isReturn: false });
  if (home && !sameLoc(stops[stops.length - 1], home)) pts.push({ xy: homeXY, isReturn: true });
  return pts;
}

function sameLoc(a, b) {
  if (!a || !b) return false;
  if (a.cityId != null && b.id != null && a.cityId === b.id) return true;
  if (a.id != null && b.cityId != null && a.id === b.cityId) return true;
  return Math.hypot(a.lng - b.lng, a.lat - b.lat) < 0.08;
}

function drawCurvedLeg(g, s, fromXY, toXY, opts) {
  const [x, y] = fromXY,
    [u, v] = toXY;
  if (Math.abs(u - x) > 180 * s || Math.hypot(u - x, v - y) < 3) return;
  const bulge = opts.bulge ?? 0.2;
  const cx = (u + x) / 2 - bulge * (v - y),
    cy = (v + y) / 2 + bulge * (u - x);
  const pct = opts.pct ?? 1;
  g.beginPath();
  if (pct < 1) {
    const bx = x + (cx - x) * pct,
      by = y + (cy - y) * pct,
      dx = cx + (u - cx) * pct,
      dy = cy + (v - cy) * pct;
    const tipX = bx + (dx - bx) * pct,
      tipY = by + (dy - by) * pct;
    g.moveTo(x, y);
    g.quadraticCurveTo(bx, by, tipX, tipY);
  } else {
    g.moveTo(x, y);
    g.quadraticCurveTo(cx, cy, u, v);
  }
  if (opts.halo) {
    g.setLineDash(opts.dash || []);
    g.lineWidth = opts.haloWidth ?? 4.6;
    g.strokeStyle = opts.halo;
    g.stroke();
  }
  g.setLineDash(opts.dash || []);
  g.lineWidth = opts.width ?? 2.3;
  g.strokeStyle = opts.stroke;
  g.stroke();
  g.setLineDash([]);
  if (opts.arrow && pct >= 0.5) {
    g.save();
    g.translate((x + u + 2 * cx) / 4, (y + v + 2 * cy) / 4);
    g.rotate(Math.atan2(v - y, u - x));
    g.fillStyle = opts.stroke;
    g.beginPath();
    g.moveTo(8, 0);
    g.lineTo(-5.5, 5.2);
    g.lineTo(-2.6, 0);
    g.lineTo(-5.5, -5.2);
    g.closePath();
    g.fill();
    g.restore();
  }
}

export function drawRoutes(atlas, g, s, trip, blend = trip ? 1 : 0) {
  const home = atlas.homeCity;

  if (trip) {
    g.save();
    g.globalAlpha = within(0.25 + blend * 0.75, 0, 1);
    if (home && atlas.trips?.length) {
      const chronological = [...atlas.trips].sort((a, b) => a.start.localeCompare(b.start));
      const chains = splitJourneyChains(chronological, false);
      const homeXY = atlas.xy([home.lng, home.lat]);
      for (const stops of chains) {
        const pts = [];
        if (!sameLoc(stops[0], home)) pts.push({ xy: homeXY, isReturn: false });
        for (const st of stops) pts.push({ xy: atlas.xy([st.lng, st.lat]), isReturn: false });
        if (!sameLoc(stops[stops.length - 1], home)) pts.push({ xy: homeXY, isReturn: true });
        for (let i = 1; i < pts.length; i++) {
          const isReturn = pts[i].isReturn;
          drawCurvedLeg(g, s, pts[i - 1].xy, pts[i].xy, {
            stroke: isReturn ? '#935d2c88' : '#935d2ce0',
            width: isReturn ? 1.45 : 1.75,
            dash: [5, 5],
            bulge: 0.18,
            arrow: false,
          });
        }
      }
    } else {
      g.setLineDash([5, 5]);
      g.lineWidth = 1.65;
      for (const feat of atlas.routeData) {
        const code = feat.properties.destinationId;
        g.strokeStyle = !atlas.selected || atlas.selected === code ? '#935d2ce6' : '#92572457';
        g.beginPath();
        for (const line of feat.geometry.coordinates) {
          let last = null;
          line.forEach((p) => {
            const [x, y] = atlas.xy(p);
            if (last === null || Math.abs(x - last) > 180 * s) g.moveTo(x, y);
            else g.lineTo(x, y);
            last = x;
          });
        }
        g.stroke();
      }
      g.setLineDash([]);
    }
    g.restore();
  }

  if (atlas.mode === 'plan') {
    g.save();
    g.globalAlpha = within(1 - blend * 0.75, 0.25, 1);
    g.lineCap = 'round';
    const chains = splitJourneyChains(atlas.line, true);
    for (const stops of chains) {
      const pts = buildChainPoints(atlas, stops, home);
      if (pts.length < 2) continue;
      for (let i = 1; i < pts.length; i++) {
        const pct = within((atlas.progress ?? 1) * (pts.length - 1) - i + 1, 0, 1);
        const isReturn = pts[i].isReturn;
        drawCurvedLeg(g, s, pts[i - 1].xy, pts[i].xy, {
          stroke: isReturn ? '#9c6b43cc' : '#d44720',
          halo: isReturn ? '#fff9eacc' : '#fff9ea',
          haloWidth: isReturn ? 3.8 : 5,
          width: isReturn ? 1.9 : 2.5,
          dash: isReturn ? [6, 5] : [],
          bulge: 0.2,
          pct,
          arrow: true,
        });
      }
    }
    for (const stop of atlas.line) {
      const [x, y] = atlas.xy([stop.lng, stop.lat]);
      g.beginPath();
      g.arc(x, y, 6, 0, 2 * pi);
      g.fillStyle = '#fff';
      g.fill();
      g.beginPath();
      g.arc(x, y, 3, 0, 2 * pi);
      g.fillStyle = '#e54827';
      g.fill();
    }
    g.restore();
  }
}

export function drawFavVeil(atlas, g, w, h, r) {
  const fav = atlas.favBlend ?? (atlas.favView ? 1 : 0);
  if (fav <= 0.005) return;
  g.save();
  g.setTransform(r, 0, 0, r, 0, 0);
  g.fillStyle = `rgba(244, 248, 247, ${(0.58 * fav).toFixed(3)})`;
  g.fillRect(0, 0, w, h);
  g.restore();
}

export function drawLabelsAndScale(
  atlas,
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
  blend = trip ? 1 : 0,
) {
  const fav = atlas.favBlend ?? (atlas.favView ? 1 : 0);
  g.save();
  if (fav > 0.005) g.globalAlpha = 1 - 0.68 * fav;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = mixHex('#538599bb', '#8a794caa', blend);
  g.font = '500 ' + (small() ? 11 : 13) + 'px ' + mapFontStack;
  atlas.landmarks = [];
  if (streets) streetNames(atlas, g, streets, free, block);
  else drawCnDivisionLabels(atlas, g, s, trip, free, block);
  if (s > 4.3 && !streets) {
    for (let j = 0; j < seas.length; j++) {
      if ((j >= 5 && s < 8.8) || (j === seas.length - 1 && s < 40)) continue;
      const [title, x0, y0] = seas[j],
        [x, y] = atlas.xy([x0, y0]),
        label = title.replaceAll(' ', '　');
      if (!free(x, y, label.length * 7, 13)) continue;
      g.fillText(label, x, y);
      block(x, y, label.length * 7, 16);
    }
  }
  if (!small() && s < 300) {
    g.fillStyle = mixHex('#355f71aa', '#7f6935a1', blend);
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
  g.restore();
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
