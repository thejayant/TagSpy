import fs from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { decode, extractDataJson } from "@/lib/compiled";
import { contentHash, diffGa4, diffGtm } from "@/lib/diff";
import { envNumber, envString } from "@/lib/env";
import { brandForTag } from "@/lib/brands";
import { primaryId, tagHeadline } from "@/lib/gtm/present";
import { parseContext, switchHref } from "@/lib/site-context";
import { parseGa4 } from "@/lib/ga4/parse";
import { parseGtm } from "@/lib/gtm/parse";
import { findIds, idKind, parseInput } from "@/lib/ids";
import { isPrivateAddress } from "@/lib/url-safety";

describe("ids", () => {
  it("classifies IDs and URLs", () => {
    expect(idKind("gtm-n233g8c")).toBe("GTM");
    expect(idKind("G-6SET8QZ3TV")).toBe("GA4");
    expect(idKind("GT-TNHG4H32")).toBe("GT");
    expect(parseInput(" example.com/path#x ")).toEqual({ type: "url", url: "https://example.com/path" });
    expect(() => parseInput("javascript:alert(1)")).toThrow();
    expect(() => parseInput("https://user:pw@example.com")).toThrow();
    expect(() => parseInput("localhost")).toThrow();
  });

  it("finds IDs in HTML", () => {
    const html = `<script src="https://www.googletagmanager.com/gtag/js?id=G-ABCDEF1234"></script><script>(function(w,d,s,l,i){})(window,document,'script','dataLayer','GTM-ABC1234');gtag('config','AW-123456789')</script>`;
    expect(findIds(html)).toEqual({ gtm: ["GTM-ABC1234"], ga4: ["G-ABCDEF1234"], gt: [], aw: ["AW-123456789"] });
  });
});

describe("compiled data", () => {
  it("extracts the data object without evaluating code, including braces inside strings", () => {
    const source = `var x=1;var data = {"resource":{"tags":[{"vtp_html":"<script>if(a){b()}</script>"}]}};alert("{");`;
    expect(extractDataJson(source)).toEqual({ resource: { tags: [{ vtp_html: "<script>if(a){b()}</script>" }] } });
  });

  it("decodes map/list encoding and keeps macro references", () => {
    expect(decode(["list", ["map", "a", 1, "b", ["macro", 3]]])).toEqual([{ a: 1, b: ["macro", 3] }]);
  });
});

describe("diff", () => {
  const ga4 = parseGa4(fs.readFileSync("tests/fixtures/gtag-G-6SET8QZ3TV.js", "utf8"), "G-6SET8QZ3TV", "x");
  const gtm = parseGtm(fs.readFileSync("tests/fixtures/gtm-GTM-N233G8C.js", "utf8"), "GTM-N233G8C", "x");

  it("ignores fetch time when hashing", () => {
    expect(contentHash({ ...ga4, fetchedAt: "2020-01-01T00:00:00Z" })).toBe(contentHash(ga4));
  });

  it("reports GA4 key event and rule changes", () => {
    const after = structuredClone(ga4);
    after.keyEvents = [...after.keyEvents.filter((name) => name !== "first_open"), "sign_up"];
    after.createdEvents[0].conditions[1].value = "thank-you";
    expect(diffGa4(ga4, after)).toEqual([
      { area: "Key events", change: "added", label: "sign_up" },
      { area: "Key events", change: "removed", label: "first_open" },
      { area: "Create custom events", change: "changed", label: "purchase", detail: "Changed conditions" },
    ]);
  });

  it("reports GTM tag changes by stable tag id", () => {
    const after = structuredClone(gtm);
    after.version = "81";
    after.tags = after.tags.filter((tag) => !tag.name.includes("Clarity"));
    const phone = after.tags.find((tag) => tag.name === "GA4 Event — Phone Call")!;
    phone.paused = true;
    const entries = diffGtm(gtm, after);
    expect(entries).toContainEqual({ area: "Container", change: "changed", label: "Published version", detail: "v80 → v81" });
    expect(entries).toContainEqual({ area: "Tags", change: "removed", label: "Custom HTML — Microsoft Clarity" });
    expect(entries).toContainEqual({ area: "Tags", change: "changed", label: "GA4 Event — Phone Call", detail: "paused" });
  });
});

describe("url safety", () => {
  it("blocks private and reserved addresses", () => {
    for (const address of ["127.0.0.1", "10.1.2.3", "192.168.1.1", "169.254.169.254", "::1", "fd00::1"]) expect(isPrivateAddress(address)).toBe(true);
    expect(isPrivateAddress("142.250.72.14")).toBe(false);
  });
});

describe("pasted page source", () => {
  it("finds container and measurement IDs in copied HTML", async () => {
    const { idsFromSource } = await import("@/lib/discover");
    const html = `<script async src="https://www.googletagmanager.com/gtag/js?id=G-ABCDEF1234"></script><script>(function(w,d,s,l,i){})(window,document,'script','dataLayer','GTM-ABC1234');</script>`;
    expect(idsFromSource(html)).toEqual([
      { id: "GTM-ABC1234", kind: "GTM", via: "pasted page source" },
      { id: "G-ABCDEF1234", kind: "GA4", via: "pasted page source" },
    ]);
    expect(idsFromSource("<html></html>")).toEqual([]);
  });
});

describe("blocked websites", () => {
  afterEach(() => { vi.unstubAllGlobals(); delete process.env.SCANNER_ALLOW_PRIVATE_HOSTS; });

  const challenge = () => new Response("<title>Just a moment...</title>", { status: 403, headers: { server: "cloudflare", "cf-mitigated": "challenge" } });

  it("falls back to the latest archived copy when bot protection blocks the page", async () => {
    process.env.SCANNER_ALLOW_PRIVATE_HOSTS = "true"; // no DNS lookups in tests
    const snapshot = "https://web.archive.org/web/20260506135503id_/https://shop.example/";
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url === "https://shop.example/") return challenge();
      if (url === "https://web.archive.org/web/2id_/https://shop.example/") return new Response(null, { status: 302, headers: { location: snapshot } });
      if (url === snapshot) return new Response(`<script>(function(w,i,g){})(window,'GTM-T28SJ9B3','google_tags_first_party');</script>`);
      throw new Error(`unexpected ${url}`);
    }));
    const { discoverIds } = await import("@/lib/discover");
    const logs: string[] = [];
    expect(await discoverIds("https://shop.example/", (text) => logs.push(text))).toEqual([{ id: "GTM-T28SJ9B3", kind: "GTM", via: "archived copy from 2026-05-06" }]);
    expect(logs.some((line) => line.includes("live site may have changed"))).toBe(true);
  });

  it("keeps the bot-protection explanation when no archived copy helps", async () => {
    process.env.SCANNER_ALLOW_PRIVATE_HOSTS = "true";
    vi.stubGlobal("fetch", vi.fn(async (url: string) => (url.startsWith("https://web.archive.org") ? new Response("", { status: 404 }) : challenge())));
    const { discoverIds } = await import("@/lib/discover");
    await expect(discoverIds("https://shop.example/", () => {})).rejects.toThrow(/Cloudflare bot protection/);
  });
});

describe("env", () => {
  it("treats blank hosting-dashboard variables as unset", () => {
    process.env.TAGSPY_TEST_NUMBER = "";
    expect(envNumber("TAGSPY_TEST_NUMBER", 120)).toBe(120);
    process.env.TAGSPY_TEST_NUMBER = "0";
    expect(envNumber("TAGSPY_TEST_NUMBER", 120)).toBe(120);
    process.env.TAGSPY_TEST_NUMBER = " 30 ";
    expect(envNumber("TAGSPY_TEST_NUMBER", 120)).toBe(30);
    process.env.TAGSPY_TEST_STRING = "  ";
    expect(envString("TAGSPY_TEST_STRING")).toBeUndefined();
    delete process.env.TAGSPY_TEST_NUMBER;
    delete process.env.TAGSPY_TEST_STRING;
  });
});

describe("brands", () => {
  it("resolves vendor logos from the vendor, the tag group or the tag type", () => {
    const logo = (tag: Parameters<typeof brandForTag>[0]) => { const brand = brandForTag(tag); return brand && "logo" in brand ? brand.name : brand; };
    expect(logo({ vendor: "Meta Pixel", group: "Custom" })).toBe("Meta Pixel");
    expect(logo({ group: "Microsoft Advertising" })).toBe("Microsoft Advertising");
    expect(logo({ type: "Google Analytics: GA4 Event" })).toBe("Google Analytics");
    expect(brandForTag({ vendor: "Criteo" })).toEqual({ name: "Criteo", letter: "C", color: "#FE5000" });
    expect(brandForTag({ group: "Custom" })).toBeUndefined();
  });
});

describe("tag presentation", () => {
  const tag = (name: string, identifiers: { label: string; value: string }[] = [], ids: string[] = []) => ({ name, identifiers, ids });
  it("builds short list headlines without the trigger, paused marker or primary ID", () => {
    expect(tagHeadline(tag("Universal Analytics (Paused) · All Page Views"), "All Page Views")).toBe("Universal Analytics");
    expect(tagHeadline(tag("Google Ads Remarketing — AW-952377818 / Adwords Remarketing", [{ label: "Conversion ID", value: "AW-952377818" }]))).toBe("Google Ads Remarketing — Adwords Remarketing");
    expect(tagHeadline(tag("GA4 Event — click_to_call", [{ label: "Event name", value: "click_to_call" }, { label: "Measurement ID", value: "G-ABC123" }]))).toBe("GA4 Event — click_to_call");
    expect(primaryId(tag("Custom HTML — Meta Pixel", [{ label: "Vendor", value: "Meta Pixel" }], ["1882987898627194"]))).toBe("1882987898627194");
  });
});

describe("GA4 / Tag Manager switching", () => {
  it("opens the one known ID, else re-runs the searched site, else the first ID", () => {
    expect(switchHref("gtm", { site: "example.com", ga4: ["G-AAA"], gtm: ["GTM-ONE"], meta: [], segment: [] })).toBe("/gtm?id=GTM-ONE");
    expect(switchHref("gtm", { site: "example.com", ga4: ["G-AAA"], gtm: [], meta: [], segment: [] })).toBe("/gtm?q=example.com");
    expect(switchHref("ga4", { ga4: ["G-AAA", "G-BBB"], gtm: ["GTM-ONE"], meta: [], segment: [] })).toBe("/ga4?id=G-AAA");
    expect(switchHref("ga4", parseContext(""))).toBe("/ga4");
  });
});

describe("Meta switching", () => {
  it("routes numeric pixel IDs to the Meta page", () => {
    expect(switchHref("meta", { site: "example.com", ga4: [], gtm: ["GTM-ONE"], meta: ["1882987898627194"], segment: [] })).toBe("/meta?id=1882987898627194");
    expect(switchHref("meta", { site: "example.com", ga4: [], gtm: [], meta: [], segment: [] })).toBe("/meta?q=example.com");
  });
});
