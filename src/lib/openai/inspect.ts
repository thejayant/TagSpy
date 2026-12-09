import { fetchOpenAiConfig, fetchPublic } from "../fetcher";
import { parseGtm } from "../gtm/parse";
import { findIds } from "../ids";
import { readOpenAiCode } from "./parse";
import type { OpenAiInstall, OpenAiPixel, OpenAiReport } from "./types";

type Log = (text: string, level?: "info" | "ok" | "warn") => void;

export interface OpenAiSource { where: string; code: string; paused?: boolean }

/** OpenAI pixel code inside GTM containers: Custom HTML tags with oaiq calls, and gallery templates that load the SDK. */
export async function openAiSourcesFromContainers(containers: string[], log: Log): Promise<{ sources: OpenAiSource[]; templates: { where: string; ids: string[]; paused: boolean }[] }> {
  const sources: OpenAiSource[] = [];
  const templates: { where: string; ids: string[]; paused: boolean }[] = [];
  for (const id of [...new Set(containers)].slice(0, 4)) {
    try {
      log(`Opening container ${id} to look for OpenAI pixel tags`);
      const resource = await fetchPublic("gtm", id);
      const container = parseGtm(resource.source, id, resource.url);
      for (const tag of container.tags) {
        const where = `${id} · ${tag.name}`;
        if (tag.html && /oaiq|bzr(?:cdn)?\.openai\.com/.test(tag.html)) sources.push({ where, code: tag.html, paused: tag.paused });
        else if (tag.vendor === "OpenAI Ads Pixel") templates.push({ where, ids: tag.ids, paused: tag.paused });
      }
    } catch (error) {
      log(`Could not read ${id}: ${error instanceof Error ? error.message : "unknown error"}`, "warn");
    }
  }
  return { sources, templates };
}

/**
 * Builds the report: every pixel ID found in the sources (or given directly), its public config, and each install.
 * Measure calls that sit apart from an init (a GTM event tag) are attached to every pixel on the page.
 */
export async function inspectOpenAi(target: string, input: { pixelIds?: string[]; sources: OpenAiSource[]; templates?: { where: string; ids: string[]; paused: boolean }[]; scanned: string[] }, log: Log, options: { fresh?: boolean } = {}): Promise<OpenAiReport> {
  const installsById = new Map<string, OpenAiInstall[]>();
  const loose: OpenAiInstall[] = [];
  for (const source of input.sources) {
    for (const [pixelId, install] of readOpenAiCode(source.code, source.where)) {
      const withPause = source.paused ? { ...install, paused: true } : install;
      if (pixelId === "*") loose.push(withPause);
      else installsById.set(pixelId, [...(installsById.get(pixelId) ?? []), withPause]);
    }
  }
  for (const template of input.templates ?? []) {
    for (const pixelId of template.ids.length ? template.ids : ["(set in template)"]) {
      installsById.set(pixelId, [...(installsById.get(pixelId) ?? []), { where: template.where, method: "GTM template", debug: false, userFields: [], consent: "not managed", events: [], ...(template.paused ? { paused: true } : {}) }]);
    }
  }
  for (const id of input.pixelIds ?? []) if (!installsById.has(id)) installsById.set(id, []);
  const ids = [...installsById.keys()].filter((id) => id !== "(variable)" && id !== "(set in template)");
  if (!installsById.size) throw new Error(`No OpenAI Ads pixel was found in ${input.scanned.join(", ") || "the input"}.`);

  const pixels: OpenAiPixel[] = [];
  for (const pixelId of [...installsById.keys()]) {
    let config: OpenAiPixel["config"] = { found: false, automaticAdvancedMatching: null, url: "", raw: null };
    if (ids.includes(pixelId)) {
      log(`Fetching the public config of OpenAI pixel ${pixelId} from bzrcdn.openai.com`);
      const result = await fetchOpenAiConfig(pixelId, options);
      const raw = result.json as { automatic_advanced_matching_enabled?: unknown } | null;
      config = { found: result.found, automaticAdvancedMatching: typeof raw?.automatic_advanced_matching_enabled === "boolean" ? raw.automatic_advanced_matching_enabled : null, url: result.url, raw: result.json };
      log(result.found ? `Pixel ${pixelId} is live; automatic advanced matching ${config.automaticAdvancedMatching ? "on" : config.automaticAdvancedMatching === false ? "off" : "not set"}` : `OpenAI has no config for ${pixelId}: the ID may be wrong or deleted`, result.found ? "ok" : "warn");
    }
    pixels.push({ pixelId, config, installs: [...(installsById.get(pixelId) ?? []), ...loose] });
  }
  return { kind: "openai", target, fetchedAt: new Date().toISOString(), pixels, scanned: input.scanned };
}

/** GTM container IDs referenced in page HTML (to look inside them for OpenAI tags). */
export const containersIn = (html: string) => findIds(html).gtm;
