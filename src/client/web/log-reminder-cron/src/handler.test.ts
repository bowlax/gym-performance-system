import { describe, expect, test } from "bun:test";
import { LOG_REMINDER_CRON } from "../../owner-api/src/london-schedule.ts";
import { handleLogReminderCron, type LogReminderCronEnv } from "./handler";

const SECRET = "cron-secret-for-tests-32chars-min";

function env(): LogReminderCronEnv {
  return {
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
    LOG_REMINDER_CRON_SECRET: SECRET,
  };
}

function headerAuth(init?: RequestInit): string | undefined {
  const headers = init?.headers;
  if (!headers) return undefined;
  if (headers instanceof Headers) return headers.get("Authorization") ?? undefined;
  if (Array.isArray(headers)) {
    return headers.find(([key]) => key.toLowerCase() === "authorization")?.[1];
  }
  return (headers as Record<string, string>).Authorization;
}

describe("handleLogReminderCron", () => {
  test("ignores the owner name-sync cron", async () => {
    let called = 0;
    await handleLogReminderCron(
      env(),
      {
        fetchImpl: async () => {
          called += 1;
          return new Response("{}", { status: 200 });
        },
      },
      { cron: "0 5 * * *", scheduledTime: Date.parse("2026-07-15T05:00:00.000Z") },
    );
    expect(called).toBe(0);
  });

  test("BST weekday instants fire only at 09:00/14:00/21:00 London", async () => {
    const cases: Array<{ at: string; fire: boolean }> = [
      { at: "2026-07-15T08:00:00.000Z", fire: true },
      { at: "2026-07-15T09:00:00.000Z", fire: false },
      { at: "2026-07-15T13:00:00.000Z", fire: true },
      { at: "2026-07-15T14:00:00.000Z", fire: false },
      { at: "2026-07-15T20:00:00.000Z", fire: true },
      { at: "2026-07-15T21:00:00.000Z", fire: false },
    ];
    for (const row of cases) {
      let called = "";
      await handleLogReminderCron(
        env(),
        {
          fetchImpl: async (input, init) => {
            called = String(input);
            expect(headerAuth(init)).toBe(`Bearer ${SECRET}`);
            expect(JSON.parse(String(init?.body)).now).toBe(row.at);
            return new Response(JSON.stringify({ sent: 0 }), { status: 200 });
          },
        },
        { cron: LOG_REMINDER_CRON, scheduledTime: Date.parse(row.at) },
      );
      if (row.fire) {
        expect(called).toContain("/functions/v1/log-reminders");
      } else {
        expect(called).toBe("");
      }
    }
  });

  test("GMT weekday instants fire only at 09:00/14:00/21:00 London", async () => {
    const cases: Array<{ at: string; fire: boolean }> = [
      { at: "2026-01-15T08:00:00.000Z", fire: false },
      { at: "2026-01-15T09:00:00.000Z", fire: true },
      { at: "2026-01-15T13:00:00.000Z", fire: false },
      { at: "2026-01-15T14:00:00.000Z", fire: true },
      { at: "2026-01-15T20:00:00.000Z", fire: false },
      { at: "2026-01-15T21:00:00.000Z", fire: true },
    ];
    for (const row of cases) {
      let called = "";
      await handleLogReminderCron(
        env(),
        {
          fetchImpl: async (input) => {
            called = String(input);
            return new Response(JSON.stringify({ sent: 0 }), { status: 200 });
          },
        },
        { cron: LOG_REMINDER_CRON, scheduledTime: Date.parse(row.at) },
      );
      if (row.fire) expect(called).toContain("/functions/v1/log-reminders");
      else expect(called).toBe("");
    }
  });

  test("weekend London slots: Sat 10:00 and Sun 11:00 only", async () => {
    const cases: Array<{ at: string; fire: boolean }> = [
      { at: "2026-07-18T08:00:00.000Z", fire: false },
      { at: "2026-07-18T09:00:00.000Z", fire: true },
      { at: "2026-07-18T10:00:00.000Z", fire: false },
      { at: "2026-07-18T13:00:00.000Z", fire: false },
      { at: "2026-07-18T20:00:00.000Z", fire: false },
      { at: "2026-07-19T09:00:00.000Z", fire: false },
      { at: "2026-07-19T10:00:00.000Z", fire: true },
      { at: "2026-07-19T11:00:00.000Z", fire: false },
      { at: "2026-07-19T13:00:00.000Z", fire: false },
      { at: "2026-01-17T09:00:00.000Z", fire: false },
      { at: "2026-01-17T10:00:00.000Z", fire: true },
      { at: "2026-01-17T11:00:00.000Z", fire: false },
      { at: "2026-01-18T10:00:00.000Z", fire: false },
      { at: "2026-01-18T11:00:00.000Z", fire: true },
      { at: "2026-01-18T14:00:00.000Z", fire: false },
    ];
    for (const row of cases) {
      let called = "";
      await handleLogReminderCron(
        env(),
        {
          fetchImpl: async (input) => {
            called = String(input);
            return new Response(JSON.stringify({ sent: 0 }), { status: 200 });
          },
        },
        { cron: LOG_REMINDER_CRON, scheduledTime: Date.parse(row.at) },
      );
      if (row.fire) expect(called).toContain("/functions/v1/log-reminders");
      else expect(called).toBe("");
    }
  });
});
