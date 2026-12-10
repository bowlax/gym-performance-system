import { createFileRoute } from "@tanstack/react-router";
import {
  handleOAuthCallback,
  redeemBrokerLoginCode,
} from "@/lib/gp/auth-handlers";
import { readDeviceMemberIdFromCookie } from "@/lib/gp/device-member-id";
import { SUPABASE_PUBLISHABLE_KEY, TOKEN_BROKER_URL } from "@/lib/gp/env";
import { writeAuthSession } from "@/lib/gp/session.server";

/**
 * Broker OAuth return target. The query string carries a one-time code.
 * This Worker redeems it, seals the session into an httpOnly cookie, then
 * sends the browser to `/` with no code and no tokens in the URL.
 */
export const Route = createFileRoute("/auth/callback")({
  server: {
    handlers: {
      GET: async ({ request }) =>
        handleOAuthCallback(
          request,
          { write: writeAuthSession },
          {
            deviceMemberId: readDeviceMemberIdFromCookie(
              request.headers.get("cookie") ?? "",
            ),
            redeem: (loginCode, deviceMemberId) =>
              redeemBrokerLoginCode({
                loginCode,
                deviceMemberId,
                brokerUrl: TOKEN_BROKER_URL,
                publishableKey: SUPABASE_PUBLISHABLE_KEY,
              }),
          },
        ),
    },
  },
});
