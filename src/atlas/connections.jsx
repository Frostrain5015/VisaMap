import React, { useState, useEffect } from 'react';
import { Copy, Check, Mail, Bell, Sparkles, Unplug } from 'lucide-react';
import { Brand } from './art.jsx';
import tropicFavicon from '../../public/favicon.svg';
import { gateway } from './gateway';

function useRemote(load) {
  const [data, set] = useState(null);
  const [error, fail] = useState('');
  const [busy, wait] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let active = true;
    fail('');
    load()
      .then((value) => {
        if (active) set(value);
      })
      .catch(() => {
        if (active) fail('暂时无法加载');
      });
    return () => {
      active = false;
    };
  }, [attempt]);
  async function run(fn) {
    if (busy) return;
    wait(true);
    fail('');
    try {
      await fn(set);
    } catch (e) {
      fail(e.status === 409 ? '行程已更新，请重新核对' : '操作未完成，请重试');
    } finally {
      wait(false);
    }
  }
  const feedback = error ? (
    <div role="alert" className="assistError">
      {error}{' '}
      <button className="link" type="button" onClick={() => retry((n) => n + 1)}>
        刷新
      </button>
    </div>
  ) : !data ? (
    <div className="skeleton" role="status" aria-label="正在加载">
      <i />
      <i />
      <i />
    </div>
  ) : null;
  return { data, busy, run, feedback };
}

export function Consent() {
  const { data, busy, run, feedback } = useRemote(() => gateway.get('connections/request'));
  function decide(mode) {
    run(async () => {
      const next = await gateway.post('connections/decision', { mode, nonce: data.nonce });
      location.replace(next.redirect);
    });
  }
  return (
    <main className="assistantGate">
      <section>
        {!data?.nonce && <Brand />}
        {feedback}
        {data?.nonce ? (
          <>
            <div className="consentBridge">
              <div className="consentParty">
                <img className="consentFavicon" src={tropicFavicon} alt="" />
                <b>Tropic</b>
              </div>
              <div className="consentLink" aria-hidden="true">
                <i />
              </div>
              <div className="consentParty">
                <AgentFavicon name={data.name} icon={data.icon} large />
                <b dir="auto">{data.name}</b>
              </div>
            </div>
            <h1>允许 Agent 连接到 Tropic？</h1>
            <div className="consentIdentity">
              <small dir="auto">{new URL(data.callback).host}</small>
              <small>名称与图标由客户端提供</small>
            </div>
            <small className="consentScopeHint">
              {data.readOnly ? '此连接仅请求读取权限' : '完全访问允许 Agent 直接修改行程和足迹'}
            </small>
            <div className="consentActions" aria-busy={busy}>
              <button
                type="button"
                className="consentBtn primary"
                disabled={busy}
                onClick={() => decide('read')}
              >
                允许只读
              </button>
              <button
                type="button"
                className="consentBtn secondary"
                disabled={busy || data.readOnly}
                onClick={() => decide('full')}
              >
                允许完全访问
              </button>
              <button
                type="button"
                className="consentBtn danger"
                disabled={busy}
                onClick={() => decide('deny')}
              >
                拒绝
              </button>
            </div>
          </>
        ) : (
          data && (
            <>
              <h1>连接请求已过期</h1>
              <a href="/">返回地图</a>
            </>
          )
        )}
      </section>
    </main>
  );
}

export function MailPreferences({ a }) {
  const { data, busy, run, feedback } = useRemote(() => gateway.get('mail'));
  const p = data?.preference;
  function save(changes) {
    run(async (set) =>
      set(
        await gateway.post('mail', {
          ...p,
          zone: p.enabled ? p.zone : Intl.DateTimeFormat().resolvedOptions().timeZone,
          ...changes,
        }),
      ),
    );
  }
  return (
    <div className="profileSheet">
      <div className="row notifyChannel">
        <Bell size={19} />
        <div className="grow">
          <b>站内提醒</b>
          <small>在每一站设置出发前提醒</small>
        </div>
        <span>{Object.keys(a.stopReminders).length} 站</span>
      </div>
      {feedback}
      {p && (
        <div aria-busy={busy}>
          <div className="row notifyChannel">
            <Mail size={19} />
            <div className="grow">
              <b>邮件提醒</b>
              <small>
                {!data.ready
                  ? '邮件服务暂未启用'
                  : !data.verified
                    ? '请先在 Frost ID 验证邮箱'
                    : '发送至 Frost ID 已验证邮箱'}
              </small>
            </div>
            {(p.enabled || (data.ready && data.verified)) && (
              <button
                className="link"
                type="button"
                disabled={busy}
                onClick={() => save({ enabled: !p.enabled })}
              >
                {p.enabled ? '关闭' : '开启'}
              </button>
            )}
          </div>
          {p.enabled && (
            <>
              <label className="choice">
                证件与签证到期
                <select
                  disabled={busy || !data.ready}
                  value={p.expiryDays}
                  onChange={(e) => save({ expiryDays: Number(e.target.value) })}
                >
                  {[0, 7, 30, 90, 180].map((n) => (
                    <option value={n} key={n}>
                      {n ? '提前 ' + n + ' 天' : '不提醒'}
                    </option>
                  ))}
                </select>
              </label>
              <label className="row notifyChannel">
                <span className="grow">
                  <b>行前变化</b>
                  <small>未来 30 天内的入境、支付和天气变化</small>
                </span>
                <input
                  type="checkbox"
                  disabled={busy || !data.ready}
                  checked={p.changes}
                  onChange={(e) => save({ changes: e.target.checked })}
                />
              </label>
              <small>出发提醒沿用逐站设置，按 {p.zone} 时间发送</small>
            </>
          )}
        </div>
      )}
    </div>
  );
}

async function copyText(text) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const el = document.createElement('textarea');
  el.value = text;
  el.style.position = 'fixed';
  el.style.opacity = '0';
  document.body.appendChild(el);
  el.select();
  document.execCommand('copy');
  el.remove();
}

// A logo is presentation, not a vendor identity claim. Use only the
// same-origin favicon endpoint; clients with no image use a neutral monogram.
export function AgentFavicon({ name, icon, large = false }) {
  const [broken, setBroken] = useState('');
  const source =
    typeof icon === 'string' && /^\/api\/v2\/connections\/icon\/[A-Za-z0-9_-]+$/.test(icon)
      ? icon
      : '';
  const initial = Array.from((name || 'Agent').trim())[0]?.toUpperCase() || 'A';
  return (
    <span className={'agentFavicon' + (large ? ' large' : '')} aria-hidden="true">
      {source && broken !== source ? (
        <img src={source} alt="" referrerPolicy="no-referrer" onError={() => setBroken(source)} />
      ) : (
        <span>{initial}</span>
      )}
    </span>
  );
}

function formatLastUsed(ts) {
  if (!ts) return '刚建立连接';
  const diff = Math.max(0, Date.now() - ts);
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return '刚刚活跃';
  if (mins < 60) return `${mins} 分钟前活跃`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} 小时前活跃`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} 天前活跃`;
  return new Date(ts).toLocaleDateString('zh-CN');
}

export function Connections({ a }) {
  const { data, busy, run, feedback } = useRemote(() => gateway.get('connections'));
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const url = location.origin + '/mcp';
  const promptText = `请帮我连接 Tropic 的 MCP 服务（${url}），并引导我完成 Frost ID 登录授权。`;
  const clients = data ?? [];
  function handleCopyPrompt() {
    copyText(promptText)
      .then(() => {
        setCopiedPrompt(true);
        setTimeout(() => setCopiedPrompt(false), 2400);
      })
      .catch(() => {});
  }
  function changeMode(client, mode) {
    if (mode !== 'deny' && client.mode === mode) return;
    run(async (set) => {
      const nextClients = await gateway.post('connections/' + client.id, { mode });
      set(nextClients);
      if (mode === 'deny') {
        a.notify?.light({ text: `已取消「${client.name}」的授权`, tone: 'info' });
      } else {
        a.notify?.light({
          text: `已将「${client.name}」调整为${mode === 'full' ? '完全访问' : '只读'}`,
          tone: 'success',
        });
      }
    });
  }
  return (
    <div className="profileSheet assistantPanel" aria-busy={busy}>
      {feedback}
      {data && clients.length > 0 && (
        <section className="agentSessions">
          <div className="agentSessionsHead">
            <b>当前活跃会话</b>
            <span className="agentCount">{clients.length}</span>
          </div>
          <div className="agentSessionList">
            {clients.map((c) => {
              return (
                <article className="agentSessionCard" key={c.id}>
                  <div className="agentSessionTop">
                    <AgentFavicon name={c.name} icon={c.icon} />
                    <div className="grow">
                      <div className="agentTitleRow">
                        <b dir="auto">{c.name}</b>
                      </div>
                      <div className="agentMetaRow">
                        <span>{formatLastUsed(c.lastUsed)}</span>
                      </div>
                    </div>
                  </div>
                  <div className="agentSessionControls">
                    <div className="agentPermSeg" role="group" aria-label="授权范围">
                      <button
                        type="button"
                        className={c.mode === 'read' ? 'active' : ''}
                        disabled={busy}
                        onClick={() => changeMode(c, 'read')}
                      >
                        只读
                      </button>
                      <button
                        type="button"
                        className={c.mode === 'full' ? 'active' : ''}
                        disabled={busy || c.readOnly}
                        onClick={() => changeMode(c, 'full')}
                      >
                        完全访问
                      </button>
                    </div>
                    <button
                      type="button"
                      className="agentRevokeBtn"
                      disabled={busy}
                      onClick={() => changeMode(c, 'deny')}
                    >
                      <Unplug size={14} />
                      <span>取消授权</span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}
      <div className="assistantConnect">
        <div className="assistantConnectHead">
          <Sparkles size={16} />
          <b>{clients.length ? '连接新的 Agent' : '连接 Agent'}</b>
        </div>
        <div className="assistantPromptBox">
          <p className="assistantPromptText">{promptText}</p>
          <button
            type="button"
            className={'assistantCopyBtn' + (copiedPrompt ? ' done' : '')}
            onClick={handleCopyPrompt}
          >
            {copiedPrompt ? <Check size={15} /> : <Copy size={15} />}
            <span>{copiedPrompt ? '已复制' : '复制指令'}</span>
          </button>
        </div>
        <small className="assistantHint">复制发给你的 AI 客户端，按提示登录授权即可连接。</small>
      </div>
    </div>
  );
}
