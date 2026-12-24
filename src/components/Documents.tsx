import './documents.css';
import { DocumentCover } from './DocumentCover';
import { ContentTransition, MotionList, AnimatedNumber, MotionTabs } from './ContentMotion';
import { Presence } from './Motion';
import { useState } from 'react';
import { MapPin, ChevronRight, Pencil, Plus, Trash2 } from 'lucide-react';
import type { AppData, Passport, Visa } from '../domain';
import { formatDate, getValidity, PURPOSE_LABELS } from '../domain';
import { migrateArchiveV1 } from '../model/migrate';
import { EmptyState, Flag, VisaProgress } from './Common';
import { resolveVisaType, visaDisplayName, visaIssuerCode } from '../visaTypes';
import {
  authorizationState,
  isCurrentAuthorization,
  AUTHORIZATION_STATE_LABELS,
} from '../authorizationState';

interface DocumentsProps {
  data: AppData;
  today: string;
  onAdd: (passportId: string) => void;
  onEdit: (visa: Visa) => void;
  onDelete: (visa: Visa) => void;
  onEditPassport: (passport: Passport) => void;
  onAddPassport: () => void;
  onSetResidence: (passportId: string) => void;
  onShowDestination: (visa: Visa) => void;
}

export default function Documents({
  data,
  today,
  onAdd,
  onEdit,
  onDelete,
  onEditPassport,
  onAddPassport,
  onSetResidence,
  onShowDestination,
}: DocumentsProps) {
  const archive = migrateArchiveV1(data);
  const [filter, setFilter] = useState<'valid' | 'expired'>('valid');
  const [selectedId, setSelectedId] = useState<string | null>(data.defaultPassportId);
  const selected = data.passports.find((passport) => passport.id === selectedId);
  const threshold = Math.max(0, ...data.reminders.days);
  const count = (state: 'valid' | 'expired'): number =>
    data.visas.filter((visa) => {
      if (visa.passportId !== selected?.id) return false;
      return state === 'valid'
        ? isCurrentAuthorization(visa, today, threshold, data.normalized?.stays)
        : authorizationState(visa, today, threshold, data.normalized?.stays) === 'expired';
    }).length;
  return (
    <section className="documents-page">
      <div className="page-heading">
        <div className="document-page-actions">
          <button className="button secondary" onClick={onAddPassport}>
            <Plus size={18} />
            添加证件
          </button>
          <button
            className="button primary"
            onClick={() => onAdd(selected?.id ?? data.defaultPassportId)}
          >
            <Plus size={18} />
            添加签证
          </button>
        </div>
      </div>
      <div className="wallet-layout">
        <div className="wallet-main">
          <div className="document-cover-gallery">
            {data.passports.map((passport) => (
              <button
                key={passport.id}
                className="document-cover-choice"
                data-selected={selectedId === passport.id}
                aria-expanded={selectedId === passport.id}
                aria-controls="selected-document-workspace"
                onClick={() => setSelectedId(selectedId === passport.id ? null : passport.id)}
              >
                <DocumentCover
                  type={passport.type}
                  residence={archive.travelers.some(
                    (traveler) => traveler.residenceDocumentId === passport.id,
                  )}
                />
                <strong>{passport.name}</strong>
                <span className="cover-identifier">{passport.identifier || '未填写号码'}</span>
              </button>
            ))}
          </div>
          <ContentTransition
            identity={selected?.id ?? 'closed'}
            className="document-workspace-transition"
          >
            <div id="selected-document-workspace">
              <MotionTabs
                className={`segmented-tabs${selected ? '' : ' document-tabs-hidden'}`}
                aria-label="签证状态筛选"
              >
                {(
                  [
                    { code: 'valid', label: '有效', number: count('valid') },
                    { code: 'expired', label: '已过期', number: count('expired') },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.code}
                    className={filter === item.code ? 'active' : ''}
                    onClick={() => setFilter(item.code)}
                    aria-pressed={filter === item.code}
                  >
                    {item.label}
                    <AnimatedNumber value={item.number} />
                  </button>
                ))}
              </MotionTabs>
              <MotionList className="wallet-folder-list">
                {data.passports
                  .filter((passport) => passport.id === selected?.id)
                  .map((passport) => {
                    const isClosed = false;
                    const isResidence = archive.travelers.some(
                      (t) => t.residenceDocumentId === passport.id,
                    );
                    const all = data.visas.filter((visa) => visa.passportId === passport.id);
                    const pending = all.filter(
                      (visa) =>
                        !isCurrentAuthorization(visa, today, threshold, data.normalized?.stays) &&
                        authorizationState(visa, today, threshold, data.normalized?.stays) !==
                          'expired',
                    );
                    const matching = all.filter((visa) =>
                      filter === 'valid'
                        ? isCurrentAuthorization(visa, today, threshold, data.normalized?.stays)
                        : authorizationState(visa, today, threshold, data.normalized?.stays) ===
                          'expired',
                    );
                    const displayed = filter === 'valid' ? [...matching, ...pending] : matching;
                    return (
                      <section
                        className="passport-folder"
                        key={passport.id}
                        data-passport-id={passport.id}
                      >
                        <div className={`folder-header${isResidence ? ' residence-folder' : ''}`}>
                          <Presence show={isResidence} className="residence-ribbon-presence">
                            <span className="residence-ribbon">常驻地</span>
                          </Presence>
                          <div className="selected-document-label">
                            <strong>{passport.name}</strong>
                            <small>{passport.identifier}</small>
                          </div>
                          <button
                            className="passport-edit"
                            aria-label="编辑证件"
                            onClick={() => onEditPassport(passport)}
                          >
                            <Pencil size={16} />
                          </button>
                          {passport.type !== 'hkmo' && (
                            <button
                              className="passport-residence"
                              disabled={isResidence}
                              aria-label={`${isResidence ? '已设为' : '设为'}常驻地护照：${passport.name} ${passport.identifier ?? ''}`}
                              aria-pressed={isResidence}
                              onClick={() => onSetResidence(passport.id)}
                            >
                              <MapPin size={14} />
                              <span>{isResidence ? '常驻地' : '设为常驻地'}</span>
                            </button>
                          )}
                        </div>
                        <div
                          id={`visa-records-${passport.id}`}
                          className="folder-disclosure"
                          data-expanded={!isClosed}
                          aria-hidden={isClosed}
                          inert={isClosed}
                        >
                          <div className="folder-disclosure-inner">
                            <div className="folder-contents">
                              <div className="folder-content-heading">
                                <span>签证 / VISAS</span>
                                <button onClick={() => onAdd(passport.id)}>
                                  <Plus size={15} />
                                  添加签证
                                </button>
                              </div>
                              <MotionList className="visa-tree">
                                {displayed.map((visa) => {
                                  const state = getValidity(visa, today, threshold).state;
                                  const recordState = authorizationState(
                                    visa,
                                    today,
                                    threshold,
                                    data.normalized?.stays,
                                  );
                                  return (
                                    <div className="visa-tree-node" key={visa.id}>
                                      {filter === 'valid' && pending[0]?.id === visa.id && (
                                        <h3 className="pending-record-heading">
                                          其他记录 · 尚未生效 / 待完善 / 已使用
                                        </h3>
                                      )}
                                      <article
                                        key={visa.id}
                                        className={`visa-card ${state === 'soon' || state === 'expired' ? 'attention' : ''}`}
                                        data-visa-id={visa.id}
                                      >
                                        <div className="visa-card-heading">
                                          <Flag code={visaIssuerCode(visa)} />
                                          <h3>
                                            {visaDisplayName(visa)}
                                            {visa.isDemo && (
                                              <small className="demo-label">示例</small>
                                            )}
                                          </h3>
                                          <div className="visa-card-actions">
                                            <button
                                              aria-label={`编辑${visaDisplayName(visa)}`}
                                              onClick={() => onEdit(visa)}
                                            >
                                              <Pencil size={15} />
                                            </button>
                                            <button
                                              aria-label={`删除${visaDisplayName(visa)}`}
                                              onClick={() => onDelete(visa)}
                                            >
                                              <Trash2 size={15} />
                                            </button>
                                          </div>
                                        </div>
                                        <p className="visa-dates">
                                          {!['valid', 'soon', 'expired'].includes(recordState) && (
                                            <span className="record-pending-state">
                                              {AUTHORIZATION_STATE_LABELS[recordState]} ·{' '}
                                            </span>
                                          )}
                                          {!resolveVisaType(visa) && <span>类型待确认 · </span>}
                                          {resolveVisaType(visa)?.electronicAuthorization
                                            ? '电子旅行授权'
                                            : resolveVisaType(visa)?.kind === 'residence'
                                              ? '在留 / 居留证件'
                                              : resolveVisaType(visa)?.kind === 'permit'
                                                ? '通行证 / 许可'
                                                : '签证'}{' '}
                                          ·{' '}
                                          {visa.purpose === 'both'
                                            ? '旅游 / 商务'
                                            : PURPOSE_LABELS[visa.purpose]}
                                          {resolveVisaType(visa)
                                            ? ` · ${resolveVisaType(visa)?.code}`
                                            : ''}
                                        </p>
                                        <p className="visa-dates">
                                          {visa.startsOn ? `${formatDate(visa.startsOn)} — ` : ''}
                                          {formatDate(visa.expiresOn)} 到期
                                        </p>
                                        {recordState !== 'used' && (
                                          <VisaProgress
                                            visa={visa}
                                            today={today}
                                            threshold={threshold}
                                          />
                                        )}
                                        <div className="visa-card-footer">
                                          <span>
                                            {recordState === 'used'
                                              ? '旅行历史显示已使用'
                                              : visa.entries === 'multiple'
                                                ? '多次入境'
                                                : visa.entries === 'single'
                                                  ? '剩余 1 次'
                                                  : '次数已用完'}
                                            <i />
                                            {visa.maxStay === null
                                              ? '停留时长待补充'
                                              : `单次 ${visa.maxStay} 天`}
                                          </span>
                                          <button onClick={() => onShowDestination(visa)}>
                                            地图查看
                                            <ChevronRight size={13} />
                                          </button>
                                        </div>
                                      </article>
                                    </div>
                                  );
                                })}
                              </MotionList>
                              <Presence show={!displayed.length}>
                                {!displayed.length && (
                                  <EmptyState
                                    title={all.length ? '没有符合筛选条件的签证' : '暂无签证记录'}
                                    description={
                                      all.length
                                        ? `切换“${filter === 'valid' ? '已过期' : '有效'}”查看其他记录。`
                                        : ''
                                    }
                                    action={
                                      !all.length ? (
                                        <button
                                          className="button secondary"
                                          onClick={() => onAdd(passport.id)}
                                        >
                                          添加第一张签证
                                        </button>
                                      ) : undefined
                                    }
                                  />
                                )}
                              </Presence>
                            </div>
                          </div>
                        </div>
                      </section>
                    );
                  })}
              </MotionList>
            </div>
          </ContentTransition>
        </div>
      </div>
    </section>
  );
}
