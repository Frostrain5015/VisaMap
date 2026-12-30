import { MotionList, Reveal, useAutofillFeedback } from './ContentMotion';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { CalendarDays } from 'lucide-react';
import type { ArchiveV2, Stay, CityLocation } from '../model/v2';
import { dateOnly } from '../model/v2';
import CityPicker from './CityPicker';
import { allDestinations, findDestination } from '../destinations';
import { todayInShanghai, formatDate } from '../domain';
import { authorizationMatchesJurisdiction } from '../model/historyUsage';
import { nextStaySource } from '../tripPlanStays';
import { Dialog } from './Dialogs';

export default function TravelHistoryForm({
  archive,
  existing,
  destinationId,
  documentId,
  onSave,
  onClose,
}: {
  archive: ArchiveV2;
  existing?: Stay;
  destinationId?: string;
  documentId?: string;
  onSave: (stay: Stay) => void;
  onClose: () => void;
}) {
  const today = todayInShanghai();
  const initialDestination = existing?.jurisdictionId ?? destinationId ?? 'JP';
  const [destination, setDestination] = useState(initialDestination);
  const [travelerId, setTravelerId] = useState(
    existing?.travelerId ??
      archive.documents.find((d) => d.id === documentId)?.travelerId ??
      archive.travelers[0].id,
  );
  const [entry, setEntry] = useState(existing?.entryOn ?? '');
  const [exit, setExit] = useState(existing?.exitOn ?? '');
  const [autoExit, setAutoExit] = useState('');
  const exitInput = useAutofillFeedback(autoExit);
  const [title, setTitle] = useState(existing?.title ?? '');
  const [notes, setNotes] = useState(existing?.notes ?? '');
  const [status, setStatus] = useState<'actual' | 'planned'>(existing?.status ?? 'actual');
  const [kind, setKind] = useState<'visit' | 'transit'>(existing?.kind ?? 'visit');
  const [doc, setDoc] = useState(existing?.documentId ?? documentId ?? '');
  const [authorization, setAuthorization] = useState(() => {
    const linked = archive.authorizations.find((a) => a.id === existing?.authorizationId);
    if (!linked) return '';
    const linkedDoc = archive.documents.find(
      (d) => d.id === (existing?.documentId ?? documentId ?? linked.boundDocumentId),
    );
    return linkedDoc &&
      authorizationMatchesJurisdiction(linked, initialDestination, linkedDoc.typeId)
      ? linked.id
      : '';
  });
  const [usedEntry, setUsedEntry] = useState(existing?.usesAuthorizationEntry ?? false);
  const [cities, setCities] = useState<CityLocation[]>(existing?.cities ?? []);
  const [error, setError] = useState('');
  const documents = archive.documents.filter((d) => d.travelerId === travelerId);
  const selectedDocument = archive.documents.find((d) => d.id === doc);
  const authorizations = archive.authorizations.filter(
    (a) =>
      a.boundDocumentId === doc &&
      a.travelerId === travelerId &&
      a.state !== 'demo' &&
      authorizationMatchesJurisdiction(a, destination, selectedDocument?.typeId),
  );
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!dateOnly(entry) || !dateOnly(exit) || exit < entry) {
      setError('请填写有效的入境、离境日期。');
      return;
    }
    if (status === 'actual' && entry > today) {
      setError('未来的行程请选择“计划旅行”。');
      return;
    }
    if (!allDestinations.some((d) => d.code === destination)) {
      setError('请选择目的地。');
      return;
    }
    if (authorization && !authorizations.some((a) => a.id === authorization)) {
      setError('所选签证 / 授权不适用于本次旅行的目的地，请重新选择。');
      return;
    }
    const next: Stay = {
      id: existing?.id ?? crypto.randomUUID(),
      travelerId,
      jurisdictionId: destination,
      entryOn: entry,
      exitOn: exit,
      status,
      kind,
      ...(existing?.plannerTrip ? { plannerTrip: existing.plannerTrip } : {}),
      documentId: doc || null,
      authorizationId: authorization || null,
      usesAuthorizationEntry: !!authorization && usedEntry,
      title: title.trim(),
      notes: notes.trim(),
      cities,
    };
    const source = nextStaySource(existing, next);
    onSave({ ...next, ...(source ? { source } : {}) });
  };
  return (
    <Dialog title={existing ? '编辑旅行记录' : '记录一次旅行'} onClose={onClose} wide>
      <form className="document-form history-form" onSubmit={submit} onChange={() => setError('')}>
        <MotionList className="form-grid">
          <label key="destination">
            国家 / 地区
            <select
              aria-label="旅行目的地"
              value={destination}
              onChange={(e) => {
                setDestination(e.target.value);
                setCities([]);
                setAuthorization('');
                setUsedEntry(false);
              }}
            >
              {allDestinations.map((d) => (
                <option key={d.code} value={d.code}>
                  {d.name}
                  {d.parentCode ? ' · 地区' : ''}
                </option>
              ))}
            </select>
          </label>
          <label key="traveler">
            旅客
            <select
              aria-label="旅行记录旅客"
              value={travelerId}
              onChange={(e) => {
                setTravelerId(e.target.value);
                setDoc('');
                setAuthorization('');
                setUsedEntry(false);
              }}
            >
              {archive.travelers.map((t) => (
                <option value={t.id} key={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </label>
          <label key="status">
            记录类型
            <select
              aria-label="旅行记录类型"
              value={status}
              onChange={(e) => setStatus(e.target.value === 'planned' ? 'planned' : 'actual')}
            >
              <option value="actual">已发生的旅行</option>
              <option value="planned">计划旅行</option>
            </select>
          </label>
          <label key="kind">
            停留方式
            <select
              aria-label="旅行停留方式"
              value={kind}
              onChange={(e) => setKind(e.target.value === 'transit' ? 'transit' : 'visit')}
            >
              <option value="visit">入境访问</option>
              <option value="transit">过境</option>
            </select>
            <small>过境记录不计入国家打卡。</small>
          </label>
          <label key="entry">
            入境日
            <input
              type="date"
              aria-label="旅行入境日"
              required
              value={entry}
              max={status === 'actual' ? today : undefined}
              onChange={(e) => {
                setEntry(e.target.value);
                if (!exit) {
                  setExit(e.target.value);
                  setAutoExit(e.target.value);
                }
              }}
            />
          </label>
          <label key="exit">
            离境日
            <input
              type="date"
              aria-label="旅行离境日"
              ref={exitInput}
              required
              value={exit}
              min={entry || undefined}
              onChange={(e) => {
                setExit(e.target.value);
                setAutoExit('');
              }}
            />
          </label>
          <label key="document">
            使用的证件（选填）
            <select
              aria-label="旅行使用证件"
              value={doc}
              onChange={(e) => {
                setDoc(e.target.value);
                setAuthorization('');
                setUsedEntry(false);
              }}
            >
              <option value="">未关联证件</option>
              {documents.map((d) => (
                <option value={d.id} key={d.id}>
                  {d.label} {d.identifier}
                  {d.state === 'archived' ? ' · 已归档' : ''}
                </option>
              ))}
            </select>
          </label>
          <label key="authorization">
            本次使用的签证 / 授权（选填）
            <select
              aria-label="旅行使用签证"
              value={authorization}
              disabled={!doc}
              onChange={(e) => {
                setAuthorization(e.target.value);
                setUsedEntry(!!e.target.value);
              }}
            >
              <option value="">未使用 / 未关联签证</option>
              {authorizations.map((a) => (
                <option value={a.id} key={a.id}>
                  {a.label} · {formatDate(a.validUntil)}到期
                </option>
              ))}
            </select>
            <small>仅列出适用于当前目的地的签证 / 授权。</small>
          </label>
        </MotionList>
        <CityPicker
          key={destination}
          jurisdictionId={destination}
          countryId={findDestination(destination)?.parentCode ?? destination}
          value={cities}
          onChange={setCities}
        />
        <p className="form-note">旅行记录可辅助累计停留与单次签证校验。</p>
        <Reveal show={!!authorization}>
          <label className="history-completeness">
            <input
              type="checkbox"
              checked={usedEntry}
              onChange={(e) => setUsedEntry(e.target.checked)}
            />
            此次入境使用了这张授权的入境次数<small>同一签证区域内移动时无需重复勾选。</small>
          </label>
        </Reveal>
        <label className="standalone-label">
          旅行名称（选填）
          <input
            aria-label="旅行名称"
            maxLength={200}
            value={title}
            placeholder="例如：初次遇见东京"
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <label className="standalone-label">
          旅行笔记（选填）
          <textarea
            aria-label="旅行笔记"
            rows={3}
            maxLength={3000}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </label>
        <Reveal show={!!error}>
          <p className="inline-error" role="alert">
            {error}
          </p>
        </Reveal>
        <div className="form-footer">
          <button className="button secondary" type="button" onClick={onClose}>
            取消
          </button>
          <button className="button primary" type="submit">
            <CalendarDays size={16} />
            保存旅行
          </button>
        </div>
      </form>
    </Dialog>
  );
}
