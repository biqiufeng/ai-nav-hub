/**
 * Cloudflare Pages Function: /api/ops-session
 * Issues or clears a 30-day HMAC-signed `__Host-ops_session` HttpOnly cookie so the private ops
 * dashboard auto-unlocks across tabs and browser restarts without persisting raw secrets in Web Storage.
 *
 * - POST /api/ops-session: requires valid `X-Admin-Token` header; sets `__Host-ops_session` cookie.
 * - DELETE /api/ops-session: clears the cookie and sends `Clear-Site-Data` for clean session logout.
 */

import {
  OPS_SESSION_TTL_SECONDS,
  clearOpsSessionCookie,
  createOpsSessionCookie,
  isValidAdminToken,
} from "../../edge-lib/catalog-runtime.js";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Cross-Origin-Resource-Policy": "same-origin",
};

export async function onRequestPost({ request, env }) {
  if (!isValidAdminToken(request, env)) {
    return Response.json(
      { ok: false, error: "Unauthorized" },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  const setCookie = await createOpsSessionCookie(env.ADMIN_TOKEN, OPS_SESSION_TTL_SECONDS);
  return Response.json(
    { ok: true, ttl_days: Math.round(OPS_SESSION_TTL_SECONDS / 86400) },
    {
      status: 200,
      headers: {
        ...NO_STORE_HEADERS,
        "Set-Cookie": setCookie,
      },
    }
  );
}

export async function onRequestDelete() {
  return Response.json(
    { ok: true },
    {
      status: 200,
      headers: {
        ...NO_STORE_HEADERS,
        "Set-Cookie": clearOpsSessionCookie(),
        "Clear-Site-Data": '"cookies", "storage", "cache"',
      },
    }
  );
}
