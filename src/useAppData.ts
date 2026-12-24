import { useEffect, useRef, useState } from 'react';
import type { AppData } from './domain';
import { parseAppData, seedData } from './domain';
import type { AccountSession } from './accountTypes';
import { AccountApiError, endSession, fetchSession, loadArchive, saveArchive } from './accountApi';
import { readLocalArchive, replaceLocalArchive, STORAGE_KEY } from './archiveStorage';
import type { LocalArchive } from './archiveStorage';

export type SyncState = 'local' | 'saving' | 'saved' | 'error';
export function useAppData(today: string) {
  const [localArchive, setLocalArchive] = useState<LocalArchive>(() => {
    try {
      return readLocalArchive(localStorage);
    } catch {
      return { status: 'unavailable', message: '无法读取浏览器档案，请检查浏览器存储权限。' };
    }
  });
  const [storageError, setStorageError] = useState(
    localArchive.status === 'unavailable' ? localArchive.message : '',
  );
  const [data, setData] = useState<AppData>(() =>
    localArchive.status === 'ready' ? localArchive.data : seedData(today),
  );
  const [session, setSession] = useState<AccountSession>({
    authenticated: false,
    configured: false,
  });
  const [loading, setLoading] = useState(true);
  const [cloudActive, setCloudActive] = useState(false);
  const [archiveLoaded, setArchiveLoaded] = useState(false);
  const [syncState, setSyncState] = useState<SyncState>('local');
  const [accountError, setAccountError] = useState('');
  const [canRetry, setCanRetry] = useState(true);
  const [busy, setBusy] = useState(false);
  const tracker = useRef({
    latest: data,
    revision: 0,
    saved: '',
    writing: false,
    blocked: false,
    csrf: '',
    active: false,
    disposed: false,
  });
  useEffect(() => {
    let cancelled = false;
    tracker.current.disposed = false;
    void (async () => {
      try {
        const auth = await fetchSession();
        if (cancelled) return;
        setSession(auth);
        if (auth.authenticated) {
          const archive = await loadArchive();
          if (cancelled) return;
          setArchiveLoaded(true);
          tracker.current.csrf = auth.csrfToken;
          if (archive.data) {
            tracker.current.saved = JSON.stringify(archive.data);
            tracker.current.revision = archive.revision;
            tracker.current.latest = archive.data;
            tracker.current.active = true;
            setData(archive.data);
            setCloudActive(true);
            setSyncState('saved');
          }
        }
      } catch (error: unknown) {
        if (!cancelled) setAccountError(error instanceof Error ? error.message : '无法加载账号');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
      tracker.current.disposed = true;
    };
  }, []);

  async function synchronize(): Promise<void> {
    const t = tracker.current;
    if (!t.active || t.writing || t.blocked || t.disposed || JSON.stringify(t.latest) === t.saved)
      return;
    const snapshot = t.latest;
    t.writing = true;
    setSyncState('saving');
    try {
      const saved = await saveArchive(snapshot, t.revision, t.csrf);
      if (t.disposed) return;
      t.revision = saved.revision;
      t.saved = JSON.stringify(snapshot);
      setAccountError('');
      setSyncState('saved');
    } catch (error: unknown) {
      if (t.disposed) return;
      t.blocked = true;
      setCanRetry(!(error instanceof AccountApiError && [401, 409].includes(error.status)));
      setAccountError(error instanceof Error ? error.message : '账号同步失败');
      setSyncState('error');
    } finally {
      t.writing = false;
      if (!t.disposed && !t.blocked && JSON.stringify(t.latest) !== t.saved) void synchronize();
    }
  }
  useEffect(() => {
    tracker.current.latest = data;
    if (loading) return;
    if (cloudActive) {
      void synchronize();
      return;
    }
    if (localArchive.status === 'unreadable') return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      setStorageError('');
    } catch {
      setStorageError('浏览器未能保存记录；离开页面前可导出备份。');
    }
  }, [data, loading, cloudActive, localArchive.status]);
  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      const t = tracker.current;
      if (t.active && JSON.stringify(t.latest) !== t.saved) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', beforeUnload);
    return () => window.removeEventListener('beforeunload', beforeUnload);
  }, []);
  const importLocalArchive = async () => {
    if (
      !session.authenticated ||
      !archiveLoaded ||
      cloudActive ||
      busy ||
      localArchive.status === 'unreadable'
    )
      return;
    setBusy(true);
    try {
      const result = await saveArchive(data, 0, session.csrfToken);
      if (!result.data) throw new Error('导入失败');
      Object.assign(tracker.current, {
        saved: JSON.stringify(result.data),
        latest: result.data,
        revision: result.revision,
        active: true,
        csrf: session.csrfToken,
        blocked: false,
      });
      setData(result.data);
      setCloudActive(true);
      setSyncState('saved');
      setAccountError('');
    } catch (error: unknown) {
      setAccountError(error instanceof Error ? error.message : '导入失败');
    } finally {
      setBusy(false);
    }
  };
  const logout = async () => {
    if (!session.authenticated || busy) return;
    if (
      tracker.current.active &&
      JSON.stringify(tracker.current.latest) !== tracker.current.saved
    ) {
      setAccountError('还有未同步的记录，请先导出备份或完成同步后再退出。');
      return;
    }
    setBusy(true);
    try {
      await endSession(session.csrfToken);
      window.location.hash = 'account';
      window.location.reload();
    } catch (error: unknown) {
      if (error instanceof AccountApiError && error.status === 401) {
        window.location.hash = 'account';
        window.location.reload();
      } else {
        setAccountError(error instanceof Error ? error.message : '退出失败');
        setBusy(false);
      }
    }
  };
  const retrySync = () => {
    tracker.current.blocked = false;
    void synchronize();
  };
  const replaceArchive = (next: AppData): boolean => {
    if (!parseAppData(next)) return false;
    if (cloudActive) {
      if (syncState !== 'saved' || busy) {
        setAccountError('请先完成当前账号档案同步，再导入备份。');
        return false;
      }
    } else {
      try {
        replaceLocalArchive(
          localStorage,
          next,
          `${new Date().toISOString()}:${crypto.randomUUID()}`,
        );
        setLocalArchive({ status: 'ready', data: next, raw: JSON.stringify(next) });
        setStorageError('');
      } catch {
        setStorageError('未能保留原档案副本，导入尚未执行。请导出原始档案并检查存储空间或权限。');
        return false;
      }
    }
    setData(next);
    return true;
  };
  return {
    data,
    setData,
    storageError,
    session,
    loading,
    cloudActive,
    archiveLoaded,
    syncState,
    archiveRevision: tracker.current.revision,
    accountError,
    canRetry,
    busy,
    importLocalArchive,
    logout,
    retrySync,
    replaceArchive,
    recoveryRaw: localArchive.status === 'unreadable' ? localArchive.raw : null,
    recoveryMessage: localArchive.status === 'unreadable' ? localArchive.message : '',
  };
}
