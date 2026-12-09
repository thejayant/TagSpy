/** Public identity details of a website, read from its HTML: icon, name, social profiles, contacts and organization data. */

export interface SiteDetails {
  /** Best icon for display: apple-touch-icon, then the largest <link rel=icon>, then /favicon.ico. */
  favicon: string | null;
  siteName: string | null;
  ogType: string | null;
  twitter: string | null;
  socials: { network: string; url: string }[];
  phones: string[];
  emails: string[];
  organization: { type: string; name: string | null; logo: string | null; telephone: string | null; email: string | null; address: string | null; sameAs: string[] } | null;
  feeds: string[];
  /** Sitemaps listed in robots.txt (filled in by the scan). */
  sitemaps: string[];
}

const ATTR = (tag: string, name: string) => new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag)?.slice(1).find((value) => value !== undefined) ?? null;
const resolve = (url: string | null, base: string) => { if (!url) return null; try { return new URL(url.replace(/&amp;/g, "&"), base).toString(); } catch { return null; } };

const SOCIAL: [RegExp, string][] = [
  [/^(?:www\.|m\.)?facebook\.com$|^fb\.com$/, "Facebook"], [/^(?:www\.)?instagram\.com$/, "Instagram"], [/^(?:[\w-]+\.)?linkedin\.com$/, "LinkedIn"],
  [/^(?:www\.)?(?:x|twitter)\.com$/, "X"], [/^(?:www\.|m\.)?youtube\.com$|^youtu\.be$/, "YouTube"], [/^(?:www\.)?tiktok\.com$/, "TikTok"],
  [/^(?:[\w-]+\.)?pinterest\.[a-z.]+$/, "Pinterest"], [/^(?:www\.)?threads\.(?:net|com)$/, "Threads"], [/^(?:www\.)?github\.com$/, "GitHub"],
  [/^(?:www\.)?(?:discord\.gg|discord\.com)$/, "Discord"], [/^t\.me$/, "Telegram"], [/^wa\.me$|^api\.whatsapp\.com$/, "WhatsApp"], [/^(?:www\.)?yelp\.[a-z.]+$/, "Yelp"],
  [/^(?:www\.)?houzz\.[a-z.]+$/, "Houzz"], [/^maps\.app\.goo\.gl$|^g\.page$/, "Google Business Profile"], [/^(?:www\.)?bsky\.app$/, "Bluesky"], [/^(?:www\.)?reddit\.com$/, "Reddit"],
];
/** Share buttons and embeds link to the network too, but are not the site's own profile. */
const NOT_PROFILE = /sharer|\/share|intent\/|\/plugins\/|\/embed|\/watch\?|\/tr\?|\/dialog\/|\/hashtag\/|policy|privacy|\/legal|developers\./i;

function iconScore(rel: string, sizes: string | null, href: string): number {
  if (rel.includes("apple-touch-icon")) return 1000;
  if (/\.svg(?:\?|$)/i.test(href)) return 900;
  const size = Math.max(0, ...(sizes ?? "").split(/\s+/).map((item) => Number(item.split("x")[0]) || 0));
  return size || 16;
}

function walkJsonLd(node: unknown, out: Record<string, unknown>[]): void {
  if (Array.isArray(node)) node.forEach((item) => walkJsonLd(item, out));
  else if (node && typeof node === "object") {
    out.push(node as Record<string, unknown>);
    const graph = (node as Record<string, unknown>)["@graph"];
    if (graph) walkJsonLd(graph, out);
  }
}

const text = (value: unknown): string | null => (typeof value === "string" ? value.trim() || null : value && typeof value === "object" && typeof (value as { url?: unknown }).url === "string" ? (value as { url: string }).url : null);

export function readDetails(html: string, meta: Record<string, string>, pageUrl: string): SiteDetails {
  const base = pageUrl || "https://invalid.local/";
  let favicon: { href: string; score: number } | null = null;
  const feeds: string[] = [];
  for (const [tag] of html.matchAll(/<link\b[^>]*>/gi)) {
    const rel = (ATTR(tag, "rel") ?? "").toLowerCase();
    const href = resolve(ATTR(tag, "href"), base);
    if (!href) continue;
    if (/(?:^|\s)(?:icon|shortcut icon|apple-touch-icon(?:-precomposed)?)(?:\s|$)/.test(rel)) {
      const score = iconScore(rel, ATTR(tag, "sizes"), href);
      if (!favicon || score > favicon.score) favicon = { href, score };
    }
    if (rel.includes("alternate") && /rss|atom/i.test(ATTR(tag, "type") ?? "") && !/comments/i.test(href)) feeds.push(href);
  }

  const socials = new Map<string, { network: string; url: string }>();
  const phones = new Set<string>();
  const emails = new Set<string>();
  for (const [, raw] of html.matchAll(/<a\b[^>]*\bhref\s*=\s*["']([^"']+)["']/gi)) {
    const href = raw.replace(/&amp;/g, "&").trim();
    if (/^tel:/i.test(href)) { const phone = decodeURIComponent(href.slice(4)).replace(/[^\d+()\-.\s]/g, "").trim(); if (phone.replace(/\D/g, "").length >= 7) phones.add(phone); continue; }
    if (/^mailto:/i.test(href)) { const email = decodeURIComponent(href.slice(7).split("?")[0]).trim().toLowerCase(); if (/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/.test(email)) emails.add(email); continue; }
    let url: URL;
    try { url = new URL(href, base); } catch { continue; }
    const network = SOCIAL.find(([pattern]) => pattern.test(url.hostname.toLowerCase()))?.[1];
    if (!network || NOT_PROFILE.test(url.pathname + url.search) || (url.pathname === "/" && !["WhatsApp", "Google Business Profile"].includes(network))) continue;
    if (![...socials.values()].some((item) => item.network === network)) socials.set(url.toString(), { network, url: url.toString() });
  }

  const nodes: Record<string, unknown>[] = [];
  for (const [, body] of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) { try { walkJsonLd(JSON.parse(body.trim()), nodes); } catch { /* malformed JSON-LD is common */ } }
  const isOrg = (node: Record<string, unknown>) => { const type = ([] as unknown[]).concat(node["@type"] ?? []).map(String); return type.find((item) => /Organization|LocalBusiness|Corporation|Store|Restaurant|Contractor|Business|Brand/i.test(item)); };
  const orgNode = nodes.find((node) => isOrg(node) && (node.name || node.logo));
  let organization: SiteDetails["organization"] = null;
  if (orgNode) {
    const address = orgNode.address && typeof orgNode.address === "object" ? orgNode.address as Record<string, unknown> : null;
    const addressText = typeof orgNode.address === "string" ? orgNode.address : address ? [address.streetAddress, address.addressLocality, address.addressRegion, address.postalCode, address.addressCountry && typeof address.addressCountry === "object" ? (address.addressCountry as { name?: string }).name : address.addressCountry].filter((part) => typeof part === "string" && part.trim()).join(", ") || null : null;
    organization = {
      type: isOrg(orgNode)!,
      name: text(orgNode.name), logo: resolve(text(orgNode.logo), base), telephone: text(orgNode.telephone), email: text(orgNode.email), address: addressText,
      sameAs: ([] as unknown[]).concat(orgNode.sameAs ?? []).filter((item): item is string => typeof item === "string").slice(0, 12),
    };
  }

  return {
    favicon: favicon?.href ?? (pageUrl ? resolve("/favicon.ico", base) : null),
    siteName: meta["og:site_name"] ?? meta["application-name"] ?? organization?.name ?? null,
    ogType: meta["og:type"] ?? null,
    twitter: meta["twitter:site"] ?? meta["twitter:creator"] ?? null,
    socials: [...socials.values()],
    phones: [...phones].slice(0, 6),
    emails: [...emails].slice(0, 6),
    organization,
    feeds: [...new Set(feeds)].slice(0, 4),
    sitemaps: [],
  };
}
