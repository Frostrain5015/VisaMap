import type { AppData, Visa } from './domain';
import type { ArchiveV2, Stay } from './model/v2';
import { allDestinations, findDestination } from './destinations';
import { singleEntryUsed } from './model/historyUsage';
import { resolveVisaType } from './visaTypes';
export { singleEntryUsed } from './model/historyUsage';
export function historyConsumedVisa(data: AppData, visa: Visa, today: string): boolean {
  const passport = data.passports.find((item) => item.id === visa.passportId);
  return (
    visa.entries === 'single' &&
    singleEntryUsed(data.normalized?.stays ?? [], visa.id, visa.passportId, today, undefined, {
      destinationId: visa.destination,
      typeId: resolveVisaType(visa)?.id ?? visa.typeId ?? null,
      scopeIds: visa.schengenCountries ?? null,
      documentTypeId: passport?.type ?? null,
    })
  );
}
export function exploredCountries(
  stays: readonly Stay[],
  today: string,
): { code: string; name: string; firstOn: string; lastOn: string; visits: number }[] {
  const groups = new Map<
    string,
    { code: string; name: string; firstOn: string; lastOn: string; visits: number }
  >();
  for (const stay of stays.filter(
    (s) => s.status !== 'planned' && s.kind !== 'transit' && s.entryOn <= today,
  )) {
    const d = findDestination(stay.jurisdictionId),
      code = d?.parentCode ?? stay.jurisdictionId;
    const old = groups.get(code);
    groups.set(code, {
      code,
      name: findDestination(code)?.name ?? code,
      firstOn: old && old.firstOn < stay.entryOn ? old.firstOn : stay.entryOn,
      lastOn: old && old.lastOn > stay.entryOn ? old.lastOn : stay.entryOn,
      visits: (old?.visits ?? 0) + 1,
    });
  }
  return [...groups.values()].sort((a, b) => b.lastOn.localeCompare(a.lastOn));
}
export function travelHistorySummary(archive: ArchiveV2, today: string) {
  const actual = archive.stays.filter((s) => s.status !== 'planned' && s.entryOn <= today);
  const intervals = actual
    .map(
      (s) =>
        [Date.parse(s.entryOn), Date.parse(s.exitOn > today ? today : s.exitOn)] as [
          number,
          number,
        ],
    )
    .sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const interval of intervals) {
    const previous = merged.at(-1);
    if (previous && interval[0] <= previous[1] + 86400000)
      previous[1] = Math.max(previous[1], interval[1]);
    else merged.push(interval);
  }
  const countries = exploredCountries(actual, today);
  return {
    actual,
    countries,
    days: merged.reduce((n, [a, b]) => n + (b - a) / 86400000 + 1, 0),
    regions: new Set(
      countries.map((c) => allDestinations.find((d) => d.code === c.code)?.region).filter(Boolean),
    ).size,
  };
}
