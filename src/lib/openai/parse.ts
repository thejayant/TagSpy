import type { OpenAiEvent, OpenAiInstall } from "./types";

/**
 * Reads OpenAI pixel installs from code (page HTML or a GTM Custom HTML tag). Call shapes follow
 * developers.openai.com/ads/measurement-pixel: oaiq("init", { pixelId, debug, user }), oaiq("consent", bool),
 * oaiq("measure", event, data, { custom_event_name }), and the image tag bzr.openai.com/v1/sdk/events?pid=…&event=….
 * Nothing is executed; values written as variables (not literals) are reported as unknown.
 */

/** Pixel IDs are opaque strings in OpenAI's docs; this only rejects values that cannot be an ID. */
export const OPENAI_PIXEL_ID = /^[A-Za-z0-9_-]{6,64}$/;

/** The text of each top-level argument of every oaiq(...) call, quotes and nesting respected. */
export function oaiqCalls(code: string): string[][] {
  const calls: string[][] = [];
  for (const match of code.matchAll(/\boaiq\s*\(/g)) {
    const args: string[] = [];
    let depth = 0;
    let quote: string | null = null;
    let start = match.index! + match[0].length;
    for (let index = start; index < code.length; index++) {
      const char = code[index];
      if (quote) {
        if (char === "\\") index++;
        else if (char === quote) quote = null;
        continue;
      }
      if (char === '"' || char === "'" || char === "`") quote = char;
      else if (char === "(" || char === "{" || char === "[") depth++;
      else if ((char === ")" || char === "}" || char === "]") && depth > 0) depth--;
      else if (char === "," && depth === 0) { args.push(code.slice(start, index).trim()); start = index + 1; }
      else if (char === ")" && depth === 0) { args.push(code.slice(start, index).trim()); calls.push(args.filter(Boolean)); break; }
    }
  }
  return calls;
}

const literal = (text: string | undefined) => (text ? /^["'`]([^"'`]*)["'`]$/.exec(text.trim())?.[1] : undefined);
const field = (objectText: string | undefined, key: string) => (objectText ? new RegExp(`["']?${key}["']?\\s*:\\s*["'\`]([^"'\`]+)["'\`]`).exec(objectText)?.[1] : undefined);

/** Installs found in one piece of code, keyed by pixel ID. "*" holds measure/consent calls with no init in the same code. */
export function readOpenAiCode(code: string, where: string): Map<string, OpenAiInstall> {
  const installs = new Map<string, OpenAiInstall>();
  const calls = oaiqCalls(code);
  const consentCalls = calls.filter((args) => literal(args[0]) === "consent").map((args) => args[1]?.trim());
  const consent: OpenAiInstall["consent"] = !consentCalls.length ? "not managed"
    : consentCalls[0] === "false" || consentCalls[0] === "!1" ? (consentCalls.some((value) => value === "true" || value === "!0") ? "denied then granted" : "denied by default")
    : "granted";
  const events: OpenAiEvent[] = calls.filter((args) => literal(args[0]) === "measure").map((args) => {
    const name = literal(args[1]) ?? "(variable)";
    const customName = field(args[3], "custom_event_name");
    const dataType = field(args[2], "type");
    return { name, ...(customName ? { customName } : {}), ...(dataType ? { dataType } : {}) };
  });
  const inits = calls.filter((args) => literal(args[0]) === "init");
  for (const args of inits) {
    const pixelId = field(args[1], "pixelId") ?? "(variable)";
    installs.set(pixelId, {
      where, method: "snippet",
      debug: /\bdebug\s*:\s*(?:true|!0)\b/.test(args[1] ?? ""),
      userFields: [...new Set([...(args[1] ?? "").matchAll(/["']?([a-z_]+_sha256)["']?\s*:/g)].map((match) => match[1]))],
      consent, events,
    });
  }
  // Measure calls without an init here (e.g. a GTM event tag) report to whatever pixel the page initialised.
  if (!inits.length && (events.length || consentCalls.length)) installs.set("*", { where, method: "snippet", debug: false, userFields: [], consent, events });
  for (const match of code.matchAll(/bzr\.openai\.com\/v1\/sdk\/events\?([^"'\s<>]+)/g)) {
    const params = new URLSearchParams(match[1].replace(/&amp;/g, "&"));
    const pixelId = params.get("pid");
    if (!pixelId) continue;
    const install = installs.get(pixelId) ?? { where, method: "image tag" as const, debug: false, userFields: [], consent, events: [] };
    const event = params.get("event");
    if (event && !install.events.some((item) => item.name === event)) install.events.push({ name: event });
    installs.set(pixelId, install);
  }
  return installs;
}
