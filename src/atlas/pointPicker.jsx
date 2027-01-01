import { regionLabel, regionNames } from '../regionNames.ts';
import { useEffect, useRef, useState } from 'react';
import { MapPin, LocateFixed, Search } from 'lucide-react';
import { allDestinations } from '../destinations.ts';
import { shortName } from './shared.jsx';
import { territories } from './catalog.jsx';
import { wrap, proj } from './geometry.jsx';

const regions = allDestinations
  .filter((d) => !d.parentCode)
  .sort((a, b) => shortName(a.code).localeCompare(shortName(b.code), 'zh'));
const endpoint = import.meta.env.VITE_PHOTON_URL || 'https://photon.komoot.io/api/';

// A free pin has its own coordinates. A nearby gazetteer city only supplies the briefing.
export function nearbyCity(point) {
  let best,
    distance = 25;
  for (const city of territories[point.code] || []) {
    const km =
      111.32 *
      Math.hypot(
        (wrap(city.lng, point.lng) - point.lng) * Math.cos((point.lat * Math.PI) / 180),
        city.lat - point.lat,
      );
    if (km < distance) {
      best = city;
      distance = km;
    }
  }
  return best;
}

export function PointFields({ name, rename, code, changeCode, point }) {
  return (
    <>
      <label className="field">
        地点名称
        <input
          required
          maxLength={180}
          placeholder="输入地点名称"
          value={name}
          onChange={(e) => rename(e.target.value)}
        />
      </label>
      <label className="field">
        国家或地区
        <select
          required
          aria-label="国家或地区"
          value={code || ''}
          disabled={!changeCode}
          onChange={(e) => changeCode(e.target.value)}
        >
          <option value="">选择国家或地区</option>
          {regions.map((d) => (
            <option key={d.code} value={d.code}>
              {shortName(d.code)}
            </option>
          ))}
        </select>
      </label>
      <small>
        {point.lat.toFixed(5)}, {point.lng.toFixed(5)}
      </small>
    </>
  );
}

export function PointSearch({ query, change, pick, children }) {
  const [results, setResults] = useState(null),
    [status, setStatus] = useState('');
  const last = useRef(null);
  useEffect(
    () => () => {
      last.current?.abort();
      last.current = null;
    },
    [],
  );
  const search = async () => {
    if (!query.trim() || status === 'loading') return;
    last.current?.abort();
    const controller = (last.current = new AbortController());
    setStatus('loading');
    setResults(null);
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const url = new URL(endpoint, location.origin);
      url.search = new URLSearchParams({ q: query.trim(), limit: '8' });
      const res = await fetch(url, { signal: controller.signal, credentials: 'omit' });
      if (!res.ok) throw Error();
      const data = await res.json();
      const items = data.features.flatMap(({ properties: p, geometry }) => {
        const [lng, lat] = geometry?.coordinates ?? [];
        if (!p || typeof p !== 'object' || geometry?.type !== 'Point') return [];
        if (
          !Number.isFinite(lng) ||
          !Number.isFinite(lat) ||
          Math.abs(lng) > 180 ||
          Math.abs(lat) > 85
        )
          return [];
        const city = regionLabel(p.name || [p.street, p.housenumber].filter(Boolean).join(' '));
        if (!city) return [];
        const code = p.countrycode?.toUpperCase();
        const country = regionNames.get(code) ?? p.country;
        const address = [...new Set([p.street, p.city, p.state, country].map(regionLabel))]
          .filter((x) => x && x !== city)
          .join(', ');
        return [{ city: city.slice(0, 180), code, lng, lat, address }];
      });
      if (last.current !== controller) return;
      setResults(items);
      setStatus(items.length ? '' : '未找到地点');
    } catch {
      if (last.current === controller) setStatus('地点搜索暂不可用');
    } finally {
      clearTimeout(timer);
    }
  };
  return (
    <>
      {change && (
        <input
          type="search"
          className="lookup"
          aria-label="搜索目的地"
          placeholder="国家、城市、景点或地址"
          maxLength={180}
          value={query}
          onChange={(e) => {
            last.current?.abort();
            last.current = null;
            change(e.target.value);
            setResults(null);
            setStatus('');
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault();
              search();
            }
          }}
        />
      )}
      <div className="pointTools">
        {change && (
          <button type="button" className="link" onClick={() => pick()}>
            <LocateFixed size={17} />
            地图选点
          </button>
        )}
        <button
          type="button"
          className="link"
          disabled={!query.trim() || status === 'loading'}
          onClick={search}
        >
          {status === 'loading' ? <i className="spin" /> : <Search size={16} />}
          {change ? '搜索地点' : '搜索全球地点'}
        </button>
      </div>
      {status && status !== 'loading' && (
        <p role="status" className="empty">
          {status}
        </p>
      )}
      {results?.length ? (
        <>
          {results.map((item, i) => (
            <button key={i} className="row pointResult" type="button" onClick={() => pick(item)}>
              <MapPin size={17} />
              <div className="grow">
                <b>{item.city}</b>
                <small>{item.address}</small>
              </div>
            </button>
          ))}
          <a
            className="pointCredit"
            href="https://www.openstreetmap.org/copyright"
            target="_blank"
            rel="noreferrer"
          >
            Photon / © OpenStreetMap contributors
          </a>
        </>
      ) : (
        children
      )}
    </>
  );
}

export function PointPicker({ seed, map, cancel, confirm }) {
  useEffect(() => {
    const initial = map.pickOrigin || { ...map.cam };
    map.pickOrigin = initial;
    map.picking = seed;
    map.hideTip();
    map.c.focus();
    if (seed.lng != null)
      map.fly({
        lng: wrap(seed.lng, map.cam.lng),
        lat: proj(seed.lat),
        s: seed.city ? 24000 : initial.s,
      });
    else map.stop();
    return () => {
      map.picking = false;
      map.fly(initial);
      queueMicrotask(() => {
        if (!map.picking) map.pickOrigin = null;
      });
    };
  }, [seed, map]);
  const accept = () => {
    const { lng, lat, code } = map.centerPoint();
    const original =
      seed.lng != null &&
      Math.abs(wrap(lng, seed.lng) - seed.lng) < 0.00001 &&
      Math.abs(lat - seed.lat) < 0.00001;
    const point = original ? seed : { lng, lat, code, city: seed.city || '' };
    confirm({ ...point, code: regions.some((d) => d.code === point.code) ? point.code : '' });
  };
  return (
    <>
      <MapPin className="pointTarget" size={38} fill="currentColor" stroke="white" />
      <div className="pointBar surface">
        <button className="link" onClick={cancel}>
          取消
        </button>
        <b>{seed.city || '移动地图选点'}</b>
        <button className="primary" onClick={accept}>
          选这里
        </button>
      </div>
    </>
  );
}
