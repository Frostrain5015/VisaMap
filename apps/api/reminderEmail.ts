import type { ReminderNotice } from './reminderLogic';

export interface RenderedEmail {
  subject: string;
  text: string;
  html: string;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function cleanSubject(value: string): string {
  return value
    .replace(/[\r\n]+/g, ' ')
    .replace(/[<>]/g, '')
    .trim();
}

function subjectFor(notices: ReminderNotice[]): string {
  if (notices.length === 1) {
    const notice = notices[0];
    if (notice.kind === 'passport-expiry') {
      return cleanSubject(`【VisaMap】护照到期提醒：${notice.title}（还剩 ${notice.daysLeft} 天）`);
    }
    return cleanSubject(
      `【VisaMap】行程提醒：${notice.title}（${
        notice.daysLeft === 0 ? '今天出发' : `${notice.daysLeft} 天后出发`
      }）`,
    );
  }
  const passports = notices.filter((notice) => notice.kind === 'passport-expiry').length;
  const trips = notices.length - passports;
  const parts = [
    passports > 0 ? `${passports} 项护照提醒` : '',
    trips > 0 ? `${trips} 个行程提醒` : '',
  ].filter(Boolean);
  return `【VisaMap】${parts.join(' + ')}`;
}

function noticeText(notice: ReminderNotice): string {
  const lines = [
    `${notice.kind === 'passport-expiry' ? '护照到期' : '行程提醒'}：${notice.title}`,
    notice.detail,
  ];
  for (const item of notice.items) lines.push(`  - ${item}`);
  return lines.join('\n');
}

function noticeHtml(notice: ReminderNotice, links: { label: string; url: string }): string {
  const items = notice.items
    .map((item) => `<li style="margin:4px 0;color:#4b5e58;">${escapeHtml(item)}</li>`)
    .join('');
  return `
    <div style="margin:0 0 16px;padding:16px 18px;border:1px solid #dbe7e3;border-radius:14px;background:#fbfdfc;">
      <div style="font-size:12px;letter-spacing:.08em;color:#6d8b7f;margin-bottom:6px;">
        ${notice.kind === 'passport-expiry' ? '护照到期提醒' : '计划行程提醒'}
      </div>
      <div style="font-size:17px;font-weight:700;color:#173f46;margin-bottom:8px;">
        ${escapeHtml(notice.title)}
      </div>
      <p style="margin:0 0 10px;font-size:14px;line-height:1.8;color:#334b45;">
        ${escapeHtml(notice.detail)}
      </p>
      <ul style="margin:0 0 12px;padding-left:18px;font-size:13px;line-height:1.7;">${items}</ul>
      <a href="${escapeHtml(links.url)}" style="display:inline-block;padding:8px 14px;border-radius:999px;background:#183f48;color:#fffdf2;text-decoration:none;font-size:13px;font-weight:600;">
        ${escapeHtml(links.label)}
      </a>
    </div>`;
}

function wrapHtml(inner: string, footer: string): string {
  return `<!doctype html>
<html lang="zh-CN">
  <body style="margin:0;padding:0;background:#eef4f1;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif;">
    <div style="max-width:620px;margin:0 auto;padding:28px 18px;">
      <div style="margin-bottom:18px;">
        <span style="font-size:20px;font-weight:800;color:#173f46;letter-spacing:.02em;">VisaMap</span>
        <span style="margin-left:8px;font-size:12px;color:#789085;">行程与证件提醒</span>
      </div>
      <div style="padding:22px 22px 8px;border-radius:18px;background:#f6faf8;border:1px solid #dbe7e3;">
        ${inner}
      </div>
      <p style="margin:16px 4px 0;font-size:12px;line-height:1.7;color:#7f9188;">${footer}</p>
    </div>
  </body>
</html>`;
}

export function renderReminderEmail(options: {
  name: string;
  notices: ReminderNotice[];
  appOrigin: string;
}): RenderedEmail {
  const { name, notices, appOrigin } = options;
  const settingsUrl = `${appOrigin}/#account/reminders`;
  const plannerUrl = `${appOrigin}/#planner`;
  const subject = subjectFor(notices);
  const greeting = name ? `${name}，你好：` : '你好：';
  const text = [
    greeting,
    '',
    'VisaMap 为你整理了以下需要留意的证件与行程提醒：',
    '',
    notices.map(noticeText).join('\n\n'),
    '',
    `查看提醒设置：${settingsUrl}`,
    `打开行程规划：${plannerUrl}`,
    '',
    '如果不再需要邮件提醒，可以在“我的 → 通知提醒”中关闭。',
  ].join('\n');
  const cards = notices
    .map((notice) =>
      noticeHtml(
        notice,
        notice.kind === 'passport-expiry'
          ? { label: '查看证件', url: `${appOrigin}/#account/documents` }
          : { label: '打开行程规划', url: plannerUrl },
      ),
    )
    .join('');
  const html = wrapHtml(
    `<p style="margin:0 0 16px;font-size:14px;line-height:1.8;color:#334b45;">${escapeHtml(greeting)}<br/>VisaMap 为你整理了以下需要留意的证件与行程提醒：</p>${cards}`,
    `提醒日期按 Asia/Shanghai 计算。你可以在 <a href="${escapeHtml(settingsUrl)}" style="color:#4d7468;">通知提醒设置</a> 中关闭邮件提醒或调整提前天数。`,
  );
  return { subject, text, html };
}

export function renderTestEmail(options: {
  name: string;
  notices: ReminderNotice[];
  appOrigin: string;
}): RenderedEmail {
  const { name, notices, appOrigin } = options;
  const settingsUrl = `${appOrigin}/#account/reminders`;
  const greeting = name ? `${name}，你好：` : '你好：';
  const pendingText =
    notices.length > 0
      ? `当前已有 ${notices.length} 项即将到期的证件或计划行程提醒：\n\n${notices.map(noticeText).join('\n\n')}`
      : '当前没有即将到期的证件或计划行程提醒；当有护照临近到期或计划行程临近出发时，系统会按提醒设置发送邮件。';
  const text = [
    greeting,
    '',
    '这是一封 VisaMap 邮件提醒测试邮件。收到它说明邮件服务配置正常。',
    '',
    pendingText,
    '',
    `提醒设置：${settingsUrl}`,
  ].join('\n');
  const cards =
    notices.length > 0
      ? notices
          .map((notice) =>
            noticeHtml(
              notice,
              notice.kind === 'passport-expiry'
                ? { label: '查看证件', url: `${appOrigin}/#account/documents` }
                : { label: '打开行程规划', url: `${appOrigin}/#planner` },
            ),
          )
          .join('')
      : '';
  const html = wrapHtml(
    `<p style="margin:0 0 14px;font-size:14px;line-height:1.8;color:#334b45;">${escapeHtml(greeting)}<br/>这是一封 VisaMap 邮件提醒测试邮件。收到它说明邮件服务配置正常。</p>
     <p style="margin:0 0 16px;padding:12px 14px;border-radius:10px;background:#edf5f2;font-size:13px;line-height:1.7;color:#35544b;">${escapeHtml(pendingText).replaceAll('\n', '<br/>')}</p>${cards}`,
    `提醒日期按 Asia/Shanghai 计算。你可以在 <a href="${escapeHtml(settingsUrl)}" style="color:#4d7468;">通知提醒设置</a> 中关闭邮件提醒或调整提前天数。`,
  );
  return { subject: '【VisaMap】邮件提醒测试', text, html };
}
