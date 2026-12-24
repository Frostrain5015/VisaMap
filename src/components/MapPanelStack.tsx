import { ContentTransition } from './ContentMotion';
import { useId } from 'react';
import type { ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
export type OpenMapPanel = 'first' | 'second' | null;
interface PanelCard {
  title: string;
  subtitle: string;
  icon: ReactNode;
  content: ReactNode;
  contentKey?: string;
}
export default function MapPanelStack({
  open,
  onChange,
  first,
  second,
}: {
  open: OpenMapPanel;
  onChange: (panel: OpenMapPanel) => void;
  first: PanelCard;
  second: PanelCard;
}) {
  const id = useId();
  return (
    <aside className="map-panel-stack" aria-label="地图侧栏" data-expanded={open ?? ''}>
      {(
        [
          { key: 'first', card: first },
          { key: 'second', card: second },
        ] as const
      ).map(({ key, card }) => (
        <section className="map-panel-card" key={key} data-expanded={open === key}>
          <button
            className="map-panel-toggle"
            aria-label={card.title}
            aria-expanded={open === key}
            aria-controls={`${id}-${key}`}
            onClick={() => onChange(open === key ? null : key)}
          >
            {card.icon}
            <span>
              <strong>{card.title}</strong>
              <small>{card.subtitle}</small>
            </span>
            <ChevronDown size={17} />
          </button>
          <div
            id={`${id}-${key}`}
            className="map-panel-card-body"
            aria-hidden={open !== key}
            inert={open !== key}
          >
            <ContentTransition identity={card.contentKey ?? key} label={card.title} scroll>
              {card.content}
            </ContentTransition>
          </div>
        </section>
      ))}
    </aside>
  );
}
