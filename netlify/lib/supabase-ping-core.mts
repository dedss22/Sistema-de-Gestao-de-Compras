export type KeepaliveStrategy = "rest-estadias" | "rpc-obter-estadia" | "none";

export interface SupabasePingResult {
  ok: boolean;
  status: number;
  pausedLikely: boolean;
  strategy: KeepaliveStrategy;
  latencyMs: number;
  checkedAt: string;
  error?: string;
}

const REQUEST_TIMEOUT_MS = 15_000;
const FALLBACK_TIMEOUT_MS = 10_000;

/**
 * Reads an environment variable preferring `Netlify.env.get` with `process.env` fallback.
 */
function readEnv(name: string): string {
  const fromNetlify =
    typeof Netlify !== "undefined" && Netlify?.env ? Netlify.env.get(name) : undefined;
  const fromProcess = typeof process !== "undefined" ? process.env[name] : undefined;
  return (fromNetlify ?? fromProcess ?? "").trim();
}

function isPausedOrGatewayStatus(status: number): boolean {
  return status === 540 || status === 502 || status === 503 || status === 504;
}

function buildSupabaseHeaders(anonKey: string, withJsonBody = false): Record<string, string> {
  const headers: Record<string, string> = {
    apikey: anonKey,
    Authorization: `Bearer ${anonKey}`,
    Accept: "application/json",
  };
  if (withJsonBody) {
    headers["Content-Type"] = "application/json";
  }
  return headers;
}

/**
 * Executes a lightweight Postgres health/keep-alive query against Supabase REST API,
 * falling back to the `obter_estadia` RPC if the table query fails or is blocked by RLS.
 */
export async function pingSupabase(): Promise<SupabasePingResult> {
  const checkedAt = new Date().toISOString();
  const startedAt = Date.now();

  const supabaseUrl = readEnv("VITE_SUPABASE_URL").replace(/\/+$/, "");
  const supabaseAnonKey = readEnv("VITE_SUPABASE_ANON_KEY");

  if (!supabaseUrl || !supabaseAnonKey) {
    return {
      ok: false,
      status: 503,
      pausedLikely: false,
      strategy: "none",
      latencyMs: Date.now() - startedAt,
      checkedAt,
      error: "Supabase environment variables are not configured.",
    };
  }

  let observedStatus = 503;
  let pausedLikely = false;
  let timedOut = false;
  let strategy: KeepaliveStrategy = "rest-estadias";
  let lastError: string | undefined;

  try {
    const restResponse = await fetch(`${supabaseUrl}/rest/v1/estadias?select=id&limit=1`, {
      method: "GET",
      headers: buildSupabaseHeaders(supabaseAnonKey),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    observedStatus = restResponse.status;

    if (restResponse.ok) {
      return {
        ok: true,
        status: observedStatus,
        pausedLikely: false,
        strategy,
        latencyMs: Date.now() - startedAt,
        checkedAt,
      };
    }

    pausedLikely = isPausedOrGatewayStatus(restResponse.status);
    lastError = `REST query returned HTTP ${restResponse.status}`;
  } catch (err) {
    pausedLikely = true;
    timedOut = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
    lastError = err instanceof Error ? err.message : "Network/timeout error on REST query";
  }

  // Only attempt RPC fallback if the primary request did not already time out
  // and enough budget remains within Netlify's 30s scheduled function limit.
  const elapsedBeforeFallback = Date.now() - startedAt;
  if (!timedOut && elapsedBeforeFallback < REQUEST_TIMEOUT_MS) {
    strategy = "rpc-obter-estadia";
    try {
      const rpcResponse = await fetch(`${supabaseUrl}/rest/v1/rpc/obter_estadia`, {
        method: "POST",
        headers: buildSupabaseHeaders(supabaseAnonKey, true),
        body: JSON.stringify({ p_codigo: "__keepalive__" }),
        signal: AbortSignal.timeout(FALLBACK_TIMEOUT_MS),
      });

      observedStatus = rpcResponse.status;

      if (rpcResponse.ok) {
        return {
          ok: true,
          status: observedStatus,
          pausedLikely: false,
          strategy,
          latencyMs: Date.now() - startedAt,
          checkedAt,
        };
      }

      pausedLikely = pausedLikely || isPausedOrGatewayStatus(rpcResponse.status);
      lastError = `RPC fallback returned HTTP ${rpcResponse.status}`;
    } catch (err) {
      pausedLikely = true;
      lastError = err instanceof Error ? err.message : "Network/timeout error on RPC fallback";
    }
  }

  return {
    ok: false,
    status: observedStatus,
    pausedLikely,
    strategy,
    latencyMs: Date.now() - startedAt,
    checkedAt,
    error: lastError,
  };
}
