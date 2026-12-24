import { useState } from 'react';
import { Check, ChevronRight, Clock3, Globe2, Info } from 'lucide-react';
import type { AccessStatus, Visa } from '../domain';
import { formatDate, getValidity, STATUS } from '../domain';
import { flagCodeFor } from '../destinations';
import { visaDisplayName } from '../visaTypes';

export function Flag({ code, className = '' }: { code: string; className?: string }) {
  const flagCode = flagCodeFor(code);
  return <FlagImage key={flagCode} code={flagCode} className={className} />;
}
function FlagImage({ code, className }: { code: string; className: string }) {
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const valid = /^[A-Z]{2}$/.test(code);
  return (
    <span className={`flag-frame ${className}`} data-flag-state={valid ? state : 'failed'}>
      <Globe2 className="flag-image-placeholder" size={22} aria-hidden="true" />
      {valid && state !== 'failed' && (
        <img
          src={`/flags/${code.toLowerCase()}.svg`}
          alt=""
          onLoad={() => setState('ready')}
          onError={() => setState('failed')}
        />
      )}
    </span>
  );
}

export function StatusBadge({ status, label }: { status: AccessStatus; label?: string }) {
  const style = STATUS[status];
  return (
    <span
      className={`status-badge status-${status}`}
      style={{ backgroundColor: style.color, color: style.ink }}
    >
      {status === 'owned' && <Check size={13} />}
      <span className="status-label" key={`${status}:${label ?? style.label}`}>
        {label ?? style.label}
      </span>
    </span>
  );
}

export function VisaProgress({
  visa,
  today,
  threshold,
}: {
  visa: Visa;
  today: string;
  threshold: number;
}) {
  const validity = getValidity(visa, today, threshold);
  const percent = validity.ratio === null ? null : Math.round(validity.ratio * 100);
  return (
    <div className={`visa-validity validity-${validity.state}`}>
      <div className="progress-heading">
        <strong>
          {validity.state === 'expired'
            ? `已过期 ${Math.abs(validity.days)} 天`
            : validity.state === 'future'
              ? `还有 ${Math.max(0, Math.round((Date.parse(visa.startsOn) - Date.parse(today)) / 86_400_000))} 天生效`
              : `剩余 ${validity.days} 天`}
        </strong>
        <b>{percent === null ? '—' : `${percent}%`}</b>
      </div>
      {percent === null ? (
        <div className="progress-unavailable">暂无完整期限</div>
      ) : (
        <div
          className="progress-track"
          role="progressbar"
          aria-label={`${visaDisplayName(visa)}剩余有效期`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
        >
          <span style={{ width: `${percent}%` }} />
        </div>
      )}
      <div className="progress-caption">
        <span>有效期剩余</span>
        <span>
          <Clock3 size={11} />
          {validity.label}
        </span>
      </div>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="empty-state">
      <Info size={28} />
      <h3>{title}</h3>
      {description && <p>{description}</p>}
      {action}
    </div>
  );
}

export function VisaLink({ visa, onClick }: { visa: Visa; onClick: () => void }) {
  return (
    <button className="visa-link" onClick={onClick}>
      <Flag code={visa.destination} />
      <span>
        <strong>{visaDisplayName(visa)}</strong>
        <small>{formatDate(visa.expiresOn)} 到期</small>
      </span>
      <ChevronRight size={17} />
    </button>
  );
}
