import { MotionList } from './ContentMotion';
import { Presence } from './Motion';
import MissingCredentialCard from './MissingCredentialCard';
import { pathPriority, summarizePaths } from '../entryPresentation';
import { useState } from 'react';
import { Check, CircleAlert, CircleX, Info, ArrowUpRight, ChevronRight } from 'lucide-react';
import type { AppData, Destination, Eligibility, Passport, Visa } from '../domain';
import { formatVisaTerms, STATUS } from '../domain';
import { Flag, StatusBadge } from './Common';
import ConditionEditor from './ConditionEditor';
import type { ArchiveV2 } from '../model/v2';
import type { ConditionResult, EvaluatedPath, PolicyBundle } from '../engine/contracts';
import { visaDisplayName, visaIssuerCode } from '../visaTypes';
import { prioritizeUsable } from '../entryPaths';
import { regionalDestinations, findDestination } from '../destinations';

const unique = (conditions: ConditionResult[]) => [
  ...new Map(
    conditions.map((c) => [c.code + ':' + c.target.kind + ':' + c.target.id + ':' + c.message, c]),
  ).values(),
];
export default function EntryPolicySection({
  data,
  archive,
  bundle,
  paths,
  passport,
  destination,
  tripDates,
  onArchiveChange,
  onEditPassport,
  onEditVisa,
  onAddVisa,
  onSelect,
  onRecordTravel,
  results,
}: {
  data: AppData;
  archive: ArchiveV2;
  bundle: PolicyBundle;
  paths: EvaluatedPath[];
  passport: Passport;
  destination: Destination;
  tripDates?: { entryOn: string; exitOn: string };
  onArchiveChange: (archive: ArchiveV2) => void;
  onEditPassport: (passport: Passport) => void;
  onEditVisa: (visa: Visa) => void;
  onAddVisa: (passportId: string, destination?: string, authorization?: boolean) => void;
  onSelect: (destination: Destination) => void;
  onRecordTravel: (destinationId: string, documentId: string) => void;
  results: Record<string, Eligibility>;
}) {
  const [editing, setEditing] = useState<{
    condition: ConditionResult;
    path: EvaluatedPath;
  } | null>(null);
  const summary = summarizePaths(paths, data);
  const hasUsablePath = paths.some((path) => path.enabled && path.state === 'eligible');
  const standalone = [...paths]
    .filter((p) => !p.authorizationId && !p.requiredAuthorizationTypeIds.length)
    .sort((a, b) => pathPriority(a) - pathPriority(b))[0];
  const docChecks = unique(
    (standalone?.conditions ?? paths[0]?.conditions ?? []).filter(
      (c) => c.target.kind === 'document',
    ),
  );
  const docApplicable = !docChecks.some(
    (c) => c.code === 'document.applicable' && c.state === 'not_applicable',
  );
  const docFailed = docChecks.some((c) => c.state === 'fail');
  const docUnknown = docChecks.some((c) => c.state === 'unknown');
  const held = [
    ...new Map(
      [...paths]
        .filter((p) => p.authorizationId)
        .sort((a, b) => pathPriority(a) - pathPriority(b))
        .map((p) => [p.authorizationId, p]),
    ).values(),
  ];
  // Keep one candidate per authorization; never hide an unsuccessful record's explanation.
  const bestHeld = held.map(
    (p) =>
      [...paths]
        .filter((x) => x.authorizationId === p.authorizationId)
        .sort((a, b) => pathPriority(a) - pathPriority(b))[0],
  );
  const directMissing =
    paths.find(
      (p) => p.kind === 'held_authorization' && !p.authorizationId && p.state !== 'not_applicable',
    ) ?? paths.find((p) => p.kind === 'advance_application' && p.state === 'required_action');
  const alternatives = [
    ...new Map(
      paths
        .filter((p) => p.kind === 'third_country' && !p.authorizationId)
        .map((p) => [
          bundle.authorizationTypes.find((t) => t.id === p.requiredAuthorizationTypeIds[0])
            ?.issuer ?? p.routeId,
          p,
        ]),
    ).values(),
  ];
  const usableIds = new Set(
    bestHeld.filter((p) => p.state === 'eligible' && p.enabled).map((p) => p.authorizationId),
  );
  const action = (condition: ConditionResult, path: EvaluatedPath) => {
    if (condition.input?.kind === 'date' && condition.input.field === 'issuedOn') {
      const visa = data.visas.find((v) => v.id === path.authorizationId);
      if (visa) onEditVisa(visa);
      else onEditPassport(passport);
      return;
    }
    if (condition.input?.kind === 'history') {
      onRecordTravel(destination.code, passport.id);
      return;
    }
    setEditing({ condition, path });
  };
  const renderCheck = (check: ConditionResult, path: EvaluatedPath) => {
    if (
      check.state === 'not_applicable' &&
      ['purpose.in', 'authorization.purpose'].includes(check.code)
    )
      return (
        <p key={check.code} className="credential-check expired">
          <CircleX size={14} />
          <span>该签证不适用于{data.trip.purpose === 'tourism' ? '旅游' : '非旅游'}目的。</span>
        </p>
      );
    const cls =
      check.state === 'pass'
        ? 'stay'
        : check.state === 'fail' || check.state === 'not_applicable'
          ? 'expired'
          : 'soon';
    return (
      <div key={check.code + check.message} className={`credential-check ${cls}`}>
        {check.state === 'fail' || check.state === 'not_applicable' ? (
          <CircleX size={14} />
        ) : check.state === 'unknown' ? (
          <CircleAlert size={14} />
        ) : (
          <Info size={14} />
        )}
        <span>
          {check.message}
          {check.state === 'unknown' && <small> 待补充</small>}
          {check.input && check.state !== 'pass' && (
            <button className="condition-input" onClick={() => action(check, path)}>
              {check.input.kind === 'confirmation'
                ? '确认条件'
                : check.input.kind === 'history'
                  ? '录入旅行历史'
                  : '补充日期'}
            </button>
          )}
        </span>
      </div>
    );
  };
  const rendering = prioritizeUsable(bestHeld, (p) => usableIds.has(p.authorizationId));
  const docPath = standalone ?? paths[0];
  const sections = regionalDestinations.filter(
    (d) => d.parentCode === (destination.parentCode ?? destination.code),
  );
  const sourceIds = [...new Set(paths.flatMap((p) => p.sourceIds))];
  const sources = bundle.sources.filter((s) => sourceIds.includes(s.id));
  const entryButton = (path?: EvaluatedPath) => {
    const type = path
      ? bundle.authorizationTypes.find((t) => t.id === path.requiredAuthorizationTypeIds[0])
      : undefined;
    const electronic = type?.definition.electronicAuthorization === true;
    onAddVisa(
      passport.id,
      type?.destination ?? destination.parentCode ?? destination.code,
      electronic,
    );
  };
  return (
    <section className="document-policy-section" data-document-id={passport.id}>
      {sections.length > 0 && (
        <section className="regional-policy-picker" aria-label="分区政策">
          <p>{findDestination(destination.parentCode ?? destination.code)?.name} · 分区政策</p>
          {[findDestination(destination.parentCode ?? destination.code)!, ...sections]
            .filter(Boolean)
            .map((region) => (
              <button
                key={region.code}
                className={region.code === destination.code ? 'active' : ''}
                aria-pressed={region.code === destination.code}
                onClick={() => onSelect(region)}
              >
                <i
                  aria-hidden="true"
                  style={{ background: STATUS[results[region.code]?.status ?? 'unknown'].color }}
                />
                <span>{region.parentCode ? region.name : `${region.name}其他地区`}</span>
                <small>{results[region.code]?.label}</small>
                <ChevronRight size={14} aria-hidden="true" />
              </button>
            ))}
        </section>
      )}
      <MotionList as="ul" className="credential-policy-list" label="证件与签证要求">
        <li
          key="travel-document"
          className={`credential-document-block ${standalone?.state === 'eligible' ? 'usable' : ''}`}
          data-testid="travel-document-path"
          data-entry-path-id={standalone?.id}
        >
          <div className="credential-document-heading">
            <button
              className="credential-policy-row credential-visa-row"
              onClick={() => onEditPassport(passport)}
            >
              <Flag code={passport.issuer} />
              <span className="credential-policy-text">
                <strong>
                  {passport.name} {passport.identifier}
                </strong>
              </span>
            </button>
            <StatusBadge status={summary.status} label={summary.label} />
          </div>
          <p
            className={`credential-check ${!docApplicable || docFailed ? 'expired' : docUnknown ? 'soon' : 'valid'}`}
          >
            {!docApplicable || docFailed ? (
              <CircleX size={14} />
            ) : docUnknown ? (
              <CircleAlert size={14} />
            ) : (
              <Check size={14} />
            )}
            <span>
              {!docApplicable
                ? '该旅行证件不适用'
                : docFailed
                  ? '证件未通过校验'
                  : docUnknown
                    ? '证件信息待补充'
                    : '证件有效'}
            </span>
          </p>
          {docPath &&
            docChecks
              .filter((c) => c.state !== 'pass' && c.code !== 'document.applicable')
              .map((c) => renderCheck(c, docPath))}
          {standalone &&
            unique(
              standalone.conditions.filter(
                (c) =>
                  c.target.kind === 'path' &&
                  c.code !== 'purpose.in' &&
                  !(
                    c.code === 'policy.coverage' &&
                    ['uncovered', 'conflict'].includes(standalone.coverage)
                  ) &&
                  (c.state !== 'pass' || c.code === 'stay.limit'),
              ),
            ).map((c) => renderCheck(c, standalone))}
          {standalone?.notes
            .filter((n) => n.target === 'document')
            .map((n) => (
              <p key={n.text} className="credential-check stay">
                <Info size={14} />
                {n.text}
              </p>
            ))}
        </li>
        {rendering.map((path) => {
          const visa = data.visas.find((v) => v.id === path.authorizationId);
          const a = archive.authorizations.find((a) => a.id === path.authorizationId)!;
          const type = bundle.authorizationTypes.find((t) => t.id === a.typeId);
          const passed = path.state === 'eligible';
          const checks = unique(
            path.conditions.filter(
              (c) =>
                c.target.kind !== 'document' && (c.state !== 'pass' || c.code === 'stay.limit'),
            ),
          );
          return (
            <li
              key={path.authorizationId}
              className={`credential-visa-block ${passed && path.enabled ? 'usable' : ''}`}
              data-entry-path-id={path.id}
              data-authorization-id={path.authorizationId}
            >
              <button
                className="credential-policy-row credential-visa-row"
                onClick={() => visa && onEditVisa(visa)}
              >
                <Flag
                  code={
                    visa ? visaIssuerCode(visa) : (a.issuerId ?? type?.issuer ?? a.destinationId)
                  }
                />
                <span className="credential-policy-text">
                  <strong>{visa ? visaDisplayName(visa) : (type?.label ?? a.label)}</strong>
                  <span>{visa ? formatVisaTerms(visa) : ''}</span>
                </span>
              </button>
              {passed && (
                <p className="credential-check valid">
                  <Check size={14} />
                  {type?.definition.electronicAuthorization
                    ? '授权有效'
                    : type?.definition.kind === 'residence'
                      ? '居留证件有效'
                      : type?.definition.kind === 'permit'
                        ? '许可 / 签注有效'
                        : '签证有效'}
                </p>
              )}
              {!path.enabled && (
                <p className="credential-check stay">
                  <Info size={14} />
                  未参与地图叠加
                </p>
              )}
              {checks.map((check) => renderCheck(check, path))}
              {unique(
                path.conditions.filter((c) => c.target.kind === 'document' && c.state !== 'pass'),
              ).map((c) => renderCheck(c, path))}
              {path.notes
                .filter((n) => n.target === 'authorization')
                .map((n) => (
                  <p key={n.text} className="credential-check stay">
                    <Info size={14} />
                    <span>{n.text}</span>
                  </p>
                ))}
            </li>
          );
        })}
        {docApplicable &&
          !hasUsablePath &&
          !bestHeld.some((p) => p.kind === 'held_authorization') &&
          directMissing && (
            <MissingCredentialCard
              key="direct-missing"
              path={directMissing}
              bundle={bundle}
              destinationId={destination.code}
              tourism={data.trip.purpose === 'tourism'}
            />
          )}
        {docApplicable &&
          !hasUsablePath &&
          alternatives.map((path) => (
            <li key={path.routeId} className="credential-visa-block">
              <div className="credential-policy-row">
                <Flag
                  code={
                    bundle.authorizationTypes.find(
                      (t) => t.id === path.requiredAuthorizationTypeIds[0],
                    )?.issuer ?? destination.code
                  }
                />
                <span className="credential-policy-text">
                  <strong>
                    {
                      bundle.authorizationTypes.find(
                        (t) => t.id === path.requiredAuthorizationTypeIds[0],
                      )?.label
                    }
                  </strong>
                  <span>替代入境证件</span>
                </span>
              </div>
              {path.notes.map((n) => (
                <p key={n.text} className="credential-check stay">
                  <Info size={14} />
                  <span>{n.text}</span>
                </p>
              ))}
              <button className="text-button" onClick={() => entryButton(path)}>
                录入对应证件 <ArrowUpRight size={14} />
              </button>
            </li>
          ))}
      </MotionList>
      {standalone?.notes.filter((n) => n.target === 'path').length ? (
        <section className="detail-notes">
          <h3>注意事项</h3>
          <div className="detail-note-list">
            {[
              ...new Set(standalone.notes.filter((n) => n.target === 'path').map((n) => n.text)),
            ].map((text) => (
              <p className="detail-note" key={text}>
                <Info size={14} />
                <span>{text}</span>
              </p>
            ))}
          </div>
        </section>
      ) : null}
      {sources.length > 0 && (
        <section className="policy-sources">
          <span className="data-quality">参考外部链接</span>
          {sources.map((s) => (
            <a href={s.url} key={s.id} target="_blank" rel="noreferrer">
              {s.title}
              <ArrowUpRight size={14} />
            </a>
          ))}
        </section>
      )}
      <div className="detail-actions">
        {docApplicable && destination.code !== passport.issuer && (
          <button
            className="button primary detail-action"
            onClick={() => entryButton(directMissing)}
          >
            {directMissing &&
            bundle.authorizationTypes.find(
              (t) => t.id === directMissing.requiredAuthorizationTypeIds[0],
            )?.definition.electronicAuthorization === true
              ? '录入旅行授权'
              : '录入签证 / 许可'}
            <ArrowUpRight size={17} />
          </button>
        )}
        <button
          className="button secondary detail-action"
          onClick={() => onRecordTravel(destination.code, passport.id)}
        >
          记录旅行
          <ArrowUpRight size={17} />
        </button>
      </div>
      <Presence show={!!editing}>
        {editing && (
          <ConditionEditor
            condition={editing.condition}
            path={editing.path}
            archive={archive}
            tripDates={tripDates}
            onChange={onArchiveChange}
            onClose={() => setEditing(null)}
          />
        )}
      </Presence>
    </section>
  );
}
