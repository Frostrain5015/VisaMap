/** 从工作区快照构建评估输入并批量计算全部目的地资格的基准入口 */
import { evaluateRoutes } from './evaluate';
import type { EligibilityV2Response, PolicyBundle } from '../../src/engine/contracts';
import type { ArchiveV2 } from '../../src/model/v2';
export function calculateSnapshot(
  bundle: PolicyBundle,
  archive: ArchiveV2,
  destinationIds: string[],
  documentIds: string[],
): EligibilityV2Response {
  const purposes =
    archive.preferences.trip.purposeId === 'other'
      ? ['business', 'study', 'work', 'residence', 'family', 'transit', 'other']
      : [archive.preferences.trip.purposeId];
  const paths = purposes.flatMap((purposeId) =>
    evaluateRoutes(
      bundle,
      {
        ...archive,
        preferences: {
          ...archive.preferences,
          includeAuthorizations:
            purposeId !== 'tourism' || archive.preferences.includeAuthorizations,
          trip: { ...archive.preferences.trip, purposeId },
        },
      },
      destinationIds,
      documentIds,
    ).map((p) => ({ ...p, id: p.id + ':' + purposeId, purposeId })),
  );
  return {
    publicationId: 'local-preview',
    engineVersion: '2.0',
    evaluatedAt: new Date().toISOString(),
    results: destinationIds.map((destinationId) => {
      const items = paths.filter((p) => p.destinationId === destinationId);
      return {
        destinationId,
        paths: items,
        suggestedPathId: items.find((p) => p.state === 'eligible' && p.enabled)?.id ?? null,
      };
    }),
  };
}
