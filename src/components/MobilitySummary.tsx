import { useState } from 'react';
import { Compass, ChevronDown } from 'lucide-react';
import type { Destination } from '../domain';
import type { MobilitySummary as Summary } from '../mobility';
import { findDestination } from '../destinations';
import { AnimatedNumber, Reveal, MotionList } from './ContentMotion';
import { Flag } from './Common';
import './mobility.css';

export default function MobilitySummary({
  summary,
  onSelect,
  pending,
}: {
  summary: Summary;
  onSelect: (destination: Destination) => void;
  pending: boolean;
}) {
  const [open, setOpen] = useState(false);
  const total = summary.reachableIds.length;
  const added = summary.addedIds.length;
  return (
    <section className="mobility-summary" aria-label="证件组合可达性" aria-busy={pending}>
      <div className="access-summary">
        <Compass size={22} />
        <div>
          <strong>
            <AnimatedNumber value={total} />
            <span className="access-summary-label"> 个目的地可达</span>
          </strong>
        </div>
      </div>
      <div className="mobility-track" aria-hidden="true">
        <span style={{ width: `${total ? ((total - added) / total) * 100 : 0}%` }} />
        <i style={{ width: `${total ? (added / total) * 100 : 0}%` }} />
      </div>
      <div className="mobility-breakdown">
        <span>
          仅凭证件 <AnimatedNumber value={summary.baselineIds.length} />
        </span>
        <button
          aria-expanded={open}
          aria-controls="mobility-added"
          disabled={!added}
          onClick={() => setOpen(!open)}
        >
          签证新增{' '}
          <b>
            +<AnimatedNumber value={added} />
          </b>
          <ChevronDown size={13} />
        </button>
      </div>
      <Reveal show={open && added > 0}>
        <div id="mobility-added">
          <MotionList className="mobility-destinations">
            {summary.addedIds.map((id) => {
              const destination = findDestination(id);
              return destination ? (
                <button key={id} onClick={() => onSelect(destination)}>
                  <Flag code={destination.flagCode ?? id} />
                  <span>{destination.name}</span>
                </button>
              ) : null;
            })}
          </MotionList>
        </div>
      </Reveal>
    </section>
  );
}
