import { VENDORS } from "../gtm/catalog";

/**
 * Every tag a page loads, read from its HTML: external scripts, inline snippets, tracking pixels (<img>, often inside
 * <noscript>) and iframes. Known vendors are named with their IDs; any other third-party host is still listed, so a tag
 * TagSpy has no pattern for is never silently missed.
 */
export interface PageTag {
  /** Vendor name when recognized, otherwise null (an unrecognized third-party host). */
  vendor: string | null;
  kind: "script" | "inline" | "pixel" | "iframe";
  /** Host the tag loads from; null for inline code. */
  host: string | null;
  ids: string[];
  /** True when the tag sits in <head> (loads before the page renders). */
  inHead: boolean;
}

export interface SiteVerification {
  service: string;
  /** The <meta name> that carries the token. */
  tag: string;
}

/** Search-engine and platform ownership tags (<meta name="…" content="token">). */
const VERIFICATION_TAGS: Record<string, string> = {
  "google-site-verification": "Google Search Console",
  "msvalidate.01": "Bing Webmaster Tools",
  "yandex-verification": "Yandex Webmaster",
  "baidu-site-verification": "Baidu Search Resource Platform",
  "p:domain_verify": "Pinterest",
  "facebook-domain-verification": "Meta Business",
  "naver-site-verification": "Naver Search Advisor",
  "norton-safeweb-site-verification": "Norton Safe Web",
  "ahrefs-site-verification": "Ahrefs",
};

const ATTR = (tag: string, name: string) => new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag)?.slice(1).find((value) => value !== undefined) ?? null;

/** Hosts and loaders checked before the tag vendor list: Google tag loaders by ID prefix, page services and library CDNs. */
const PAGE_KNOWN: Array<{ pattern: RegExp; name: string | ((match: RegExpExecArray) => string); id?: (match: RegExpExecArray) => string }> = [
  { pattern: /googletagmanager\.com\/gtag\/js\?id=((AW|G|GT|DC)-[A-Z0-9]+)/i, name: (match) => ({ AW: "Google Ads", G: "Google Analytics", GT: "Google tag", DC: "Floodlight (Campaign Manager 360 / DV360)" } as Record<string, string>)[match[2].toUpperCase()], id: (match) => match[1].toUpperCase() },
  { pattern: /["']((GTM|G|GT|AW)-[A-Z0-9]{4,15})["']\s*,\s*["']google_tags_first_party["']/, name: (match) => (match[2] === "GTM" ? "Google Tag Manager (tag gateway)" : "Google tag (tag gateway)"), id: (match) => match[1] },
  { pattern: /google\.com\/recaptcha|recaptcha\.net\/recaptcha|gstatic\.com\/recaptcha/i, name: "Google reCAPTCHA" },
  { pattern: /static\.cloudflareinsights\.com/i, name: "Cloudflare Web Analytics" },
  { pattern: /cdn\.trustindex\.io/i, name: "Trustindex (reviews widget)" },
  { pattern: /code\.jquery\.com|cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com|unpkg\.com|ajax\.googleapis\.com\/ajax\/libs/i, name: "JavaScript library CDN" },
];

function vendorOf(text: string): { name: string; ids: string[] } | null {
  for (const known of PAGE_KNOWN) {
    const match = known.pattern.exec(text);
    if (match) return { name: typeof known.name === "string" ? known.name : known.name(match), ids: known.id ? [known.id(match)] : [] };
  }
  const vendor = VENDORS.find((item) => item.pattern.test(text));
  if (!vendor) return null;
  const ids = vendor.idPattern ? [...new Set([...text.matchAll(vendor.idPattern)].map((match) => match.slice(1).find(Boolean)).filter((id): id is string => !!id))] : [];
  return { name: vendor.name, ids };
}

const hostOf = (url: string, base: string) => { try { return new URL(url, base).hostname.toLowerCase(); } catch { return null; } };
const apex = (host: string) => host.split(".").slice(-2).join(".");

export function readPageTags(html: string, pageUrl: string): PageTag[] {
  const headEnd = (() => { const index = html.search(/<\/head\s*>/i); return index < 0 ? html.length : index; })();
  const pageHost = hostOf(pageUrl, pageUrl) ?? "";
  const thirdParty = (host: string | null) => !!host && apex(host) !== apex(pageHost);
  const tags: PageTag[] = [];
  const push = (tag: PageTag) => {
    const same = tags.find((item) => item.vendor === tag.vendor && item.host === tag.host && item.kind === tag.kind);
    if (same) { same.ids = [...new Set([...same.ids, ...tag.ids])]; same.inHead ||= tag.inHead; return; }
    tags.push(tag);
  };

  for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    const [, attrs, body] = match;
    const inHead = match.index! < headEnd;
    const src = ATTR(attrs, "src");
    if (src) {
      const host = hostOf(src, pageUrl);
      const vendor = vendorOf(src);
      if (vendor || thirdParty(host)) push({ vendor: vendor?.name ?? null, kind: "script", host, ids: vendor?.ids ?? [], inHead });
    } else if (body.trim() && !/^(?:application\/(?:ld\+)?json|text\/template)/i.test(ATTR(attrs, "type") ?? "")) {
      const vendor = vendorOf(body);
      if (vendor) push({ vendor: vendor.name, kind: "inline", host: null, ids: vendor.ids, inHead });
    }
  }
  for (const match of html.matchAll(/<(img|iframe)\b([^>]*)>/gi)) {
    const src = ATTR(match[2], "src");
    if (!src) continue;
    const host = hostOf(src, pageUrl);
    const vendor = vendorOf(src);
    // Third-party images are usually content; only 1×1 / hidden ones (or known pixel hosts) are tags.
    const hidden = /\b(?:width|height)\s*=\s*["']?1["']?\b|display\s*:\s*none|visibility\s*:\s*hidden/i.test(match[2]);
    if (match[1].toLowerCase() === "img" && !vendor && !hidden) continue;
    if (match[1].toLowerCase() === "iframe" && !vendor) continue;
    if (vendor || thirdParty(host)) push({ vendor: vendor?.name ?? null, kind: match[1].toLowerCase() === "img" ? "pixel" : "iframe", host, ids: vendor?.ids ?? [], inHead: match.index! < headEnd });
  }
  return tags.sort((a, b) => Number(b.inHead) - Number(a.inHead) || Number(!a.vendor) - Number(!b.vendor) || (a.vendor ?? a.host ?? "").localeCompare(b.vendor ?? b.host ?? ""));
}

export function readVerifications(meta: Record<string, string>): SiteVerification[] {
  const found: SiteVerification[] = [];
  for (const [name, value] of Object.entries(meta)) {
    if (!value) continue;
    const service = VERIFICATION_TAGS[name.toLowerCase()];
    // Unlisted "*-verification" / "*-site-verification" tags are still ownership proofs; show them by name.
    if (service) found.push({ service, tag: name });
    else if (/(?:^|-)(?:site-)?verif(?:y|ication)$|_verify$|-validate/i.test(name)) found.push({ service: name, tag: name });
  }
  return found;
}
