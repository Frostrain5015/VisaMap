import { MotionList, AnimatedNumber } from './ContentMotion';
import { Presence } from './Motion';
import './journeys.css';
import { useMemo, useState } from 'react';
import { ArrowUpRight, Compass, Plus, Pencil, Trash2, MapPin, CalendarDays } from 'lucide-react';
import type { ReactNode } from 'react';
import type { JourneyMapPresentation } from '../journeyMap';
import type { AppData } from '../domain';
import { exploredCities } from '../cities';
import './cities.css';
import type { CityLocation } from '../model/v2';
import type { Stay } from '../model/v2';
import { formatDate, daysBetween } from '../domain';
import { migrateArchiveV1 } from '../model/migrate';
import { travelHistorySummary } from '../travelHistory';
import { findDestination } from '../destinations';
import { Flag } from './Common';
import { Dialog } from './Dialogs';
import MapPanelStack from './MapPanelStack';
import type { OpenMapPanel } from './MapPanelStack';
import { MapBinding } from './MapSurface';
const emptyStatuses = {};
export default function Journeys({
  data,
  today,
  onAdd,
  onEdit,
  onDelete,
  controls,
  onManageDocuments,
}: {
  controls: ReactNode;
  onManageDocuments: () => void;
  data: AppData;
  today: string;
  onAdd: () => void;
  onEdit: (stay: Stay) => void;
  onDelete: (id: string) => void;
}) {
  const archive = useMemo(() => migrateArchiveV1(data), [data]);
  const [panel, setPanel] = useState<OpenMapPanel>(() =>
    window.matchMedia('(max-width: 760px)').matches ? null : 'first',
  );
  const [selectedCity, setSelectedCity] = useState<CityLocation | null>(null);
  const [selectedCountry, setSelectedCountry] = useState<string | null>(null);
  const [travelerId, setTravelerId] = useState(archive.travelers[0]?.id ?? '');
  const traveler = archive.travelers.find((t) => t.id === travelerId) ?? archive.travelers[0];
  const residence = archive.documents.find(
    (d) => d.id === traveler?.residenceDocumentId && d.travelerId === traveler.id,
  );
  const personalArchive = useMemo(
    () => ({ ...archive, stays: archive.stays.filter((s) => s.travelerId === traveler?.id) }),
    [archive, traveler?.id],
  );
  const cities = useMemo(
    () => exploredCities(personalArchive.stays, today),
    [personalArchive.stays, today],
  );
  const personalSummary = useMemo(
    () => travelHistorySummary(personalArchive, today),
    [personalArchive, today],
  );
  const journey = useMemo<JourneyMapPresentation>(
    () => ({
      visitedIds: personalSummary.countries.map((c) => c.code),
      residenceId: residence?.issuerId ?? null,
      cities,
    }),
    [personalSummary, residence?.issuerId, cities],
  );
  const [remove, setRemove] = useState<Stay | null>(null);
  const all = [...personalArchive.stays].sort((a, b) => b.entryOn.localeCompare(a.entryOn));
  const displayed = all.filter((s) =>
    selectedCity
      ? !!s.cities?.some((city) => city.id === selectedCity.id)
      : !selectedCountry ||
        (findDestination(s.jurisdictionId)?.parentCode ?? s.jurisdictionId) === selectedCountry,
  );
  const collectionPanel = (
    <aside className="journey-sidebar journey-collection" aria-label="目的地印记">
      <section className="journey-story" aria-label="旅行足迹总览">
        <span className="journey-number">
          <AnimatedNumber value={personalSummary.countries.length} pad={2} />
        </span>
        <h2>个国家与地区</h2>
        <div className="journey-metrics">
          <span>
            <strong>
              <AnimatedNumber value={personalSummary.actual.length} />
            </strong>{' '}
            次旅行
          </span>
          <span>
            <strong>
              <AnimatedNumber value={personalSummary.days} />
            </strong>{' '}
            天在路上
          </span>
          {cities.length > 0 && (
            <span className="journey-city-count">
              <AnimatedNumber value={cities.length} /> 个城市
            </span>
          )}
        </div>
      </section>
      <div className="journey-residence">
        {archive.travelers.length > 1 && (
          <label>
            旅客
            <select
              aria-label="旅迹旅客"
              value={traveler?.id ?? ''}
              onChange={(e) => {
                setTravelerId(e.target.value);
                setSelectedCountry(null);
                setSelectedCity(null);
              }}
            >
              {archive.travelers.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </label>
        )}
        <button className="text-button" onClick={onManageDocuments}>
          <MapPin size={14} />
          {residence
            ? `常驻地 · ${findDestination(residence.issuerId)?.name ?? residence.issuerId}`
            : '设置常驻地'}
          <ArrowUpRight size={14} />
        </button>
      </div>
      {cities.length > 0 && (
        <div className="journey-city-list" aria-label="到访城市">
          {cities.map((city) => (
            <button
              key={city.id}
              className="text-button"
              onClick={() => {
                setSelectedCountry(null);
                setSelectedCity(city);
                setPanel('second');
              }}
            >
              <MapPin size={13} />
              {city.name}
              <small>{city.visits} 次</small>
            </button>
          ))}
        </div>
      )}
      <section className="journey-country-section">
        <MotionList className="journey-stamps">
          {personalSummary.countries.map((country, i) => (
            <button
              key={country.code}
              className={`journey-stamp ${selectedCountry === country.code ? 'selected' : ''}`}
              onClick={() => {
                setSelectedCity(null);
                setSelectedCountry(selectedCountry === country.code ? null : country.code);
                setPanel('second');
              }}
              style={{ animationDelay: `${Math.min(i, 12) * 30}ms` }}
            >
              <span className="stamp-top">
                {country.code}
                <ArrowUpRight size={15} />
              </span>
              <Flag code={country.code} />
              <strong>{country.name}</strong>
              <span className="stamp-date">
                FIRST ARRIVAL · {country.firstOn.replaceAll('-', '.')}
              </span>
              <span className="stamp-bottom">
                {country.visits} 次抵达
                <span>{findDestination(country.code)?.english.toUpperCase()}</span>
              </span>
            </button>
          ))}
        </MotionList>
        <Presence show={!personalSummary.countries.length}>
          {!personalSummary.countries.length && (
            <div className="journey-empty">
              <p>暂无旅行记录</p>
              <button className="text-button" onClick={onAdd}>
                记录旅行 <ArrowUpRight size={14} />
              </button>
            </div>
          )}
        </Presence>
      </section>
    </aside>
  );
  const timelinePanel = (
    <aside className="journey-sidebar journey-journal" aria-label="旅行时间线">
      <button className="button primary journey-add" onClick={onAdd}>
        <Plus size={17} />
        记录一次旅行
      </button>
      <section className="journey-history-section" aria-label="旅行历史">
        {(selectedCountry || selectedCity) && (
          <div className="journey-section-heading">
            <h2>
              {selectedCity?.name ??
                findDestination(selectedCountry ?? '')?.name ??
                selectedCountry}
              的旅程
            </h2>
            <button
              className="text-button"
              onClick={() => {
                setSelectedCountry(null);
                setSelectedCity(null);
              }}
            >
              查看全部
            </button>
          </div>
        )}
        <MotionList className="journey-timeline">
          {displayed.map((stay) => (
            <article key={stay.id} className="journey-record" data-history-id={stay.id}>
              <div className="journey-record-date">
                <strong>{stay.entryOn.slice(0, 4)}</strong>
                <span>{stay.entryOn.slice(5).replace('-', ' / ')}</span>
              </div>
              <span className="timeline-dot" />
              <div className="journey-record-main">
                <div className="journey-record-heading">
                  <Flag code={stay.jurisdictionId} />
                  <h3>
                    {stay.title ||
                      findDestination(stay.jurisdictionId)?.name ||
                      stay.jurisdictionId}
                  </h3>
                  <span className="journey-record-tag">
                    {stay.status === 'planned'
                      ? '计划'
                      : stay.kind === 'transit'
                        ? '过境'
                        : stay.exitOn > today
                          ? '旅行中'
                          : '已抵达'}
                  </span>
                </div>
                <p>
                  <CalendarDays size={13} />
                  {formatDate(stay.entryOn)} — {formatDate(stay.exitOn)}
                  <span>· {daysBetween(stay.entryOn, stay.exitOn) + 1} 天</span>
                </p>
                {!!stay.cities?.length && (
                  <p className="journey-record-cities">
                    <MapPin size={13} />
                    {stay.cities.map((city) => city.name).join(' · ')}
                  </p>
                )}
                {stay.notes && <p className="journey-note">{stay.notes}</p>}
                {stay.authorizationId && (
                  <small>
                    使用
                    {archive.authorizations.find((a) => a.id === stay.authorizationId)?.label ??
                      '已关联签证'}
                    {stay.usesAuthorizationEntry ? ' · 已关联入境次数' : ''}
                  </small>
                )}
              </div>
              <div className="journey-record-actions">
                <button
                  className="icon-button"
                  aria-label={`编辑旅行${stay.title || stay.jurisdictionId}`}
                  onClick={() => onEdit(stay)}
                >
                  <Pencil size={15} />
                </button>
                <button
                  className="icon-button"
                  aria-label={`删除旅行${stay.title || stay.jurisdictionId}`}
                  onClick={() => setRemove(stay)}
                >
                  <Trash2 size={15} />
                </button>
              </div>
            </article>
          ))}
        </MotionList>
        <Presence show={!displayed.length}>
          {!displayed.length && <p className="journey-empty-line">暂无旅行历史。</p>}
        </Presence>
      </section>
    </aside>
  );
  return (
    <div className="explorer with-detail journey-explorer" data-open-panel={panel ?? ''}>
      <main className="map-stage journey-map-stage">
        {controls}
        <MapBinding
          mode="journeys"
          initialRegionId={
            residence?.issuerId ??
            archive.documents.find((d) => d.travelerId === traveler?.id)?.issuerId ??
            null
          }
          journey={journey}
          selectedCity={selectedCity}
          onSelectCity={(city) => {
            setSelectedCity(city);
            setSelectedCountry(null);
            setPanel('second');
          }}
          statuses={emptyStatuses}
          selected={selectedCountry ? (findDestination(selectedCountry) ?? null) : null}
          focusVersion={selectedCountry ? 1 : 0}
          onSelect={(d) => {
            setSelectedCity(null);
            setSelectedCountry(d.parentCode ?? d.code);
            setPanel('second');
          }}
          onClear={() => {
            setSelectedCountry(null);
            setSelectedCity(null);
          }}
        />
        <div className="journey-map-caption">
          <div className="atlas-legend">
            <i />
            已探索<span>·</span>
            <b />
            常驻地
          </div>
        </div>
      </main>
      <MapPanelStack
        open={panel}
        onChange={setPanel}
        first={{
          contentKey: traveler?.id ?? 'collection',
          title: '目的地印记',
          subtitle: `${personalSummary.countries.length} 枚印记 · ${personalSummary.days} 天在路上`,
          icon: <Compass size={19} />,
          content: collectionPanel,
        }}
        second={{
          contentKey: `${traveler?.id ?? ''}:${selectedCity?.id ?? selectedCountry ?? 'all'}`,
          title: '旅行时间线',
          subtitle: `${all.length} 条旅行记录`,
          icon: <CalendarDays size={19} />,
          content: timelinePanel,
        }}
      />
      <Presence show={!!remove}>
        {remove && (
          <Dialog title="删除这条旅行记录？" onClose={() => setRemove(null)}>
            <div className="confirmation-body">
              <p>对应的国家印记与签证使用判断会同步更新。</p>
              <div className="form-footer">
                <button className="button secondary" onClick={() => setRemove(null)}>
                  取消
                </button>
                <button
                  className="button danger"
                  onClick={() => {
                    onDelete(remove.id);
                    setRemove(null);
                  }}
                >
                  删除旅行
                </button>
              </div>
            </div>
          </Dialog>
        )}
      </Presence>
    </div>
  );
}
