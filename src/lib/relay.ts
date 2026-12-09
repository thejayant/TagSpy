import { envString } from "./env";
import { assertSafeUrl } from "./url-safety";

/**
 * Page relays: small functions on other networks (Cloudflare Workers, Supabase Edge Functions; see relay/README.md)
 * that fetch a page for us. Bot protection often refuses whole hosting providers (Render, Vercel, AWS), while the same
 * page loads fine from another network. Relays are only used after a direct request was refused.
 *
 * FETCH_RELAY_URL   one or more relay URLs, comma-separated, tried in order
 * FETCH_RELAY_SECRET the RELAY_SECRET each relay was deployed with
 */

type Log = (text: string, level?: "info" | "ok" | "warn") => void;

export interface RelayedPage {
  response: Response;
  body: string;
  finalUrl: string;
  relay: string;
}

export function relayEndpoints(): string[] {
  if (!envString("FETCH_RELAY_SECRET")) return [];
  return (envString("FETCH_RELAY_URL") ?? "").split(",").map((item) => item.trim()).filter((item) => /^https:\/\//.test(item));
}

/** Statuses that mean "not for you" (bot protection, rate limits, IP blocks) rather than "this page doesn't exist". */
export const refusedStatus = (status: number) => [401, 403, 429, 503].includes(status);

/**
 * Fetches a page through each configured relay in turn and returns the first successful answer, or null when every
 * relay was refused too. The URL is checked here as well, so relays never reach a host safeFetch would refuse.
 */
export async function fetchViaRelay(url: string, log: Log, signal?: AbortSignal): Promise<RelayedPage | null> {
  const relays = relayEndpoints();
  if (!relays.length) return null;
  await assertSafeUrl(url);
  for (const relay of relays) {
    const name = new URL(relay).hostname;
    try {
      const timeout = AbortSignal.timeout(20_000);
      const response = await fetch(relay, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${envString("FETCH_RELAY_SECRET")}` },
        body: JSON.stringify({ url }),
        signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
        cache: "no-store",
      });
      const data = await response.json().catch(() => null) as { status?: number; finalUrl?: string; headers?: Record<string, string>; body?: string; error?: string } | null;
      if (!response.ok || !data || typeof data.status !== "number" || typeof data.body !== "string") {
        log(`Relay ${name} failed: ${data?.error ?? `HTTP ${response.status}`}`, "warn");
        continue;
      }
      if (data.status < 200 || data.status > 299) {
        log(`Relay ${name} was refused too (HTTP ${data.status})`, "warn");
        continue;
      }
      const finalUrl = typeof data.finalUrl === "string" ? data.finalUrl : url;
      // The relay already followed redirects, but the final address must pass our own private-network check as well.
      await assertSafeUrl(finalUrl);
      return { response: new Response(null, { status: data.status, headers: data.headers ?? {} }), body: data.body, finalUrl, relay: name };
    } catch (error) {
      if (signal?.aborted) throw error;
      log(`Relay ${name} failed: ${error instanceof Error ? error.message : "unknown error"}`, "warn");
    }
  }
  return null;
}
