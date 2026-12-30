import type { ApiConfig } from './config';
import type { ReminderService } from './reminders';
import { shanghaiDate, shanghaiHour } from './reminderLogic';

export interface ReminderSchedulerOptions {
  tickMs?: number;
  now?: () => Date;
}

/**
 * Runs the reminder scan at most once per Asia/Shanghai day, after reminderHour.
 * Disabled automatically when mail is not configured or REMINDER_SCHEDULER=false.
 */
export function startReminderScheduler(
  service: ReminderService,
  config: Pick<ApiConfig, 'reminderScheduler' | 'reminderHour'>,
  options: ReminderSchedulerOptions = {},
): () => void {
  if (config.reminderScheduler === false || !service.mailConfigured) return () => undefined;
  const hour = config.reminderHour ?? 9;
  const now = options.now ?? (() => new Date());
  let lastDay = '';
  let running = false;
  const tick = async () => {
    if (running) return;
    const current = now();
    const day = shanghaiDate(current);
    if (shanghaiHour(current) < hour || lastDay === day) return;
    lastDay = day;
    running = true;
    try {
      const summary = await service.runAllDue();
      if (summary.sent > 0 || summary.failed > 0)
        console.info(
          `VisaMap reminder scheduler: sent=${summary.sent} notices=${summary.notices} failed=${summary.failed} checked=${summary.checked}`,
        );
    } catch (error: unknown) {
      console.error('VisaMap reminder scheduler failed', error);
    } finally {
      running = false;
    }
  };
  const timer = setInterval(() => void tick(), options.tickMs ?? 10 * 60 * 1000);
  timer.unref();
  void tick();
  return () => clearInterval(timer);
}
