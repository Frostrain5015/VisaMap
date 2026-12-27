import { useSyncExternalStore } from 'react';
import { EMPTY_REFERENCE_DATA, fetchReferenceData } from './referenceData';
import type { ReferenceData } from './referenceData';

interface ReferenceState {
  status: 'idle' | 'loading' | 'ready' | 'error';
  data: ReferenceData;
}

let state: ReferenceState = { status: 'idle', data: EMPTY_REFERENCE_DATA };
const listeners = new Set<() => void>();

function start(): void {
  if (state.status !== 'idle') return;
  state = { status: 'loading', data: EMPTY_REFERENCE_DATA };
  fetchReferenceData()
    .then((data) => {
      state = { status: 'ready', data };
      listeners.forEach((listener) => listener());
    })
    .catch(() => {
      state = { status: 'error', data: EMPTY_REFERENCE_DATA };
      listeners.forEach((listener) => listener());
    });
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  start();
  return () => {
    listeners.delete(listener);
  };
}

/** Shared, lazily loaded reference data (country profiles, flights, emergency numbers). */
export function useReferenceData(): ReferenceState {
  return useSyncExternalStore(
    subscribe,
    () => state,
    () => state,
  );
}
