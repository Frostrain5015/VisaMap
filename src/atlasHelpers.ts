/** 前端通用状态配色表（STATUS）与 UTC 零依赖日期加减/差值工具 */
import type { AccessStatus } from './domain';

export const STATUS: Record<AccessStatus, { label: string; color: string; ink: string }> = {
  study: { label: '留学签证可用', color: '#dddaf5', ink: '#7562ad' },
  work: { label: '工作签证可用', color: '#d2e3f5', ink: '#426b94' },
  business: { label: '商务签证可用', color: '#f8e3b8', ink: '#946a1f' },
  visit: { label: '访问签证可用', color: '#cbe7d8', ink: '#2f775f' },
  free: { label: '免签', color: '#cbe7d8', ink: '#2f775f' },
  owned: { label: '已有签证可用', color: '#cbe7d8', ink: '#2f775f' },
  arrival: { label: '可办理落地签', color: '#d2e3f5', ink: '#426b94' },
  evisa: { label: '需提前办理签证', color: '#f1d9d8', ink: '#ad6264' },
  eta: { label: '需电子旅行授权', color: '#e5d8f2', ink: '#825aa7' },
  required: { label: '需提前办理签证', color: '#f1d9d8', ink: '#ad6264' },
  permit: { label: '需专用通行证 / 许可', color: '#f8e3b8', ink: '#946a1f' },
  unknown: { label: '待确认 / 未覆盖', color: '#e5edf0', ink: '#7b919e' },
  home: { label: '护照签发地', color: '#edf1e6', ink: '#74806a' },
};

const DAY = 86_400_000;

export function dateValue(value: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN;
  const timestamp = Date.parse(`${value}T00:00:00Z`);
  if (!Number.isFinite(timestamp)) return NaN;
  return new Date(timestamp).toISOString().slice(0, 10) === value ? timestamp : NaN;
}

export function addDays(value: string, days: number): string {
  return new Date(dateValue(value) + days * DAY).toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((dateValue(to) - dateValue(from)) / DAY);
}
