import React, { useState, useEffect } from 'react';
import { Copy, Check, Mail, Bell, Sparkles, Unplug } from 'lucide-react';
import { Brand } from './art.jsx';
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
  const clientInfo = data?.nonce ? detectAgentClient(data.name, new URL(data.callback).host) : null;
  function decide(mode) {
    run(async () => {
      const next = await gateway.post('connections/decision', { mode, nonce: data.nonce });
      location.replace(next.redirect);
    });
  }
  return (
    <main className="assistantGate">
      <section>
        <Brand />
        {feedback}
        {data?.nonce ? (
          clientInfo?.supported ? (
            <>
              <h1>允许此 Agent 连接到 Tropic？</h1>
              <div className="consentClient">
                <span className={'agentBadge kind-' + clientInfo.key} aria-hidden="true">
                  <AgentLogo kind={clientInfo.key} />
                </span>
                <div>
                  <b dir="auto">{clientInfo.label}</b>
                  <small>
                    {data.name && data.name.toLowerCase() !== clientInfo.label.toLowerCase()
                      ? `${data.name} (${new URL(data.callback).host})`
                      : new URL(data.callback).host}
                  </small>
                </div>
              </div>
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
                  disabled={busy}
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
            <>
              <h1>已拒绝自建客户端连接</h1>
              <small>
                当前仅支持官方大模型客户端连接 Tropic 回归线，已拦截来自「
                {data.name || '未知客户端'}」的授权请求。
              </small>
              <div className="consentActions" aria-busy={busy}>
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
          )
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

function Route({ items, removed = false }) {
  return items.map((t) => (
    <div key={t.id} className={'draftStop' + (removed ? ' old' : '')}>
      <b>{t.city}</b>
      <time>
        {t.start} — {t.end}
      </time>
    </div>
  ));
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

/**
 * 受支持的官方大模型客户端白名单与母公司归属映射：
 * 各家 Personal Agent 统一归属母公司显示（例如 Dot、Codex 归属 ChatGPT）。
 */
const AGENT_CLIENTS = [
  { key: 'chatgpt', match: /chatgpt|openai|\bcodex\b|\bdot\b/i, label: 'ChatGPT' },
  { key: 'claude', match: /claude|anthropic/i, label: 'Claude' },
  { key: 'antigravity', match: /antigravity/i, label: 'Google Antigravity' },
  { key: 'gemini', match: /gemini|\bgoogle\b/i, label: 'Gemini' },
  { key: 'workbuddy', match: /work\s*[-_]?buddy/i, label: 'WorkBuddy' },
  { key: 'deepseek', match: /deepseek|\bharness\b/i, label: 'DeepSeek Harness' },
  { key: 'qwen', match: /qwen|qianwen|tongyi|千问|通义/i, label: '千问办公' },
  { key: 'qoder', match: /qoder/i, label: 'Qoder' },
  { key: 'zcode', match: /z\s*[-_]?code|zhipu|chatglm|智谱/i, label: 'ZCode' },
  { key: 'cursor', match: /cursor/i, label: 'Cursor' },
  { key: 'windsurf', match: /windsurf|codeium/i, label: 'Windsurf' },
  { key: 'vscode', match: /vscode|visual\s*studio|copilot/i, label: 'VS Code' },
  { key: 'cherry', match: /cherry/i, label: 'Cherry Studio' },
];

/** 依据 OAuth 注册名与回调域名识别受支持的官方大模型客户端及其母公司归属 */
function detectAgentClient(name = '', host = '') {
  const haystack = `${name} ${host}`;
  const matched = AGENT_CLIENTS.find((item) => item.match.test(haystack));
  const isLocal = /^(localhost|127\.0\.0\.1|\[::1\])$/i.test(host);
  if (matched) return { ...matched, isLocal, supported: true };
  return {
    key: 'generic',
    label: '未受支持的客户端',
    isLocal,
    supported: false,
  };
}

/** 常见官方大模型客户端矢量 Logo */
function AgentLogo({ kind }) {
  const uid = React.useId().replace(/[^a-z0-9]/gi, '');
  if (kind === 'chatgpt') {
    return (
      <svg viewBox="0 0 24 24" width="21" height="21" fill="currentColor" aria-hidden="true">
        <path d="M22.28 9.82a5.98 5.98 0 0 0-.52-4.91 6.05 6.05 0 0 0-6.51-2.9A6.07 6.07 0 0 0 4.98 4.18a5.98 5.98 0 0 0-4 2.9 6.05 6.05 0 0 0 .74 7.1 5.98 5.98 0 0 0 .51 4.91 6.05 6.05 0 0 0 6.51 2.9 5.98 5.98 0 0 0 4.5 2.01 6.06 6.06 0 0 0 5.77-4.21 5.99 5.99 0 0 0 4-2.9 6.06 6.06 0 0 0-.73-7.07Zm-9.02 12.6a4.48 4.48 0 0 1-2.88-1.04l.14-.08 4.78-2.76a.8.8 0 0 0 .39-.68v-6.74l2.02 1.17a.07.07 0 0 1 .04.05v5.58a4.5 4.5 0 0 1-4.49 4.5Zm-9.66-4.13a4.47 4.47 0 0 1-.54-3.01l.14.09 4.78 2.76a.77.77 0 0 0 .78 0l5.84-3.37v2.33a.08.08 0 0 1-.03.06l-4.84 2.79a4.5 4.5 0 0 1-6.13-1.65ZM2.34 7.9a4.49 4.49 0 0 1 2.37-1.97V11.6a.77.77 0 0 0 .39.68l5.81 3.35-2.02 1.17a.08.08 0 0 1-.07 0l-4.83-2.79A4.5 4.5 0 0 1 2.34 7.9Zm16.6 3.86-5.84-3.37 2.02-1.16a.08.08 0 0 1 .07 0l4.83 2.79a4.49 4.49 0 0 1-.68 8.1v-5.68a.79.79 0 0 0-.4-.68Zm2.01-3.02-.14-.09-4.77-2.78a.78.78 0 0 0-.79 0L9.41 9.23V6.9a.07.07 0 0 1 .03-.06l4.83-2.79a4.5 4.5 0 0 1 6.68 4.66ZM8.31 12.86l-2.02-1.16a.08.08 0 0 1-.04-.06V6.07a4.5 4.5 0 0 1 7.38-3.45l-.14.08-4.78 2.76a.8.8 0 0 0-.4.68Zm1.1-2.37 2.6-1.5 2.6 1.5v3l-2.6 1.5-2.6-1.5Z" />
      </svg>
    );
  }
  if (kind === 'claude') {
    return (
      <svg viewBox="0 0 24 24" width="21" height="21" fill="none" aria-hidden="true">
        <g stroke="#D97757" strokeWidth="2.1" strokeLinecap="round">
          <line x1="12" y1="3" x2="12" y2="21" />
          <line x1="3" y1="12" x2="21" y2="12" />
          <line x1="5.6" y1="5.6" x2="18.4" y2="18.4" />
          <line x1="18.4" y1="5.6" x2="5.6" y2="18.4" />
          <line x1="8.5" y1="3.7" x2="15.5" y2="20.3" />
          <line x1="20.3" y1="8.5" x2="3.7" y2="15.5" />
        </g>
        <circle cx="12" cy="12" r="2.2" fill="#D97757" />
      </svg>
    );
  }
  if (kind === 'gemini') {
    const grad = 'gem-' + uid;
    return (
      <svg viewBox="0 0 24 24" width="21" height="21" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id={grad} x1="3" y1="3" x2="21" y2="21" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#4285F4" />
            <stop offset="55%" stopColor="#7B61FF" />
            <stop offset="100%" stopColor="#D96570" />
          </linearGradient>
        </defs>
        <path
          d="M12 2.2C12.7 7.6 16.4 11.3 21.8 12C16.4 12.7 12.7 16.4 12 21.8C11.3 16.4 7.6 12.7 2.2 12C7.6 11.3 11.3 7.6 12 2.2Z"
          fill={'url(#' + grad + ')'}
        />
      </svg>
    );
  }
  if (kind === 'antigravity') {
    const grad = 'agy-' + uid;
    return (
      <svg viewBox="0 0 24 24" width="21" height="21" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id={grad} x1="4" y1="20" x2="20" y2="4" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#EA4335" />
            <stop offset="35%" stopColor="#FBBC05" />
            <stop offset="68%" stopColor="#34A853" />
            <stop offset="100%" stopColor="#4285F4" />
          </linearGradient>
        </defs>
        <path
          d="M5.2 19.2C7.6 10.6 9.9 4.6 12 4.6C14.1 4.6 16.4 10.6 18.8 19.2"
          stroke={'url(#' + grad + ')'}
          strokeWidth="2.8"
          strokeLinecap="round"
        />
        <path
          d="M7.6 14.5C9.6 12.9 14.4 12.9 16.4 14.5"
          stroke={'url(#' + grad + ')'}
          strokeWidth="2.2"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  if (kind === 'workbuddy') {
    const grad = 'wb-' + uid;
    return (
      <svg viewBox="0 0 24 24" width="21" height="21" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id={grad} x1="3" y1="4" x2="21" y2="20" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#1677FF" />
            <stop offset="100%" stopColor="#36CFC9" />
          </linearGradient>
        </defs>
        <rect x="2.5" y="2.5" width="19" height="19" rx="5.5" fill={'url(#' + grad + ')'} />
        <path
          d="M6.4 8.6L8.7 15.6L12 10.2L15.3 15.6L17.6 8.6"
          stroke="#fff"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (kind === 'deepseek') {
    return (
      <svg viewBox="0 0 24 24" width="21" height="21" fill="none" aria-hidden="true">
        <path
          d="M3.4 13.6C3.4 8.9 7.2 5.4 12.2 5.4C15.8 5.4 18.7 7.3 20.4 10.1C18.9 10.4 17.7 11.2 17.2 12.4C18.5 12.5 19.8 12.1 21 11.4C20.5 15.9 16.9 19 12 19C7.1 19 3.4 16.7 3.4 13.6Z"
          fill="#4D6BFE"
        />
        <circle cx="9.6" cy="11.2" r="1.25" fill="#fff" />
        <path
          d="M7.8 14.9C9.4 15.8 12.1 16 14.4 15.1"
          stroke="#fff"
          strokeWidth="1.4"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  if (kind === 'qwen') {
    const grad = 'qw-' + uid;
    return (
      <svg viewBox="0 0 24 24" width="21" height="21" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id={grad} x1="3" y1="3" x2="21" y2="21" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#615CED" />
            <stop offset="100%" stopColor="#9B6BFF" />
          </linearGradient>
        </defs>
        <path
          d="M12 2.8L19.8 7.3V16.7L12 21.2L4.2 16.7V7.3L12 2.8Z"
          stroke={'url(#' + grad + ')'}
          strokeWidth="2.1"
          strokeLinejoin="round"
        />
        <path d="M12 6.8L16.3 9.3V14.7L12 17.2L7.7 14.7V9.3L12 6.8Z" fill={'url(#' + grad + ')'} />
        <path d="M14.4 14.4L18.2 18.2" stroke="#615CED" strokeWidth="2.1" strokeLinecap="round" />
      </svg>
    );
  }
  if (kind === 'qoder') {
    const grad = 'qd-' + uid;
    return (
      <svg viewBox="0 0 24 24" width="21" height="21" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id={grad} x1="3" y1="3" x2="21" y2="21" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#0EA57A" />
            <stop offset="100%" stopColor="#14B8A6" />
          </linearGradient>
        </defs>
        <circle cx="11.5" cy="11.5" r="7.2" stroke={'url(#' + grad + ')'} strokeWidth="2.6" />
        <path d="M15.8 15.8L20.2 20.2" stroke="#0E3342" strokeWidth="2.6" strokeLinecap="round" />
        <circle cx="11.5" cy="11.5" r="2.2" fill={'url(#' + grad + ')'} />
      </svg>
    );
  }
  if (kind === 'zcode') {
    const grad = 'zc-' + uid;
    return (
      <svg viewBox="0 0 24 24" width="21" height="21" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id={grad} x1="3" y1="3" x2="21" y2="21" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#2F54EB" />
            <stop offset="100%" stopColor="#722ED1" />
          </linearGradient>
        </defs>
        <rect x="2.5" y="2.5" width="19" height="19" rx="5.5" fill={'url(#' + grad + ')'} />
        <path
          d="M7.5 8H16.5L7.5 16H16.5"
          stroke="#fff"
          strokeWidth="2.3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" width="19" height="19" fill="none" aria-hidden="true">
      <rect x="4" y="6" width="16" height="12" rx="4" stroke="#0e3342" strokeWidth="1.8" />
      <circle cx="9.5" cy="12" r="1.4" fill="#0e765f" />
      <circle cx="14.5" cy="12" r="1.4" fill="#0e765f" />
      <path d="M12 3V6" stroke="#0e3342" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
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

export function Connections({ a, Locator }) {
  const { data, busy, run, feedback } = useRemote(() =>
    Promise.all([gateway.get('connections'), gateway.get('drafts')]),
  );
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const url = location.origin + '/mcp';
  const promptText = `请帮我连接 Tropic 的 MCP 服务（${url}），并引导我完成 Frost ID 登录授权。`;
  const [clients, drafts] = data ?? [[], []];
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
      const nextDrafts = await gateway.get('drafts');
      set([nextClients, nextDrafts]);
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
  function decide(d, action) {
    run(async (set) => {
      await gateway.post('drafts/' + d.id + '/' + action, {});
      if (action === 'approve') location.replace('/');
      else set([clients, drafts.filter((x) => x.id !== d.id)]);
    });
  }
  return (
    <div className="profileSheet assistantPanel" aria-busy={busy}>
      {feedback}
      {drafts.map((d) => (
        <section key={d.id} className="tripDraft">
          <h3>{d.name || (d.history ? '补录足迹' : '行程变更')}</h3>
          {d.stale ? (
            <small>草案已过期，请重新生成</small>
          ) : (
            <>
              {d.after.length > 0 && (
                <div className="draftMap">
                  <Locator t={d.after[0]} route={d.after} />
                </div>
              )}
              {d.before.length > 0 && (
                <>
                  <small>原计划</small>
                  <Route items={d.before} removed />
                </>
              )}
              <small>{d.history ? '已走过' : d.after.length ? '新计划' : '移除以上站点'}</small>
              <Route items={d.after} />
            </>
          )}
          <div className="draftActions">
            <button
              className="light"
              type="button"
              disabled={busy}
              onClick={() => decide(d, 'reject')}
            >
              忽略
            </button>
            {!d.stale && (
              <button
                className="primary"
                type="button"
                disabled={busy || a.status !== 'saved'}
                onClick={() => decide(d, 'approve')}
              >
                {d.history ? '确认补录' : '确认变更'}
              </button>
            )}
          </div>
        </section>
      ))}
      {data && clients.length > 0 && (
        <section className="agentSessions">
          <div className="agentSessionsHead">
            <b>当前活跃会话</b>
            <span className="agentCount">{clients.length}</span>
          </div>
          <div className="agentSessionList">
            {clients.map((c) => {
              const info = detectAgentClient(c.name, c.host);
              return (
                <article className="agentSessionCard" key={c.id}>
                  <div className="agentSessionTop">
                    <span className={'agentBadge kind-' + info.key} aria-hidden="true">
                      <AgentLogo kind={info.key} />
                    </span>
                    <div className="grow">
                      <div className="agentTitleRow">
                        <b dir="auto">{info.supported ? info.label : c.name}</b>
                        {info.supported &&
                          c.name &&
                          c.name.toLowerCase() !== info.label.toLowerCase() && (
                            <span className="agentTypeTag">{c.name}</span>
                          )}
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
                        disabled={busy}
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
