import {
  handleLogReminderCron,
  type LogReminderCronEnv,
} from "./handler";

export default {
  async fetch(): Promise<Response> {
    return new Response("Not found", { status: 404 });
  },
  async scheduled(
    controller: ScheduledController,
    env: LogReminderCronEnv,
    ctx: ExecutionContext,
  ): Promise<void> {
    ctx.waitUntil(
      handleLogReminderCron(env, {}, {
        cron: controller.cron,
        scheduledTime: controller.scheduledTime,
      }),
    );
  },
};
