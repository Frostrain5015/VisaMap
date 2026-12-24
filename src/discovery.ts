import type { ArchiveV2 } from './model/v2';
import type { DiscoverySeed, EvaluatedPath, PolicyBundle } from './engine/contracts';

export interface DestinationRecommendation {
  destinationId: string;
  category: 'repeat' | 'popular' | 'scenic' | 'available';
  reason: string;
  description: string;
  visits: number;
  source?: Pick<DiscoverySeed, 'sourceTitle' | 'sourceUrl' | 'reviewedOn'>;
}
/** Shared deterministic ranking. Discovery never grants or overrides entry eligibility. */
export function recommendDestinations(
  bundle: PolicyBundle,
  archive: ArchiveV2,
  documentIds: readonly string[],
  paths: readonly EvaluatedPath[],
  today: string,
  limit = 18,
): DestinationRecommendation[] {
  const documents = archive.documents.filter(
    (d) => documentIds.includes(d.id) && d.state === 'active',
  );
  if (!documents.length) return [];
  const travelerIds = new Set(documents.map((d) => d.travelerId));
  const applicable = new Set(
    paths
      .filter(
        (p) =>
          documentIds.includes(p.documentId) &&
          !p.conditions.some(
            (c) => c.code === 'document.applicable' && c.state === 'not_applicable',
          ),
      )
      .map((p) => p.destinationId),
  );
  const eligible = new Set(
    paths.filter((p) => p.enabled && p.state === 'eligible').map((p) => p.destinationId),
  );
  const domestic = new Set(paths.filter((p) => p.kind === 'domestic').map((p) => p.destinationId));
  const destinations = new Map(bundle.destinations.map((d) => [d.id, d]));
  const acceptable = (id: string) =>
    destinations.has(id) && applicable.has(id) && !domestic.has(id);
  if (archive.preferences.trip.purposeId !== 'tourism')
    return [...eligible]
      .filter(acceptable)
      .slice(0, limit)
      .map((destinationId) => ({
        destinationId,
        category: 'available',
        reason: '已有适用的非旅游入境路径',
        description: '查看证件组合与具体要求',
        visits: 0,
      }));
  const arrivals = new Map<string, Set<string>>();
  for (const s of archive.stays) {
    if (
      !travelerIds.has(s.travelerId) ||
      s.status === 'planned' ||
      s.kind === 'transit' ||
      s.entryOn > today
    )
      continue;
    const id = destinations.get(s.jurisdictionId)?.parentId ?? s.jurisdictionId;
    const set = arrivals.get(id) ?? new Set<string>();
    set.add(`${s.travelerId}:${s.entryOn}`);
    arrivals.set(id, set);
  }
  const repeat = [...arrivals]
    .filter(([id, visits]) => visits.size >= 2 && acceptable(id))
    .sort((a, b) => b[1].size - a[1].size || a[0].localeCompare(b[0]))
    .map(([destinationId, visits]): DestinationRecommendation => ({
      destinationId,
      category: 'repeat',
      reason: `你曾到访 ${visits.size} 次`,
      description: '熟悉的地方，也许还有新的风景',
      visits: visits.size,
    }));
  const seeds = (bundle.discovery ?? []).filter(
    (s) =>
      acceptable(s.destinationId) &&
      (!s.documentTypeIds.length || documents.some((d) => s.documentTypeIds.includes(d.typeId))),
  );
  const make = (category: DiscoverySeed['category']) =>
    seeds
      .filter((s) => s.category === category)
      .sort(
        (a, b) =>
          (category === 'scenic'
            ? Number(arrivals.has(a.destinationId)) - Number(arrivals.has(b.destinationId))
            : 0) ||
          b.weight - a.weight ||
          a.id.localeCompare(b.id),
      )
      .map((s): DestinationRecommendation => ({
        destinationId: s.destinationId,
        category,
        reason: category === 'popular' ? '出境热门' : '小众风景精选',
        description: s.description,
        visits: arrivals.get(s.destinationId)?.size ?? 0,
        source: { sourceTitle: s.sourceTitle, sourceUrl: s.sourceUrl, reviewedOn: s.reviewedOn },
      }));
  // Scenic recommendations are temporarily disabled; keep the source catalog for later review.
  const queues = [repeat, make('popular')];
  const result: DestinationRecommendation[] = [],
    seen = new Set<string>();
  while (queues.some((q) => q.length) && result.length < limit)
    for (const queue of queues) {
      let item = queue.shift();
      while (item && seen.has(item.destinationId)) item = queue.shift();
      if (item && result.length < limit) {
        result.push(item);
        seen.add(item.destinationId);
      }
    }
  return result;
}
