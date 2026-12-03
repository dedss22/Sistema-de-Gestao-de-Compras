import type { Config, Context } from "@netlify/functions";
import { pingSupabase } from "../lib/supabase-ping-core.mts";

export default async (_req: Request, _context: Context): Promise<Response> => {
  const result = await pingSupabase();

  if (result.ok) {
    console.log("[supabase-ping] Supabase respondeu normalmente.", {
      strategy: result.strategy,
      status: result.status,
      latencyMs: result.latencyMs,
      checkedAt: result.checkedAt,
    });
  } else {
    console.error("[supabase-ping] Supabase indisponível ou possivelmente pausado.", {
      strategy: result.strategy,
      status: result.status,
      pausedLikely: result.pausedLikely,
      latencyMs: result.latencyMs,
      checkedAt: result.checkedAt,
      error: result.error,
    });
  }

  return Response.json(
    {
      ok: result.ok,
      status: result.status,
      pausedLikely: result.pausedLikely,
      latencyMs: result.latencyMs,
      checkedAt: result.checkedAt,
    },
    {
      status: result.ok ? 200 : 503,
      headers: { "cache-control": "no-store" },
    }
  );
};

export const config: Config = {
  path: "/api/supabase-ping",
  method: ["GET"],
};
