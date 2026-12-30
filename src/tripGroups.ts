import { daysBetween } from './domain';
import type { Stay } from './model/v2';

/** Adjacent stays with at most this many days between exit and next entry belong to one trip. */
export const MAX_TRIP_GAP_DAYS = 2;

export interface TripGroup {
  id: string;
  stays: Stay[];
  entryOn: string;
  exitOn: string;
  days: number;
  planned: boolean;
}

function groupTravelerStays(stays: readonly Stay[]): TripGroup[] {
  const sorted = [...stays].sort(
    (left, right) =>
      left.entryOn.localeCompare(right.entryOn) ||
      left.exitOn.localeCompare(right.exitOn) ||
      left.id.localeCompare(right.id),
  );
  const groups: Stay[][] = [];
  let current: Stay[] = [];
  let currentExit = '';
  let currentPlanned = false;
  const flush = () => {
    if (current.length > 0) groups.push(current);
    current = [];
  };
  sorted.forEach((stay) => {
    const planned = stay.status === 'planned';
    if (current.length === 0) {
      current = [stay];
      currentExit = stay.exitOn;
      currentPlanned = planned;
      return;
    }
    const gapDays = daysBetween(currentExit, stay.entryOn);
    if (planned === currentPlanned && gapDays <= MAX_TRIP_GAP_DAYS) {
      current.push(stay);
      if (stay.exitOn > currentExit) currentExit = stay.exitOn;
      return;
    }
    flush();
    current = [stay];
    currentExit = stay.exitOn;
    currentPlanned = planned;
  });
  flush();
  return groups.map((groupStays) => {
    const entryOn = groupStays.reduce(
      (earliest, stay) => (stay.entryOn < earliest ? stay.entryOn : earliest),
      groupStays[0].entryOn,
    );
    const exitOn = groupStays.reduce(
      (latest, stay) => (stay.exitOn > latest ? stay.exitOn : latest),
      groupStays[0].exitOn,
    );
    return {
      id: groupStays.map((stay) => stay.id).join('+'),
      stays: groupStays,
      entryOn,
      exitOn,
      days: daysBetween(entryOn, exitOn) + 1,
      planned: groupStays.every((stay) => stay.status === 'planned'),
    };
  });
}

export function groupStaysIntoTrips(stays: readonly Stay[]): TripGroup[] {
  const byTraveler = new Map<string, Stay[]>();
  for (const stay of stays) {
    const list = byTraveler.get(stay.travelerId) ?? [];
    list.push(stay);
    byTraveler.set(stay.travelerId, list);
  }
  return Array.from(byTraveler.values())
    .flatMap(groupTravelerStays)
    .sort(
      (left, right) =>
        left.entryOn.localeCompare(right.entryOn) ||
        left.exitOn.localeCompare(right.exitOn) ||
        left.id.localeCompare(right.id),
    );
}
