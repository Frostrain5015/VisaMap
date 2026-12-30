import type { AppData } from '../domain';
import type { ArchiveV2, Stay } from './v2';
import { parseArchiveV2 } from './v2';
import { migrateArchiveV1 } from './migrate';

function sameStay(left: Stay, right: Stay): boolean {
  const comparable = (stay: Stay) =>
    JSON.stringify(
      Object.entries(stay)
        .filter(([key, value]) => key !== 'plannerTrip' && value !== undefined)
        .sort(([leftKey], [rightKey]) => leftKey.localeCompare(rightKey)),
    );
  return comparable(left) === comparable(right);
}

/** Preserve context and its exact instance links when merging a backup into an archive. */
export function mergeArchiveContext(
  current: AppData,
  incoming: AppData,
  combined: AppData,
  documentMap: Map<string, string>,
  authorizationMap: Map<string, string>,
  createId: () => string,
): ArchiveV2 {
  const result = migrateArchiveV1(combined),
    source = migrateArchiveV1(incoming),
    currentArchive = migrateArchiveV1(current);
  const currentDocIds = new Set(current.passports.map((d) => d.id));
  const uniqueId = (used: Set<string>) => {
    let id = createId();
    while (used.has(id)) id = createId();
    used.add(id);
    return id;
  };
  const travelerMap = new Map<string, string>(),
    travelerIds = new Set(result.travelers.map((t) => t.id));
  for (const traveler of source.travelers) {
    const sharedOwners = new Set(
      source.documents
        .filter(
          (d) => d.travelerId === traveler.id && currentDocIds.has(documentMap.get(d.id) ?? ''),
        )
        .map((d) => result.documents.find((p) => p.id === documentMap.get(d.id))?.travelerId)
        .filter((id) => id !== undefined),
    );
    const existing = result.travelers.find((t) => t.id === traveler.id);
    const id =
      sharedOwners.size === 1
        ? [...sharedOwners][0]
        : existing && JSON.stringify(existing) === JSON.stringify(traveler)
          ? existing.id
          : existing
            ? uniqueId(travelerIds)
            : traveler.id;
    travelerMap.set(traveler.id, id);
    if (!result.travelers.some((t) => t.id === id)) result.travelers.push({ ...traveler, id });
  }
  const docIds = new Set(result.documents.map((d) => d.id)),
    authIds = new Set(result.authorizations.map((a) => a.id));
  for (const d of source.documents) {
    const mapped = documentMap.get(d.id);
    if (mapped) {
      const index = result.documents.findIndex((p) => p.id === mapped);
      if (index >= 0 && !currentDocIds.has(mapped))
        result.documents[index] = {
          ...result.documents[index],
          travelerId: travelerMap.get(d.travelerId)!,
          issuedOn: d.issuedOn,
          validFrom: d.validFrom,
        };
      continue;
    }
    const id = docIds.has(d.id) ? uniqueId(docIds) : d.id;
    docIds.add(id);
    documentMap.set(d.id, id);
    result.documents.push({ ...d, id, travelerId: travelerMap.get(d.travelerId)! });
  }
  // Residence is linked to a document instance; copied documents need the same remap.
  for (const traveler of source.travelers) {
    const target = result.travelers.find((t) => t.id === travelerMap.get(traveler.id));
    const currentOwner = currentArchive.travelers.find((t) => t.id === target?.id);
    if (target && traveler.residenceDocumentId && !currentOwner?.residenceDocumentId)
      target.residenceDocumentId = documentMap.get(traveler.residenceDocumentId) ?? null;
  }
  for (const a of source.authorizations) {
    const mapped = authorizationMap.get(a.id);
    if (mapped) {
      const item = result.authorizations.find((p) => p.id === mapped);
      if (item)
        item.travelerId = result.documents.find((d) => d.id === item.boundDocumentId)!.travelerId;
      continue;
    }
    const id = authIds.has(a.id) ? uniqueId(authIds) : a.id;
    authIds.add(id);
    authorizationMap.set(a.id, id);
    result.authorizations.push({
      ...a,
      id,
      boundDocumentId: documentMap.get(a.boundDocumentId)!,
      travelerId: travelerMap.get(a.travelerId)!,
    });
  }
  const stayIds = new Set(result.stays.map((s) => s.id)),
    factIds = new Set(result.facts.map((f) => f.id));
  for (const stay of source.stays) {
    const item = {
      ...stay,
      travelerId: travelerMap.get(stay.travelerId)!,
      ...(stay.documentId ? { documentId: documentMap.get(stay.documentId)! } : {}),
      ...(stay.authorizationId
        ? { authorizationId: authorizationMap.get(stay.authorizationId)! }
        : {}),
    };
    const previous = result.stays.find((s) => s.id === item.id);
    if (previous && sameStay(previous, item)) continue;
    result.stays.push({ ...item, id: previous ? uniqueId(stayIds) : item.id });
    stayIds.add(item.id);
  }
  for (const f of source.facts) {
    if (f.id.startsWith('legacy-qualifier:')) continue;
    const item = {
      ...f,
      travelerId: travelerMap.get(f.travelerId)!,
      documentId: f.documentId ? documentMap.get(f.documentId)! : null,
      authorizationId: f.authorizationId ? authorizationMap.get(f.authorizationId)! : null,
    };
    const previous = result.facts.find((s) => s.id === item.id);
    if (previous && JSON.stringify(previous) === JSON.stringify(item)) continue;
    result.facts.push({ ...item, id: previous ? uniqueId(factIds) : item.id });
    factIds.add(item.id);
  }
  for (const coverage of source.historyCoverage) {
    const item = { ...coverage, travelerId: travelerMap.get(coverage.travelerId)! };
    if (!result.historyCoverage.some((c) => JSON.stringify(c) === JSON.stringify(item)))
      result.historyCoverage.push(item);
  }
  const checked = parseArchiveV2(result);
  if (!checked) throw new Error('合并后的旅行历史或证件关联无效');
  return checked;
}
