/**
 * TagSpy page relay: fetches one public web page and returns it as JSON, so TagSpy can read sites whose bot protection
 * refuses its hosting provider's IP addresses. Runs unchanged on Cloudflare Workers and Supabase Edge Functions (Deno).
 *
 * It is deliberately narrow: POST only, a shared secret, http(s) on the default ports, hostnames only (no IP
 * literals, no local or internal names), at most 5 redirects each checked again, and 4 MB per response. It does not
 * solve CAPTCHAs or JavaScript challenges; when the relay is challenged too, the 403 is passed back unchanged.
 */

export interface RelayEnv {
  RELAY_SECRET?: string;
}

export interface RelayResult {
  status: number;
  finalUrl: string;
  headers: Record<string, string>;
  body: string;
}

const MAX_BYTES = 4_000_000;
const MAX_REDIRECTS = 5;
const TIMEOUT_MS = 15_000;
const PASS_HEADERS = ["content-type", "server", "cf-mitigated", "cf-ray", "x-datadome", "sourcemap", "x-sourcemap", "last-modified"];
const REQUEST_HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.8",
};

const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });

/** Why a URL may not be fetched, or null when it may. The relay platforms have no private network, but stay strict anyway. */
export function refuseTarget(value: string): string | null {
  let url: URL;
  try { url = new URL(value); } catch { return "Not a valid URL."; }
  if (url.protocol !== "https:" && url.protocol !== "http:") return "Only http and https URLs are allowed.";
  if (url.username || url.password) return "URLs with credentials are not allowed.";
  if (url.port && url.port !== "80" && url.port !== "443") return "Only the default ports are allowed.";
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (/^\d+(\.\d+){3}$/.test(host) || host.startsWith("[") || host.includes(":")) return "IP addresses are not allowed; use a hostname.";
  if (!host.includes(".") || /(^|\.)(localhost|local|internal|intranet|lan|home|corp|arpa)$/.test(host)) return "Local and internal hostnames are not allowed.";
  return null;
}

/** Constant-time comparison, so the secret cannot be guessed byte by byte from response times. */
function sameSecret(given: string, expected: string): boolean {
  const a = new TextEncoder().encode(given);
  const b = new TextEncoder().encode(expected);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

async function readLimited(response: Response): Promise<string> {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES) { await reader.cancel(); throw new Error("The page is larger than the relay allows (4 MB)."); }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { all.set(chunk, offset); offset += chunk.byteLength; }
  return new TextDecoder().decode(all);
}

/** Fetches a page, following and re-checking redirects. Exported for tests. */
export async function relayFetch(target: string, fetcher: typeof fetch = fetch): Promise<RelayResult> {
  let current = target;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const refused = refuseTarget(current);
    if (refused) throw new Error(refused);
    const response = await fetcher(current, { headers: REQUEST_HEADERS, redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) });
    const location = response.headers.get("location");
    if ([301, 302, 303, 307, 308].includes(response.status) && location) {
      await response.body?.cancel();
      current = new URL(location, current).toString();
      continue;
    }
    const headers: Record<string, string> = {};
    for (const name of PASS_HEADERS) { const v = response.headers.get(name); if (v) headers[name] = v; }
    return { status: response.status, finalUrl: current, headers, body: await readLimited(response) };
  }
  throw new Error("Too many redirects.");
}

export async function handleRelay(request: Request, env: RelayEnv, fetcher: typeof fetch = fetch): Promise<Response> {
  if (request.method !== "POST") return json({ error: "POST { url } with Authorization: Bearer <RELAY_SECRET>." }, 405);
  if (!env.RELAY_SECRET || env.RELAY_SECRET.length < 16) return json({ error: "The relay has no RELAY_SECRET (16+ characters) configured." }, 500);
  const token = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!sameSecret(token, env.RELAY_SECRET)) return json({ error: "Unauthorized." }, 401);
  const input = await request.json().catch(() => null) as { url?: unknown } | null;
  if (!input || typeof input.url !== "string") return json({ error: "Send { url }." }, 400);
  const refused = refuseTarget(input.url);
  if (refused) return json({ error: refused }, 400);
  try {
    return json(await relayFetch(input.url, fetcher));
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "The page could not be fetched." }, 502);
  }
}
