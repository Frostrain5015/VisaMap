import type { Stay } from './v2';

/** Historical entry consumption is derived, so correcting history restores the result. */
export function singleEntryUsed(
  stays: readonly Stay[],
  authorizationId: string,
  documentId: string,
  on: string,
  before?: string,
): boolean {
  return stays.some(
    (s) =>
      s.authorizationId === authorizationId &&
      s.documentId === documentId &&
      s.usesAuthorizationEntry === true &&
      s.status !== 'planned' &&
      s.entryOn <= on &&
      (!before || s.entryOn < before),
  );
}
