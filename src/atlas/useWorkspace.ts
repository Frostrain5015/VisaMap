/**
 * 工作区状态同步 Hook：负责将用户数据（证件、签证、行程、收藏、常住地）
 * 规范化后与后端持久化同步，并维持单飞写入队列防止旧版本覆盖新状态。
 */
import { useEffect, useRef, useState } from 'react';
import { gateway, GatewayError, type Assessment, type Snapshot, type Workspace } from './gateway';

// 已退役的旧版证件 ID，在加载工作区时统一剔除
const LEGACY_DOC_IDS = new Set(['passport-hk', 'permit-tw']);
// 旧版默认行程分组 ID，统一归一化为无分组（null）
const LEGACY_DEFAULT_TRIP_ID = 'default-trip';

/** 将旧版拆分的 Visa / Mastercard 支付工具合并为统一项并去重 */
function normalizeTools(tools: string[] | undefined): string[] {
  if (!tools?.length) return [];
  const out: string[] = [];
  for (const item of tools) {
    const mapped = item === 'Visa' || item === 'Mastercard' ? 'Visa / Mastercard' : item;
    if (!out.includes(mapped)) out.push(mapped);
  }
  return out;
}

/** 规范化服务端返回的工作区快照，集中清洗旧版证件、默认分组与退役签证类型 */
export function normalizeWorkspace(state: Workspace | null, initial: Workspace): Workspace {
  if (!state) return initial;
  const rawIds = (state.query?.ids ?? initial.query.ids).filter((id) => !LEGACY_DOC_IDS.has(id));
  const ids = rawIds.includes('id-cn') ? rawIds : ['id-cn', ...rawIds];
  return {
    ...initial,
    ...state,
    query: {
      ...initial.query,
      ...state.query,
      ids: ids.length ? ids : initial.query.ids,
    },
    tools: normalizeTools(state.tools),
    journeys: (state.journeys ?? []).filter((j) => j.id !== LEGACY_DEFAULT_TRIP_ID),
    line: (state.line ?? []).map((stop) =>
      stop.tripId === LEGACY_DEFAULT_TRIP_ID ? { ...stop, tripId: undefined } : stop,
    ),
    visas: (state.visas ?? []).filter(
      (v) => !LEGACY_DOC_IDS.has(v.boundDocumentId) && v.typeId !== 'TW:DIRECT-PERMIT',
    ),
    homeCityId: state.homeCityId ?? null,
  };
}

/** 判断当前工作区的国际证件是否已具备有效期，从而可向后端拉取入境评估 */
export function isEvaluationReady(state: Workspace): boolean {
  const intlIds = state.query.ids.filter((id) => id !== 'id-cn');
  return intlIds.length > 0 && intlIds.every((id) => Boolean(state.query.expires?.[id]));
}

// 同一时刻仅允许一个写入请求在途；本地持续保留最新未落盘状态，绝不回放过期 revision
export function useWorkspace(
  snapshot: Snapshot,
  initial: Workspace,
  initialEvaluation?: Assessment | null,
) {
  const [state, setState] = useState(() => normalizeWorkspace(snapshot.state, initial));
  const [status, setStatus] = useState<'saved' | 'saving' | 'conflict' | 'error'>('saved');
  const revision = useRef(snapshot.revision);
  const latest = useRef(state);
  const saved = useRef(state);
  const active = useRef(false);
  const locked = useRef(false);
  const localGeneration = useRef(0);
  const localEditPending = useRef(false);
  const favoriteWrites = useRef(0);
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
  const favQueue = useRef<Promise<void>>(Promise.resolve());
  function toggleFavorite(itemKey: string): boolean {
    localGeneration.current++;
    favoriteWrites.current++;
    const currentlyStarred = latest.current.favs.includes(itemKey);
    const nextStarred = !currentlyStarred;
    const nextFavs = nextStarred
      ? [...latest.current.favs, itemKey]
      : latest.current.favs.filter((k) => k !== itemKey);
    const wasClean = latest.current === saved.current;
    const updated = { ...latest.current, favs: nextFavs };
    latest.current = updated;
    if (wasClean) {
      saved.current = updated;
    } else {
      saved.current = { ...saved.current, favs: nextFavs };
    }
    setState(updated);
    favQueue.current = favQueue.current
      .then(() => gateway.setFavorite(itemKey, nextStarred))
      .then(() => {})
      .catch(() => {
        setStatus('error');
      })
      .finally(() => {
        favoriteWrites.current--;
      });
    return nextStarred;
  }

  function setter<K extends keyof Workspace>(key: K) {
    return (value: Workspace[K] | ((old: Workspace[K]) => Workspace[K])) => {
      localGeneration.current++;
      localEditPending.current = true;
      setState((current) => ({
        ...current,
        [key]: typeof value === 'function' ? value(current[key]) : value,
      }));
    };
  }
  useEffect(() => {
    latest.current = state;
    localEditPending.current = false;
    if (state === saved.current) return;
    void flush();
  }, [state]);
  // Full-access Agent writes are already committed on the server. Adopt them
  // silently on focus and periodically while visible, but never replace a local edit
  // or an in-flight save. The workspace revision still protects concurrent writes.
  useEffect(() => {
    let alive = true;
    let checking = false;
    const clean = () =>
      !active.current &&
      !localEditPending.current &&
      favoriteWrites.current === 0 &&
      latest.current === saved.current;
    const pull = async () => {
      if (!alive || checking || document.visibilityState === 'hidden' || !clean()) return;
      const expected = revision.current;
      const generation = localGeneration.current;
      checking = true;
      try {
        const remote = await gateway.workspace();
        if (
          !alive ||
          !clean() ||
          revision.current !== expected ||
          localGeneration.current !== generation ||
          remote.revision <= expected
        )
          return;
        const next = normalizeWorkspace(remote.state, initial);
        revision.current = remote.revision;
        latest.current = next;
        saved.current = next;
        locked.current = false;
        setState(next);
        setStatus('saved');
        setEvaluation(undefined);
      } catch {
        // An unavailable background check must not interrupt the user's own work.
      } finally {
        checking = false;
      }
    };
    const check = () => void pull();
    const timer = window.setInterval(check, 10000);
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      alive = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, [initial]);
  useEffect(() => {
    const guard = (event: BeforeUnloadEvent) => {
      if (latest.current !== saved.current) event.preventDefault();
    };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, []);
  const [evaluation, setEvaluation] = useState<
    | {
        state: Workspace;
        result?: Assessment;
        failed?: boolean;
      }
    | undefined
  >(() =>
    initialEvaluation && initialEvaluation.revision === snapshot.revision
      ? { state, result: initialEvaluation }
      : undefined,
  );
  const [attempt, setAttempt] = useState(0);
  const ready = isEvaluationReady(state);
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
  return {
    state,
    setter,
    toggleFavorite,
    status,
    retry: flush,
    result,
    failed,
    retryEvaluation,
  };
}
