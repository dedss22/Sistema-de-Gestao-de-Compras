import type { Config, Context } from "@netlify/functions";
import { pingSupabase } from "../lib/supabase-ping-core.mts";

export default async (req: Request, _context: Context): Promise<Response> => {
  let nextRun: string | null = null;
  try {
    const payload = (await req.json()) as { next_run?: unknown } | null;
    if (payload && typeof payload.next_run === "string") {
      nextRun = payload.next_run;
    }
  } catch {
    // Invocações manuais locais podem não enviar corpo JSON.
  }

  const result = await pingSupabase();

  if (result.ok) {
    console.log("[supabase-keepalive] Ping concluído com sucesso.", {
      strategy: result.strategy,
      status: result.status,
      latencyMs: result.latencyMs,
      checkedAt: result.checkedAt,
      nextRun,
    });
  } else {
    console.error("[supabase-keepalive] Falha ao executar ping no Supabase.", {
      strategy: result.strategy,
      status: result.status,
      pausedLikely: result.pausedLikely,
      latencyMs: result.latencyMs,
      checkedAt: result.checkedAt,
      nextRun,
      error: result.error,
    });
  }

  return Response.json(
    {
      ...result,
      nextRun,
    },
    {
      status: result.ok ? 200 : 503,
      headers: { "cache-control": "no-store" },
    }
  );
};

export const config: Config = {
  schedule: "15 11 * * *", // 11:15 UTC = 08:15 BRT (UTC-3), executado diariamente em deploys publicados
};
