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
import { default as React, useRef, useLayoutEffect } from 'react';
import { designs, Poster, seq } from './posters.jsx';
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
      {!territories[code] && (
        <div className="actions">
          <button className="primary" onClick={() => a.show('add', code)}>
            {icon(Plus)}加入行程
          </button>
        </div>
      )}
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
      {t.featured ? (
        <div className="miniPrint">
          <LocalPrint t={t} spot={t.sites[i]} />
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
function LocalPrint({ t, spot }) {
  const id = 'atlas' + React.useId().replace(/[^a-z0-9]/gi, '');
  if (!t.art) return <Locator t={t} />;
  if (designs[t.art]) return <Poster c={t.art} />;
  let kind =
    (spot &&
      {
        金阁寺: 'pagoda',
        二条城: 'castle',
        岚山竹林: 'lake',
        清水寺: 'pagoda',
        通天阁: 'snow',
        道顿堀: 'harbour',
      }[spot[0]]) ||
    t.art;
  const harbor = kind === 'harbour',
    town = kind === 'town';
  const winter = kind === 'snow',
    pond = kind === 'lake',
    red = kind === 'torii',
    castle = kind === 'castle',
    tower = kind === 'pagoda';
  const bottom = red
    ? '#ffa358'
    : winter
      ? '#e2c9bc'
      : pond
        ? '#e9e3ae'
        : castle
          ? '#ffc997'
          : '#ffb970';
  const ink = red ? '#491e37' : winter ? '#162e52' : '#153f46',
    mid = red ? '#993446' : winter ? '#396d94' : pond ? '#317671' : '#296267';
  return (
    <svg
      className="print"
      viewBox="0 0 720 320"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={id} x2="0" y2="1">
          <stop stopColor={red ? '#c13e40' : winter ? '#445a89' : pond ? '#83c3b2' : '#70959f'} />
          <stop offset=".62" stopColor={bottom} />
        </linearGradient>
      </defs>
      <rect width="720" height="320" fill={'url(#' + id + ')'} />
      <circle cx={red ? 504 : 219} cy="113" r="72" fill={castle ? '#ef622e' : '#fff2bb'} />
      <path
        fill="#fff4bc"
        opacity=".65"
        d="M22 105h59q19-17 43-9 31-23 61 0h30l30 9ZM400 73h39q28-26 69-5h30l33 5Z"
      />
      {seq(3, (n) => (
        <path
          fill={[mid, mid, ink][n]}
          opacity={n === 0 ? 0.4 : n === 1 ? 0.75 : 1}
          d={
            'M-40 280' +
            Array.from(
              { length: 29 },
              (_, i) =>
                'L' +
                (i * 28 - 30) +
                ' ' +
                (155 + 34 * n + Math.sin(i * 0.64 + n * 2) * 21 + Math.sin(i * 2.4) * 8),
            ).join('') +
            'V320H0Z'
          }
        />
      ))}
      {(pond || castle || winter || harbor) && (
        <>
          <path d="M0 235H720V320H0Z" fill={mid} />
          {seq(60, (i) => (
            <path
              stroke={i % 2 ? ink : bottom}
              opacity=".58"
              strokeWidth="2"
              d={
                'M' + ((i * 53) % 720) + ' ' + (240 + ((i * 17) % 80)) + 'h' + (5 + ((i * 9) % 37))
              }
            />
          ))}
        </>
      )}
      {(town || harbor) && (
        <>
          {seq(16, (i) => (
            <g transform={'translate(' + i * 43 + ' 239)'}>
              <rect
                y={-50 - ((i * 17) % 68)}
                width="46"
                height={50 + ((i * 17) % 68)}
                fill={['#a75235', '#f2b770', '#f3d3ab', mid][i % 4]}
              />
              <path d={'M-3 ' + (-48 - ((i * 17) % 68)) + 'l26-22 26 22Z'} fill={ink} />
              {seq(3, (j) => (
                <rect x={5 + j * 13} y="-36" width="7" height="14" fill={ink} />
              ))}
            </g>
          ))}
          {harbor && <path d="M331 255H422L409 270H343ZM374 244V129L329 244Z" fill="#fffcda" />}
        </>
      )}
      {(red || pond) &&
        seq(red ? 6 : 1, (i) => (
          <g
            transform={
              red
                ? 'translate(' +
                  (265 + 181 * (1 - 0.63 ** i)) +
                  ' ' +
                  (300 - 60 * (1 - 0.63 ** i)) +
                  ') scale(' +
                  0.68 ** i +
                  ')'
                : 'translate(450 250) scale(.68)'
            }
          >
            <path
              fill="#e9491c"
              stroke={ink}
              strokeWidth="6"
              d="M-116 0l12-204h25L-89 0ZM116 0l-12-204h-25L89 0ZM-155-174H155V-153H-155Z M-174 -218Q0 -195 174 -218L160 -194Q0 -177 -160 -194Z"
            />
            <path
              fill={ink}
              d="M-192-230Q0-205 192-230L178-213Q0-192-178-213ZM-12-200H12V-164H-12ZM-124 -36H-80V0H-124ZM124-36H80V0H124Z"
            />
          </g>
        ))}
      {spot?.[0] === '清水寺' && (
        <g transform="translate(195 198)">
          <g fill="#672d25">
            {seq(10, (i) => (
              <rect x={i * 26 - 123} y="0" width="10" height="140" />
            ))}
            {seq(5, (i) => (
              <rect x="-130" y={12 + i * 25} width="259" height="7" />
            ))}
          </g>
          <path fill="#eb8446" d="M-133 4V-57H96V4Z" />
          {seq(9, (i) => (
            <rect x={i * 23 - 123} y="-50" width="14" height="44" fill="#763735" />
          ))}
          <path
            fill={ink}
            d="M-160-48Q-83-38-58-107H40Q66-44 128-50L100-32H-140Z M-142 0H148V12H-142Z"
          />
          <path stroke="#dc542c" strokeWidth="6" d="M-140-13H145" />
        </g>
      )}
      {(castle || tower) && (
        <g transform="translate(448 247)">
          <path d="M-138 0L-99-43H99L138 0Z" fill={ink} />
          {seq(castle ? 4 : 5, (i) => (
            <g transform={'translate(0 ' + (-32 - i * 34) + ') scale(' + (1 - i * 0.117) + ' 1)'}>
              <rect x="-90" y="-36" width="180" height="42" fill={tower ? '#ec6733' : '#fff1cc'} />
              <rect x="-90" y="-36" width="64" height="42" fill={tower ? '#a63528' : '#abbcaf'} />
              {seq(8, (j) => (
                <rect fill={ink} x={j * 21 - 78} y="-19" width="8" height="15" />
              ))}
              <path d="M-124-28Q-65-26 0-66Q65-26 124-28L105-19H-105Z" fill={ink} />
              <path d="M-110-25H110" stroke="#f7c676" strokeWidth="3" />
            </g>
          ))}
          <path d="M-4-220L0-242L4-220Z" fill={ink} />
        </g>
      )}
      {winter && (
        <g fill={ink}>
          <path d="M0 232H720V247H0Z M417 231L444 70H456L483 231H468L450 120L432 231ZM424 77H476V106H424ZM448 27H452V79H448Z" />
          {seq(32, (i) => (
            <rect x={i * 23} y={160 + ((i * 13) % 61)} width="22" height={75 - ((i * 13) % 61)} />
          ))}
          <path fill="#ffac49" d="M427 86H473V92H427Z" />
        </g>
      )}
      {seq(17, (i) => (
        <path
          fill={ink}
          d="M0 0L24-90 50 0Z"
          transform={
            'translate(' +
            (i < 8 ? i * 17 : 710 - (i - 8) * 14) +
            ' ' +
            (235 + ((i * 49) % 56)) +
            ') scale(1 ' +
            (0.4 + ((i * 3) % 8) / 10) +
            ')'
          }
        />
      ))}
      <path fill={ink} d="M0 242L180 297L380 311L590 282L720 243V320H0Z" />
    </svg>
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
  }, [t.id]);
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
