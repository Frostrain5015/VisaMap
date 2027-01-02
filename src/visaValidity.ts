/** 签证推荐有效期与最晚首入境日计算辅助工具 */
import { addDays, addMonths, dateValue } from './domain';
import type { EntryCount } from './domain';
import type { VisaType } from './visaTypes';

export function suggestedInitialEntryDeadline(
  type: VisaType | undefined,
  startsOn: string,
): string | null {
  return type?.initialEntryMonths && Number.isFinite(dateValue(startsOn))
    ? addMonths(startsOn, type.initialEntryMonths)
    : null;
}

export function suggestedVisaExpiry(
  type: VisaType | undefined,
  startsOn: string,
  entries: EntryCount,
): string | null {
  const validity =
    type?.validitySuggestion ?? (entries === 'single' ? type?.singleEntryValidity : undefined);
  if (!validity || !Number.isFinite(dateValue(startsOn))) return null;
  return 'months' in validity
    ? addMonths(startsOn, validity.months)
    : addDays(startsOn, validity.days);
}
