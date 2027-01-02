/**
 * 目的地国家/地区详情页与城市卡片、地图缩略定位、景点列表组件。
 */
import { mapFontStack } from './fonts';
import {
  SideTitle,
  trim,
  Entry,
  Payments,
  SafetyAdvisory,
  evaluateEntryAlert,
} from './briefing.jsx';
import { evaluatePaymentAlert, hasPaymentGuide } from './payments.jsx';
import { getMfaAdvisory } from './advisories.js';
import { Icon, icon } from './art.jsx';
import {
  Check,
  SlidersHorizontal,
  ChevronRight,
  Search,
  MapPin,
  Plus,
  Star,
  LocateFixed,
} from 'lucide-react';
import { FlagImg, isDomestic, shortName, find } from './shared.jsx';
import { region, RES } from './resources.jsx';
import { cityData, siteKey, soleCity, territories } from './catalog.jsx';
import { useRef, useLayoutEffect } from 'react';
import { printFor } from './printIndex';
import { PrintImage } from './PrintImage.jsx';
import { project, wrap, proj, shapes, anchors, pi } from './geometry.jsx';
const CN_PROV_EN = {
  110000: 'Beijing',
  120000: 'Tianjin',
  130000: 'Hebei',
  140000: 'Shanxi',
  150000: 'Inner Mongolia',
  210000: 'Liaoning',
  220000: 'Jilin',
  230000: 'Heilongjiang',
  310000: 'Shanghai',
  320000: 'Jiangsu',
  330000: 'Zhejiang',
  340000: 'Anhui',
  350000: 'Fujian',
  360000: 'Jiangxi',
  370000: 'Shandong',
  410000: 'Henan',
  420000: 'Hubei',
  430000: 'Hunan',
  440000: 'Guangdong',
  450000: 'Guangxi',
  460000: 'Hainan',
  500000: 'Chongqing',
  510000: 'Sichuan',
  520000: 'Guizhou',
  530000: 'Yunnan',
  540000: 'Tibet',
  610000: 'Shaanxi',
  620000: 'Gansu',
  630000: 'Qinghai',
  640000: 'Ningxia',
  650000: 'Xinjiang',
};

const SEVERITY_ORDER = { red: 0, yellow: 1, pass: 2, neutral: 3, explore: 4 };

function ExclaimGlyph() {
  return (
    <svg
      className="clBang"
      viewBox="0 0 16 16"
      width="14"
      height="14"
      fill="none"
      aria-hidden="true"
    >
      <path
        className="clBangStem"
        d="M8 3.4v5.3"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
      />
      <circle className="clBangDot" cx="8" cy="12.1" r="1.15" fill="currentColor" />
    </svg>
  );
}

function ChecklistBadge({ severity }) {
  if (severity === 'red')
    return (
      <span className="clBadge red" aria-label="高优先级提醒">
        <ExclaimGlyph />
      </span>
    );
  if (severity === 'yellow')
    return (
      <span className="clBadge yellow" aria-label="注意事项">
        <ExclaimGlyph />
      </span>
    );
  if (severity === 'pass')
    return (
      <span className="clBadge pass" aria-label="已就绪">
        <svg
          className="clCheck"
          viewBox="0 0 16 16"
          width="14"
          height="14"
          fill="none"
          aria-hidden="true"
        >
          <path
            className="clCheckPath"
            d="M3.4 8.3l3.1 3.1 6.1-6.4"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
    );
  if (severity === 'explore')
    return (
      <span className="clBadge explore" aria-hidden="true">
        {icon(MapPin, 14)}
      </span>
    );
  return <span className="clBadge neutral" aria-hidden="true" />;
}

function SpotList({ a }) {
  const r = cityData(a.place);
  if (!r || !r[10].length) return <div className="empty">这座城市暂无精选景点</div>;
  const cityStop = a.allLine?.find((x) => x.cityId === a.place?.id) ?? null;
  return (
    <div className="spots">
      {r[10].map(([name, area, kind, lng, lat], i) => {
        const on = a.favs.includes(siteKey(a.place, i));
        const inStop = cityStop?.spots?.find((sp) => sp.poi === i || sp.name === name);
        return (
          <div
            className="spot"
            key={name}
            onMouseEnter={() => a.atlas.current?.highlight('p' + i)}
            onMouseLeave={() => a.atlas.current?.highlight('')}
          >
            <button className="plain" aria-label={name} onClick={() => a.focus(i)}>
              <span className="spotGlyph" aria-hidden="true">
                {icon(MapPin, 17)}
              </span>
              <div>
                <b>{name}</b>
                <small>
                  {area}　{kind}
                </small>
              </div>
            </button>
            {cityStop && (
              <Icon
                symbol={inStop ? Check : Plus}
                label={inStop ? `移出${cityStop.city}行程` : `加入${cityStop.city}行程`}
                active={Boolean(inStop)}
                cls={inStop ? 'marked spotPlanMark' : 'spotPlanMark'}
                action={() =>
                  inStop
                    ? a.removeStopSpot(cityStop.id, inStop.id)
                    : a.addStopSpot(cityStop.id, {
                        id: crypto.randomUUID(),
                        name,
                        lng,
                        lat,
                        poi: i,
                      })
                }
              />
            )}
            <Icon
              symbol={Star}
              label={(on ? '取消收藏' : '收藏') + name}
              active={on}
              cls={on ? 'marked starMark' : 'starMark'}
              action={() => a.star(a.place, i)}
            />
          </div>
        );
      })}
    </div>
  );
}

function Country({ a }) {
  const code = a.sel,
    sub = a.sub,
    domestic = isDomestic(code),
    row = a.info.rows.get(code),
    items = a.cards;

  const addFromCountry = () => {
    const only = soleCity(code);
    if (only) a.show('add', code, only.id);
    else
      a.startCitySelect({
        purpose: 'plan',
        filterCode: code,
        cnProv: domestic ? a.cnProv : null,
      });
  };

  if (sub && !domestic) {
    const subLabels = { safety: '出境预警', entry: '入境政策', pay: '支付方式' };
    return (
      <>
        <SideTitle a={a} name={trim(shortName(code)) + '的' + (subLabels[sub] || '')} />
        <div className="body inset" ref={a.scroll}>
          {sub === 'safety' ? (
            <SafetyAdvisory code={code} />
          ) : sub === 'pay' ? (
            <Payments a={a} r={region[code]} c={code} />
          ) : (
            <Entry a={a} row={row} />
          )}
        </div>
        <div className="actions">
          <button className="primary" onClick={addFromCountry}>
            {icon(Plus)}添加到行程
          </button>
        </div>
      </>
    );
  }

  const checks = [];
  if (!domestic) {
    const advisory = getMfaAdvisory(code);
    if (advisory) {
      checks.push({
        key: 'safety',
        title: '出境预警',
        severity: advisory.severity,
        summary: advisory.shortGrade,
        detail: advisory.summary,
        onClick: () => a.openSub('safety'),
      });
    }
    const entryCheck = evaluateEntryAlert(a, row, null);
    if (row?.partialFree) {
      const names = (row.exemptChildren || []).map((x) => x.name).join('、');
      const stay = row.exemptChildren?.[0]?.stayDays;
      checks.push({
        key: 'entry',
        title: '入境',
        severity: 'yellow',
        summary: '部分免签',
        detail:
          names + (stay ? '免签 ' + stay + ' 天' : '免签') + '，其余地区需' + (row.label || '签证'),
        onClick: () => a.openSub('entry'),
      });
    } else {
      checks.push({
        key: 'entry',
        title: '入境',
        ...entryCheck,
        onClick: () => a.openSub('entry'),
      });
    }
    if (region[code] || hasPaymentGuide(code)) {
      const payCheck = evaluatePaymentAlert(code, a.payAlerts);
      checks.push({
        key: 'pay',
        title: '支付',
        ...payCheck,
        onClick: () => a.openSub('pay'),
      });
    }
    checks.sort((l, r) => (SEVERITY_ORDER[l.severity] ?? 9) - (SEVERITY_ORDER[r.severity] ?? 9));
  }

  return (
    <>
      <SideTitle
        a={a}
        name={domestic && a.cnProv ? '中国' : '探索'}
        extra={<Icon label="查询条件" symbol={SlidersHorizontal} action={() => a.show('wallet')} />}
      />
      <div className="countryHead inset">
        <div className="locality">
          <FlagImg code={code} />
          <div>
            <h1>
              {domestic && a.cnProv ? a.cnProv.fullName || a.cnProv.name : trim(shortName(code))}
            </h1>
            <small>
              {domestic && a.cnProv
                ? CN_PROV_EN[a.cnProv.adcode] || find(code)?.english
                : find(code)?.english}
            </small>
          </div>
          {domestic && a.cnProv ? (
            <button className="link" onClick={() => a.clearCnProv()}>
              全国
              {icon(ChevronRight, 14)}
            </button>
          ) : null}
        </div>
        {checks.length > 0 && (
          <div className="destChecklist compact" aria-label="出行核对清单">
            {checks.map((item) => (
              <button
                key={item.key}
                type="button"
                className={'clItem ' + item.severity}
                onClick={item.onClick}
              >
                <ChecklistBadge severity={item.severity} />
                <div className="clContent">
                  <div className="clTop">
                    <b>{item.title}</b>
                    <span className={'clSummary ' + item.severity}>{item.summary}</span>
                  </div>
                  {item.detail && <small>{item.detail}</small>}
                </div>
                <span className="clChev" aria-hidden="true">
                  {icon(ChevronRight, 16)}
                </span>
              </button>
            ))}
          </div>
        )}
        {!!territories[code] && (
          <label className="cityFind">
            {icon(Search, 17)}
            <input
              type="search"
              placeholder={
                domestic
                  ? a.cnProv
                    ? '搜索' + a.cnProv.name + '城市'
                    : '搜索国内城市或省份'
                  : '搜索' + shortName(code) + '城市'
              }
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
        <div className="async" data-kind="城市">
          {items.length ? (
            items.map((t) => <CityRow key={t.id} a={a} t={t} />)
          ) : (
            <div className="empty">{a.filter ? '没有匹配的城市' : '暂无城市目录'}</div>
          )}
        </div>
      </div>
      <div className="actions">
        <button className="primary" onClick={addFromCountry}>
          {icon(Plus)}添加到行程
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
      {i == null && t.visaFree && <span className="cityExemptBadge">免签</span>}
      {icon(ChevronRight, 16)}
    </button>
  );
}
function SiteNote({ spot }) {
  const [name, , , , , copy] = spot;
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
  if (!note) return null;
  return (
    <div className="siteNote">
      <p>{note}</p>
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

function Locator({ t, route }) {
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
      if (route?.length > 1) {
        // 复用现有缩略地图，跨日期变更线时沿最短经度展开。
        for (const stop of route) {
          const x = wrap(stop.lng, lng),
            y = proj(stop.lat);
          x0 = Math.min(x0, x);
          x1 = Math.max(x1, x);
          y0 = Math.min(y0, y);
          y1 = Math.max(y1, y);
        }
      } else if (base) {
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
        g.font = (on ? '640 ' : '500 ') + fs + 'px ' + mapFontStack;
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
      if (route?.length > 1) {
        const nodes = route.map((s) => [X(s.lng), Y(proj(s.lat)), s.city]);
        g.beginPath();
        nodes.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
        g.lineWidth = 4;
        g.strokeStyle = '#fffefb';
        g.stroke();
        g.lineWidth = 2;
        g.strokeStyle = '#103240';
        g.stroke();
        for (const [x, y, name] of nodes) {
          g.beginPath();
          g.arc(x, y, 4, 0, 2 * pi);
          g.fillStyle = '#103240';
          g.fill();
          g.strokeStyle = '#fffefb';
          g.stroke();
          if (!label(name, x, y - 26, false)) label(name, x, y + 26, false);
        }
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
      dot(large ? 6.2 : 4.9, route ? '#103240' : '#e64a1b');
      el.src = canvas.toDataURL();
    }
    render();
    const watch = new ResizeObserver(render);
    watch.observe(el);
    let active = true;
    const redrawAfterFonts = () => {
      if (active) {
        last = '';
        render();
      }
    };
    document.fonts.ready.then(redrawAfterFonts);
    document.fonts.addEventListener('loadingdone', redrawAfterFonts);
    return () => {
      active = false;
      document.fonts.removeEventListener('loadingdone', redrawAfterFonts);
      watch.disconnect();
    };
  }, [t.id, t.lng, t.lat, t.name, t.code, route]);
  return (
    <img
      ref={box}
      className="locator"
      alt={
        route
          ? route.map((s) => s.city).join('至')
          : t.name + '在' + trim(shortName(t.code)) + '的位置'
      }
      draggable="false"
    />
  );
}

export {
  Locator,
  Country,
  CityRow,
  LocalPrint,
  SiteNote,
  SpotList,
  ChecklistBadge,
  SEVERITY_ORDER,
};
