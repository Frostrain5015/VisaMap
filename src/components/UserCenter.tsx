import { ContentTransition, MotionTabs, Reveal } from './ContentMotion';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Cloud, LogIn, LogOut, UserRound, Download } from 'lucide-react';
import type { AppData, Passport, ReminderSettings, Visa } from '../domain';
import type { AccountSession } from '../accountTypes';
import type { SyncState } from '../useAppData';
import Reminders from './Reminders';

type MyTab = 'documents' | 'reminders' | 'settings';
interface UserCenterProps {
  initialTab: MyTab;
  documents: ReactNode;
  tools: ReactNode;
  data: AppData;
  today: string;
  session: AccountSession;
  cloudActive: boolean;
  archiveLoaded: boolean;
  syncState: SyncState;
  accountError: string;
  canRetry: boolean;
  busy: boolean;
  onImport: () => void;
  onLogout: () => void;
  onRetry: () => void;
  onExport: () => void;
  onChangeReminders: (settings: ReminderSettings) => void;
  onEditVisa: (visa: Visa) => void;
  onEditPassport: (passport: Passport) => void;
  localRecoveryRequired: boolean;
  onCalendar: () => void;
}
export default function UserCenter(props: UserCenterProps) {
  const { session, cloudActive, syncState } = props;
  const [tab, setTab] = useState<MyTab>(props.initialTab);
  useEffect(() => setTab(props.initialTab), [props.initialTab]);
  const selectTab = (next: MyTab) => {
    setTab(next);
    window.history.replaceState(null, '', `#account/${next}`);
  };
  return (
    <main className="content-page user-center">
      <div className="page-heading">
        <div>
          <h1>我的</h1>
        </div>
      </div>
      <section className="account-card" aria-label="Frost ID 账号">
        <div className="account-avatar">
          <UserRound size={28} />
        </div>
        <div className="account-profile">
          <h2>{session.authenticated ? session.user.displayName : '尚未登录'}</h2>
          <p>
            {session.authenticated
              ? (session.user.email ?? 'Frost ID 账号')
              : '登录 Frost ID，将证件、签证与旅行历史绑定到你的账号。'}
          </p>
          <span className="account-storage">
            <Cloud size={15} />
            {cloudActive
              ? syncState === 'saving'
                ? '正在同步账号档案…'
                : syncState === 'error'
                  ? '存在未同步记录'
                  : '账号档案已同步'
              : '当前使用本地档案'}
          </span>
        </div>
        {session.authenticated ? (
          <button
            className="button secondary"
            disabled={props.busy || syncState === 'saving' || syncState === 'error'}
            onClick={props.onLogout}
          >
            <LogOut size={16} />
            退出登录
          </button>
        ) : (
          <a
            className={`button primary ${!session.configured ? 'disabled' : ''}`}
            href={session.configured ? '/api/auth/login' : undefined}
            aria-disabled={!session.configured}
          >
            <LogIn size={16} />
            登录 Frost ID
          </a>
        )}
      </section>
      {!session.authenticated && !session.configured && (
        <p className="account-message">Frost ID 客户端尚未配置，当前可继续使用本地档案。</p>
      )}
      <Reveal
        show={
          session.authenticated &&
          props.archiveLoaded &&
          !cloudActive &&
          !props.localRecoveryRequired
        }
      >
        <section className="account-import">
          <div>
            <h2>建立账号档案</h2>
            <p>将当前本地证件、签证、旅行历史和提醒设置导入此账号。本地备份会保留。</p>
          </div>
          <button className="button primary" onClick={props.onImport} disabled={props.busy}>
            {props.busy ? '正在导入…' : '导入当前本地记录'}
          </button>
        </section>
      </Reveal>
      <Reveal show={!!props.accountError}>
        <div className="account-error" role="alert">
          <p>{props.accountError}</p>
          <div className="account-actions">
            {session.authenticated && !props.archiveLoaded && (
              <button className="button secondary" onClick={() => window.location.reload()}>
                重新加载账号档案
              </button>
            )}
            {syncState === 'error' && props.canRetry && (
              <button className="button secondary" onClick={props.onRetry}>
                重试同步
              </button>
            )}
            <button className="button secondary" onClick={props.onExport}>
              <Download size={16} />
              导出当前记录
            </button>
          </div>
        </div>
      </Reveal>
      <MotionTabs className="my-tabs" role="tablist" aria-label="我的档案">
        {(
          [
            { id: 'documents', label: '证件与签证' },
            { id: 'reminders', label: '通知提醒' },
            { id: 'settings', label: '档案设置' },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            id={`my-tab-${item.id}`}
            role="tab"
            aria-selected={tab === item.id}
            aria-controls={`my-panel-${item.id}`}
            tabIndex={tab === item.id ? 0 : -1}
            onKeyDown={(event) => {
              const tabs: MyTab[] = ['documents', 'reminders', 'settings'];
              const index = tabs.indexOf(tab);
              const next =
                event.key === 'ArrowRight'
                  ? tabs[(index + 1) % tabs.length]
                  : event.key === 'ArrowLeft'
                    ? tabs[(index + tabs.length - 1) % tabs.length]
                    : event.key === 'Home'
                      ? tabs[0]
                      : event.key === 'End'
                        ? tabs[2]
                        : null;
              if (!next) return;
              event.preventDefault();
              selectTab(next);
              document.getElementById(`my-tab-${next}`)?.focus();
            }}
            onClick={() => selectTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </MotionTabs>
      <ContentTransition identity={tab}>
        <section id={`my-panel-${tab}`} role="tabpanel" aria-labelledby={`my-tab-${tab}`}>
          {tab === 'documents' && props.documents}
          {tab === 'reminders' && (
            <Reminders
              data={props.data}
              today={props.today}
              onChange={props.onChangeReminders}
              onEditVisa={props.onEditVisa}
              onEditPassport={props.onEditPassport}
              onCalendar={props.onCalendar}
            />
          )}
          {tab === 'settings' && (
            <section className="my-settings">
              <h2>档案与备份</h2>
              {props.tools}
            </section>
          )}
        </section>
      </ContentTransition>
    </main>
  );
}
