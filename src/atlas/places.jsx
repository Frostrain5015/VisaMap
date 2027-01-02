import { SideTitle, trim, Summary, Entry, Payments } from './briefing.jsx';
import { Icon, icon } from './art.jsx';
import {
  SlidersHorizontal,
  ChevronRight,
  Search,
  ArrowRight,
  Plus,
  LocateFixed,
} from 'lucide-react';
import { FlagImg, shortName, find } from './shared.jsx';
import { region, RES } from './resources.jsx';
import { territories } from './catalog.jsx';
import { useRef, useLayoutEffect } from 'react';
import { printFor } from './printIndex';
import { PrintImage } from './PrintImage.jsx';
import { project, wrap, proj, shapes, anchors, pi } from './geometry.jsx';
function Country({ a }) {
  const code = a.sel,
    tab = a.tab || '城市',
    row = a.info.rows.get(code),
    items = a.cards;
  return (
    <>
      <SideTitle
        a={a}
        name={a.q ? '搜索结果' : a.list ? '目的地' : '探索'}
        extra={<Icon label="查询条件" symbol={SlidersHorizontal} action={() => a.show('wallet')} />}
      />
      <div className="countryHead inset">
        <div className="locality">
          <FlagImg code={code} />
          <div>
            <h1>{trim(shortName(code))}</h1>
            <small>{find(code)?.english}</small>
          </div>
          {tab !== '入境' && (
            <button className="link" onClick={() => a.changeTab('入境')}>
              <Summary row={row} />
              {icon(ChevronRight, 14)}
            </button>
          )}
        </div>
        <div className="tabs">
          {['城市', '入境', ...(region[code] ? ['支付'] : [])].map((k) => (
            <button
              key={k}
              className={tab === k ? 'on' : ''}
              aria-pressed={tab === k}
              onClick={() => a.changeTab(k)}
            >
              {k}
            </button>
          ))}
        </div>
        {tab === '城市' && !!territories[code] && (
          <label className="cityFind">
            {icon(Search, 17)}
            <input
              type="search"
              placeholder={'搜索' + shortName(code) + '城市'}
              aria-label="搜索城市"
              value={a.filter}
              onChange={(ev) => a.filterCities(ev.target.value)}
              onFocus={() => a.mobile && a.setStage(2)}
              onKeyDown={(ev) => {
                if (ev.key === 'Enter' && !ev.nativeEvent.isComposing && items.length)
                  a.goCity(items[0]);
              }}
            />
          </label>
        )}
      </div>
      <div className="body inset nationRows" ref={a.scroll}>
        <div className="async" data-kind={tab}>
          {tab === '城市' ? (
            items.length ? (
              items.map((t) => <CityRow key={t.id} a={a} t={t} />)
            ) : (
              <div className="empty">
                {a.filter ? '没有匹配的城市' : '暂无城市目录'}
                <button className="link" onClick={() => a.changeTab('入境')}>
                  查看入境要求 {icon(ArrowRight)}
                </button>
              </div>
            )
          ) : tab === '入境' ? (
            <Entry a={a} row={row} />
          ) : (
            <Payments a={a} r={region[code]} c={code} />
          )}
        </div>
      </div>
      <div className="actions">
        <button className="primary" onClick={() => a.show('add', code)}>
          {icon(Plus)}加入行程
        </button>
      </div>
    </>
  );
}
function CityRow({ a, t, i, global }) {
  const name = i != null ? t.sites[i][0] : t.name;
  return (
    <button
      className="cityRow"
      aria-label={name}
      onClick={() => a.goCity(t, i)}
      onMouseEnter={() => a.atlas.current?.highlight('c' + t.id)}
      onMouseLeave={() => a.atlas.current?.highlight('')}
    >
      {printFor(t, t.sites[i]) ? (
        <div className="miniPrint">
          <LocalPrint t={t} spot={t.sites[i]} lazy />
        </div>
      ) : (
        <FlagImg code={t.code} />
      )}
      <span className="grow">
        <b>{name}</b>
        <small>
          {global
            ? (i != null ? t.name + '　' : '') +
              trim(shortName(t.code)) +
              (i == null && t.name !== t.en ? '　' + t.en : '')
            : t.name === t.en
              ? t.zone.replaceAll('_', ' ')
              : t.en}
        </small>
      </span>
      {icon(ChevronRight, 16)}
    </button>
  );
}
function SiteNote({ a, spot }) {
  const [name, area, kind, x, y, copy, en] = spot;
  const note =
    copy ||
    {
      浅草寺: '从雷门穿过仲见世商店街，走到五重塔与本堂',
      东京塔: '从芝公园的树梢间看红白相间的铁塔',
      上野公园: '沿不忍池散步，北侧是博物馆和美术馆',
      滨海湾花园: '从滨海湾沿水岸走向擎天树丛',
      奈良公园: '沿林间小径穿过鹿群，步行可到东大寺',
      埃菲尔铁塔: '从战神广场的草坪望向塞纳河畔的铁塔',
    }[name];
  return (
    <div className="siteNote">
      {note && <p>{note}</p>}
      <button className="link" onClick={() => a.atlas.current?.target(a.sel)}>
        {icon(LocateFixed, 16)}
        {Math.abs(y).toFixed(4)}°{y > 0 ? 'N' : 'S'}　{Math.abs(x).toFixed(4)}°{x > 0 ? 'E' : 'W'}
      </button>
    </div>
  );
}
function LocalPrint({ t, spot, lazy = false }) {
  const entry = printFor(t, spot);
  const locator = <Locator t={spot ? { ...t, name: spot[0], lng: spot[3], lat: spot[4] } : t} />;
  return entry ? (
    <PrintImage key={entry.key} entry={entry} lazy={lazy} fallback={locator} />
  ) : (
    locator
  );
}

function Locator({ t }) {
  const box = useRef(null);
  useLayoutEffect(() => {
    const el = box.current;
    let last = '';
    function render() {
      const w = el.clientWidth,
        h = el.clientHeight;
      if (!w || !h || last === w + ':' + h) return;
      last = w + ':' + h;
      const ratio = Math.max(2, Math.min(3, window.devicePixelRatio || 1)),
        canvas = document.createElement('canvas');
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
      const g = canvas.getContext('2d'),
        [lng, lat] = project([t.lng, t.lat]),
        large = w > 500 || h >= 170;
      const regionShape = RES.world.find(([code]) => code === t.code);
      const bounds = (regionShape?.[2] || [])
        .map((part) => {
          const xs = [],
            ys = [];
          for (let p of part[0]) {
            xs.push(wrap(p[0], lng));
            ys.push(proj(p[1]));
          }
          const l = Math.min(...xs),
            r = Math.max(...xs),
            b = Math.min(...ys),
            a = Math.max(...ys);
          return { l, r, b, a, w: r - l, h: a - b, area: (r - l) * (a - b) };
        })
        .sort((a, b) => b.area - a.area);
      const base = bounds[0];
      let x0 = lng,
        x1 = lng,
        y0 = lat,
        y1 = lat;
      if (base) {
        for (let f of bounds) {
          if (
            f !== base &&
            Math.max(base.l - f.r, f.l - base.r, base.b - f.a, f.b - base.a) >
              Math.max(2, base.w * 0.38, base.h * 0.38)
          )
            continue;
          x0 = Math.min(x0, f.l);
          x1 = Math.max(x1, f.r);
          y0 = Math.min(y0, f.b);
          y1 = Math.max(y1, f.a);
        }
      }
      const scale = Math.min(
          (w * 0.67) / Math.max(2, x1 - x0),
          (h * 0.77) / Math.max(1.4, y1 - y0),
        ),
        cx = (x0 + x1) / 2,
        cy = (y0 + y1) / 2;
      const X = (x) => w / 2 + (wrap(x, cx) - cx) * scale,
        Y = (y) => h / 2 + (cy - y) * scale;
      const px = X(lng),
        py = Y(lat),
        land = [],
        names = [];
      g.setTransform(ratio, 0, 0, ratio, 0, 0);
      const sea = g.createLinearGradient(0, 0, w, h);
      sea.addColorStop(0, '#d0e8e9');
      sea.addColorStop(1, '#acd4df');
      g.fillStyle = sea;
      g.fillRect(0, 0, w, h);
      for (let sh of shapes) {
        for (let world of [-360, 0, 360]) {
          if (
            (sh.maxX + world - cx) * scale < -w / 2 ||
            (sh.minX + world - cx) * scale > w / 2 ||
            Y(sh.maxY) > h ||
            Y(sh.minY) < 0
          )
            continue;
          land.push([sh, world]);
        }
      }
      land.sort(([a], [b]) => Number(a.code === t.code) - Number(b.code === t.code));
      g.lineJoin = 'round';
      for (const [sh, world] of land) {
        let on = sh.code === t.code;
        g.setTransform(
          ratio * scale,
          0,
          0,
          -ratio * scale,
          (w / 2 + (world - cx) * scale) * ratio,
          (h / 2 + cy * scale) * ratio,
        );
        g.fillStyle = on ? '#3f9586' : '#f3f0e4';
        g.fill(sh.path, 'evenodd');
        g.lineWidth = (on ? 1.1 : 0.67) / scale;
        g.strokeStyle = on ? '#196659' : '#94afaa';
        g.stroke(sh.path);
        const p = anchors.get(sh.code);
        if (
          p &&
          find(sh.code) &&
          (on || Math.min((sh.maxY - sh.minY) * scale, (sh.maxX - sh.minX) * scale) > 14)
        )
          names.push({
            code: sh.code,
            name: trim(shortName(sh.code)),
            x: X(p[0]),
            y: Y(proj(p[1])),
            on,
            weight: (sh.maxX - sh.minX) * (sh.maxY - sh.minY),
          });
      }
      g.setTransform(ratio, 0, 0, ratio, 0, 0);
      const space = Math.pow(10, Math.floor(Math.log10(76 / scale))),
        step = space * ([1, 2, 5, 10].find((k) => space * k * scale >= 52) || 10);
      g.beginPath();
      for (
        let a = Math.floor((cx - w / 2 / scale) / step) * step;
        a < cx + w / 2 / scale;
        a += step
      ) {
        let x = X(a);
        g.moveTo(x, 0);
        g.lineTo(x, h);
      }
      for (let a = -85; a <= 85; a += step) {
        const y = Y(proj(a));
        if (y > 0 && y < h) {
          g.moveTo(0, y);
          g.lineTo(w, y);
        }
      }
      g.lineWidth = 0.5;
      g.strokeStyle = '#3267631f';
      g.stroke();
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      const taken = [
          [px, py, 14, 14],
          [w - 24, h - 22, 24, 22],
        ],
        seen = new Set();
      const label = (name, x, y, on) => {
        const fs = on ? (large ? 15 : 12) : large ? 13 : 10.5;
        g.font = (on ? '640 ' : '500 ') + fs + 'px AtlasSC,"Microsoft YaHei",sans-serif';
        const m = g.measureText(name).width / 2;
        if (
          x < m + 5 ||
          x > w - m - 5 ||
          y < 10 ||
          y > h - 10 ||
          taken.some(
            ([a, b, l, k]) => Math.abs(x - a) < m + l + 4 && Math.abs(y - b) < k + fs / 2 + 3,
          )
        )
          return false;
        g.lineWidth = on ? 2.7 : 2.5;
        g.strokeStyle = on ? '#1853448c' : '#f3f0e4ed';
        g.strokeText(name, x, y);
        g.fillStyle = on ? '#fffef1' : '#566d69';
        g.fillText(name, x, y);
        taken.push([x, y, m + 5, 9]);
        return true;
      };
      names.sort((a, b) => Number(b.on) - Number(a.on) || b.weight - a.weight);
      for (let item of names) {
        if (
          seen.has(item.code) ||
          !item.name ||
          item.name.length > 8 ||
          seen.size >= (large ? 10 : 5)
        )
          continue;
        if (item.on && (h < 95 || Math.min((y1 - y0) * scale, (x1 - x0) * scale) < 40)) continue;
        if (label(item.name, item.x, item.y, item.on)) seen.add(item.code);
      }
      const dot = (rad, fill) => {
        g.beginPath();
        g.arc(px, py, rad, 0, 2 * pi);
        g.fillStyle = fill;
        g.fill();
      };
      g.shadowColor = '#15333f59';
      g.shadowBlur = 4 * ratio;
      g.shadowOffsetY = 1 * ratio;
      dot(large ? 8.4 : 6.7, '#fff');
      g.shadowColor = 'transparent';
      dot(large ? 6.2 : 4.9, '#e64a1b');
      el.src = canvas.toDataURL();
    }
    render();
    const watch = new ResizeObserver(render);
    watch.observe(el);
    let active = true;
    document.fonts.ready.then(() => {
      if (active) {
        last = '';
        render();
      }
    });
    return () => {
      active = false;
      watch.disconnect();
    };
  }, [t.id, t.lng, t.lat, t.name, t.code]);
  return (
    <img
      ref={box}
      className="locator"
      alt={t.name + '在' + trim(shortName(t.code)) + '的位置'}
      draggable="false"
    />
  );
}

export { Country, CityRow, LocalPrint, SiteNote };
