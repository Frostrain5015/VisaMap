/** 申根区 90/180 天滚动停留额度辅助判定函数 */
import type { Destination, Visa } from './domain';
import { resolveVisaType } from './visaTypes';

import { isSchengenCountry } from './schengenCatalog';
export { SCHENGEN_COUNTRIES, SCHENGEN_SOURCE, isSchengenCountry } from './schengenCatalog';
export function isSchengenVisa(visa: Visa): boolean {
  return visa.typeId === 'SCH:C' || visa.typeId === 'SCH:C-LTV';
}
export function visaMatchesDestination(visa: Visa, destination: Destination): boolean {
  return (
    visa.destination === destination.code ||
    visa.destination === destination.parentCode ||
    !!resolveVisaType(visa)?.shortVisitDestinations?.includes(destination.code) ||
    (isSchengenCountry(destination.code) && isSchengenVisa(visa))
  );
}
