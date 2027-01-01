import { useEffect, useRef, useState } from 'react';
import { gateway, GatewayError, type Assessment, type Snapshot, type Workspace } from './gateway';

function normalizeWorkspace(state: Workspace | null, initial: Workspace): Workspace {
  if (!state) return initial;
  return {
    ...initial,
    ...state,
    journeys: state.journeys ?? [],
    visas: state.visas ?? [],
  };
}

// Only one write can be in flight. Keep the newest unsaved state, never replay a stale revision.
export function useWorkspace(snapshot: Snapshot, initial: Workspace) {
  const [state, setState] = useState(() => normalizeWorkspace(snapshot.state, initial));
  const [status, setStatus] = useState<'saved' | 'saving' | 'conflict' | 'error'>('saved');
  const revision = useRef(snapshot.revision);
  const latest = useRef(state);
  const saved = useRef(state);
  const active = useRef(false);
  const locked = useRef(false);
  async function flush() {
    if (active.current || locked.current) return;
    active.current = true;
    setStatus('saving');
    try {
      while (latest.current !== saved.current) {
        const next = latest.current;
        const ok = await gateway.save(next, revision.current);
        revision.current = ok.revision;
        saved.current = next;
      }
      setStatus('saved');
    } catch (e) {
      locked.current = e instanceof GatewayError && e.status === 409;
      setStatus(locked.current ? 'conflict' : 'error');
    } finally {
      active.current = false;
    }
  }
  function setter<K extends keyof Workspace>(key: K) {
    return (value: Workspace[K] | ((old: Workspace[K]) => Workspace[K])) => {
      setState((current) => ({
        ...current,
        [key]: typeof value === 'function' ? value(current[key]) : value,
      }));
    };
  }
  useEffect(() => {
    latest.current = state;
    if (state === saved.current) return;
    void flush();
  }, [state]);
  useEffect(() => {
    const guard = (event: BeforeUnloadEvent) => {
      if (latest.current !== saved.current) event.preventDefault();
    };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, []);
  const [evaluation, setEvaluation] = useState<{
    state: Workspace;
    result?: Assessment;
    failed?: boolean;
  }>();
  const [attempt, setAttempt] = useState(0);
  const ready = state.query.ids.every((id) => state.query.expires?.[id]);
  const same = (previous?: Workspace) =>
    previous?.query === state.query &&
    previous.facts === state.facts &&
    previous.trips === state.trips &&
    previous.line === state.line &&
    previous.visas === state.visas;
  const result = same(evaluation?.state) ? evaluation?.result : undefined;
  useEffect(() => {
    if (!ready || result || status !== 'saved' || saved.current !== state || !revision.current)
      return;
    const controller = new AbortController();
    const expected = revision.current;
    gateway
      .evaluate(expected, controller.signal)
      .then((response) => {
        if (!controller.signal.aborted && response.revision === expected)
          setEvaluation({ state, result: response });
      })
      .catch((e: unknown) => {
        if (controller.signal.aborted) return;
        if (e instanceof GatewayError && e.status === 409) {
          locked.current = true;
          setStatus('conflict');
        } else setEvaluation({ state, failed: true });
      });
    return () => controller.abort();
  }, [state, ready, status, result, attempt]);
  const failed = same(evaluation?.state) && evaluation?.failed;
  const retryEvaluation = () => {
    setEvaluation(undefined);
    setAttempt((n) => n + 1);
  };
  return { state, setter, status, retry: flush, result, failed, retryEvaluation };
}
