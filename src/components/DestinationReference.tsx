import { useMemo, useState } from 'react';
import { ArrowUpRight, Clock3, Info, MapPin, PhoneCall, Route, ShieldCheck } from 'lucide-react';
import { STATUS } from '../domain';
import type { Destination, Eligibility } from '../domain';
import { findDestination } from '../destinations';
import { MotionTabs } from './ContentMotion';
import { useReferenceData } from '../useReferenceData';
import {
  DEFAULT_HUBS,
  EMERGENCY_SCENES,
  KIT_ITEMS,
  LINK_PROVIDER_KEY,
  LINK_PROVIDERS,
  OFFICIAL_LINKS,
  ORIGIN_CITIES,
  ORIGIN_KEY,
  REGION_HUB_PREFERENCE,
  ROUTE_SOURCE_NOTE,
  TRANSIT_HUBS,
  cityAirportsOf,
  cityZhName,
  diffFromBeijing,
  flightGraphOf,
  flightLink,
  formatOffset,
  hubOptionsFromAirport,
  hubOptionsToCity,
  isCapitalCity,
  landingCities,
  loadKit,
  loadLinkProvider,
  loadOriginCity,
  offsetsOf,
  saveKit,
  writeStoredValue,
} from '../referenceData';
import type { LinkProviderId, SourceInfo } from '../referenceData';
import './reference.css';

type ReferenceTab = 'profile' | 'transit' | 'emergency';

interface TransitHub {
  airport: string;
  cityZh: string;
  countryCode: string;
  label: string;
  toAirport: string;
}

interface TransitResult {
  cityLevel: boolean;
  destCityZh: string;
  destMainIata: string;
  directAirports: { iata: string; city: string }[] | null;
  hubs: TransitHub[];
  hubTotal: number;
}

export default function DestinationReference({
  destination,
  results,
  onPlanDestination,
}: {
  destination: Destination;
  results: Record<string, Eligibility>;
  onPlanDestination?: (code: string) => void;
}) {
  const reference = useReferenceData();
  const [tab, setTab] = useState<ReferenceTab>('profile');
  const [originCode, setOriginCode] = useState(loadOriginCity);
  const [provider, setProvider] = useState<LinkProviderId>(loadLinkProvider);
  const [cityChoice, setCityChoice] = useState('');
  const baseCode = destination.parentCode ?? destination.code;
  const profile = reference.data.countries?.countries[baseCode] ?? null;
  const graph = flightGraphOf(reference.data.flights);
  const cities = useMemo(
    () => (graph && baseCode ? landingCities(graph, baseCode, 6) : []),
    [graph, baseCode],
  );
  const selectedCity = cities.find((city) => city.city === cityChoice) ?? cities[0] ?? null;
  const loading = reference.status === 'idle' || reference.status === 'loading';
  const countryName = (code: string) =>
    findDestination(code)?.name ?? reference.data.countries?.countries[code]?.zh ?? code;
  const origin = ORIGIN_CITIES.find((city) => city.code === originCode) ?? ORIGIN_CITIES[0];
  const transit = useMemo<TransitResult | null>(() => {
    if (!graph) return null;
    const cityInfo = selectedCity;
    const destCityZh = cityInfo ? cityZhName(cityInfo.city) : '';
    const destAirports = cityInfo ? cityAirportsOf(graph, baseCode, cityInfo.city) : [];
    const destMainIata = destAirports[0]?.iata ?? '';
    const hubs: TransitHub[] = [];
    let directAirports: { iata: string; city: string }[] | null = null;
    let hubTotal = 0;
    let cityLevel = false;
    if (graph.byIata.has(origin.code) && cityInfo) {
      const options = hubOptionsToCity(graph, origin.code, baseCode, cityInfo.city);
      if (options) {
        cityLevel = true;
        directAirports = options.direct;
        hubTotal = options.hubs.length;
        options.hubs.slice(0, 4).forEach((hub) => {
          const best = hub.airports
            .slice()
            .sort(
              (left, right) => right.combos - left.combos || left.iata.localeCompare(right.iata),
            )[0];
          const bestTo = (best.toAirports ?? [])
            .slice()
            .sort((left, right) => left.iata.localeCompare(right.iata))[0];
          hubs.push({
            airport: best.iata,
            cityZh: cityZhName(best.city),
            countryCode: hub.country,
            label: countryName(hub.country),
            toAirport: bestTo?.iata ?? destMainIata,
          });
        });
      }
    }
    if (!cityLevel && graph.byIata.has(origin.code)) {
      const legacy = hubOptionsFromAirport(graph, origin.code, baseCode);
      if (legacy) {
        directAirports = legacy.direct.map((index) => ({
          iata: graph.airports[index][0],
          city: graph.airports[index][1],
        }));
        hubTotal = legacy.hubs.length;
        legacy.hubs.slice(0, 4).forEach((hub) => {
          const best = hub.airports
            .slice()
            .sort(
              (left, right) => right.combos - left.combos || left.iata.localeCompare(right.iata),
            )[0];
          hubs.push({
            airport: best.iata,
            cityZh: cityZhName(best.city),
            countryCode: hub.country,
            label: countryName(hub.country),
            toAirport: '',
          });
        });
      }
    }
    if (!cityLevel && directAirports === null) {
      const region = profile?.subregion || profile?.region || '';
      [...(REGION_HUB_PREFERENCE[region] ?? []), ...DEFAULT_HUBS].forEach((airport) => {
        if (hubs.length >= 4 || hubs.some((hub) => hub.airport === airport)) return;
        const hub = TRANSIT_HUBS.find((candidate) => candidate.airport === airport);
        if (!hub || hub.countryCode === baseCode) return;
        hubs.push({
          airport: hub.airport,
          cityZh: hub.city,
          countryCode: hub.countryCode,
          label: hub.label,
          toAirport: '',
        });
      });
    }
    return { cityLevel, destCityZh, destMainIata, directAirports, hubs, hubTotal };
    // countryName depends on the destination catalog and reference countries.
  }, [graph, baseCode, origin.code, selectedCity, profile, reference.data.countries]);

  const profileFacts = (): { label: string; value: string; wide?: boolean }[] => {
    if (!profile) {
      return [
        {
          label: '基础信息',
          value: loading ? '正在读取全球基础数据…' : '未收录该国家/地区的基础档案。',
          wide: true,
        },
      ];
    }
    const facts: { label: string; value: string; wide?: boolean }[] = [
      { label: '首都', value: profile.capital || '—' },
      {
        label: '区域',
        value: [profile.region, profile.subregion].filter(Boolean).join(' · ') || '—',
      },
      { label: '语言', value: (profile.languages ?? []).join('、') || '—' },
      { label: '货币', value: (profile.currencies ?? []).join('、') || '—' },
      { label: '国际拨号代码', value: profile.callingCode || '—' },
    ];
    if (profile.area) {
      facts.push({
        label: '面积',
        value: `${Number(profile.area).toLocaleString('zh-CN')} 平方公里`,
      });
    }
    const offsets = offsetsOf(profile);
    if (offsets.length > 0) {
      const shown = offsets.slice(0, 3).map(formatOffset).join('、');
      const more =
        offsets.length > 3
          ? ` 等 ${offsets.length} 个时区`
          : offsets.length > 1
            ? `（共 ${offsets.length} 个时区）`
            : '';
      facts.push({
        label: '时区',
        value: `${shown}${more} · ${diffFromBeijing(offsets[0])}（按今天计算）`,
        wide: true,
      });
    }
    const borders = (profile.borders ?? []).map(countryName).filter(Boolean);
    facts.push({
      label: '陆上邻国',
      value: borders.length > 0 ? borders.join('、') : '无',
      wide: true,
    });
    return facts;
  };

  const advice = (): string[] => {
    const list: string[] = [];
    if (cities.length > 0) {
      list.push(
        `入境口岸：优先考虑 ${cities
          .slice(0, 2)
          .map((city) => `${cityZhName(city.city)}（${city.airports[0].iata}）`)
          .join('、')} 等国际航线较多的城市，班次选择通常更多；实际航线以航司为准。`,
      );
    }
    if (profile) {
      if ((profile.languages ?? []).length > 0) {
        list.push(
          `语言：当地使用 ${profile.languages!.join('、')}。出发前装好离线翻译与离线地图，机场与景区未必有中文服务。`,
        );
      }
      if ((profile.currencies ?? []).length > 0) {
        list.push(
          `货币：当地货币为 ${profile.currencies!.join('、')}。落地先备少量现金，其余用银行卡或移动支付；ATM 取现留意手续费与限额。`,
        );
      }
      if (profile.callingCode) {
        list.push(
          `通讯：当地国际拨号代码 ${profile.callingCode}。落地后可买当地电话卡或开通漫游，并把紧急电话存进手机。`,
        );
      }
      const offsets = offsetsOf(profile);
      if (offsets.length > 0) {
        list.push(
          `时差：${diffFromBeijing(offsets[0])}（按今天计算，夏令时切换后可能变化）。落地后按当地时间安排作息与用药。`,
        );
      }
      if (profile.area && profile.area >= 1_000_000) {
        list.push(
          `幅员：国土约 ${Math.round(profile.area / 10000)} 万平方公里，境内长途出行耗时长，跨城行程要预留时间。`,
        );
      }
    }
    list.push(
      '交通：落地前先查好机场到市区的交通方式与末班时间，以机场或当地交通部门公布的信息为准。',
    );
    list.push('住宿：把酒店名称、地址与订单离线保存，入境登记和打车时都可能要出示。');
    list.push('证件：护照、签证页与行程单各留一份复印件或照片，和原件分开放。');
    list.push('应急：把当地紧急电话与 12308 存进手机；突发情况的处置流程见「应急信息」。');
    return list;
  };

  const notes = (): string[] => {
    const list: string[] = [];
    const emergency = reference.data.emergency?.numbers[baseCode];
    list.push(
      emergency?.number
        ? `当地紧急电话：${emergency.number}${emergency.note ? `（${emergency.note}）` : ''}。号码来自第三方汇编，可能变更，出行前请以当地官方渠道核实。`
        : '当地紧急电话：未收录，出行前请通过中国领事服务网或「中国领事」APP 核实。',
    );
    if (profile) {
      const zones = profile.timezones ?? [];
      if (zones.length > 1) {
        list.push(
          `时区：全国共 ${zones.length} 个时区，跨区出行要按当地时间重新核对航班与营业时间。`,
        );
      }
      const borders = profile.borders ?? [];
      if (borders.length > 0) {
        list.push(
          `陆路：与 ${borders.map(countryName).join('、')} 陆地相连；经陆路前往邻国要另行核对签证与口岸开放情况。`,
        );
      }
    }
    list.push('数据说明：城市与航线为历史快照，紧急电话为第三方汇编；本档案不构成签证或入境结论。');
    return list;
  };

  const sourceText = () => {
    const sources: SourceInfo[] = [
      reference.data.countries?.source,
      reference.data.flights?.source,
      reference.data.emergency?.source,
    ].filter((source): source is SourceInfo => Boolean(source));
    if (sources.length === 0) return '';
    const retrieved = sources.find((source) => source.retrievedAt)?.retrievedAt;
    return `数据来源：${sources.map((source) => `${source.name}（${source.license}）`).join(' · ')}${retrieved ? ` · 抓取于 ${retrieved}` : ''}`;
  };

  return (
    <section className="reference-panel" aria-label="出行参考">
      <div className="reference-heading">
        <div>
          <span className="eyebrow">出行参考</span>
          <p>国家档案 · 航线中转 · 应急信息</p>
        </div>
        {onPlanDestination && (
          <button className="reference-plan-button" onClick={() => onPlanDestination(baseCode)}>
            <Route size={14} /> 加入行程规划
          </button>
        )}
      </div>
      <MotionTabs
        variant="line"
        className="reference-tabs"
        role="tablist"
        aria-label="出行参考栏目"
      >
        <button role="tab" aria-selected={tab === 'profile'} onClick={() => setTab('profile')}>
          国家档案
        </button>
        <button role="tab" aria-selected={tab === 'transit'} onClick={() => setTab('transit')}>
          航线中转
        </button>
        <button role="tab" aria-selected={tab === 'emergency'} onClick={() => setTab('emergency')}>
          应急信息
        </button>
      </MotionTabs>

      {tab === 'profile' && (
        <div className="reference-tab-body" role="tabpanel" aria-label="国家档案">
          <dl className="reference-facts">
            {profileFacts().map((fact) => (
              <div key={fact.label} className={fact.wide ? 'is-wide' : ''}>
                <dt>{fact.label}</dt>
                <dd>{fact.value}</dd>
              </div>
            ))}
          </dl>

          <section className="reference-block">
            <h3>
              <MapPin size={14} /> 落地城市推荐
            </h3>
            {cities.length > 0 ? (
              <>
                <ol className="reference-landing">
                  {cities.slice(0, 5).map((city) => (
                    <li key={city.city}>
                      <strong>
                        {cityZhName(city.city)}{' '}
                        {city.airports
                          .slice(0, 2)
                          .map((airport) => airport.iata)
                          .join(' / ')}
                      </strong>
                      <span>
                        国际航线 {city.international} 条
                        {isCapitalCity(city.city, profile?.capital) ? ' · 首都' : ''}
                      </span>
                    </li>
                  ))}
                </ol>
                <p className="reference-note">
                  按国际航线数量从多到少排序（OpenFlights
                  历史航线快照，城市名以中文标注，未收录城市显示英文名）。航线多不等于现在一定有直飞，订票前请以航司或订票平台为准。
                </p>
              </>
            ) : (
              <p className="reference-note">
                {loading
                  ? '正在读取全球航线数据…'
                  : '航线数据里没有该国家/地区的国际机场，暂时给不出落地城市推荐；请向航司或订票平台确认。'}
              </p>
            )}
          </section>

          <section className="reference-block">
            <h3>
              <ShieldCheck size={14} /> 出行建议
            </h3>
            <ul className="reference-advice">
              {advice().map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </section>

          <section className="reference-block">
            <h3>
              <Info size={14} /> 补充说明
            </h3>
            <ul className="reference-notes">
              {notes().map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </section>
          {sourceText() && <p className="reference-source">{sourceText()}</p>}
        </div>
      )}

      {tab === 'transit' && (
        <div className="reference-tab-body" role="tabpanel" aria-label="航线中转">
          <div className="reference-controls">
            <label>
              出发城市
              <select
                aria-label="出发城市"
                value={originCode}
                onChange={(event) => {
                  setOriginCode(event.target.value);
                  writeStoredValue(ORIGIN_KEY, event.target.value);
                }}
              >
                {ORIGIN_CITIES.map((city) => (
                  <option key={city.code} value={city.code}>
                    {city.name} {city.code}
                  </option>
                ))}
              </select>
            </label>
            <label>
              落地城市
              <select
                aria-label="落地城市"
                value={selectedCity?.city ?? ''}
                disabled={cities.length === 0}
                onChange={(event) => setCityChoice(event.target.value)}
              >
                {cities.length === 0 && <option value="">暂无数据</option>}
                {cities.map((city) => (
                  <option key={city.city} value={city.city}>
                    {cityZhName(city.city)}（
                    {city.airports.map((airport) => airport.iata).join('/')}）
                  </option>
                ))}
              </select>
            </label>
            <label>
              航班搜索
              <select
                aria-label="航班搜索来源"
                value={provider}
                onChange={(event) => {
                  const next = event.target.value as LinkProviderId;
                  setProvider(next);
                  writeStoredValue(LINK_PROVIDER_KEY, next);
                }}
              >
                {(Object.keys(LINK_PROVIDERS) as LinkProviderId[]).map((key) => (
                  <option key={key} value={key}>
                    {LINK_PROVIDERS[key].label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {loading && <p className="reference-note">正在读取全球航线数据…</p>}
          {!loading && !graph && (
            <p className="reference-note">
              全球航线数据没有加载成功，暂时无法判断直达与中转，请刷新页面重试。
            </p>
          )}
          {!loading && graph && transit && (
            <>
              {transit.directAirports === null ? (
                <article className="reference-card is-direct">
                  <div className="reference-card-top">
                    <span className="reference-route">
                      {origin.name} {origin.code} → {destination.name}
                    </span>
                    <span className="reference-badge">直飞优先</span>
                  </div>
                  <p>
                    未收录 {destination.name} 的城市航线数据，这里只给出 {origin.name} 到{' '}
                    {destination.name} 的航班查询入口；是否有直飞、班期与票价以航司和购票平台为准。
                  </p>
                  <div className="reference-actions">
                    <a
                      href={flightLink(
                        provider,
                        origin.code,
                        destination.english || destination.name,
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      查 {origin.name}→{destination.name} 航班 <ArrowUpRight size={13} />
                    </a>
                  </div>
                </article>
              ) : transit.directAirports.length > 0 ? (
                <article className="reference-card is-direct">
                  <div className="reference-card-top">
                    <span className="reference-route">
                      {origin.name} {origin.code} → {transit.destCityZh}
                      {transit.destMainIata ? ` ${transit.destMainIata}` : ''}
                    </span>
                    <span className="reference-badge is-ok">有直飞 · {transit.destCityZh}</span>
                  </div>
                  <p>
                    历史航线数据里有从 {origin.name} {origin.code} 直飞 {transit.destCityZh}{' '}
                    的航线：
                    {transit.directAirports
                      .map((airport) => `${cityZhName(airport.city)} ${airport.iata}`)
                      .join('、')}
                    。班期与票价以航司和购票平台为准。
                  </p>
                  <div className="reference-actions">
                    <a
                      href={flightLink(
                        provider,
                        origin.code,
                        transit.directAirports[0].iata || transit.destMainIata,
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      查 {origin.name}→{transit.destCityZh || destination.name} 航班{' '}
                      <ArrowUpRight size={13} />
                    </a>
                  </div>
                </article>
              ) : (
                <article className="reference-card">
                  <div className="reference-card-top">
                    <span className="reference-route">
                      {origin.name} {origin.code} → {transit.destCityZh || destination.name}
                    </span>
                    <span className="reference-badge is-warn">没有查到直飞</span>
                  </div>
                  <p>
                    历史航线数据里没有从 {origin.name} {origin.code} 直飞{' '}
                    {transit.destCityZh || destination.name} 的航线，通常需要中转；下面按「出发机场
                    → 枢纽机场 → 落地城市机场」可组合的航线数列出候选枢纽城市。
                  </p>
                  <div className="reference-actions">
                    <a
                      href={flightLink(
                        provider,
                        origin.code,
                        transit.destMainIata || destination.english || destination.name,
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      查 {origin.name}→{transit.destCityZh || destination.name} 航班{' '}
                      <ArrowUpRight size={13} />
                    </a>
                  </div>
                </article>
              )}

              {transit.hubs.map((hub) => {
                const result = results[hub.countryCode];
                const style = result ? STATUS[result.status] : null;
                const destLabel = transit.destCityZh || destination.name;
                return (
                  <article className="reference-card" key={`${hub.countryCode}:${hub.airport}`}>
                    <div className="reference-card-top">
                      <span className="reference-route">
                        {origin.name} {origin.code} → {hub.cityZh} {hub.airport} →{' '}
                        {transit.destCityZh || destination.name}
                      </span>
                      <span
                        className={`reference-badge ${result?.status === 'owned' || result?.status === 'free' ? 'is-ok' : 'is-unknown'}`}
                        style={
                          style
                            ? {
                                color: style.ink,
                                backgroundColor: style.color,
                              }
                            : undefined
                        }
                      >
                        {result?.label ?? '政策未覆盖'}
                      </span>
                    </div>
                    <p>
                      中转枢纽 {hub.label}（{hub.countryCode}） · VisaMap 入境判断：
                      {result?.label ?? '未收录该枢纽政策，入境与过境要求需向承运人核实'} ·
                      「查看政策」可跳转到目的地详情。
                    </p>
                    <div className="reference-actions">
                      <a
                        href={flightLink(provider, origin.code, hub.airport)}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        查 {origin.name}→{hub.cityZh} 航班 <ArrowUpRight size={13} />
                      </a>
                      <a
                        href={flightLink(
                          provider,
                          hub.airport,
                          hub.toAirport ||
                            transit.destMainIata ||
                            destination.english ||
                            destination.name,
                        )}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        查 {hub.cityZh}→{destLabel} 航班 <ArrowUpRight size={13} />
                      </a>
                    </div>
                  </article>
                );
              })}

              <p className="reference-note">
                {transit.cityLevel
                  ? `从 ${origin.name} 到 ${transit.destCityZh} 的一次中转共有 ${transit.hubTotal} 个枢纽国家可选，这里按可组合的航线数列出前 ${transit.hubs.length} 个；每张卡片分别给出两段航班查询入口，并结合 VisaMap 政策库标注入境判断；航线为历史快照，航班时刻、票价与是否需要过境签的最终认定，以航司、购票平台和该国边检为准。`
                  : `未收录 ${destination.name} 的城市航线数据，这里按目的国粗略推荐中转枢纽（共 ${transit.hubTotal} 个，列出前 ${transit.hubs.length} 个）；航班时刻、票价与是否需要过境签的最终认定，以航司、购票平台和该国边检为准。`}
              </p>
              <p className="reference-source">{ROUTE_SOURCE_NOTE}</p>
            </>
          )}
        </div>
      )}

      {tab === 'emergency' && (
        <div className="reference-tab-body" role="tabpanel" aria-label="应急信息">
          <EmergencyReference codes={[baseCode]} showKit />
        </div>
      )}
    </section>
  );
}

export function EmergencyReference({
  codes,
  showKit = true,
}: {
  codes: string[];
  showKit?: boolean;
}) {
  const reference = useReferenceData();
  const [kit, setKit] = useState(loadKit);
  const emergency = reference.data.emergency;
  const labelOf = (code: string) =>
    findDestination(code)?.name ?? reference.data.countries?.countries[code]?.zh ?? code;
  const toggleKit = (item: string) => {
    setKit((previous) => {
      const next = previous.includes(item)
        ? previous.filter((value) => value !== item)
        : Array.from(new Set([...previous, item]));
      saveKit(next);
      return next;
    });
  };
  const loading = reference.status === 'idle' || reference.status === 'loading';
  return (
    <div className="reference-emergency">
      <section className="reference-block">
        <h3>
          <PhoneCall size={14} /> 当地紧急电话
        </h3>
        {codes.length === 0 ? (
          <p className="reference-note">加入行程站点后，这里会列出各地的当地紧急电话。</p>
        ) : (
          <ul className="reference-emergency-list">
            {codes.map((code) => {
              const entry = emergency?.numbers[code];
              return (
                <li key={code} className={entry?.number ? '' : 'is-missing'}>
                  <span>
                    {labelOf(code)}（{code}）
                  </span>
                  {entry?.number ? (
                    <strong>
                      {entry.number}
                      {entry.note && <small>{entry.note}</small>}
                    </strong>
                  ) : (
                    <small>{loading ? '正在读取…' : '未收录，请通过中国领事服务网核实'}</small>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <p className="reference-note">
          {emergency?.source
            ? `号码来自 ${emergency.source.name}（${emergency.source.license}），仅供参考；号码可能变更，依赖前请以各国官方机构公布的信息为准。`
            : '当地紧急电话数据没有加载成功，请通过中国领事服务网或「中国领事」APP 核实。'}
        </p>
      </section>

      <section className="reference-block">
        <h3>
          <ArrowUpRight size={14} /> 官方渠道
        </h3>
        <ul className="reference-links">
          {OFFICIAL_LINKS.map((link) => (
            <li key={link.url}>
              <a
                href={link.url}
                target={link.url.startsWith('tel:') ? undefined : '_blank'}
                rel={link.url.startsWith('tel:') ? undefined : 'noopener noreferrer'}
              >
                {link.label}
                {!link.url.startsWith('tel:') && <ArrowUpRight size={12} />}
              </a>
            </li>
          ))}
        </ul>
      </section>

      <section className="reference-block">
        <h3>
          <Info size={14} /> 突发情况怎么办
        </h3>
        <div className="reference-scenes">
          {EMERGENCY_SCENES.map((scene) => (
            <details key={scene.title} className="reference-scene">
              <summary>{scene.title}</summary>
              <ol>
                {scene.steps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
            </details>
          ))}
        </div>
      </section>

      {showKit && (
        <section className="reference-block">
          <h3>
            <Clock3 size={14} /> 行前应急清单
          </h3>
          <ul className="reference-kit">
            {KIT_ITEMS.map((item) => (
              <li key={item}>
                <label>
                  <input
                    type="checkbox"
                    checked={kit.includes(item)}
                    onChange={() => toggleKit(item)}
                  />
                  <span>{item}</span>
                </label>
              </li>
            ))}
          </ul>
          <p className="reference-note">
            清单保存在当前浏览器；共 {KIT_ITEMS.length} 项，已准备{' '}
            {kit.filter((item) => KIT_ITEMS.includes(item)).length} 项。
          </p>
        </section>
      )}
    </div>
  );
}
