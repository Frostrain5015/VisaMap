import { Bell, BellOff, CalendarDays, Check, Download, Info } from 'lucide-react';
import type { AppData, Passport, ReminderSettings, Visa } from '../domain';
import { addDays, daysBetween, formatDate } from '../domain';
import { EmptyState, Flag } from './Common';
import { reminderEvents, pendingReminderEvents } from '../reminderEvents';
import { ContentTransition, MotionList, Reveal } from './ContentMotion';

interface RemindersProps {
  data: AppData;
  today: string;
  onChange: (settings: ReminderSettings) => void;
  onEditVisa: (visa: Visa) => void;
  onEditPassport: (passport: Passport) => void;
  onCalendar: () => void;
}

export default function Reminders({
  data,
  today,
  onChange,
  onEditVisa,
  onEditPassport,
  onCalendar,
}: RemindersProps) {
  const settings = data.reminders;
  const threshold = Math.max(0, ...settings.days);
  const sorted = reminderEvents(data);
  const attention = pendingReminderEvents(data, today);
  const toggleDay = (day: number) =>
    onChange({
      ...settings,
      days: settings.days.includes(day)
        ? settings.days.filter((item) => item !== day)
        : [...settings.days, day].sort((a, b) => b - a),
    });
  return (
    <section className="reminders-page" aria-label="通知与到期提醒">
      <div className="page-heading">
        <div>
          <h2 className="reminder-section-title">通知与到期提醒</h2>
        </div>
        <button
          className="button secondary"
          onClick={onCalendar}
          disabled={!settings.enabled || !settings.days.length || !sorted.length}
        >
          <Download size={17} />
          导出日历提醒
        </button>
      </div>
      <div className="reminder-layout">
        <section className="reminder-settings">
          <div className="settings-card">
            <div className="settings-title">
              <Bell size={21} />
              <h2>证件到期提醒</h2>
              <label className="switch">
                <input
                  aria-label="启用到期提醒"
                  type="checkbox"
                  checked={settings.enabled}
                  onChange={(event) => onChange({ ...settings, enabled: event.target.checked })}
                />
                <span />
              </label>
            </div>
            <p>提前多久提醒你？</p>
            <div className="reminder-options">
              {[90, 60, 30, 14, 7].map((day) => (
                <label key={day} className={settings.days.includes(day) ? 'chosen' : ''}>
                  <input
                    type="checkbox"
                    disabled={!settings.enabled}
                    checked={settings.days.includes(day)}
                    onChange={() => toggleDay(day)}
                  />
                  {day} 天
                  <Check size={14} aria-hidden="true" data-checked={settings.days.includes(day)} />
                </label>
              ))}
            </div>
            <Reveal show={!settings.days.length}>
              <p className="inline-error" role="alert">
                请选择至少一个提前提醒时间。
              </p>
            </Reveal>
            <div className="reminder-scope">
              <Info size={16} />
              <p>
                打开页面时会计算待处理提醒。导出的 .ics 文件可导入系统日历，由日历应用管理通知。
              </p>
            </div>
            <small className="muted">当前没有后台推送、邮件或短信服务。</small>
            <small className="muted reminder-timezone">日期按 Asia/Shanghai 计算。</small>
          </div>
        </section>
        <section className="reminder-timeline">
          <div className="timeline-heading">
            <h2>我的期限时间线</h2>
            <span>{settings.enabled ? `${attention.length} 项需要留意` : '提醒已关闭'}</span>
          </div>
          <ContentTransition
            identity={!settings.enabled ? 'disabled' : !sorted.length ? 'empty' : 'timeline'}
          >
            {!settings.enabled ? (
              <EmptyState
                title="提醒已关闭"
                description="开启后，会根据已选择的时间显示待处理提醒。"
                action={
                  <button
                    className="button secondary"
                    onClick={() => onChange({ ...settings, enabled: true })}
                  >
                    <BellOff size={16} />
                    重新开启
                  </button>
                }
              />
            ) : !sorted.length ? (
              <EmptyState
                title="还没有期限记录"
                description="录入证件后，这里会自动生成期限时间线。"
              />
            ) : (
              <MotionList>
                {sorted.map((event) => {
                  const days = daysBetween(today, event.on);
                  const validity = {
                    days,
                    state: days < 0 ? 'expired' : days <= threshold ? 'soon' : 'valid',
                  };
                  const deadline = event.kind === 'initial-entry-deadline';
                  const dates = settings.days.map((day) => ({
                    day,
                    date: addDays(event.on, -day),
                  }));
                  const next = [...dates]
                    .filter((item) => item.date > today)
                    .sort((a, b) => a.date.localeCompare(b.date))[0];
                  return (
                    <article
                      className={`timeline-item ${validity.state === 'soon' || validity.state === 'expired' ? 'attention' : ''}`}
                      key={event.id}
                      data-reminder-id={event.id}
                    >
                      <span className="timeline-dot" />
                      <div className="timeline-card">
                        <div className="timeline-card-top">
                          <Flag code={event.flagCode} />
                          <div>
                            <h3>
                              {event.title}
                              {event.isDemo && <small className="demo-label">示例</small>}
                            </h3>
                            <span>
                              归属：
                              {event.documentLabel}
                            </span>
                          </div>
                          <b>
                            {days < 0
                              ? deadline
                                ? '已过截止日'
                                : '已到期'
                              : `${days} 天后${deadline ? '截止' : '到期'}`}
                          </b>
                        </div>
                        <div className="timeline-date">
                          <CalendarDays size={16} />
                          {formatDate(event.on)} <span>{event.label}</span>
                        </div>
                        <MotionList className="reminder-date-chips">
                          {dates.map((item) => (
                            <span
                              className={daysBetween(today, item.date) <= 0 ? 'passed' : ''}
                              key={item.day}
                            >
                              {formatDate(item.date)}
                              <small>提前 {item.day} 天</small>
                            </span>
                          ))}
                        </MotionList>
                        <div className="timeline-footer">
                          <span>
                            {validity.state === 'expired'
                              ? '请更新证件记录'
                              : validity.state === 'soon'
                                ? `已进入 ${threshold} 天提醒窗口`
                                : next
                                  ? `下一次提醒：${formatDate(next.date)}`
                                  : '等待到期日'}
                          </span>
                          <button
                            onClick={() => {
                              const authorization = data.visas.find(
                                (item) => item.id === event.authorizationId,
                              );
                              const document = data.passports.find(
                                (item) => item.id === event.documentId,
                              );
                              if (authorization) onEditVisa(authorization);
                              else if (document) onEditPassport(document);
                            }}
                          >
                            查看证件
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </MotionList>
            )}
          </ContentTransition>
        </section>
      </div>
    </section>
  );
}
