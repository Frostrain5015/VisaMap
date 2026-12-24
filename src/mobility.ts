import type { EligibilityV2Response } from './engine/contracts';

export interface MobilitySummary {
  baselineIds: string[];
  reachableIds: string[];
  addedIds: string[];
}

/** Compare identical dates/documents/catalog; duplicates and regional subpaths count once. */
export function summarizeMobility(
  baseline: EligibilityV2Response,
  current: EligibilityV2Response,
  excluded: ReadonlySet<string>,
): MobilitySummary {
  const eligible = (response: EligibilityV2Response) =>
    new Set(
      response.results
        .filter(
          (result) =>
            !excluded.has(result.destinationId) &&
            result.paths.some((path) => path.enabled && path.state === 'eligible'),
        )
        .map((result) => result.destinationId),
    );
  const base = eligible(baseline),
    reachable = eligible(current);
  return {
    baselineIds: [...base],
    reachableIds: [...reachable],
    addedIds: [...reachable].filter((id) => !base.has(id)),
  };
}
