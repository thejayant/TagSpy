import { fetchPublic } from "./fetcher";
import { VENDORS } from "./gtm/catalog";
import { detectTagGateway, findIds, findPixelIds, findSegmentKeys, type TagGateway } from "./ids";
import { safeFetch } from "./url-safety";

export interface FoundId {
  id: string;
  kind: "GTM" | "GA4" | "GT" | "AW" | "META" | "SEGMENT";
  via: string;
}

type Log = (text: string) => void;

const PAGE_BYTES = 3_000_000;
const SCRIPT_BYTES = 1_500_000;
const HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.8",
};

const DIRECT_ID_HINT = "Enter the container or measurement ID directly instead (find it in the page source, or with Google Tag Assistant).";

/** Explains non-OK page responses, recognizing bot-protection challenges we cannot (and should not) pass. */
export function blockedMessage(response: Response, body: string): string {
  const header = (name: string) => response.headers.get(name)?.toLowerCase() ?? "";
  const server = header("server");
  const vendor = header("cf-mitigated") || server.includes("cloudflare") || /just a moment|cf-chl|challenges\.cloudflare\.com/i.test(body) ? "Cloudflare"
    : server.includes("akamai") || /akamai/i.test(body) ? "Akamai"
    : /datadome/i.test(body) || header("x-datadome") ? "DataDome"
    : /incapsula|imperva/i.test(body) ? "Imperva"
    : server.includes("sucuri") ? "Sucuri"
    : null;
  if (vendor && [403, 429, 503].includes(response.status)) {
    return `${new URL(response.url || "https://site").hostname || "This website"} is protected by ${vendor} bot protection, which blocks automated page reads (HTTP ${response.status}). ${DIRECT_ID_HINT}`;
  }
  if ([401, 403, 429].includes(response.status)) return `The website refused the request (HTTP ${response.status}); it may block automated or data-center traffic. ${DIRECT_ID_HINT}`;
  return `The website answered HTTP ${response.status}. ${DIRECT_ID_HINT}`;
}

/** Reads a page's HTML (redirects and private networks checked), explaining bot-protection blocks. */
export async function fetchPage(url: string, log: Log): Promise<{ body: string; finalUrl: string }> {
  log(`GET ${url}`);
  const page = await safeFetch(url, { headers: HEADERS, signal: AbortSignal.timeout(15_000) }, { redirects: 5, bytes: PAGE_BYTES });
  if (!page.response.ok) throw new Error(blockedMessage(page.response, page.body));
  if (page.finalUrl !== url) log(`Redirected to ${page.finalUrl}`);
  log(`Read ${Math.round(page.body.length / 1024)} KB of HTML`);
  return { body: page.body, finalUrl: page.finalUrl };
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
    for (const id of ids.aw) if (!found.has(id)) found.set(id, { id, kind: "AW", via });
  };

  const page = await fetchPage(url, log);
  const finalUrl = page.finalUrl;
  add(page.body, "page HTML");
  for (const line of tagSetupNotes(page.body)) log(line);
  const gateway = detectTagGateway(page.body);
  if (gateway) {
    log(`${gatewayLabel(gateway)}: ${gateway.ids.join(", ")} ${gateway.ids.length === 1 ? "loads" : "load"} from the site's own domain, not googletagmanager.com`);
    for (const id of gateway.ids) { const item = found.get(id); if (item) item.via = gatewayLabel(gateway); }
  }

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
        const result = await safeFetch(script.toString(), { headers: HEADERS, signal: AbortSignal.timeout(10_000) }, { redirects: 3, bytes: SCRIPT_BYTES });
        add(result.body, `script ${script.pathname}`);
      } catch {
        /* one unreachable script should not stop discovery */
      }
    }
  }
  return [...found.values()];
}

/** IDs referenced in page source the user copied from their own browser (for sites that block automated reads). */
export function idsFromSource(html: string, via = "pasted page source"): FoundId[] {
  const ids = findIds(html);
  const gateway = detectTagGateway(html);
  const label = gateway ? `${via}, ${gatewayLabel(gateway)}` : via;
  return [
    ...ids.gtm.map((id) => ({ id, kind: "GTM" as const, via: gateway?.ids.includes(id) ? label : via })),
    ...ids.ga4.map((id) => ({ id, kind: "GA4" as const, via: gateway?.ids.includes(id) ? label : via })),
    ...ids.gt.map((id) => ({ id, kind: "GT" as const, via: gateway?.ids.includes(id) ? label : via })),
    ...ids.aw.map((id) => ({ id, kind: "AW" as const, via: gateway?.ids.includes(id) ? label : via })),
    ...findPixelIds(html).map((id) => ({ id, kind: "META" as const, via })),
    ...findSegmentKeys(html).map((id) => ({ id, kind: "SEGMENT" as const, via })),
  ];
}

const OTHER_TAG_MANAGERS = new Set(["Tealium iQ", "Adobe Experience Platform Tags", "Piwik PRO Tag Manager", "Matomo Tag Manager", "Ensighten", "Commanders Act", "Segment"]);

/**
 * Tag setup worth reporting while looking for IDs: other tag managers on the page (their tags are not in a GTM
 * container) and GTM served from the site's own tagging server (server-side GTM / Stape custom loaders).
 */
export function tagSetupNotes(html: string): string[] {
  const notes: string[] = [];
  for (const vendor of VENDORS.filter((item) => OTHER_TAG_MANAGERS.has(item.name) && item.pattern.test(html))) {
    const ids = vendor.idPattern ? [...new Set([...html.matchAll(vendor.idPattern)].map((match) => match.slice(1).find(Boolean)).filter(Boolean))] : [];
    notes.push(`Also uses ${vendor.name}${ids.length ? ` (${ids.slice(0, 3).join(", ")})` : ""}: its tags are managed outside Google Tag Manager`);
  }
  const hosts = [...new Set([...html.matchAll(/https?:\/\/([a-z0-9.-]+)\/gtm\.js\?id=GTM-/gi)].map((match) => match[1].toLowerCase()).filter((host) => host !== "www.googletagmanager.com"))];
  for (const host of hosts) notes.push(`Server-side GTM: the container loads from ${host}, the site's own tagging server`);
  return notes;
}

/** "Google tag gateway at /metrics/" — how a first-party-served tag is described in logs and ID sources. */
export function gatewayLabel(gateway: TagGateway): string {
  return gateway.path ? `Google tag gateway at ${gateway.path}` : "Google tag gateway";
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
