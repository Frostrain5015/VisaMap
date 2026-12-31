import { useEffect, useRef, useState } from 'react';
import { gateway, GatewayError, type Snapshot, type Workspace } from './gateway';

// Only one write can be in flight. Keep the newest unsaved state, never replay a stale revision.
export function useWorkspace(snapshot: Snapshot, initial: Workspace) {
  const [state, setState] = useState(snapshot.state ?? initial);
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
  return { state, setter, status, retry: flush };
}
