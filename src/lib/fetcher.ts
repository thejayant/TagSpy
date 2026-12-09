import { envNumber } from "./env";
import { ID_PATTERNS } from "./ids";

const GOOGLE_HOST = "https://www.googletagmanager.com";
const MAX_BYTES = envNumber("MAX_RESPONSE_BYTES", 6_000_000);
// Off by default: scan results are not kept on the server once a response is sent. CACHE_SECONDS>0 opts back in.
const CACHE_MS = (Number(process.env.CACHE_SECONDS?.trim()) || 0) * 1000;
const TIMEOUT_MS = 15_000;

export interface PublicResource {
  id: string;
  url: string;
  source: string;
  fetchedAt: string;
  cached: boolean;
}

const cache = new Map<string, { at: number; value: PublicResource }>();

export class NotPublishedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NotPublishedError";
  }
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
    if (size > MAX_BYTES) {
      await reader.cancel();
      throw new Error("The public response is larger than this server allows.");
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

/**
 * Fetches the public, published configuration for a container (gtm.js) or Google tag (gtag/js).
 * Only googletagmanager.com is contacted and IDs are validated first, so this cannot be used to reach arbitrary hosts.
 */
export async function fetchPublic(kind: "gtm" | "gtag", rawId: string, options: { fresh?: boolean } = {}): Promise<PublicResource> {
  const id = rawId.trim().toUpperCase();
  const valid = kind === "gtm" ? ID_PATTERNS.GTM.test(id) : ID_PATTERNS.GA4.test(id) || ID_PATTERNS.GT.test(id) || /^AW-\d{6,15}$/.test(id);
  if (!valid) throw new Error(`"${rawId}" is not a valid ${kind === "gtm" ? "container" : "Google tag"} ID.`);
  const key = `${kind}:${id}`;
  const hit = cache.get(key);
  if (!options.fresh && hit && Date.now() - hit.at < CACHE_MS) return { ...hit.value, cached: true };

  const url = kind === "gtm" ? `${GOOGLE_HOST}/gtm.js?id=${encodeURIComponent(id)}` : `${GOOGLE_HOST}/gtag/js?id=${encodeURIComponent(id)}`;
  const response = await fetch(url, {
    headers: { "User-Agent": "Mozilla/5.0 (compatible; TagSpy/2.0; +public-config-inspector)", Accept: "application/javascript, */*" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: "no-store",
  });
  if (response.status === 404 || response.status === 400) {
    throw new NotPublishedError(kind === "gtm" ? `${id} has no published container (Google returned ${response.status}).` : `Google has no public tag for ${id} (HTTP ${response.status}).`);
  }
  if (!response.ok) throw new Error(`Google responded with HTTP ${response.status} for ${id}.`);
  const source = await readLimited(response);
  if (!source.includes("var data")) throw new NotPublishedError(`The response for ${id} does not contain a published configuration.`);
  const value: PublicResource = { id, url, source, fetchedAt: new Date().toISOString(), cached: false };
  if (CACHE_MS > 0) cache.set(key, { at: Date.now(), value });
  if (cache.size > 200) cache.delete(cache.keys().next().value!);
  return value;
}

const META_HOST = "https://connect.facebook.net";

/**
 * Fetches a Meta Pixel's public configuration (the file every page with the pixel loads). Only
 * connect.facebook.net is contacted, and only for a numeric pixel ID.
 */
export async function fetchMetaConfig(rawId: string, options: { fresh?: boolean } = {}): Promise<PublicResource> {
  const id = rawId.trim();
  if (!ID_PATTERNS.META.test(id)) throw new Error(`"${rawId}" is not a valid Meta Pixel ID (10–20 digits).`);
  const key = `meta:${id}`;
  const hit = cache.get(key);
  if (!options.fresh && hit && Date.now() - hit.at < CACHE_MS) return { ...hit.value, cached: true };

  const url = `${META_HOST}/signals/config/${id}?v=2.9.200&r=stable`;
  const response = await fetch(url, {
    headers: { "User-Agent": "Mozilla/5.0 (compatible; TagSpy/2.0; +public-config-inspector)", Accept: "application/javascript, */*" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: "no-store",
  });
  if (response.status === 404 || response.status === 400) throw new NotPublishedError(`Meta has no public configuration for pixel ${id} (HTTP ${response.status}).`);
  if (!response.ok) throw new Error(`Meta responded with HTTP ${response.status} for pixel ${id}.`);
  const source = await readLimited(response);
  const value: PublicResource = { id, url, source, fetchedAt: new Date().toISOString(), cached: false };
  if (CACHE_MS > 0) cache.set(key, { at: Date.now(), value });
  if (cache.size > 200) cache.delete(cache.keys().next().value!);
  return value;
}

const OPENAI_HOST = "https://bzrcdn.openai.com";

/**
 * Fetches an OpenAI (ChatGPT Ads) pixel's public config, the same file its SDK loads on every page. Only
 * bzrcdn.openai.com is contacted, for a validated ID. A missing config is reported, not thrown: the SDK treats it as
 * "not_found" and still sends events.
 */
export async function fetchOpenAiConfig(rawId: string, options: { fresh?: boolean } = {}): Promise<{ url: string; found: boolean; json: unknown }> {
  const id = rawId.trim();
  if (!/^[A-Za-z0-9_-]{6,64}$/.test(id)) throw new Error(`"${rawId}" is not a valid OpenAI pixel ID.`);
  const url = `${OPENAI_HOST}/pixel-config/v1/${encodeURIComponent(id)}.json`;
  const key = `openai:${id}`;
  const hit = cache.get(key);
  if (!options.fresh && hit && Date.now() - hit.at < CACHE_MS) return { url, found: true, json: JSON.parse(hit.value.source) };
  const response = await fetch(url, {
    headers: { "User-Agent": "Mozilla/5.0 (compatible; TagSpy/2.0; +public-config-inspector)", Accept: "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: "no-store",
  });
  if (response.status === 404 || response.status === 403) return { url, found: false, json: null };
  if (!response.ok) throw new Error(`OpenAI responded with HTTP ${response.status} for pixel ${id}.`);
  const source = await readLimited(response);
  let json: unknown = null;
  try { json = JSON.parse(source); } catch { throw new Error(`OpenAI's config for pixel ${id} was not readable JSON.`); }
  if (CACHE_MS > 0) cache.set(key, { at: Date.now(), value: { id, url, source, fetchedAt: new Date().toISOString(), cached: false } });
  return { url, found: true, json };
}

const SEGMENT_HOST = "https://cdn.segment.com";

/**
 * Fetches a Segment source's public settings (what analytics.js loads on every page). Only cdn.segment.com
 * is contacted, and only for a validated write key.
 */
export async function fetchSegmentSettings(rawKey: string, options: { fresh?: boolean } = {}): Promise<PublicResource> {
  const key = rawKey.trim();
  if (!ID_PATTERNS.SEGMENT.test(key)) throw new Error(`"${rawKey}" is not a valid Segment write key.`);
  const cacheKey = `segment:${key}`;
  const hit = cache.get(cacheKey);
  if (!options.fresh && hit && Date.now() - hit.at < CACHE_MS) return { ...hit.value, cached: true };

  const url = `${SEGMENT_HOST}/v1/projects/${key}/settings`;
  const response = await fetch(url, {
    headers: { "User-Agent": "Mozilla/5.0 (compatible; TagSpy/2.0; +public-config-inspector)", Accept: "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: "no-store",
  });
  if (response.status === 404 || response.status === 400) throw new NotPublishedError(`Segment has no public settings for write key ${key} (HTTP ${response.status}). Check the key; the source may be disabled or deleted.`);
  if (!response.ok) throw new Error(`Segment responded with HTTP ${response.status} for write key ${key}.`);
  const source = await readLimited(response);
  const value: PublicResource = { id: key, url, source, fetchedAt: new Date().toISOString(), cached: false };
  if (CACHE_MS > 0) cache.set(cacheKey, { at: Date.now(), value });
  if (cache.size > 200) cache.delete(cache.keys().next().value!);
  return value;
}
