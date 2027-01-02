/**
 * 地图 DOM 标注层控制器：
 * 负责计算城市点标配色、国旗与城市点位显隐渐变、收藏模式五角星覆盖绘制及防遮挡排版。
 */
import { flagCodeFor } from '../destinationDirectory.ts';
import { small } from './shared.jsx';
import { soften } from './streets.jsx';
import { anchors } from './geometry.jsx';
import {
  citiesWithSites,
  exemptCitiesByCode,
  featuredBy,
  lookup,
  mapTowns,
  siteKey,
} from './catalog.jsx';
import { cnDivisionLevel } from './cnDivisions.jsx';

export function flagFade(atlas) {
  if (atlas.mode !== 'explore' && atlas.mode !== 'trip') return 1;
  // Keep country flags visible until coarse map transitions into detailed city street tiles (s >= 112).
  return 1 - soften(105, 195, atlas.cam.s);
}

export function townFade(atlas) {
  const s = atlas.cam.s;
  if (atlas.selected && !atlas.place && atlas.cards.length) return soften(11, 16, s);
  const start = small()
    ? Math.max(9, atlas.w / 60)
    : Math.max(14, Math.min((atlas.w - 90) / 85, (atlas.h - 148) / 61) * 1.06);
  return soften(start, start * 1.37, s);
}

function cityPinVariant(atlas, t) {
  const parts = [];
  if (t.capital) parts.push('capital');
  if (t.code === 'CN') {
    parts.push('visa-free');
  } else if (atlas.info?.data) {
    const row = atlas.info.rows?.get(t.policyCode || t.code);
    const blocked = row && (row.state === 'fail' || row.state === 'excluded');
    if (!blocked && (row?.state === 'free' || row?.state === 'owned' || Boolean(t.visaFree))) {
      parts.push('visa-free');
    } else if (row?.state === 'arrival' || row?.state === 'eta') {
      parts.push('visa-blue');
    } else {
      parts.push('visa-need');
    }
  }
  return parts.join(' ');
}

export function syncPins(atlas) {
  const favSet = new Set(atlas.favs || []);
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
      variant = '',
      dimmed = false,
    ) =>
      pins.push({
        key,
        type,
        name,
        pt,
        index,
        action,
        here,
        alpha,
        minor,
        lead,
        starred,
        variant,
        dimmed,
      });

  if (atlas.favView) {
    const s = atlas.cam.s,
      fade = townFade(atlas);
    for (const city of citiesWithSites) {
      city.sites.forEach((site, i) => {
        const key = siteKey(city, i);
        if (!favSet.has(key)) return;
        const pt = [site[3], site[4]],
          [x, y] = atlas.xy(pt);
        if (x < -28 || x > atlas.w + 28 || y < -28 || y > atlas.h + 28) return;
        add(
          'fav-' + key,
          'sight',
          site[0],
          pt,
          '',
          () => atlas.call.current.openFav(city, i),
          false,
          1,
          false,
          false,
          true,
        );
      });
    }
    if (fade > 0) {
      const seen = new Set();
      for (const { town: t, start } of mapTowns(atlas)) {
        if (seen.has(t.id)) continue;
        seen.add(t.id);
        const [x, y] = atlas.xy([t.lng, t.lat]);
        if (x < -24 || x > atlas.w + 24 || y < -24 || y > atlas.h + 24) continue;
        const alpha = fade * (start ? soften(start, start * 1.42, s) : 1) * 0.24;
        if (alpha < 0.04) continue;
        add(
          'fav-c' + t.id,
          'town',
          t.name,
          [t.lng, t.lat],
          '',
          () => {},
          false,
          alpha,
          !t.featured && !t.visaFree && !t.capital,
          false,
          false,
          cityPinVariant(atlas, t),
          true,
        );
      }
    }
  } else if (atlas.citySelect) {
    const s = atlas.cam.s;
    const seen = new Set();
    const pushCity = (t, priority = false, lead = false) => {
      if (!t || seen.has(t.id)) return;
      seen.add(t.id);
      const [x, y] = atlas.xy([t.lng, t.lat]);
      if (x < -24 || x > atlas.w + 24 || y < -24 || y > atlas.h + 24) return;
      add(
        'pick-' + t.id,
        'town',
        t.name,
        [t.lng, t.lat],
        '',
        () => atlas.call.current.selectCity(t),
        atlas.homeCity?.id === t.id && atlas.citySelect.purpose === 'home',
        1,
        !priority && !t.featured && !t.visaFree && !t.capital,
        lead,
        false,
        cityPinVariant(atlas, t),
      );
    };
    const { filterCode, cnProv, q } = atlas.citySelect;
    if (filterCode || q?.trim()) {
      const matched = lookup(q || '', filterCode || null, true, cnProv?.adcode || '').slice(0, 28);
      matched.forEach(({ t }, i) => pushCity(t, true, i < 6));
    }
    for (const { town: t } of mapTowns(atlas)) {
      if (filterCode && t.code !== filterCode) continue;
      if (!filterCode && s < 6 && !t.featured) continue;
      pushCity(t, false, !!t.featured);
    }
  } else if (atlas.mode === 'explore') {
    const s = atlas.cam.s,
      fade = townFade(atlas),
      sites = soften(875, 1350, s);
    if (sites > 0) {
      for (const city of citiesWithSites) {
        city.sites.forEach((site, i) => {
          const pt = [site[3], site[4]],
            [x, y] = atlas.xy(pt);
          if (x < -24 || x > atlas.w + 24 || y < -24 || y > atlas.h + 24) return;
          const focus = city === atlas.place;
          add(
            focus ? 'p' + i : 'spot' + city.id + '-' + i,
            'sight',
            site[0],
            pt,
            '',
            () => atlas.call.current.goCity(city, i),
            focus && i === atlas.poi,
            sites,
            false,
            false,
            false,
          );
        });
      }
    }
    const selectedExempts = atlas.selected ? exemptCitiesByCode(atlas.selected) : [];
    if (fade > 0 || selectedExempts.length > 0) {
      const seen = new Set(),
        quiet = 1 - soften(740, 1320, s);
      const town = (t, start = 0, priority = false, lead = false, forceVisible = false) => {
        if (seen.has(t.id)) return;
        seen.add(t.id);
        const [x, y] = atlas.xy([t.lng, t.lat]);
        if (x < -24 || x > atlas.w + 24 || y < -24 || y > atlas.h + 24) return;
        const local = s > 930 && !priority && !t.featured && !t.visaFree && !t.capital;
        const baseFade = forceVisible ? Math.max(fade, 1) : fade;
        const alpha =
          baseFade *
          (start ? soften(start, start * 1.42, s) : 1) *
          (t.sites.length ? quiet : local ? 1 - soften(930, 1650, s) : 1);
        if (alpha < 0.03) return;
        add(
          'c' + t.id,
          'town',
          t.name,
          [t.lng, t.lat],
          '',
          () => atlas.call.current.goCity(t),
          t === atlas.place,
          alpha,
          !priority && !t.featured && !t.visaFree && !t.capital,
          lead,
          false,
          cityPinVariant(atlas, t),
        );
      };
      if (atlas.place) town(atlas.place, 0, true, false, Boolean(atlas.place.visaFree));
      selectedExempts.forEach((t) => town(t, 0, true, true, true));
      if (fade > 0) {
        atlas.cards.slice(0, 14).forEach((t, i) => town(t, 0, true, i < 3));
        for (const { town: t, start } of mapTowns(atlas))
          town(
            t,
            start,
            false,
            Boolean(t.visaFree || t.capital) || (!!t.featured && featuredBy(t.code).indexOf(t) < 3),
          );
      }
    }
  } else if (atlas.mode === 'plan') {
    const plannedCityIds = new Set();
    if (atlas.homeCity) {
      plannedCityIds.add(atlas.homeCity.id);
      add(
        'home-origin',
        'origin',
        atlas.homeCity.name,
        [atlas.homeCity.lng, atlas.homeCity.lat],
        '',
        () => atlas.target(atlas.homeCity.code),
        false,
      );
    }
    const groupCounts = new Map();
    atlas.line.forEach((t) => {
      if (t.cityId) plannedCityIds.add(t.cityId);
      const gid = t.tripId || null;
      let idx = '';
      if (gid) {
        const n = (groupCounts.get(gid) || 0) + 1;
        groupCounts.set(gid, n);
        idx = String(n);
      }
      add(
        's' + t.id,
        gid ? 'step' : 'sight',
        t.city,
        [t.lng, t.lat],
        idx,
        () => atlas.call.current.openStop(t),
        atlas.city === t,
      );
    });
    const s = atlas.cam.s,
      fade = townFade(atlas);
    if (fade > 0 && s < 1650) {
      const seen = new Set(plannedCityIds);
      for (const { town: t, start } of mapTowns(atlas)) {
        if (seen.has(t.id)) continue;
        seen.add(t.id);
        const [x, y] = atlas.xy([t.lng, t.lat]);
        if (x < -24 || x > atlas.w + 24 || y < -24 || y > atlas.h + 24) continue;
        const alpha =
          fade * (1 - soften(930, 1650, s)) * (start ? soften(start, start * 1.42, s) : 1);
        if (alpha < 0.08) continue;
        add(
          'plan-c' + t.id,
          'town',
          t.name,
          [t.lng, t.lat],
          '',
          () => atlas.call.current.addCityToPlan(t),
          false,
          alpha,
          !t.featured && !t.capital,
          false,
          false,
          cityPinVariant(atlas, t),
        );
      }
    }
  } else {
    if (atlas.homeCity) {
      add(
        'home-origin',
        'origin',
        atlas.homeCity.name,
        [atlas.homeCity.lng, atlas.homeCity.lat],
        '',
        () => atlas.target(atlas.homeCity.code),
        false,
      );
    }
    if (atlas.city) {
      add(
        's' + atlas.city.id,
        'town',
        atlas.city.city,
        [atlas.city.lng, atlas.city.lat],
        '',
        () => atlas.target(atlas.selected),
        true,
      );
    }
  }

  const inStreets = atlas.mode === 'explore' && atlas.cam.s >= 875;
  atlas.pins = pins.sort(
    (a, b) =>
      Number(b.here) - Number(a.here) ||
      (inStreets ? Number(b.starred) - Number(a.starred) : Number(a.starred) - Number(b.starred)),
  );
  const signature = pins
    .map(
      (p) =>
        p.key +
        (p.here ? '!' : '') +
        (p.minor ? '~' : '') +
        (p.starred ? '*' : '') +
        (p.dimmed ? '_' : '') +
        (p.variant ? ':' + p.variant : ''),
    )
    .join(',');
  if (atlas.pinSignature === signature) return;
  atlas.pinSignature = signature;
  const wanted = new Set(pins.map((p) => p.key));
  for (const [k, b] of atlas.pinNodes)
    if (!wanted.has(k)) {
      b.remove();
      atlas.pinNodes.delete(k);
    }
  for (const p of pins) {
    let b = atlas.pinNodes.get(p.key);
    if (!b) {
      b = document.createElement('button');
      b.type = 'button';
      b.hidden = true;
      b.dataset.pin = p.key;
      b.innerHTML = '<i></i><b></b>';
      atlas.pinNodes.set(p.key, b);
      atlas.flags.append(b);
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
      (p.dimmed ? ' dimmed' : '') +
      (p.variant ? ' ' + p.variant : '') +
      (p.type === 'sight' && !p.index && !p.starred ? ' local' : '');
    b.setAttribute(
      'aria-label',
      (p.type === 'origin' ? '常住地' : p.starred ? '已收藏' : '地图定位') + p.name,
    );
    if (p.type === 'origin') {
      b.firstChild.innerHTML =
        '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 10.5L12 3l9 7.5"/><path d="M5.5 9.5V20h13V9.5"/></svg>';
    } else if (p.starred) {
      b.firstChild.innerHTML =
        '<svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true"><path d="M12 2.4l2.92 6.03 6.65.92-4.84 4.66 1.18 6.61L12 17.46 6.09 20.62l1.18-6.61L2.43 9.35l6.65-.92z"/></svg>';
    } else {
      b.firstChild.textContent = p.index;
    }
    b.lastChild.textContent = p.name;
  }
}

export function plotPins(atlas, free, block, uiFree = free) {
  let count = 0;
  const budget = small() ? 7 : Math.min(20, Math.max(9, Math.floor((atlas.w * atlas.h) / 77500)));
  const starLabels = [];
  const starLabelFree = (x, y, m, n) =>
    uiFree(x, y, m, n) &&
    !starLabels.some(([l, t, u, v]) => Math.abs(x - l) < m + u && Math.abs(y - t) < n + v);

  for (const p of atlas.pins) {
    const b = atlas.pinNodes.get(p.key);
    const [x, y] = atlas.xy(p.pt);
    const alpha = p.alpha;
    if (p.starred && atlas.favView) {
      b.style.opacity = '1';
      b.style.pointerEvents = 'auto';
      let leader = b.querySelector('em');
      if (leader) leader.hidden = true;
      b.hidden = false;
      b.style.transform =
        'translate3d(' + Math.round(x) + 'px,' + Math.round(y) + 'px,0) translate(-50%,-50%)';
      const label = b.lastChild;
      const m = Math.min(123, Math.ceil(p.name.length * (small() ? 6 : 7) + 14));
      const pos = [
        [0, -27],
        [m + 14, 0],
        [-(m + 14), 0],
        [0, 27],
      ].find(([u, v]) => starLabelFree(x + u, y + v, m, 15));
      if (pos) {
        b.classList.remove('compact');
        label.style.display = 'block';
        label.style.transform = 'translate(' + pos[0] + 'px,' + pos[1] + 'px)';
        starLabels.push([x + pos[0], y + pos[1], m + 2, 16]);
      } else {
        b.classList.add('compact');
        label.style.display = '';
        label.style.transform = 'translate(0px,-27px)';
      }
      continue;
    }
    if (p.minor && (count >= budget || !free(x, y, small() ? 42 : 59, small() ? 34 : 44))) {
      b.hidden = true;
      continue;
    }
    b.style.opacity = String(alpha);
    b.style.pointerEvents = p.dimmed ? 'none' : alpha > 0.34 ? 'auto' : 'none';
    let leader = b.querySelector('em');
    if (leader) leader.hidden = true;
    b.classList.remove('compact');
    const crowded = p.lead && !free(x, y, 13, 13);
    if (
      (crowded ? !free(x, y, 1, 1) : !free(x, y, 10, 10)) ||
      (p.type !== 'step' && !p.dimmed && alpha < 0.12)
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
}

export function plotFlags(atlas, s, w, h, trip, ordered, fade, free, block) {
  if (atlas.mode === 'plan' || fade < 0.06) {
    for (const b of atlas.nodes.values()) b.hidden = true;
    return;
  }
  const placed = new Set(),
    details = s >= 23;
  const all = trip ? ['CN', ...atlas.visited] : [...atlas.info.stats.addedIds, ...ordered];
  const list = new Set([atlas.selected, ...all]);
  const shown = new Set();
  let ix = 0;

  for (const code of list) {
    if (!code || !atlas.nodes.has(code)) continue;
    if (code === 'CN' && cnDivisionLevel(atlas)) continue;
    const chosen = code === atlas.selected,
      boost = atlas.info.stats.addedIds.includes(code);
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
    const b = atlas.nodes.get(code);
    const fav = atlas.favBlend ?? (atlas.favView ? 1 : 0);
    b.style.opacity = String(fade * (1 - 0.8 * fav));
    b.style.pointerEvents = atlas.favView ? 'none' : fade > 0.35 ? 'auto' : 'none';
    const [x, y] = atlas.xy(
      chosen && atlas.city ? [atlas.city.lng, atlas.city.lat] : anchors.get(code),
    );
    if (x < 4 || x > w - 4 || y < 6 || y > h - 6) continue;
    const name = chosen || (details && townFade(atlas) < 0.35),
      fw = small() ? 25 : s < 5.5 ? 25 : 31;
    const m = name
      ? Math.max(29, Math.min(98, b.lastChild.textContent.length * 7 + 10))
      : fw / 2 + (s < 7 ? 8 : 11);
    const halfH = name ? 29 : small() ? 17 : 20;
    const nameOffset = name ? 10 : 0;
    const spotPos = atlas.placeFlagOnLand(code, x, y, m, halfH, nameOffset, free);
    if (!spotPos) continue;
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
  for (const [code, b] of atlas.nodes) if (!shown.has(code) && !b.hidden) b.hidden = true;
}
