import type { WindowMeasurements } from './WindowedList';
import { MotionList } from './ContentMotion';
import { Presence, useDelayedIndicator } from './Motion';
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { CalendarDays, Compass, FileCheck2, Search, ShieldCheck, X } from 'lucide-react';
import type { AppData, Destination, Passport, Trip, Visa } from '../domain';
import { daysBetween, STATUS, tripError } from '../domain';
import { prioritizeUsable } from '../entryPaths';
import { HKMO_CODES } from '../regionalTravel';
import { TRAVEL_DOCUMENT_TYPES } from '../documentTypes';
import { allDestinations } from '../destinations';
import { Flag } from './Common';
import MapPanelStack from './MapPanelStack';
import type { OpenMapPanel } from './MapPanelStack';
import { MapBinding } from './MapSurface';
import EntryPolicySection from './EntryPolicySection';
import DestinationDiscovery from './DestinationDiscovery';
import DestinationReference from './DestinationReference';
import { recommendDestinations } from '../discovery';
import { todayInShanghai } from '../domain';
import { hasVisaFreePath, summarizePaths } from '../entryPresentation';
import MobilitySummary from './MobilitySummary';
import { summarizeMobility } from '../mobility';
import { calculateSnapshot, useEntryPolicies } from '../useEntryPolicies';
import type { PolicyAccount } from '../useEntryPolicies';
import type { ArchiveV2 } from '../model/v2';
interface MapExplorerProps {
  controls: ReactNode;
  data: AppData;
  passports: Passport[];
  selected: Destination | null;
  focusVersion: number;
  onSelect: (destination: Destination) => void;
  onClose: () => void;
  onTripChange: (trip: Trip) => void;
  onIncludeChange: (value: boolean) => void;
  onAddVisa: (passportId: string, destination?: string, authorization?: boolean) => void;
  onEditVisa: (visa: Visa) => void;
  onDocumentsChange: (ids: string[]) => void;
  onAddPassport: (type: Passport['type']) => void;
  onDataInfo: () => void;
  storageLabel: string;
  account: PolicyAccount;
  onRecordTravel: (destinationId: string, documentId: string) => void;
  onArchiveChange: (archive: ArchiveV2) => void;
  onEditPassport: (passport: Passport) => void;
  onPlanDestination?: (code: string) => void;
}

export default function MapExplorer(props: MapExplorerProps) {
  const { data, passports, selected, onTripChange, onIncludeChange } = props;
  const catalogMeasurements = useRef<WindowMeasurements>({ width: 0, heights: new Map() }).current;
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [discoveryTab, setDiscoveryTab] = useState<'recommended' | 'all'>('recommended');
  const [draft, setDraft] = useState<Trip>(data.trip);
  const [panel, setPanel] = useState<OpenMapPanel>(() =>
    window.matchMedia('(max-width: 760px)').matches ? null : 'second',
  );
  useEffect(() => {
    if (selected) setPanel('second');
  }, [selected]);
  const onSelect = (destination: Destination) => {
    setPanel('second');
    props.onSelect(destination);
  };
  useEffect(() => setDraft(data.trip), [data.trip]);
  const policy = useEntryPolicies(
    data,
    passports.map((p) => p.id),
    props.account,
  );
  const policySpinner = useDelayedIndicator(policy.pending);
  const resultPaths = new Map(policy.response.results.map((r) => [r.destinationId, r.paths]));
  const results = Object.fromEntries(
    allDestinations.map((d) => [d.code, summarizePaths(resultPaths.get(d.code) ?? [], data)]),
  );
  const statuses = useMemo(
    () =>
      Object.fromEntries(Object.entries(results).map(([code, result]) => [code, result.status])),
    [results],
  );
  const matching = allDestinations
    .filter((destination) =>
      `${destination.name} ${destination.english} ${destination.region} ${destination.code} ${destination.aliases?.join(' ') ?? ''}`
        .toLowerCase()
        .includes(deferredSearch.toLowerCase()),
    )
    .filter((destination) => !passports.some((passport) => destination.code === passport.issuer));
  const mobility = useMemo(() => {
    const baseline = calculateSnapshot(
      policy.bundle,
      {
        ...policy.archive,
        authorizations: [],
        preferences: { ...policy.archive.preferences, includeAuthorizations: false },
      },
      policy.bundle.destinations.map((destination) => destination.id),
      passports.map((passport) => passport.id),
    );
    const excluded = new Set([
      ...allDestinations
        .filter((destination) => destination.parentCode)
        .map((destination) => destination.code),
      ...passports.map((passport) => passport.issuer),
    ]);
    return summarizeMobility(baseline, policy.response, excluded);
  }, [
    policy.bundle,
    policy.archive,
    policy.response,
    JSON.stringify(passports.map((passport) => passport.id)),
  ]);
  const updateTrip = (next: Trip) => {
    setDraft(next);
    if (!tripError(next)) onTripChange(next);
  };
  const documentSections = selected
    ? prioritizeUsable(
        passports.map((passport) => ({
          passport,
          paths: (resultPaths.get(selected.code) ?? []).filter((p) => p.documentId === passport.id),
        })),
        (section) => section.paths.some((p) => p.state === 'eligible' && p.enabled),
      )
    : [];

  const traveler = policy.archive.travelers.find(
    (t) =>
      t.id === policy.archive.documents.find((d) => d.id === data.defaultPassportId)?.travelerId,
  );
  const residence = policy.archive.documents.find((d) => d.id === traveler?.residenceDocumentId);
  const firstPanel = (
    <aside className="explore-sidebar conditions-expanded">
      <div className="section-label purpose-filter">
        <span>入境目的</span>
        <select
          aria-label="旅行目的"
          value={draft.purpose === 'tourism' ? 'tourism' : 'other'}
          onChange={(event) =>
            updateTrip({
              ...draft,
              purpose: event.target.value === 'tourism' ? 'tourism' : 'other',
            })
          }
        >
          <option value="tourism">旅游</option>
          <option value="other">非旅游目的</option>
        </select>
      </div>
      <fieldset className="query-document-picker">
        <legend>
          旅行证件 <small>可多选</small>
        </legend>
        {data.passports.map((document) => (
          <label
            key={document.id}
            className={`query-document-choice ${passports.some((item) => item.id === document.id) ? 'selected' : ''}`}
          >
            <input
              type="checkbox"
              aria-label={`查询证件：${document.name} ${document.identifier ?? ''}`}
              checked={passports.some((item) => item.id === document.id)}
              onChange={(event) =>
                props.onDocumentsChange(
                  event.target.checked
                    ? [...passports.map((item) => item.id), document.id]
                    : passports.filter((item) => item.id !== document.id).map((item) => item.id),
                )
              }
            />
            <Flag code={document.issuer} />
            <span>
              <strong>{document.name}</strong>
              <small>{document.identifier}</small>
            </span>
          </label>
        ))}
        <select
          aria-label="添加旅行证件"
          value=""
          onChange={(event) => {
            const definition = TRAVEL_DOCUMENT_TYPES.find(
              (item) => item.type === event.target.value,
            );
            if (definition) props.onAddPassport(definition.type);
          }}
        >
          <option value="">＋ 添加旅行证件</option>
          {TRAVEL_DOCUMENT_TYPES.map((item) => (
            <option key={item.type} value={item.type}>
              {item.name}
            </option>
          ))}
        </select>
        {!passports.length && <p className="query-document-empty">请选择用于查询的旅行证件</p>}
      </fieldset>
      <label className="search-box">
        <Search size={18} />
        <input
          aria-label="搜索国家或地区"
          onKeyDown={(event) => {
            if (event.key === 'Enter') setPanel('second');
          }}
          placeholder="搜索国家或地区"
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            props.onClose();
          }}
        />
        {search && (
          <button aria-label="清空搜索" onClick={() => setSearch('')}>
            <X size={15} />
          </button>
        )}
      </label>
      {search && (
        <button className="map-search-results" onClick={() => setPanel('second')}>
          查看搜索结果（{matching.length}）
        </button>
      )}
      {draft.purpose === 'tourism' && (
        <div className="basis-controls">
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={data.includeVisas}
              onChange={(event) => onIncludeChange(event.target.checked)}
            />
            <span>叠加所选证件绑定的签证</span>
            <FileCheck2 size={16} />
          </label>
        </div>
      )}
      <div className="travel-fields">
        <div className="section-label">
          <CalendarDays size={15} />
          <span>计划旅行</span>
        </div>
        <div className="date-pair">
          <label>
            入境日
            <input
              aria-label="预计入境日"
              type="date"
              value={draft.startsOn}
              onChange={(event) => updateTrip({ ...draft, startsOn: event.target.value })}
            />
          </label>
          <label>
            离境日
            <input
              aria-label="预计离境日"
              type="date"
              value={draft.endsOn}
              onChange={(event) => updateTrip({ ...draft, endsOn: event.target.value })}
            />
          </label>
        </div>
        {!tripError(draft) && (
          <p className="query-stay">计划停留 {daysBetween(draft.startsOn, draft.endsOn) + 1} 天</p>
        )}
        {tripError(draft) && (
          <p role="alert" className="inline-error">
            {tripError(draft)}，地图暂用上次有效日期。
          </p>
        )}
      </div>
      {draft.purpose === 'tourism' ? (
        <MobilitySummary summary={mobility} onSelect={onSelect} pending={policy.pending} />
      ) : (
        <div className="non-tourism-key" aria-label="非旅游签证颜色">
          {(['study', 'work', 'business', 'visit'] as const).map((status) => (
            <span key={status}>
              <i style={{ background: STATUS[status].color }} />
              {STATUS[status].label.replace('签证可用', '')}
            </span>
          ))}
        </div>
      )}
      <p className="sidebar-footnote">
        <ShieldCheck size={13} />
        {props.storageLabel}
      </p>
    </aside>
  );
  const secondPanel = selected ? (
    <aside className="destination-detail" aria-label="目的地详情" data-testid="destination-detail">
      <div className="detail-heading">
        <Flag code={selected.flagCode ?? selected.code} className="detail-flag" />
        <div className="detail-heading-copy">
          <h2>{selected.name}</h2>
          <span>{selected.english}</span>
        </div>
        <button className="icon-button" onClick={props.onClose} aria-label="关闭目的地详情">
          <X size={19} />
        </button>
      </div>
      {!passports.length && <p>请选择左侧旅行证件查看入境政策。</p>}
      <MotionList className="document-policy-sections">
        {documentSections.map(({ passport, paths }) => (
          <div key={passport.id}>
            <EntryPolicySection
              key={passport.id}
              data={data}
              archive={policy.archive}
              bundle={policy.bundle}
              paths={paths}
              passport={passport}
              destination={selected}
              onArchiveChange={props.onArchiveChange}
              onEditPassport={props.onEditPassport}
              onRecordTravel={props.onRecordTravel}
              onEditVisa={props.onEditVisa}
              onAddVisa={props.onAddVisa}
              onSelect={onSelect}
              results={results}
            />
          </div>
        ))}
      </MotionList>
      <DestinationReference
        destination={selected}
        results={results}
        onPlanDestination={props.onPlanDestination}
      />
    </aside>
  ) : (
    <DestinationDiscovery
      destinations={matching}
      recommendations={recommendDestinations(
        policy.bundle,
        policy.archive,
        passports.map((p) => p.id),
        policy.response.results.flatMap((r) => r.paths),
        todayInShanghai(),
      )}
      results={results}
      visaFreeDestinations={
        new Set(
          policy.response.results
            .filter((r) => hasVisaFreePath(r.paths))
            .map((r) => r.destinationId),
        )
      }
      search={deferredSearch}
      updating={search !== deferredSearch}
      measurements={catalogMeasurements}
      tab={discoveryTab}
      onTabChange={setDiscoveryTab}
      onSelect={onSelect}
    />
  );
  return (
    <div
      className="explorer with-detail"
      data-open-panel={panel ?? ''}
      data-has-detail={!!selected}
    >
      <main className="map-stage">
        {props.controls}
        <span
          className="policy-service-state"
          aria-busy={policy.pending}
          role="status"
          data-policy-publication={policy.response.publicationId}
        >
          <span className="policy-spinner-slot" data-visible={policySpinner} aria-hidden="true">
            <Presence show={policySpinner}>
              {policySpinner && <span className="loading-orbit policy-spinner" />}
            </Presence>
          </span>
          <span className="status-label" key={policy.label}>
            {policy.label}
          </span>
          {!policy.online && !policy.pending && passports.length > 0 && (
            <button onClick={policy.retry}>重试</button>
          )}
        </span>
        <MapBinding
          mode="map"
          initialRegionId={residence?.issuerId ?? passports[0]?.issuer ?? null}
          flagScope={
            !passports.length
              ? []
              : passports.every((passport) => passport.type === 'hkmo')
                ? HKMO_CODES
                : undefined
          }
          highlightedIds={mobility.addedIds}
          tourism={data.trip.purpose === 'tourism'}
          statuses={statuses}
          selected={selected}
          focusVersion={props.focusVersion}
          onSelect={onSelect}
          onClear={props.onClose}
        />
      </main>
      <MapPanelStack
        open={panel}
        onChange={setPanel}
        first={{
          title: '查询条件',
          subtitle: `${passports.length} 张旅行证件 · ${draft.purpose === 'tourism' ? '旅游' : '非旅游目的'}`,
          icon: <FileCheck2 size={19} />,
          content: firstPanel,
        }}
        second={{
          contentKey: selected?.code ?? 'discovery',
          title: selected ? '目的地详情' : '推荐目的地',
          subtitle: selected?.name ?? '为你推荐 · 全球目录',
          icon: <Compass size={19} />,
          content: secondPanel,
        }}
      />
    </div>
  );
}
