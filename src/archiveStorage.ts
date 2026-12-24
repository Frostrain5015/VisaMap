import type { AppData } from './domain';
import { parseAppData } from './domain';

export const STORAGE_KEY = 'visamap:prototype:v1';
export const RECOVERY_PREFIX = 'visamap:recovery:v1:';
export interface ArchiveStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}
export interface RecoveryStorage extends ArchiveStorage {
  readonly length: number;
  key(index: number): string | null;
}
export interface RecoveryCopy {
  key: string;
  savedAt: string;
  raw: string;
  data: AppData | null;
}

export function listRecoveryCopies(storage: RecoveryStorage): RecoveryCopy[] {
  const copies: RecoveryCopy[] = [];
  for (let index = 0; index < storage.length; index++) {
    const key = storage.key(index);
    if (!key?.startsWith(RECOVERY_PREFIX)) continue;
    const raw = storage.getItem(key);
    if (raw === null) continue;
    let data: AppData | null = null;
    try {
      const value: unknown = JSON.parse(raw);
      data = parseAppData(value);
    } catch {
      // Unreadable copies remain available for exact export.
    }
    copies.push({
      key,
      savedAt: key.slice(RECOVERY_PREFIX.length, RECOVERY_PREFIX.length + 24),
      raw,
      data,
    });
  }
  return copies.sort((left, right) => right.key.localeCompare(left.key));
}
export type LocalArchive =
  | { status: 'ready'; data: AppData; raw: string }
  | { status: 'empty' }
  | { status: 'unreadable'; raw: string; message: string }
  | { status: 'unavailable'; message: string };

export function readLocalArchive(storage: ArchiveStorage): LocalArchive {
  let raw: string | null;
  try {
    raw = storage.getItem(STORAGE_KEY);
  } catch {
    return { status: 'unavailable', message: '无法读取浏览器档案，请检查浏览器存储权限。' };
  }
  if (raw === null) return { status: 'empty' };
  try {
    const value: unknown = JSON.parse(raw);
    const data = parseAppData(value);
    if (data) return { status: 'ready', data, raw };
  } catch {
    // Preserve the exact bytes even when the JSON itself cannot be parsed.
  }
  return {
    status: 'unreadable',
    raw,
    message: '本地档案无法识别，原始内容已保留。请导入有效备份，或保留副本后恢复示例档案。',
  };
}

// Write the recovery copy first. If either write fails, callers keep recovery mode active.
export function replaceLocalArchive(
  storage: ArchiveStorage,
  data: AppData,
  recoveryId: string,
): void {
  const raw = storage.getItem(STORAGE_KEY);
  if (raw !== null) storage.setItem(`${RECOVERY_PREFIX}${recoveryId}`, raw);
  storage.setItem(STORAGE_KEY, JSON.stringify(data));
}
