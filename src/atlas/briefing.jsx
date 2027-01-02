/**
 * 目的地行前简报与综合助手引擎：
 * 封装入境政策路径与核对清单（Entry）、外交部出境安全预警（SafetyAdvisory）、
 * 全球天气预报与极端/雨天预警（Weather / evaluateWeatherAlert）及支付二级视图。
 */
import { icon, Icon } from './art.jsx';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  Circle,
  ExternalLink,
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
} from 'lucide-react';
import { profiles, day } from './shared.jsx';
import { isKinmenEligibleHome } from './catalog.jsx';
import { bundle } from './resources.jsx';
import { useState, useEffect } from 'react';
import { gateway } from './gateway';
import { buildEntryView, cleanText } from '../entryView.ts';
import { Payments } from './payments.jsx';
import { getMfaAdvisory } from './advisories.js';
const trim = (s) => cleanText(s);
const md = (s) => Number(s.slice(5, 7)) + '月' + Number(s.slice(8)) + '日';
const range = (a, b) =>
  a === b
    ? md(a)
    : md(a) + ' — ' + (a.slice(0, 7) === b.slice(0, 7) ? Number(b.slice(8)) + '日' : md(b));
const Summary = ({ row, list = false }) => {
  if (!row) return null;
  const state = list && row.partialFree ? row.listState || 'partial' : row.state;
  const label = list && row.partialFree ? row.listLabel || '部分免签' : row.label || '暂无数据';
  return <span className={'state ' + state}>{label}</span>;
};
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
    </div>
  );
}
// Verified official self-service online portals for mainland Chinese passport holders.
// Destinations requiring accredited travel agencies, visa centers, or in-person interviews
// (e.g. JP, KR, US, GB, CA, Schengen) intentionally omit an online portal link.
const ONLINE_PORTALS = {
  AU: 'https://immi.homeaffairs.gov.au/visas/getting-a-visa/visa-listing/visitor-600/tourist-stream-overseas',
  NZ: 'https://www.immigration.govt.nz/visas/visitor-visa/',
  VN: 'https://evisa.gov.vn/e-visa/foreigners',
  LK: 'https://eta.gov.lk/etaslvisa/etaNavServ',
  KE: 'https://etakenya.go.ke/apply/tourist-outside-africa?type=tourist',
  ZA: 'https://eta.dha.gov.za/eta-landing',
  MZ: 'https://evisa.gov.mz/',
  SC: 'https://www.ics.gov.sc/index.php/permits/visitors-permit',
  PK: 'https://visa.nadra.gov.pk/tourist-visa',
  KG: 'https://www.evisa.e-gov.kg/get_information.php?lng=en&n=1',
  TJ: 'https://consular.tj/en/pages/e-visa/',
  MN: 'https://evisa.mn/en',
  MM: 'https://evisa.moip.gov.mm/tourist/application',
  BT: 'https://bhutan.travel/visa',
  AI: 'https://evisa.gov.ai/Countries',
  GA: 'https://evisa.dgdi.ga/?lang=en',
  CI: 'https://snedai.com/e-visa/',
  LY: 'https://evisa.gov.ly/visa-types?type=tourist',
  SS: 'https://www.evisa.gov.ss/',
  SH: 'https://evisa.sainthelena.gov.sh/',
  BW: 'https://gov.bw/visa-applications/visa-application-tourism-visa?page=1',
  TG: 'https://service-public.gouv.tg/service/62197bd433c0179346497bc5/papiers-citoyennete/demande-d-un-visa',
  GN: 'https://service-public.gov.gn/ova_sev/demande-de-visa/',
  BF: 'https://www.visaburkina.bf/les-visas-dentree-au-burkina-faso-le-visa-court-sejour/',
  KN: 'https://www.knatravelform.kn/',
  NG: 'https://immigration.gov.ng/info-center/tourism-visa-f5a/',
  MW: 'https://immigration.gov.mw/visa/visa-application-process/',
  MS: 'https://www.immigration.ms/countries/visa_required',
};

const PREP_PORTALS = [
  { test: /SG Arrival Card|SGAC/i, url: 'https://eservices.ica.gov.sg/arrivalcard' },
  { test: /\bTDAC\b/i, url: 'https://tdac.immigration.go.th/arrival-card/' },
  { test: /\bMDAC\b/i, url: 'https://imigresen-online.imi.gov.my/mdac/main' },
  { test: /\bEVUS\b/i, url: 'https://www.evus.gov/' },
  { test: /\bEASE\b/i, url: 'https://www.ease.gov.cv/' },
  { test: /\beTravel\b/i, url: 'https://etravel.gov.ph/' },
  { test: /阿塞拜疆.*住址登记/, url: 'https://eservice.migration.gov.az/' },
  { test: /阿比让机场.*预登记/, url: 'https://snedai.com/e-visa/' },
  { test: /电子旅行许可/, dest: 'MZ', url: 'https://evisa.gov.mz/' },
];

function resolvePrepPortal(destCode, text) {
  if (!text) return null;
  for (const item of PREP_PORTALS) {
    if (item.dest && item.dest !== destCode) continue;
    if (item.test.test(text)) return item.url;
  }
  return null;
}

function resolveOnlinePortal(destCode, row, sources) {
  if (!destCode) return null;
  if (ONLINE_PORTALS[destCode]) return ONLINE_PORTALS[destCode];
  const isElectronic = row?.label === '电子签证' || row?.state === 'eta';
  if (!isElectronic) return null;
  const candidate = (sources || []).find(
    (s) =>
      s.url &&
      !/china-embassy\.gov\.cn|mfa\.gov\.cn|\.pdf(\b|#|$)/i.test(s.url) &&
      /^https:\/\//i.test(s.url),
  );
  return candidate?.url ?? null;
}

function CheckRow({ status, label, sub, action, extra }) {
  const glyph =
    status === 'pass'
      ? icon(CheckCircle2, 17)
      : status === 'fail'
        ? icon(AlertCircle, 17)
        : icon(Circle, 17);
  return (
    <div className={'checkRow ' + status}>
      <div className="checkMain">
        <span className="checkMark" aria-hidden="true">
          {glyph}
        </span>
        <div className="checkText">
          <span>{label}</span>
          {sub && <small>{sub}</small>}
        </div>
        {action && (
          <button type="button" className="link checkAction" onClick={action.onClick}>
            {action.text}
            {icon(ChevronRight, 14)}
          </button>
        )}
      </div>
      {extra && <div className="checkExtra">{extra}</div>}
    </div>
  );
}

function Entry({ a, row, stop, place }) {
  if (a.info.pending)
    return (
      <section className="empty" role="status">
        {a.failed ? '入境查询失败' : '正在查询入境条件'}
      </section>
    );
  const cityObj = place ?? a.place;
  const isKinmen = Boolean(cityObj?.kinmenSpecial);
  const kinmenEligible = isKinmen && isKinmenEligibleHome(a.homeCity);
  if (!a.info.data && !kinmenEligible)
    return (
      <section className="entry">
        <div className="entryChecklist">
          <CheckRow
            status="todo"
            label="持有有效中国护照"
            sub="登记有效期后自动校验各国入境条件"
            action={{ text: '去登记', onClick: () => a.show('wallet') }}
          />
        </div>
      </section>
    );
  const p = row?.p,
    doc =
      profiles.find((d) => d.id === p?.documentId) ??
      a.info.selected.find((d) => !d.domesticOnly) ??
      profiles[1];
  const matchedVisa = p?.authorizationId ? a.visas?.find((v) => v.id === p.authorizationId) : null;
  const matchedVisaType = matchedVisa
    ? bundle.authorizationTypes?.find((t) => t.id === matchedVisa.typeId)
    : null;
  const quotaUsage = stop
    ? a.info.stopQuotas?.[stop.id]
    : a.info.quotas?.find((q) => q.setId === p?.destinationId);
  const view = buildEntryView(p, row?.state, bundle.sources, quotaUsage);
  const hasDetails = view.details.length > 0 || view.sources.length > 0;
  const hasDoc = a.query.ids.includes(doc.id) && Boolean(a.query.expires?.[doc.id]);
  const docBlockers = view.blockerGroups?.doc ?? [];
  const authBlockers = view.blockerGroups?.auth ?? [];
  const otherBlockers = view.blockerGroups?.other ?? [];
  const destCode = p?.destinationId || stop?.code || a.sel;
  const needsAuth = ['required', 'permit', 'eta'].includes(row?.state);
  const credName =
    cleanText(p?.credentialRequirement?.name) ||
    (row?.state === 'eta' ? '电子旅行授权' : row?.state === 'permit' ? '入境许可' : '签证');
  const onlinePortal = needsAuth ? resolveOnlinePortal(destCode, row, view.sources) : null;
  const isHkMo = destCode === 'HK' || destCode === 'MO';
  const hkmoLabel = destCode === 'HK' ? '香港' : '澳门';
  const hasPermitDoc = a.query.ids.includes('permit') && Boolean(a.query.expires?.permit);
  const hasPassportDoc =
    a.query.ids.includes('passport-cn') && Boolean(a.query.expires?.['passport-cn']);
  const showDualHkMo = isHkMo && row?.state !== 'owned' && row?.state !== 'free';
  const transitPath = isHkMo
    ? (row?.list?.find((item) => item.documentId === 'passport-cn') ?? p)
    : null;
  const transitConfirm = isHkMo
    ? view.confirmations.find(
        (item) =>
          item.condition.input.code === 'journey.hk-transit' ||
          item.condition.input.code === 'journey.mo-transit',
      )
    : null;

  if (kinmenEligible && row?.state !== 'owned') {
    const homeArea = a.homeCity?.cnProvinceName === '上海' ? '上海市' : '福建省';
    return (
      <section className="entry">
        <div className="result permit">可申请入金证</div>
        <div className="pathBlock">
          <div className="altHead">
            <b>小三通入金证通道</b>
            <span>仅限金门县，不可由此前往台湾本岛</span>
          </div>
          <div className="entryChecklist" aria-label="金门入金证核对清单">
            <CheckRow
              status="pass"
              label={'常住地符合专项政策（' + a.homeCity.name + '，' + homeArea + '）'}
              sub="政策针对上海及福建省内居民特别开放赴金门旅游通道"
            />
            <CheckRow
              status="todo"
              label="办理大陆居民往来台湾通行证及个人旅游签注"
              sub="向户籍地或符合条件居住地出入境管理部门申请"
            />
            <CheckRow
              status="todo"
              label="申请入金证（金门地区入出境许可证）"
              sub="须经福建口岸小三通乘船往返金门，活动范围仅限金门，不能转往台湾本岛"
              extra={
                <div className="checkActions">
                  <span className="offlineHint">该地区入境许可不支持自行线上申请</span>
                  <button
                    type="button"
                    className="portalBtn"
                    onClick={() => a.show('wallet', undefined, undefined, { sub: 'visas' })}
                  >
                    已有签证？去录入
                  </button>
                </div>
              }
            />
          </div>
        </div>
        <div className="orDivider" role="separator">
          <span>或</span>
        </div>
        <div className="pathBlock">
          <div className="altHead">
            <b>境外居民通道</b>
            <span>中国护照与台湾观光入台证</span>
          </div>
          <div className="entryChecklist" aria-label="境外居民通道核对清单">
            <CheckRow
              status={hasPassportDoc ? 'pass' : 'todo'}
              label="持有有效中国护照"
              action={hasPassportDoc ? null : { text: '去登记', onClick: () => a.show('wallet') }}
            />
            <CheckRow
              status="todo"
              label="具备境外长期居留资格并办理观光入台证"
              sub="须从中国大陆境外（如香港、澳门或第三国）乘机入境"
            />
          </div>
        </div>
      </section>
    );
  }

  if (showDualHkMo) {
    return (
      <section className="entry">
        <div className={'result ' + (row?.state || 'pending')}>{row?.label || '条件免签'}</div>
        <div className="pathBlock">
          <div className="altHead">
            <b>常规旅游入境</b>
            <span>港澳通行证与签注（最多停留 7 天）</span>
          </div>
          <div className="entryChecklist" aria-label="常规旅游入境核对清单">
            <CheckRow
              status={hasPermitDoc ? 'pass' : 'todo'}
              label="持有有效港澳通行证"
              action={hasPermitDoc ? null : { text: '去登记', onClick: () => a.show('wallet') }}
            />
            <CheckRow
              status="todo"
              label={'办理有效' + hkmoLabel + '签注（G / L 签）'}
              extra={
                <div className="checkActions">
                  <span className="offlineHint">需持实体卡在出入境智能签注设备或窗口办理</span>
                  <button
                    type="button"
                    className="portalBtn"
                    onClick={() => a.show('wallet', undefined, undefined, { sub: 'visas' })}
                  >
                    已有签证？去录入
                  </button>
                </div>
              }
            />
          </div>
        </div>
        <div className="orDivider" role="separator">
          <span>或</span>
        </div>
        <div className="pathBlock">
          <div className="altHead">
            <b>过境免签入境</b>
            <span>中国护照（最多停留 7 天）</span>
          </div>
          <div className="entryChecklist" aria-label="过境免签核对清单">
            {docBlockers.length > 0 && p?.documentId === 'passport-cn' ? (
              docBlockers.map((msg) => (
                <CheckRow
                  key={msg}
                  status="fail"
                  label={msg}
                  action={{ text: '更新', onClick: () => a.show('wallet') }}
                />
              ))
            ) : (
              <CheckRow
                status={hasPassportDoc ? 'pass' : 'todo'}
                label="持有有效中国护照"
                action={hasPassportDoc ? null : { text: '去登记', onClick: () => a.show('wallet') }}
              />
            )}
            {transitConfirm ? (
              <label className={'checkRow confirmItem' + (transitConfirm.checked ? ' pass' : '')}>
                <input
                  type="checkbox"
                  checked={transitConfirm.checked}
                  onChange={(ev) =>
                    a.confirm(
                      transitConfirm.condition,
                      transitPath,
                      ev.target.checked ? true : null,
                    )
                  }
                />
                <span className="checkText">{transitConfirm.label}</span>
              </label>
            ) : (
              <CheckRow
                status="todo"
                label={
                  destCode === 'HK'
                    ? '7 天内凭确认续程票经香港前往第三地，或由境外经港返回内地或澳门'
                    : '7 天内凭确认机票经澳门国际机场前往外国，或由外国经澳门返回'
                }
              />
            )}
          </div>
        </div>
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
      </section>
    );
  }

  return (
    <section className="entry">
      <div className={'result ' + row?.state}>{row?.label || '暂无规则'}</div>
      {view.stayLimit && <p className="factLine">{view.stayLimit}</p>}
      {view.policyDeadline && <p className="factSub">{view.policyDeadline}</p>}
      {view.quotaNotice && <p className="quotaNotice">{view.quotaNotice}</p>}
      <div className="entryChecklist" aria-label="入境核对清单">
        {docBlockers.length > 0 ? (
          docBlockers.map((msg) => (
            <CheckRow
              key={msg}
              status="fail"
              label={msg}
              action={{ text: '更新', onClick: () => a.show('wallet') }}
            />
          ))
        ) : (
          <CheckRow
            status={hasDoc ? 'pass' : 'todo'}
            label={'持有有效' + doc.name}
            action={hasDoc ? null : { text: '去登记', onClick: () => a.show('wallet') }}
          />
        )}
        {row?.state === 'owned' ? (
          <CheckRow
            status="pass"
            label={matchedVisa?.label || matchedVisaType?.label || '已持有效签证或授权'}
          />
        ) : authBlockers.length > 0 ? (
          authBlockers.map((msg) => (
            <CheckRow
              key={msg}
              status="fail"
              label={msg}
              action={{
                text: '更新',
                onClick: () => a.show('wallet', undefined, undefined, { sub: 'visas' }),
              }}
            />
          ))
        ) : needsAuth ? (
          <CheckRow
            status="todo"
            label={'办理' + credName}
            sub={view.restriction}
            extra={
              <div className="checkActions">
                {onlinePortal ? (
                  <a
                    className="portalBtn"
                    href={onlinePortal}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    去办理
                    {icon(ExternalLink, 13)}
                  </a>
                ) : (
                  <span className="offlineHint">该地区入境许可不支持自行线上申请</span>
                )}
                <button
                  type="button"
                  className="portalBtn"
                  onClick={() => a.show('wallet', undefined, undefined, { sub: 'visas' })}
                >
                  已有签证？去录入
                </button>
              </div>
            }
          />
        ) : null}
        {view.confirmations.map((item) => (
          <label
            key={item.condition.input.code}
            className={'checkRow confirmItem' + (item.checked ? ' pass' : '')}
          >
            <input
              type="checkbox"
              checked={item.checked}
              onChange={(ev) => a.confirm(item.condition, p, ev.target.checked ? true : null)}
            />
            <span className="checkText">{item.label}</span>
          </label>
        ))}
        {otherBlockers.map((msg) => (
          <CheckRow key={msg} status="fail" label={msg} />
        ))}
        {view.preparations.map((text) => {
          const prepUrl = resolvePrepPortal(destCode, text);
          return (
            <CheckRow
              key={text}
              status="todo"
              label={text}
              extra={
                prepUrl ? (
                  <a className="portalBtn" href={prepUrl} target="_blank" rel="noopener noreferrer">
                    去办理
                    {icon(ExternalLink, 13)}
                  </a>
                ) : null
              }
            />
          );
        })}
        {isKinmen && !kinmenEligible && (
          <CheckRow
            status="todo"
            label="上海与福建省内居民专项通道（入金证）"
            sub={
              a.homeCity
                ? '当前常住地为 ' +
                  a.homeCity.name +
                  '；若常住上海或福建，可申请小三通入金证赴金门（不可前往台湾本岛）'
                : '若常住地为上海或福建省内，可申请小三通入金证赴金门（不可前往台湾本岛）'
            }
            action={
              a.homeCity
                ? null
                : { text: '设置常住地', onClick: () => a.startCitySelect({ purpose: 'home' }) }
            }
          />
        )}
      </div>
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
const WEATHER_CACHE = new Map();
const WEATHER_TTL_MS = 15 * 60 * 1000;
function extremeLabelFor(d) {
  const c = d.weatherCode;
  if (c === 96 || c === 99) return '雷暴伴冰雹';
  if (c === 95) return '雷暴天气';
  if (c === 67) return '强冻雨';
  if (c === 65 || c === 82) return '暴雨';
  if (c === 75 || c === 86) return '暴雪';
  if (d.high >= 40) return '极端高温（' + Math.round(d.high) + '°）';
  if (d.low <= -20) return '极端严寒（' + Math.round(d.low) + '°）';
  return null;
}

function useWeatherForecast(cityId, retry = 0) {
  const [state, setState] = useState(() => {
    if (!cityId) return { data: undefined, error: false };
    const cached = WEATHER_CACHE.get(cityId);
    if (cached && Date.now() - cached.at < WEATHER_TTL_MS) {
      return { data: cached.data, error: false };
    }
    return { data: null, error: false };
  });

  useEffect(() => {
    if (!cityId) {
      setState({ data: undefined, error: false });
      return;
    }
    const cached = WEATHER_CACHE.get(cityId);
    if (!retry && cached && Date.now() - cached.at < WEATHER_TTL_MS) {
      setState({ data: cached.data, error: false });
      return;
    }
    const cancel = new AbortController();
    setState({ data: null, error: false });
    gateway
      .weather(cityId, cancel.signal)
      .then((res) => {
        WEATHER_CACHE.set(cityId, { at: Date.now(), data: res });
        setState({ data: res, error: false });
      })
      .catch(() => {
        if (!cancel.signal.aborted) setState({ data: false, error: true });
      });
    return () => cancel.abort();
  }, [cityId, retry]);

  return state;
}

const SNOW_OR_SLEET_CODES = new Set([56, 57, 66, 67, 71, 73, 75, 77, 85, 86]);
const FOG_CODES = new Set([45, 48]);

function isAdverseNonRainDay(d) {
  const c = d.weatherCode;
  const wind = Number(d.windMax ?? d.windSpeed ?? d.wind ?? 0);
  return SNOW_OR_SLEET_CODES.has(c) || FOG_CODES.has(c) || wind >= 39;
}

function evaluateWeatherAlert(data, start, end, dated = true) {
  if (data === null) return { severity: 'neutral', summary: '正在获取天气', detail: '' };
  if (!data) return { severity: 'neutral', summary: '天气暂不可用', detail: '点击重试' };
  const rawDays = dated
    ? data.days.filter((d) => d.date >= start && d.date <= end)
    : data.days.slice(0, 7);
  if (!rawDays.length) {
    return {
      severity: 'neutral',
      summary: end < day ? '已过预报日期' : '尚未进入预报期',
      detail: '点击查看天气详情',
    };
  }
  const minLow = Math.min(...rawDays.map((d) => Math.round(d.low)));
  const maxHigh = Math.max(...rawDays.map((d) => Math.round(d.high)));
  const tempRange = minLow + '° — ' + maxHigh + '°';
  const tempText = (dated ? '行程期间 ' : '未来 7 天 ') + tempRange;

  for (const d of rawDays) {
    const ext = data.severe?.includes(d.date) ? extremeLabelFor(d) : null;
    const wind = Number(d.windMax ?? d.windSpeed ?? d.wind ?? 0);
    if (ext || wind >= 62) {
      return {
        severity: 'red',
        summary: '极端天气风险',
        detail: tempText,
      };
    }
  }

  const rainyCount = rawDays.filter((d) => data.rain?.includes(d.date)).length;
  const adverseCount = rawDays.filter((d) => isAdverseNonRainDay(d)).length;
  if (rainyCount >= 4 || adverseCount >= 3) {
    return {
      severity: 'yellow',
      summary: '天气可能不佳',
      detail: tempText,
    };
  }

  return {
    severity: 'pass',
    summary: '',
    detail: tempText,
  };
}

function evaluateEntryAlert(a, row, stop, place) {
  if (a.info.pending) return { severity: 'neutral', summary: '正在查询入境条件', detail: '' };
  const cityObj = place ?? (stop?.cityId != null ? null : a.place);
  if (cityObj?.kinmenSpecial && isKinmenEligibleHome(a.homeCity) && row?.state !== 'owned') {
    const homeArea = a.homeCity?.cnProvinceName === '上海' ? '上海' : '福建';
    return {
      severity: 'yellow',
      summary: '可申请入金证',
      detail: '常住' + homeArea + '可经小三通办理入金证赴金门，不可由此前往台湾本岛',
    };
  }
  if (!a.info.data) {
    return {
      severity: 'red',
      summary: '未登记有效护照',
      detail: '登记有效期后自动校验入境条件',
    };
  }
  const p = row?.p;
  const quotaUsage = stop
    ? a.info.stopQuotas?.[stop.id]
    : a.info.quotas?.find((q) => q.setId === p?.destinationId);
  const view = buildEntryView(p, row?.state, bundle.sources, quotaUsage);
  if (['required', 'permit', 'eta', 'fail'].includes(row?.state)) {
    return {
      severity: 'red',
      summary: row?.label || '未获得签证',
      detail:
        row?.state === 'fail'
          ? view.blockerGroups?.doc?.[0] || '当前证件未通过入境校验'
          : '尚未获得有效签证或入境许可',
    };
  }
  if (['pending', 'arrival', 'unknown'].includes(row?.state)) {
    return {
      severity: 'yellow',
      summary: row?.label || '需确认入境条件',
      detail:
        row?.state === 'arrival'
          ? '抵达后需现场办理落地签'
          : view.stayLimit || '点击查看具体入境路径与条件',
    };
  }
  return {
    severity: 'pass',
    summary: row?.label || '可入境',
    detail: view.stayLimit || '已满足入境要求',
  };
}

function SafetyAdvisory({ code }) {
  const advisory = getMfaAdvisory(code);
  if (!advisory) {
    return <p className="empty">中国外交部领事服务网当前未对该地区发布特别出境预警</p>;
  }
  const pubDate = advisory.publishedAt
    ? advisory.publishedAt.replace(/^(\d{4})-0?(\d+)-0?(\d+)$/, '$1 年 $2 月 $3 日')
    : '';
  return (
    <section className="safetySheet">
      <div className={'safetyBadge ' + advisory.severity}>
        <b>{advisory.grade}</b>
        <span>{advisory.label}</span>
      </div>
      {pubDate && <p className="safetyMeta">中国外交部发布时间：{pubDate}</p>}
      <p className="safetyText">{advisory.summary}</p>
      <p className="safetyNote">
        海外安全形势处于动态调整中，出发前请务必通过官方渠道确认最新通告并完成海外公民登记。
      </p>
      <a className="portalBtn" href={advisory.url} target="_blank" rel="noopener noreferrer">
        前往中国领事服务网
        {icon(ExternalLink, 13)}
      </a>
    </section>
  );
}

function Weather({ cityId, start, end, dated = true }) {
  const [retry, again] = useState(0);
  const { data } = useWeatherForecast(cityId, retry);
  if (data === null || data === undefined)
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
  const rawDays = dated
    ? data.days.filter((d) => d.date >= start && d.date <= end)
    : data.days.slice(0, 7);
  const days = rawDays.map((d) => [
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
        <span>{dated ? '行程气温' : '未来 7 天气温'}</span>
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
      {dated && (days[0][0] > start || days.at(-1)[0] < end) && <small>仅显示预报覆盖的日期</small>}
      <small className="provider">
        <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">
          {data.source}
        </a>
        <span>{updated} 更新</span>
      </small>
    </div>
  );
}
export {
  trim,
  range,
  Summary,
  SideTitle,
  Weather,
  Payments,
  Entry,
  SafetyAdvisory,
  useWeatherForecast,
  evaluateWeatherAlert,
  evaluateEntryAlert,
};
