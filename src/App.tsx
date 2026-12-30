import { MapSurface } from './components/MapSurface';
import { LoadingState, Presence, MotionPolicy, useDelayedIndicator } from './components/Motion';
import { AnimatedNumber, Reveal, useFlipAnchors } from './components/ContentMotion';
import TravelHistoryForm from './components/TravelHistoryForm';
import { migrateArchiveV1 } from './model/migrate';
import type { Stay } from './model/v2';
import { useEffect, useRef, useState } from 'react';
import { recoverableModule } from './components/AsyncModule';
import {
  UserRound,
  Check,
  Download,
  Globe2,
  HelpCircle,
  Map,
  Compass,
  RotateCcw,
  ArrowLeft,
  Upload,
  Route,
} from 'lucide-react';
import type { AppData, Destination, Passport, Trip, Visa } from './domain';
import { parseAppData, seedData, todayInShanghai } from './domain';
import { findDestination } from './destinations';
import { useAppData } from './useAppData';
import Documents from './components/Documents';
import UserCenter from './components/UserCenter';
import { Dialog, PassportForm, VisaForm } from './components/Dialogs';
import TravelDataInfo from './components/TravelDataInfo';
import ArchiveImportDialog from './components/ArchiveImportDialog';
import { reminderCalendar, pendingReminderEvents } from './reminderEvents';
import { queryForAuthorization } from './queryNavigation';
import { listRecoveryCopies } from './archiveStorage';
import type { RecoveryCopy } from './archiveStorage';
import { addStopToTripPlan, removeStopFromTripPlan } from './tripPlanStorage';
import {
  detachedPlannerMarker,
  detachedPlannerStopCode,
  isPlannerStayInTripScope,
  mergePlannerStays,
  plannerTravelerId,
  plannerTripKey,
} from './tripPlanStays';

const MapExplorer = recoverableModule(
  () => import('./components/MapExplorer'),
  '探索地图',
  'workspace-module',
);
const Journeys = recoverableModule(
  () => import('./components/Journeys'),
  '旅迹地图',
  'workspace-module',
);
const TripPlanner = recoverableModule(
  () => import('./components/TripPlanner'),
  '行程规划',
  'workspace-module',
);
type Page = 'map' | 'account' | 'journeys' | 'planner';
type MapMode = 'map' | 'journeys' | 'planner';
type Modal =
  | { type: 'history'; stay?: Stay; destinationId?: string; documentId?: string }
  | { type: 'visa'; visa?: Visa; passportId: string; destination?: string; authorization?: boolean }
  | {
      type: 'passport';
      passport?: Passport;
      initialType?: Passport['type'];
      selectOnSave?: boolean;
    }
  | { type: 'delete'; visa: Visa }
  | { type: 'reset' }
  | { type: 'about' }
  | { type: 'data' }
  | { type: 'import'; incoming: AppData; filename: string }
  | { type: 'recovery-copies' }
  | null;

function currentPage(): Page {
  const page = window.location.hash.slice(1);
  if (page === 'reminders' || page === 'documents') return 'account';
  if (page.startsWith('account/')) return 'account';
  return page === 'account' || page === 'journeys' || page === 'planner' ? page : 'map';
}

function currentMyTab(): 'documents' | 'reminders' | 'settings' {
  return ['#reminders', '#account/reminders'].includes(window.location.hash)
    ? 'reminders'
    : window.location.hash === '#account/settings'
      ? 'settings'
      : 'documents';
}

function download(name: string, contents: string, mime: string) {
  const url = URL.createObjectURL(new Blob([contents], { type: mime }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function App() {
  const [today, setToday] = useState(todayInShanghai);
  const {
    data,
    setData,
    storageError,
    session,
    loading,
    cloudActive,
    archiveLoaded,
    syncState,
    archiveRevision,
    accountError,
    canRetry,
    busy,
    importLocalArchive,
    logout,
    retrySync,
    replaceArchive,
    recoveryRaw,
    recoveryMessage,
  } = useAppData(today);
  const [page, setPage] = useState<Page>(currentPage);
  const [mapMode, setMapMode] = useState<MapMode>(() => {
    const initial = currentPage();
    return initial === 'journeys' || initial === 'planner' ? initial : 'map';
  });
  const [plannerRevision, setPlannerRevision] = useState(0);
  const [journeyPlanRequest, setJourneyPlanRequest] = useState(0);
  const [externalPlanRevision, setExternalPlanRevision] = useState(0);
  const [plannerTripMigration, setPlannerTripMigration] = useState<Trip | null>(null);
  const [initialMyTab, setInitialMyTab] = useState(currentMyTab);
  const [selected, setSelected] = useState<Destination | null>(null);
  const [focusVersion, setFocusVersion] = useState(0);
  const [modal, setModal] = useState<Modal>(null);
  const [toast, setToast] = useState('');
  const [readingBackup, setReadingBackup] = useState(false);
  const [recoveryCopies, setRecoveryCopies] = useState<RecoveryCopy[]>([]);
  const uploadRef = useRef<HTMLInputElement>(null);
  const passport =
    data.passports.find((item) => item.id === data.defaultPassportId) ?? data.passports[0];
  const recoveryRequired = !cloudActive && recoveryRaw !== null;
  const storageLabel = cloudActive ? '保存至 Frost ID 账号' : '仅保存到当前浏览器';
  const queryPassports = data.passports.filter((item) =>
    (data.selectedPassportIds ?? [data.defaultPassportId]).includes(item.id),
  );
  const pending = recoveryRequired ? 0 : pendingReminderEvents(data, today).length;
  useEffect(() => {
    if (window.location.hash === '#reminders' || window.location.hash === '#documents')
      window.history.replaceState(
        null,
        '',
        window.location.hash === '#reminders' ? '#account/reminders' : '#account/documents',
      );
    const params = new URLSearchParams(window.location.search);
    if (params.has('authError')) {
      setToast('Frost ID 登录未完成，请重试');
      params.delete('authError');
      window.history.replaceState(
        null,
        '',
        `${window.location.pathname}${params.size ? `?${params}` : ''}#account`,
      );
    }
    const listener = () => {
      const next = currentPage();
      setPage(next);
      if (next !== 'account') setMapMode(next);
      else setInitialMyTab(currentMyTab());
    };
    window.addEventListener('hashchange', listener);
    return () => window.removeEventListener('hashchange', listener);
  }, []);
  useEffect(() => {
    const timer = setInterval(() => setToday(todayInShanghai()), 60_000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(''), 4500);
    return () => clearTimeout(timer);
  }, [toast]);
  const navigate = (next: Page) => {
    setPage(next);
    if (next !== 'account') setMapMode(next);
    else setInitialMyTab('documents');
    window.location.hash = next;
  };
  const openPlannerFromJourney = () => {
    setJourneyPlanRequest((request) => request + 1);
    navigate('planner');
  };
  const select = (destination: Destination) => {
    setSelected(destination);
    setFocusVersion((version) => version + 1);
  };
  const update = (patch: Partial<AppData>) => setData((previous) => ({ ...previous, ...patch }));
  const changeTrip = (trip: Trip) => {
    const previous = data.trip;
    update({ trip });
    if (plannerTripKey(previous) !== plannerTripKey(trip))
      setPlannerTripMigration((pending) => pending ?? previous);
  };
  const saveVisa = (visa: Visa) => {
    setData((previous) => ({
      ...previous,
      visas: previous.visas.some((item) => item.id === visa.id)
        ? previous.visas.map((item) => (item.id === visa.id ? visa : item))
        : [...previous.visas, visa],
    }));
    setModal(null);
    setToast(cloudActive ? '签证已更新，正在同步账号档案' : '签证已保存，地图与提醒已更新');
  };
  const openVisa = (visa: Visa) => setModal({ type: 'visa', visa, passportId: visa.passportId });
  const exportData = () => {
    if (recoveryRequired) {
      download(`VisaMap-original-${today}.txt`, recoveryRaw, 'text/plain;charset=utf-8');
      return;
    }
    download(`VisaMap-${today}.json`, JSON.stringify(data, null, 2), 'application/json');
    setToast('备份已导出');
  };
  const importData = async (file: File) => {
    setReadingBackup(true);
    try {
      if (file.size > 2_000_000) throw new Error('备份文件过大');
      const parsed: unknown = JSON.parse(await file.text());
      const next = parseAppData(parsed);
      if (!next) throw new Error('备份格式或日期无效，请使用 VisaMap 导出的 JSON');
      setModal({ type: 'import', incoming: next, filename: file.name });
    } catch (error: unknown) {
      setToast(error instanceof Error ? error.message : '无法读取此备份');
    } finally {
      setReadingBackup(false);
    }
  };
  const openRecoveryCopies = () => {
    try {
      setRecoveryCopies(listRecoveryCopies(localStorage));
      setModal({ type: 'recovery-copies' });
    } catch {
      setToast('无法读取本地恢复副本，请检查浏览器存储权限');
    }
  };
  const mapControls = (
    <div className="map-mode-switch" role="group" aria-label="地图模式">
      <button aria-pressed={page === 'map'} onClick={() => navigate('map')}>
        <Globe2 size={16} /> 探索地图
      </button>
      <button aria-pressed={page === 'journeys'} onClick={() => navigate('journeys')}>
        <Compass size={16} /> 我的旅迹
      </button>
      <button aria-pressed={page === 'planner'} onClick={() => navigate('planner')}>
        <Route size={16} /> 行程规划
      </button>
    </div>
  );
  const archiveTools = (
    <div className="my-archive-tools">
      <button className="button secondary" onClick={exportData}>
        <Download size={16} /> 导出记录备份
      </button>
      <button className="button secondary" onClick={() => uploadRef.current?.click()}>
        <Upload size={16} /> 导入记录备份
      </button>
      <button className="button secondary" onClick={openRecoveryCopies}>
        <RotateCcw size={16} /> 本地恢复副本
      </button>
      {!cloudActive && (
        <button className="button secondary" onClick={() => setModal({ type: 'reset' })}>
          <RotateCcw size={16} /> 恢复示例数据
        </button>
      )}
      <button className="button secondary" onClick={() => setModal({ type: 'about' })}>
        <HelpCircle size={16} /> 关于这个原型
      </button>
    </div>
  );
  const showBusy = useDelayedIndicator(busy || readingBackup);
  const showSync = useDelayedIndicator(cloudActive && syncState === 'saving');
  const syncVisible = cloudActive && (syncState === 'error' || showSync);
  const header = useFlipAnchors(`${page}:${recoveryRequired}`);
  return (
    <div className={`app-shell${page !== 'account' && !recoveryRequired ? ' map-page' : ''}`}>
      <MotionPolicy />
      <header
        ref={header}
        inert={busy || readingBackup}
        className={page === 'account' || recoveryRequired ? 'app-header' : 'map-floating-header'}
      >
        <button
          data-motion-anchor="brand"
          className="brand"
          onClick={() => navigate('map')}
          aria-label="VisaMap 地图首页"
        >
          <span className="brand-symbol">
            <Map size={25} strokeWidth={1.6} />
          </span>
          <span>
            <strong>
              VisaMap<span className="brand-dot">.</span>
            </strong>
            <small>签证地图</small>
          </span>
        </button>
        <div className="header-right">
          <button
            data-motion-anchor="capsule"
            className="my-capsule"
            aria-label={page === 'account' ? '返回地图' : '我的'}
            onClick={() => navigate(page === 'account' ? mapMode : 'account')}
          >
            <span className="capsule-content" key={page === 'account' ? 'return' : 'my'}>
              {page === 'account' ? (
                <>
                  <ArrowLeft size={16} /> 返回地图
                </>
              ) : (
                <>
                  <UserRound size={17} /> 我的
                </>
              )}
            </span>
            <span className="notification-slot" data-visible={page !== 'account' && pending > 0}>
              <Presence show={page !== 'account' && pending > 0}>
                {page !== 'account' && pending > 0 && (
                  <span className="notification-count">
                    <AnimatedNumber value={pending} />
                  </span>
                )}
              </Presence>
            </span>
          </button>
        </div>
      </header>
      <input
        type="file"
        accept=".json,application/json"
        hidden
        ref={uploadRef}
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void importData(file);
          event.target.value = '';
        }}
      />
      <Reveal show={!!storageError} className="storage-feedback">
        <div className="storage-error" role="alert">
          {storageError}
        </div>
      </Reveal>
      <Presence show={syncVisible}>
        {syncVisible && (
          <div
            className={`account-sync-banner ${syncState === 'error' ? 'error' : ''}`}
            role={syncState === 'error' ? 'alert' : 'status'}
          >
            {syncState === 'error'
              ? '账号档案尚未同步，请到“我的”处理或导出备份。'
              : '正在同步账号档案…'}
          </div>
        )}
      </Presence>
      <Presence show={loading}>
        {loading && (
          <div className="page-loading">
            <LoadingState label="正在加载账号与档案…" />
          </div>
        )}
      </Presence>
      <Presence show={busy || readingBackup}>
        {(busy || readingBackup) && (
          <div className="busy-shield" aria-busy="true" data-indicator={showBusy}>
            <LoadingState
              label={readingBackup ? '正在读取记录备份…' : '正在处理账号档案…'}
              compact
            />
          </div>
        )}
      </Presence>
      {!loading && recoveryRequired && (
        <main className="content-page archive-recovery" role="alert">
          <h1>恢复本地档案</h1>
          <p>{recoveryMessage}</p>
          <div className="account-actions">
            <button className="button secondary" onClick={exportData}>
              导出原始档案
            </button>
            <button className="button primary" onClick={() => uploadRef.current?.click()}>
              选择有效备份
            </button>
            <button className="button secondary" onClick={() => setModal({ type: 'reset' })}>
              恢复示例档案
            </button>
            <button className="button secondary" onClick={openRecoveryCopies}>
              查看恢复副本
            </button>
            {!session.authenticated && session.configured && (
              <a className="button secondary" href="/api/auth/login">
                登录 Frost ID
              </a>
            )}
          </div>
        </main>
      )}
      {!loading && !recoveryRequired && (
        <MapSurface mode={mapMode} hidden={page === 'account'}>
          <div
            className="map-view"
            data-active={page === 'map'}
            inert={page !== 'map' || busy || readingBackup}
            aria-hidden={page !== 'map' || undefined}
          >
            <MapExplorer
              data={data}
              controls={mapControls}
              account={{
                active: cloudActive,
                ready: syncState === 'saved',
                revision: archiveRevision,
                csrf: session.authenticated ? session.csrfToken : '',
              }}
              onRecordTravel={(destinationId, documentId) =>
                setModal({ type: 'history', destinationId, documentId })
              }
              onArchiveChange={(normalized) => update({ normalized })}
              onEditPassport={(passport) => setModal({ type: 'passport', passport })}
              storageLabel={cloudActive ? '档案保存至 Frost ID 账号' : '记录仅保存在当前浏览器'}
              passports={queryPassports}
              selected={selected}
              focusVersion={focusVersion}
              onSelect={select}
              onClose={() => setSelected(null)}
              onTripChange={changeTrip}
              onIncludeChange={(includeVisas) => update({ includeVisas })}
              onAddVisa={(passportId, destination, authorization) =>
                setModal({ type: 'visa', passportId, destination, authorization })
              }
              onEditVisa={openVisa}
              onDocumentsChange={(selectedPassportIds) => update({ selectedPassportIds })}
              onAddPassport={(initialType) =>
                setModal({ type: 'passport', initialType, selectOnSave: true })
              }
              onDataInfo={() => setModal({ type: 'data' })}
              onPlanDestination={(code) => {
                addStopToTripPlan(code);
                setPlannerRevision((revision) => revision + 1);
                navigate('planner');
                setToast('已加入行程规划，可以继续添加站点');
              }}
            />
          </div>
          <div
            className="map-view"
            data-active={page === 'journeys'}
            inert={page !== 'journeys' || busy || readingBackup}
            aria-hidden={page !== 'journeys' || undefined}
          >
            <Journeys
              data={data}
              today={today}
              controls={mapControls}
              onManageDocuments={() => navigate('account')}
              onOpenPlanner={openPlannerFromJourney}
              onAdd={() => setModal({ type: 'history' })}
              onEdit={(stay) => setModal({ type: 'history', stay })}
              onDelete={(id) => {
                const archive = migrateArchiveV1(data);
                const target = archive.stays.find((stay) => stay.id === id);
                const fromPlanner = target
                  ? isPlannerStayInTripScope(target, data.trip, plannerTravelerId(archive))
                  : false;
                if (fromPlanner && target) {
                  const destination = findDestination(target.jurisdictionId);
                  const code = (destination?.parentCode ?? target.jurisdictionId).toUpperCase();
                  if (code) {
                    removeStopFromTripPlan(code);
                    setExternalPlanRevision((revision) => revision + 1);
                  }
                }
                update({
                  normalized: { ...archive, stays: archive.stays.filter((s) => s.id !== id) },
                });
                setToast(
                  fromPlanner
                    ? '计划已从旅迹和行程规划中移除'
                    : target?.status === 'planned'
                      ? '计划已从旅迹中移除'
                      : '旅行记录已删除',
                );
              }}
            />
          </div>
          <div
            className="map-view"
            data-active={page === 'planner'}
            inert={page !== 'planner' || busy || readingBackup}
            aria-hidden={page !== 'planner' || undefined}
          >
            <TripPlanner
              key={plannerRevision}
              controls={mapControls}
              data={data}
              passports={queryPassports}
              today={today}
              journeyPlanRequest={journeyPlanRequest}
              externalPlanRevision={externalPlanRevision}
              pendingTripMigration={plannerTripMigration}
              onPlannerTripMigration={() => setPlannerTripMigration(null)}
              account={{
                active: cloudActive,
                ready: syncState === 'saved',
                revision: archiveRevision,
                csrf: session.authenticated ? session.csrfToken : '',
              }}
              onTripChange={changeTrip}
              onArchiveChange={(normalized) => update({ normalized })}
              onEditPassport={(passport) => setModal({ type: 'passport', passport })}
              onEditVisa={openVisa}
              onAddVisa={(passportId, destination, authorization) =>
                setModal({ type: 'visa', passportId, destination, authorization })
              }
              onRecordTravel={(destinationId, documentId) =>
                setModal({ type: 'history', destinationId, documentId })
              }
              onOpenAccount={() => navigate('account')}
              onOpenJourneys={() => navigate('journeys')}
              onSavePlannedStays={(planned, options) => {
                const archive = migrateArchiveV1(data);
                const trip = options?.trip ?? data.trip;
                const previousTrip = options?.previousTrip;
                const travelerId = options?.travelerId ?? plannerTravelerId(archive);
                update({
                  normalized: {
                    ...archive,
                    stays: mergePlannerStays(archive.stays, planned, {
                      trip,
                      previousTrip,
                      travelerId,
                    }),
                  },
                });
                if (!options?.silent) {
                  setToast(
                    planned.length === 0
                      ? '旅迹中的行程计划已清空'
                      : cloudActive
                        ? `行程计划已同步到旅迹并保存至账号（${planned.length} 站）`
                        : `行程计划已保存到旅迹（${planned.length} 站）`,
                  );
                }
              }}
              onInspectDestination={(code) => {
                const destination = findDestination(code);
                if (!destination) {
                  setToast('未找到该枢纽的政策详情');
                  return;
                }
                select(destination);
                navigate('map');
              }}
            />
          </div>
          <Presence show={page === 'account'}>
            {page === 'account' && (
              <div className="account-view" inert={busy || readingBackup}>
                <UserCenter
                  initialTab={initialMyTab}
                  documents={
                    <Documents
                      data={data}
                      today={today}
                      onAdd={(passportId) => setModal({ type: 'visa', passportId })}
                      onEdit={openVisa}
                      onDelete={(visa) => setModal({ type: 'delete', visa })}
                      onEditPassport={(value) => setModal({ type: 'passport', passport: value })}
                      onAddPassport={() => setModal({ type: 'passport' })}
                      onSetResidence={(documentId) => {
                        const archive = migrateArchiveV1(data);
                        const document = archive.documents.find((d) => d.id === documentId);
                        if (!document) return;
                        update({
                          defaultPassportId: documentId,
                          normalized: {
                            ...archive,
                            preferences: { ...archive.preferences, defaultDocumentId: documentId },
                            travelers: archive.travelers.map((t) =>
                              t.id === document.travelerId
                                ? {
                                    ...t,
                                    residenceDocumentId: documentId,
                                  }
                                : t,
                            ),
                          },
                        });
                        setToast('常驻地已设置，默认证件与旅迹连线已更新');
                      }}
                      onShowDestination={(visa) => {
                        const code =
                          visa.destination === 'SCH'
                            ? (visa.schengenCountries?.[0] ?? 'FR')
                            : visa.destination;
                        const destination = findDestination(code === 'SCH' ? 'FR' : code);
                        if (destination) {
                          update(queryForAuthorization(data, visa));
                          select(destination);
                          navigate('map');
                        } else setToast('未找到此目的地');
                      }}
                    />
                  }
                  tools={archiveTools}
                  data={data}
                  today={today}
                  session={session}
                  cloudActive={cloudActive}
                  localRecoveryRequired={recoveryRequired}
                  archiveLoaded={archiveLoaded}
                  syncState={syncState}
                  accountError={accountError}
                  canRetry={canRetry}
                  busy={busy}
                  onImport={() => void importLocalArchive()}
                  onLogout={() => void logout()}
                  onRetry={retrySync}
                  onExport={exportData}
                  onChangeReminders={(reminders) => update({ reminders })}
                  onEditVisa={openVisa}
                  onEditPassport={(value) => setModal({ type: 'passport', passport: value })}
                  onCalendar={() => {
                    download(
                      'VisaMap-reminders.ics',
                      reminderCalendar(data, today),
                      'text/calendar;charset=utf-8',
                    );
                    setToast('日历文件已导出，请导入日历应用');
                  }}
                />
              </div>
            )}
          </Presence>
        </MapSurface>
      )}

      <Presence show={!!toast}>
        {toast && (
          <div className="toast" role="status">
            <Check size={18} />
            {toast}
          </div>
        )}
      </Presence>
      <Presence show={modal !== null}>
        {modal?.type === 'history' && (
          <TravelHistoryForm
            archive={migrateArchiveV1(data)}
            existing={modal.stay}
            destinationId={modal.destinationId}
            documentId={modal.documentId}
            onClose={() => setModal(null)}
            onSave={(stay) => {
              const archive = migrateArchiveV1(data);
              const previous = modal?.type === 'history' ? modal.stay : undefined;
              const detached =
                previous?.source === 'trip-planner' && stay.source !== 'trip-planner';
              const marker = detached
                ? (stay.plannerTrip ?? detachedPlannerMarker(previous, data.trip))
                : undefined;
              const savedStay: Stay = marker ? { ...stay, plannerTrip: marker } : stay;
              const code = detachedPlannerStopCode(
                previous,
                savedStay,
                data.trip,
                plannerTravelerId(archive),
              );
              if (code) {
                removeStopFromTripPlan(code);
                setExternalPlanRevision((revision) => revision + 1);
              }
              update({
                normalized: {
                  ...archive,
                  stays: archive.stays.some((s) => s.id === savedStay.id)
                    ? archive.stays.map((s) => (s.id === savedStay.id ? savedStay : s))
                    : [...archive.stays, savedStay],
                },
              });
              setModal(null);
              setToast(cloudActive ? '旅行已保存，正在同步账号档案' : '旅行已保存');
            }}
          />
        )}
        {modal?.type === 'visa' && (
          <VisaForm
            key={modal.visa?.id ?? 'new'}
            passport={data.passports.find((item) => item.id === modal.passportId) ?? passport}
            existing={modal.visa}
            destination={modal.destination}
            authorization={modal.authorization}
            initialPurpose={data.trip.purpose}
            storageLabel={storageLabel}
            onSave={saveVisa}
            onClose={() => setModal(null)}
          />
        )}
        {modal?.type === 'passport' && (
          <PassportForm
            passport={modal.passport}
            initialType={modal.initialType}
            passports={data.passports}
            onSave={(value) => {
              setData((previous) => {
                const next: AppData = {
                  ...previous,
                  defaultPassportId: modal.selectOnSave ? value.id : previous.defaultPassportId,
                  selectedPassportIds: modal.selectOnSave
                    ? [
                        ...new Set([
                          ...(previous.selectedPassportIds ?? [previous.defaultPassportId]),
                          value.id,
                        ]),
                      ]
                    : previous.selectedPassportIds,
                  passports: previous.passports.some((item) => item.id === value.id)
                    ? previous.passports.map((item) => (item.id === value.id ? value : item))
                    : [...previous.passports, value],
                };
                return { ...next, normalized: migrateArchiveV1(next) };
              });
              setModal(null);
              setToast(cloudActive ? '证件已更新，正在同步账号档案' : '证件已保存');
            }}
            onClose={() => setModal(null)}
          />
        )}
        {modal?.type === 'delete' && (
          <Dialog title="删除这张签证？" onClose={() => setModal(null)}>
            <div className="confirmation-body">
              <p>将从护照文件夹移除“{modal.visa.name}”，并更新地图与到期提醒。</p>
              <div className="form-footer">
                <button className="button secondary" onClick={() => setModal(null)}>
                  取消
                </button>
                <button
                  className="button danger"
                  onClick={() => {
                    update({ visas: data.visas.filter((visa) => visa.id !== modal.visa.id) });
                    setModal(null);
                    setToast('签证已删除');
                  }}
                >
                  删除签证
                </button>
              </div>
            </div>
          </Dialog>
        )}
        {modal?.type === 'reset' && (
          <Dialog title="恢复示例数据？" onClose={() => setModal(null)}>
            <div className="confirmation-body">
              <p>
                {recoveryRequired
                  ? '将保留原始内容为恢复副本，再建立示例档案。'
                  : '当前本地记录将替换为初始示例，原档案会保留为恢复副本。'}
              </p>
              <div className="form-footer">
                <button className="button secondary" onClick={() => setModal(null)}>
                  取消
                </button>
                <button
                  className="button primary"
                  onClick={() => {
                    if (cloudActive || !replaceArchive(seedData(today))) return;
                    setModal(null);
                    setToast('已恢复示例数据');
                  }}
                  disabled={cloudActive}
                >
                  恢复示例
                </button>
              </div>
            </div>
          </Dialog>
        )}
        {modal?.type === 'import' && (
          <ArchiveImportDialog
            current={data}
            incoming={modal.incoming}
            filename={modal.filename}
            targetLabel={
              cloudActive && session.authenticated
                ? `Frost ID 账号：${session.user.displayName}`
                : '当前浏览器本地档案'
            }
            recovery={recoveryRequired}
            disabled={busy || (cloudActive && syncState !== 'saved')}
            onClose={() => setModal(null)}
            onConfirm={(next, mode) => {
              if (mode === 'replace' && !recoveryRequired)
                download(
                  `VisaMap-before-import-${today}.json`,
                  JSON.stringify(data, null, 2),
                  'application/json',
                );
              if (!replaceArchive(next)) return;
              setModal(null);
              setToast(
                cloudActive ? '备份已导入，正在同步账号档案' : '备份已导入，原始档案副本已保留',
              );
            }}
          />
        )}
        {modal?.type === 'recovery-copies' && (
          <Dialog title="本地恢复副本" onClose={() => setModal(null)}>
            <div className="confirmation-body recovery-copy-list">
              <p>恢复副本保存在当前浏览器；选择恢复后仍需预览并确认导入。</p>
              {!recoveryCopies.length && <p>暂无恢复副本。</p>}
              {recoveryCopies.map((copy) => (
                <article key={copy.key} className="import-record-summary">
                  <p>{new Date(copy.savedAt).toLocaleString('zh-CN')}</p>
                  <p>
                    {copy.data
                      ? `${copy.data.passports.length}张证件、${copy.data.visas.length}条签证 / 授权`
                      : '内容无法识别，可导出原始文件。'}
                  </p>
                  <div className="account-actions">
                    <button
                      className="button secondary"
                      onClick={() =>
                        download(
                          `VisaMap-recovery-${copy.savedAt.replaceAll(':', '-')}.${copy.data ? 'json' : 'txt'}`,
                          copy.raw,
                          copy.data ? 'application/json' : 'text/plain;charset=utf-8',
                        )
                      }
                    >
                      导出副本
                    </button>
                    <button
                      className="button primary"
                      disabled={!copy.data}
                      onClick={() => {
                        if (copy.data)
                          setModal({
                            type: 'import',
                            incoming: copy.data,
                            filename: '本地恢复副本',
                          });
                      }}
                    >
                      预览恢复
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </Dialog>
        )}
        {modal?.type === 'about' && (
          <Dialog title="VisaMap · 交互原型" onClose={() => setModal(null)}>
            <div className="about-body">
              <p>从护照默认政策出发，加入已有签证，直观看到自己的旅行选择。</p>
              <ul>
                <li>支持 PC、平板和手机浏览器。</li>
                <li>已接入中国护照与香港特区护照独立政策快照；来源和核对状态见目的地详情。</li>
                <li>初始签证为示例，已从真实政策计算中排除。</li>
                <li>本地档案保存在当前浏览器；登录并导入后，账号档案由后端保存。</li>
                <li>提醒为页面内提示与日历导出；尚未接入通知服务。</li>
              </ul>
              <p className="muted">
                本轮提供短期直接到访的基础查询。区域签证、第三国签证豁免、过境和历史累计停留仍需另行核对。
              </p>
            </div>
          </Dialog>
        )}
        {modal?.type === 'data' && (
          <Dialog title="全球政策 · 数据来源与覆盖" onClose={() => setModal(null)} wide>
            <TravelDataInfo documentType={passport.type} />
          </Dialog>
        )}
      </Presence>
    </div>
  );
}
