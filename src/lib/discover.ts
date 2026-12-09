import { fetchPublic } from "./fetcher";
import { findIds, findPixelIds, findSegmentKeys } from "./ids";
import { fetchViaRelay, refusedStatus, relayEndpoints } from "./relay";
import { safeFetch } from "./url-safety";

export interface FoundId {
  id: string;
  kind: "GTM" | "GA4" | "GT" | "META" | "SEGMENT";
  via: string;
}

type Log = (text: string, level?: "info" | "ok" | "warn") => void;

const PAGE_BYTES = 3_000_000;
const SCRIPT_BYTES = 1_500_000;
const HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.8",
};

const DIRECT_ID_HINT = "Enter the container or measurement ID directly instead (find it in the page source, or with Google Tag Assistant).";

/** Explains non-OK page responses, recognizing bot-protection challenges we cannot (and should not) pass. */
export function blockedMessage(response: Response, body: string, url?: string): string {
  const header = (name: string) => response.headers.get(name)?.toLowerCase() ?? "";
  const server = header("server");
  const vendor = header("cf-mitigated") || server.includes("cloudflare") || /just a moment|cf-chl|challenges\.cloudflare\.com/i.test(body) ? "Cloudflare"
    : server.includes("akamai") || /akamai/i.test(body) ? "Akamai"
    : /datadome/i.test(body) || header("x-datadome") ? "DataDome"
    : /incapsula|imperva/i.test(body) ? "Imperva"
    : server.includes("sucuri") ? "Sucuri"
    : null;
  if (vendor && [403, 429, 503].includes(response.status)) {
    return `${new URL(url || response.url || "https://site").hostname || "This website"} is protected by ${vendor} bot protection, which blocks automated page reads (HTTP ${response.status}). ${DIRECT_ID_HINT}`;
  }
  if ([401, 403, 429].includes(response.status)) return `The website refused the request (HTTP ${response.status}); it may block automated or data-center traffic. ${DIRECT_ID_HINT}`;
  return `The website answered HTTP ${response.status}. ${DIRECT_ID_HINT}`;
}

export interface FetchedPage {
  response: Response;
  body: string;
  finalUrl: string;
  /** "relay" when a page relay answered because this server was refused. */
  via: "direct" | "relay";
}

/**
 * GETs a page directly; when the site refuses this server (bot protection, IP blocks, dropped connections) and page
 * relays are configured, asks them instead. Returns the direct answer when no relay does better, so callers can still
 * explain the refusal.
 */
export async function fetchPage(url: string, log: Log, options: { headers: HeadersInit; bytes: number; timeoutMs?: number; signal?: AbortSignal }): Promise<FetchedPage> {
  const timeout = AbortSignal.timeout(options.timeoutMs ?? 15_000);
  const signal = options.signal ? AbortSignal.any([timeout, options.signal]) : timeout;
  const canRelay = relayEndpoints().length > 0;
  let direct: FetchedPage;
  try {
    const page = await safeFetch(url, { headers: options.headers, signal }, { redirects: 5, bytes: options.bytes });
    direct = { ...page, via: "direct" };
    if (page.response.ok || !canRelay || !refusedStatus(page.response.status)) return direct;
    log(`The website refused this server (HTTP ${page.response.status}); asking a page relay on another network`, "warn");
  } catch (error) {
    // Some sites drop connections from data-center IPs instead of answering; a relay may still get through.
    if (!canRelay || options.signal?.aborted || (error instanceof Error && /private|reserved|not allowed|size limit/i.test(error.message))) throw error;
    log(`Could not read the page directly (${error instanceof Error ? error.message : "network error"}); asking a page relay on another network`, "warn");
    const relayed = await fetchViaRelay(url, log, options.signal);
    if (!relayed) throw error;
    log(`Relay ${relayed.relay} read the page`, "ok");
    return { ...relayed, via: "relay" };
  }
  const relayed = await fetchViaRelay(url, log, options.signal);
  if (!relayed) return direct;
  log(`Relay ${relayed.relay} read the page`, "ok");
  return { ...relayed, via: "relay" };
}

/**
 * Finds the GTM containers and Google tags a website loads, by reading its HTML and a few of its
 * first-party scripts. Every URL (including redirects) is checked against private/reserved networks.
 */
export async function discoverIds(url: string, log: Log, want?: FoundId["kind"]): Promise<FoundId[]> {
  const found = new Map<string, FoundId>();
  const add = (text: string, via: string) => {
    const ids = findIds(text);
    for (const id of findSegmentKeys(text)) if (!found.has(id)) found.set(id, { id, kind: "SEGMENT", via });
    for (const id of findPixelIds(text)) if (!found.has(id)) found.set(id, { id, kind: "META", via });
    for (const id of ids.gtm) if (!found.has(id)) found.set(id, { id, kind: "GTM", via });
    for (const id of ids.ga4) if (!found.has(id)) found.set(id, { id, kind: "GA4", via });
    for (const id of ids.gt) if (!found.has(id)) found.set(id, { id, kind: "GT", via });
  };

  log(`GET ${url}`);
  const page = await fetchPage(url, log, { headers: HEADERS, bytes: PAGE_BYTES });
  if (!page.response.ok) {
    // Bot protection (Cloudflare, Akamai, …) usually blocks data-center IPs like ours outright. Tag IDs rarely change,
    // so a public archived copy of the page is a good stand-in. Nothing found there means the original error stands.
    const message = blockedMessage(page.response, page.body, page.finalUrl);
    log(`The website refused the request (HTTP ${page.response.status}); trying its latest public archived copy`, "warn");
    const archived = await fetchArchived(url, log);
    if (archived) add(archived.body, `archived copy from ${archived.date}`);
    if (!found.size) throw new Error(archived ? `${message} Its latest archived copy (${archived.date}) has no tag IDs either.` : message);
    log(`Using the archived copy from ${archived!.date}: the live site may have changed since`, "warn");
    return [...found.values()];
  }
  const finalUrl = page.finalUrl;
  if (finalUrl !== url) log(`Redirected to ${finalUrl}`);
  log(`Read ${Math.round(page.body.length / 1024)} KB of HTML`);
  add(page.body, "page HTML");

  // Scan first-party scripts when the page itself has nothing, or not the kind of ID being looked for
  // (Segment write keys usually live in bundled JavaScript rather than the HTML).
  if (!found.size || (want && ![...found.values()].some((item) => item.kind === want))) {
    const origin = new URL(finalUrl);
    const scripts = [...page.body.matchAll(/<script[^>]+src=["']([^"']+)["']/gi)]
      .map((match) => { try { return new URL(match[1], finalUrl); } catch { return null; } })
      .filter((item): item is URL => !!item && item.hostname.endsWith(origin.hostname.replace(/^www\./, "")))
      .slice(0, want === "SEGMENT" ? 10 : 6);
    for (const script of scripts) {
      try {
        log(`Scanning script ${script.pathname}`);
        // A site that refused this server refuses its scripts too, so read them the way the page was read.
        const result = page.via === "relay"
          ? await fetchViaRelay(script.toString(), () => {})
          : await safeFetch(script.toString(), { headers: HEADERS, signal: AbortSignal.timeout(10_000) }, { redirects: 3, bytes: SCRIPT_BYTES });
        if (result?.response.ok) add(result.body, `script ${script.pathname}`);
      } catch {
        /* one unreachable script should not stop discovery */
      }
    }
  }
  return [...found.values()];
}

const ARCHIVE_HOST = "https://web.archive.org";

/**
 * The Internet Archive's latest snapshot of a page, unmodified (`id_` serves the original HTML without the archive's
 * toolbar or rewritten URLs). `2` as the timestamp means "closest to now", and the archive redirects to the snapshot.
 */
export async function fetchArchived(url: string, log: Log): Promise<{ body: string; date: string } | null> {
  try {
    const result = await safeFetch(`${ARCHIVE_HOST}/web/2id_/${url}`, { headers: HEADERS, signal: AbortSignal.timeout(20_000) }, { redirects: 6, bytes: PAGE_BYTES });
    if (!result.response.ok) { log(`No archived copy is available (HTTP ${result.response.status})`); return null; }
    const stamp = result.finalUrl.match(/\/web\/(\d{4})(\d{2})(\d{2})\d*id_\//);
    const date = stamp ? `${stamp[1]}-${stamp[2]}-${stamp[3]}` : "an unknown date";
    log(`Read ${Math.round(result.body.length / 1024)} KB of archived HTML (${date})`);
    return { body: result.body, date };
  } catch (error) {
    log(`Could not read an archived copy: ${error instanceof Error ? error.message : "unknown error"}`);
    return null;
  }
}

/** IDs referenced in page source the user copied from their own browser (for sites that block automated reads). */
export function idsFromSource(html: string, via = "pasted page source"): FoundId[] {
  const ids = findIds(html);
  return [
    ...ids.gtm.map((id) => ({ id, kind: "GTM" as const, via })),
    ...ids.ga4.map((id) => ({ id, kind: "GA4" as const, via })),
    ...ids.gt.map((id) => ({ id, kind: "GT" as const, via })),
    ...findPixelIds(html).map((id) => ({ id, kind: "META" as const, via })),
    ...findSegmentKeys(html).map((id) => ({ id, kind: "SEGMENT" as const, via })),
  ];
}

/** GA4 measurement IDs configured inside GTM containers (Google tag / GA4 tags). */
export async function ga4IdsFromContainers(containers: string[], log: Log): Promise<FoundId[]> {
  const output: FoundId[] = [];
  for (const id of containers.slice(0, 4)) {
    try {
      log(`Opening container ${id} to look for GA4 tags`);
      const resource = await fetchPublic("gtm", id);
      const matches = [...resource.source.matchAll(/"vtp_(?:tagId|measurementIdOverride|measurementId)"\s*:\s*"(G-[A-Z0-9]{6,15})"/g)].map((match) => match[1]);
      for (const ga4 of new Set(matches)) output.push({ id: ga4, kind: "GA4", via: `container ${id}` });
    } catch (error) {
      log(`Could not read ${id}: ${error instanceof Error ? error.message : "unknown error"}`);
    }
  }
  return output;
}

/** Meta Pixel IDs loaded by GTM containers (Custom HTML fbq('init', …) and Meta Pixel template tags). */
export async function pixelIdsFromContainers(containers: string[], log: Log): Promise<FoundId[]> {
  const output: FoundId[] = [];
  for (const id of containers.slice(0, 4)) {
    try {
      log(`Opening container ${id} to look for Meta Pixel tags`);
      const resource = await fetchPublic("gtm", id);
      for (const pixel of findPixelIds(resource.source)) output.push({ id: pixel, kind: "META", via: `container ${id}` });
    } catch (error) {
      log(`Could not read ${id}: ${error instanceof Error ? error.message : "unknown error"}`);
    }
  }
  return output;
}

/** Segment write keys loaded by GTM containers (Custom HTML snippets). */
export async function segmentKeysFromContainers(containers: string[], log: Log): Promise<FoundId[]> {
  const output: FoundId[] = [];
  for (const id of containers.slice(0, 4)) {
    try {
      log(`Opening container ${id} to look for a Segment snippet`);
      const resource = await fetchPublic("gtm", id);
      for (const key of findSegmentKeys(resource.source)) output.push({ id: key, kind: "SEGMENT", via: `container ${id}` });
    } catch (error) {
      log(`Could not read ${id}: ${error instanceof Error ? error.message : "unknown error"}`);
    }
  }
  return output;
}
