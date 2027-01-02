/** 旧版地图图例顺序与常驻国旗集合定义（保留用于回归测试） */
import type { AccessStatus } from './domain';

export const MAP_LEGEND_ORDER = [
  'free',
  'eta',
  'arrival',
  'required',
  'permit',
  'unknown',
] as const;
// Product selection for the prototype, not a statistical popularity ranking.
export const PRIORITY_FLAG_CODES = new Set([
  'CN',
  'US',
  'CA',
  'RU',
  'BR',
  'IN',
  'AU',
  'GB',
  'FR',
  'DE',
  'IT',
  'ES',
  'JP',
  'KR',
  'KR-49',
  'SG',
  'TH',
  'MY',
  'ID',
  'VN',
  'VN-PQ',
  'PH',
  'HK',
  'MO',
  'TW',
  'NZ',
  'AE',
  'TR',
  'EG',
  'ZA',
  'CH',
  'GR',
  'PT',
  'MA',
  'MX',
]);
export function isPersistentFlag(code: string, status: AccessStatus, tourism = true): boolean {
  return tourism
    ? PRIORITY_FLAG_CODES.has(code) || status === 'owned'
    : ['home', 'study', 'work', 'business', 'visit'].includes(status);
}
