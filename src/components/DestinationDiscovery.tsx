import type { WindowMeasurements } from './WindowedList';
import WindowedList from './WindowedList';
import { Presence } from './Motion';
import { MotionList, ContentTransition, AnimatedNumber, MotionTabs } from './ContentMotion';
import { useEffect, useRef } from 'react';
import { ChevronRight, Compass, Search } from 'lucide-react';
import type { Destination, Eligibility } from '../domain';
import type { DestinationRecommendation } from '../discovery';
import { Flag } from './Common';
import './discovery.css';

export default function DestinationDiscovery({
  measurements,
  destinations,
  recommendations,
  results,
  visaFreeDestinations,
  search,
  updating,
  tab,
  onTabChange,
  onSelect,
}: {
  measurements: WindowMeasurements;
  destinations: Destination[];
  recommendations: DestinationRecommendation[];
  results: Record<string, Eligibility>;
  visaFreeDestinations: ReadonlySet<string>;
  search: string;
  updating: boolean;
  tab: 'recommended' | 'all';
  onTabChange: (tab: 'recommended' | 'all') => void;
  onSelect: (destination: Destination) => void;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const previousQuery = useRef({ search, tab });
  useEffect(() => {
    if (previousQuery.current.search === search && previousQuery.current.tab === tab) return;
    previousQuery.current = { search, tab };
    const scroller = frame.current?.closest<HTMLElement>('.map-panel-card-body');
    if (scroller) scroller.scrollTop = 0;
  }, [search, tab]);
  const catalog = !!search.trim() || tab === 'all';
  const rows = catalog
    ? destinations
    : recommendations.flatMap((r) => {
        const d = destinations.find((d) => d.code === r.destinationId);
        return d ? [d] : [];
      });
  const recommended = new Map(recommendations.map((r) => [r.destinationId, r]));
  const renderDestination = (d: Destination) => {
    const r = catalog ? undefined : recommended.get(d.code),
      result = results[d.code];
    const visaFree = visaFreeDestinations.has(d.code);
    return (
      <article key={d.code} className="discovery-card">
        <button
          className="discovery-destination"
          aria-label={`查看${d.name}详情`}
          aria-description={result.label}
          title={result.label}
          data-visa-free={visaFree}
          onClick={() => onSelect(d)}
        >
          <span className="discovery-flag-backdrop" aria-hidden="true">
            <Flag code={d.flagCode ?? d.code} />
          </span>
          <span className="discovery-card-top">
            <span className="discovery-name">
              <strong>{d.name}</strong>
              <small>{d.english}</small>
            </span>
            <ChevronRight size={16} aria-hidden="true" />
          </span>
          <span className="discovery-card-meta">
            {r && (r.category === 'repeat' || r.category === 'popular') && (
              <span className="discovery-reason">
                {r.category === 'repeat' ? `曾到访 ${r.visits} 次` : '出境热门'}
              </span>
            )}
          </span>
          <Presence show={visaFree} className="discovery-ribbon-presence">
            <span className="discovery-visa-free-ribbon" aria-hidden="true">
              免签
            </span>
          </Presence>
        </button>
      </article>
    );
  };
  return (
    <aside
      className="destination-discovery"
      aria-label="探索目的地"
      data-testid="destination-discovery"
    >
      <MotionTabs
        variant="line"
        className="discovery-tabs"
        role="tablist"
        aria-label="目的地展示方式"
      >
        <button
          role="tab"
          aria-selected={!catalog}
          onClick={() => onTabChange('recommended')}
          disabled={!!search.trim()}
        >
          为你推荐
        </button>
        <button role="tab" aria-selected={catalog} onClick={() => onTabChange('all')}>
          全球目录 <small>{destinations.length}</small>
        </button>
      </MotionTabs>
      <div ref={frame} className="discovery-list" aria-label="目的地列表" aria-busy={updating}>
        <ContentTransition identity={`${catalog ? 'catalog' : 'recommended'}:${search}`}>
          {search.trim() && (
            <p className="discovery-result-count">
              <Search size={13} />
              <AnimatedNumber value={rows.length} /> 个搜索结果
            </p>
          )}
          <>
            {catalog && rows.length > 40 ? (
              <WindowedList
                measurements={measurements}
                items={rows}
                itemKey={(d) => d.code}
                renderItem={renderDestination}
              />
            ) : (
              <MotionList>{rows.map(renderDestination)}</MotionList>
            )}
          </>
          <Presence show={!rows.length}>
            {!rows.length && (
              <div className="discovery-empty">
                <Compass size={26} />
                <p>{catalog ? '暂无匹配的目的地' : '暂无匹配的推荐'}</p>
                <small>
                  {catalog
                    ? '换个关键词，或直接点击地图。'
                    : '可以查看全球目录，或调整旅行证件与入境目的。'}
                </small>
              </div>
            )}
          </Presence>
        </ContentTransition>
      </div>
    </aside>
  );
}
