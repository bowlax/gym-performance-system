import {
  LOG_REMINDER_CRON,
  shouldRunLogReminder,
} from "../../owner-api/src/london-schedule.ts";

export interface LogReminderCronEnv {
  SUPABASE_URL: string;
  SUPABASE_PUBLISHABLE_KEY: string;
  LOG_REMINDER_CRON_SECRET: string;
}

export interface LogReminderCronDeps {
  fetchImpl?: typeof fetch;
}

export interface LogReminderCronEvent {
  cron: string;
  scheduledTime: number;
}

function isLogReminderCron(cron: string): boolean {
  return cron === LOG_REMINDER_CRON || cron === "0 * * * *";
}

export async function handleLogReminderCron(
  env: LogReminderCronEnv,
  deps: LogReminderCronDeps = {},
  event: LogReminderCronEvent,
): Promise<void> {
  if (!isLogReminderCron(event.cron)) return;
  if (!shouldRunLogReminder(event.scheduledTime)) return;

  const secret = env.LOG_REMINDER_CRON_SECRET?.trim();
  if (!secret) {
    throw new Error("LOG_REMINDER_CRON_SECRET is not configured");
  }
  const fetchImpl = deps.fetchImpl ?? fetch;
  const target = new URL(
    "functions/v1/log-reminders",
    env.SUPABASE_URL.endsWith("/") ? env.SUPABASE_URL : `${env.SUPABASE_URL}/`,
  );
  const response = await fetchImpl(target.toString(), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${secret}`,
      apikey: env.SUPABASE_PUBLISHABLE_KEY,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ now: new Date(event.scheduledTime).toISOString() }),
  });
  if (!response.ok) {
    throw new Error(`Scheduled log reminder failed (HTTP ${response.status})`);
  }
}
