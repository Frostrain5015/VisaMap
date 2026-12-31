import React, { useState, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { Gate, Legal } from './art';
import { gateway, GatewayError } from './gateway';
import './skin.css';

function Access() {
  const [local, setLocal] = useState(false);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState(location.search.includes('authError') ? '登录未完成' : '');
  const [view, setView] = useState(null);
  const [legal, setLegal] = useState(false);
  const [retry, setRetry] = useState(false);
  useEffect(() => {
    let mounted = true;
    const open = async () => {
      try {
        const session = await gateway.session();
        if (!mounted) return;
        setLocal(session.local);
        if (!session.authenticated) return;
        const [app, snapshot] = await Promise.all([import('./app'), gateway.workspace()]);
        if (mounted) setView(<app.Work snapshotData={snapshot} />);
      } catch (e) {
        if (mounted) {
          setRetry(true);
          setError('连接失败，点击重试');
        }
      } finally {
        if (mounted) setBusy(false);
      }
    };
    void open();
    return () => {
      mounted = false;
    };
  }, []);
  useEffect(() => {
    if (!view) return;
    const check = async () => {
      try {
        if (!(await gateway.session()).authenticated) location.replace('/');
      } catch {
        /* retry when online */
      }
    };
    const visible = () => {
      if (!document.hidden) void check();
    };
    window.addEventListener('online', visible);
    document.addEventListener('visibilitychange', visible);
    return () => {
      window.removeEventListener('online', visible);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [view]);
  async function login(password) {
    if (retry) {
      location.reload();
      return;
    }
    if (!local) {
      location.assign('/oauth2/authorization/frost');
      return;
    }
    setBusy(true);
    try {
      await gateway.login(password);
    } catch (e) {
      setError(e instanceof GatewayError && e.status === 401 ? '密码有误' : '登录失败，请重试');
      setBusy(false);
    }
  }
  if (view) return view;
  return legal ? (
    <Legal close={() => setLegal(false)} />
  ) : (
    <Gate
      wait={busy}
      error={error}
      local={local && !retry}
      retry={retry}
      login={login}
      legal={() => setLegal(true)}
    />
  );
}
createRoot(document.getElementById('root')).render(<Access />);
