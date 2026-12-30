import type { ArchiveV2 } from '../../src/model/v2';
import { dateOnly, object, parseArchiveV2 } from '../../src/model/v2';
import type { EligibilityV2Response } from '../../src/engine/contracts';
import { evaluateRoutes } from '../../src/engine/evaluate';
import type { PolicyRepository } from './policies';
type DestinationTrips = Record<string, { entryOn: string; exitOn: string }>;

export type EligibilityRequest =
  | {
      mode: 'ephemeral';
      archive: ArchiveV2;
      destinationIds: string[];
      documentIds: string[];
      purposeSelection: 'specific' | 'non-tourism';
      destinationTrips?: DestinationTrips;
    }
  | {
      mode: 'account';
      destinationIds: string[];
      documentIds: string[];
      purposeSelection: 'specific' | 'non-tourism';
      trip: ArchiveV2['preferences']['trip'];
      includeAuthorizations: boolean;
      expectedRevision: number;
      destinationTrips?: DestinationTrips;
    };

function parseDestinationTrips(
  value: unknown,
  destinationIds: string[],
): DestinationTrips | undefined | null {
  if (value === undefined) return undefined;
  if (!object(value) || Array.isArray(value)) return null;
  const entries = Object.entries(value);
  if (entries.length > 300) return null;
  const result: DestinationTrips = {};
  for (const [destinationId, raw] of entries) {
    if (!destinationIds.includes(destinationId) || !object(raw) || Array.isArray(raw)) return null;
    if (!dateOnly(raw.entryOn) || !dateOnly(raw.exitOn) || raw.exitOn < raw.entryOn) return null;
    if ((Date.parse(raw.exitOn) - Date.parse(raw.entryOn)) / 86400000 > 3650) return null;
    result[destinationId] = { entryOn: raw.entryOn, exitOn: raw.exitOn };
  }
  return result;
}
const identifiers = (value: unknown, max: number): value is string[] =>
  Array.isArray(value) &&
  value.length > 0 &&
  value.length <= max &&
  new Set(value).size === value.length &&
  value.every((id: unknown) => typeof id === 'string' && id.length > 0 && id.length <= 128);
export function parseEligibilityRequest(value: unknown): EligibilityRequest | null {
  if (
    !object(value) ||
    !identifiers(value.destinationIds, 300) ||
    !identifiers(value.documentIds, 20) ||
    !['specific', 'non-tourism'].includes(String(value.purposeSelection))
  )
    return null;
  const destinationTrips = parseDestinationTrips(value.destinationTrips, value.destinationIds);
  if (destinationTrips === null) return null;
  if (value.mode === 'ephemeral') {
    const archive = parseArchiveV2(value.archive);
    if (!archive) return null;
    const span =
      (Date.parse(archive.preferences.trip.exitOn) - Date.parse(archive.preferences.trip.entryOn)) /
      86400000;
    if (span > 3650 || value.documentIds.some((id) => !archive.documents.some((d) => d.id === id)))
      return null;
    return {
      mode: 'ephemeral',
      archive,
      destinationIds: value.destinationIds,
      documentIds: value.documentIds,
      purposeSelection: value.purposeSelection as 'specific' | 'non-tourism',
      ...(destinationTrips ? { destinationTrips } : {}),
    };
  }
  if (
    value.mode !== 'account' ||
    !object(value.trip) ||
    !dateOnly(value.trip.entryOn) ||
    !dateOnly(value.trip.exitOn) ||
    value.trip.exitOn < value.trip.entryOn ||
    (Date.parse(value.trip.exitOn) - Date.parse(value.trip.entryOn)) / 86400000 > 3650 ||
    typeof value.trip.purposeId !== 'string' ||
    value.trip.purposeId.length > 128 ||
    typeof value.includeAuthorizations !== 'boolean' ||
    typeof value.expectedRevision !== 'number' ||
    !Number.isSafeInteger(value.expectedRevision) ||
    value.expectedRevision < 0
  )
    return null;
  return {
    mode: 'account',
    destinationIds: value.destinationIds,
    documentIds: value.documentIds,
    purposeSelection: value.purposeSelection as 'specific' | 'non-tourism',
    trip: {
      entryOn: value.trip.entryOn,
      exitOn: value.trip.exitOn,
      purposeId: value.trip.purposeId,
    },
    includeAuthorizations: value.includeAuthorizations,
    expectedRevision: value.expectedRevision,
    ...(destinationTrips ? { destinationTrips } : {}),
  };
}
export async function evaluateBatch(
  repository: PolicyRepository,
  archive: ArchiveV2,
  destinationIds: string[],
  documentIds: string[],
  purposeSelection: 'specific' | 'non-tourism',
  destinationTrips?: DestinationTrips,
): Promise<EligibilityV2Response> {
  const purposes =
    purposeSelection === 'non-tourism'
      ? ['business', 'study', 'work', 'residence', 'family', 'transit', 'other']
      : [archive.preferences.trip.purposeId];
  const selected = archive.documents.filter((d) => documentIds.includes(d.id));
  if (selected.length !== documentIds.length) throw new Error('Document ownership mismatch');
  const { publicationId, bundle } = await repository.scoped(
    destinationIds,
    [...new Set(selected.map((d) => d.typeId))],
    purposes,
  );
  if (destinationIds.some((id) => !bundle.destinations.some((d) => d.id === id)))
    throw new Error('Unknown destination');
  const paths = purposes.flatMap((purposeId) =>
    evaluateRoutes(
      bundle,
      {
        ...archive,
        preferences: { ...archive.preferences, trip: { ...archive.preferences.trip, purposeId } },
      },
      destinationIds,
      documentIds,
      destinationTrips,
    ).map((path) => ({ ...path, id: `${path.id}:${purposeId}`, purposeId })),
  );
  return {
    publicationId,
    engineVersion: '2.0',
    evaluatedAt: new Date().toISOString(),
    results: destinationIds.map((destinationId) => {
      const candidates = paths.filter((p) => p.destinationId === destinationId);
      return {
        destinationId,
        paths: candidates,
        suggestedPathId:
          candidates.find((p) => p.state === 'eligible' && p.enabled)?.id ??
          candidates[0]?.id ??
          null,
      };
    }),
  };
}
