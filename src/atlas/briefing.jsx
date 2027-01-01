import { icon, Icon } from './art.jsx';
import {
  ArrowLeft,
  ChevronDown,
  PanelLeftClose,
  SlidersHorizontal,
  CloudOff,
  Cloud,
  CloudFog,
  CloudSnow,
  CloudLightning,
  CloudDrizzle,
  CloudRain,
  CloudSun,
  Sun,
  Droplet,
  ChevronRight,
  CreditCard,
  Banknote,
  QrCode,
} from 'lucide-react';
import { profiles, day } from './shared.jsx';
import { bundle, RES } from './resources.jsx';
import { useState, useEffect } from 'react';
import { gateway } from './gateway';
import { buildEntryView, cleanText } from '../entryView.ts';
const trim = (s) => cleanText(s);
const md = (s) => Number(s.slice(5, 7)) + '月' + Number(s.slice(8)) + '日';
const range = (a, b) =>
  a === b
    ? md(a)
    : md(a) + ' — ' + (a.slice(0, 7) === b.slice(0, 7) ? Number(b.slice(8)) + '日' : md(b));
const Summary = ({ row }) =>
  row && <span className={'state ' + row?.state}>{row?.label || '暂无数据'}</span>;
function SideTitle({ a, name, extra }) {
  return (
    <div className="top">
      {a.sel || a.list ? (
        <button className="back" onClick={a.back}>
          {icon(ArrowLeft)}
          {name}
        </button>
      ) : (
        <h2>{name}</h2>
      )}
      <div className="grow" />
      {extra}
      <Icon
        symbol={a.mobile ? ChevronDown : PanelLeftClose}
        label="收起面板"
        action={a.foldPanel}
      />
    </div>
  );
}
function Entry({ a, row, stop }) {
  if (a.info.pending)
    return (
      <section className="empty" role="status">
        {a.failed ? '入境查询失败' : '正在查询入境条件'}
      </section>
    );
  if (!a.info.data)
    return (
      <section className="empty">
        <button className="link" onClick={() => a.show('wallet')}>
          填写证件有效期 {icon(ChevronRight, 16)}
        </button>
      </section>
    );
  const p = row?.p,
    doc = profiles.find((d) => d.id === p?.documentId) ?? a.info.selected[0];
  const matchedVisa = p?.authorizationId
    ? a.visas?.find((v) => v.id === p.authorizationId)
    : null;
  const matchedVisaType = matchedVisa
    ? bundle.authorizationTypes?.find((t) => t.id === matchedVisa.typeId)
    : null;
  const quotaUsage = stop
    ? a.info.stopQuotas?.[stop.id]
    : a.info.quotas?.find((q) => q.setId === p?.destinationId);
  const view = buildEntryView(p, row?.state, bundle.sources, quotaUsage);
  const hasDetails = view.details.length > 0 || view.sources.length > 0;
  return (
    <section className="entry">
      <div className={'result ' + row?.state}>{row?.label || '暂无规则'}</div>
      <div className="mini">
        <img src={RES.docs[doc.type]} alt="" />
        <div className="miniMeta">
          <b>{doc.name}</b>
          {matchedVisa ? (
            <span>{matchedVisa.label || matchedVisaType?.label || '已持签证'}</span>
          ) : row?.state === 'owned' ? (
            <span>已持有效授权</span>
          ) : null}
        </div>
      </div>
      {view.restriction && <p>{view.restriction}</p>}
      {view.stayLimit && <p className="factLine">{view.stayLimit}</p>}
      {view.policyDeadline && <p className="factSub">{view.policyDeadline}</p>}
      {view.quotaNotice && <p className="quotaNotice">{view.quotaNotice}</p>}
      {view.blockers.map((msg) => (
        <p key={msg} className="warn">
          {msg}
        </p>
      ))}
      {view.confirmations.length > 0 && (
        <div className="confirmList">
          {view.confirmations.map((item) => (
            <label key={item.condition.input.code} className="confirmCheck">
              <input
                type="checkbox"
                checked={item.checked}
                onChange={(ev) => a.confirm(item.condition, p, ev.target.checked ? true : null)}
              />
              <span>{item.label}</span>
            </label>
          ))}
        </div>
      )}
      {view.preparations.length > 0 && (
        <div className="prepBox">
          <span className="prepLabel">行前准备</span>
          {view.preparations.map((text) => (
            <p key={text}>{text}</p>
          ))}
        </div>
      )}
      {!!p && hasDetails && (
        <details>
          <summary>规则与依据 {icon(ChevronDown, 16)}</summary>
          {view.details.map((text, i) => (
            <p key={i}>{text}</p>
          ))}
          {view.sources.map((z) => (
            <p key={z.id} className="source">
              <a href={z.url} target="_blank" rel="noopener noreferrer">
                {z.title}
              </a>
            </p>
          ))}
        </details>
      )}
      <button className="link conditions" onClick={() => a.show('wallet')}>
        {icon(SlidersHorizontal, 16)}
        管理证件与签证
      </button>
    </section>
  );
}
function condition(code) {
  if (code === null) return [null, ''];
  if (code === 0) return [Sun, '晴'];
  if (code === 1 || code === 2) return [CloudSun, code === 1 ? '晴间多云' : '多云'];
  if (code === 3) return [Cloud, '阴'];
  if (code === 45 || code === 48) return [CloudFog, '雾'];
  if (code >= 95) return [CloudLightning, [96, 99].includes(code) ? '雷暴伴冰雹' : '雷暴'];
  if (code === 85 || code === 86) return [CloudSnow, '阵雪'];
  if (code >= 80) return [CloudRain, '阵雨'];
  if (code >= 71) return [CloudSnow, '雪'];
  if ([56, 57, 66, 67].includes(code)) return [CloudRain, '冻雨'];
  if (code >= 61) return [CloudRain, code === 61 ? '小雨' : code === 63 ? '中雨' : '大雨'];
  if (code >= 51) return [CloudDrizzle, '毛毛雨'];
  return [null, ''];
}
function Weather({ cityId, start, end }) {
  const [data, set] = useState(null),
    [retry, again] = useState(0);
  useEffect(() => {
    const cancel = new AbortController();
    set(null);
    gateway
      .weather(cityId, cancel.signal)
      .then(set)
      .catch(() => {
        if (!cancel.signal.aborted) set(false);
      });
    return () => cancel.abort();
  }, [cityId, retry]);
  if (data === null)
    return (
      <div className="skeleton" role="status" aria-label="天气加载中">
        <i />
        <i />
        <i />
      </div>
    );
  if (!data)
    return (
      <div className="empty failure">
        {icon(CloudOff, 30)}
        <span>天气暂不可用</span>
        <button className="link" onClick={() => again((n) => n + 1)}>
          重试
        </button>
      </div>
    );
  const days = data.days
    .filter((d) => d.date >= start && d.date <= end)
    .map((d) => [
      d.date,
      Math.round(d.high),
      Math.round(d.low),
      d.rain,
      ...condition(d.weatherCode),
    ]);
  const updated = new Date(data.fetchedAt).toLocaleTimeString('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
  });
  const first = days[0]?.[4];
  if (!days.length)
    return (
      <div className="empty">
        {icon(CloudOff, 30)}
        {end < day ? '已过预报日期' : '行程尚未进入预报期'}
      </div>
    );
  return (
    <div className="weather">
      <div className="wxHero">
        <span>行程气温</span>
        <strong>
          {Math.min(...days.map((d) => d[2]))}° — {Math.max(...days.map((d) => d[1]))}°
        </strong>
        {first && icon(first, 55)}
      </div>
      {days.map(([date, h, l, rain, glyph, description]) => (
        <div key={date} className="row">
          <b>{md(date)}</b>
          <div className="grow" />
          <span className="sky">
            {glyph && icon(glyph, 19)}
            {description}
          </span>
          <span className="rain" aria-label={rain == null ? undefined : '降水概率' + rain + '%'}>
            {rain != null && (
              <>
                {icon(Droplet, 13)}
                {rain}%
              </>
            )}
          </span>
          <span>
            {l}° — {h}°
          </span>
        </div>
      ))}
      {(days[0][0] > start || days.at(-1)[0] < end) && <small>仅显示预报覆盖的日期</small>}
      <small className="provider">
        <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">
          {data.source}
        </a>
        <span>{updated} 更新</span>
      </small>
    </div>
  );
}
function Payments({ a, r, c }) {
  if (!r) return <p className="empty">暂无当地支付资料</p>;
  const qr = {
    SG: 'SGQR',
    ID: 'QRIS',
    TH: 'PromptPay',
    MY: 'DuitNow QR',
    JP: 'PayPay',
    HK: '转数快',
    KR: 'ZeroPay',
  }[c];
  return (
    <div className="payments">
      <div className="deck">
        <h3>
          {r[4]}　{r[5]}
        </h3>
        <button onClick={() => a.show('tools')}>我的支付工具 {icon(ChevronRight, 15)}</button>
      </div>
      {[
        [
          CreditCard,
          r[7],
          a.tools.includes('Visa')
            ? 'Visa 信用卡'
            : a.tools.includes('Mastercard')
              ? 'Mastercard 信用卡'
              : '银行卡受理待确认',
        ],
        [Banknote, r[8], '备少量现金'],
        [
          QrCode,
          qr || '扫码支付',
          a.tools.includes('支付宝') ? '境外钱包受理待核实' : '游客使用条件待核实',
        ],
      ].map(([I, key, val]) => (
        <div key={key} className="pay">
          {icon(I, 21)}
          <div>
            <small>{key}</small>
            <b>{val}</b>
          </div>
        </div>
      ))}
    </div>
  );
}

export { trim, range, Summary, SideTitle, Weather, Payments, Entry };
