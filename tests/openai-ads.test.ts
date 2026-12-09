import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { describeExpression, parseGa4 } from "@/lib/ga4/parse";
import { readOpenAiCode, oaiqCalls } from "@/lib/openai/parse";
import { readPageTags, readVerifications } from "@/lib/site/page-tags";

describe("OpenAI pixel code", () => {
  // Shape from developers.openai.com/ads/measurement-pixel; this init is the one found live on idealsteelbuildingsofca.com.
  const snippet = `!function(w,d,s,u){if(w.oaiq)return;var q=function(){q.q.push(arguments)};q.q=[];w.oaiq=q;}(window,document,"script","https://bzrcdn.openai.com/sdk/oaiq.min.js");oaiq("init",{pixelId:"9hKGNR9nAZmbXspcLwqP2J",debug:true});`;

  it("reads init options, consent and events", () => {
    const installs = readOpenAiCode(`${snippet} oaiq("consent", false); oaiq("measure", "lead_created", { type: "contents", amount: 10 }); oaiq("measure", "custom", { type: "custom" }, { custom_event_name: "quote_requested" }); oaiq("consent", true);`, "Page HTML");
    const install = installs.get("9hKGNR9nAZmbXspcLwqP2J")!;
    expect(install.debug).toBe(true);
    expect(install.consent).toBe("denied then granted");
    expect(install.events).toEqual([{ name: "lead_created", dataType: "contents" }, { name: "custom", customName: "quote_requested", dataType: "custom" }]);
  });

  it("keeps nested objects inside one argument", () => {
    expect(oaiqCalls(`oaiq("init", { pixelId: "abc123", user: { email_sha256: "x", phone_number_sha256: "y" } })`)).toEqual([['"init"', '{ pixelId: "abc123", user: { email_sha256: "x", phone_number_sha256: "y" } }']]);
    expect(readOpenAiCode(`oaiq("init", { pixelId: "abc123", user: { email_sha256: "x" } })`, "x").get("abc123")!.userFields).toEqual(["email_sha256"]);
  });

  it("reads image tags and measure calls without an init", () => {
    const image = readOpenAiCode(`<noscript><img src="https://bzr.openai.com/v1/sdk/events?pid=px_9&amp;event=page_viewed&amp;data[type]=contents" width="1" height="1"></noscript>`, "Page HTML");
    expect(image.get("px_9")).toMatchObject({ method: "image tag", events: [{ name: "page_viewed" }] });
    expect(readOpenAiCode(`oaiq("measure", "order_created", { type: "contents" })`, "GTM tag").get("*")!.events).toEqual([{ name: "order_created", dataType: "contents" }]);
  });
});

describe("Google Ads tag", () => {
  const report = parseGa4(fs.readFileSync("tests/fixtures/gtag-AW-827686682.js", "utf8"), "AW-827686682", "x");

  it("decodes URL-based conversions, enhanced conversions and destinations", () => {
    const ads = report.googleAds!;
    expect(ads.accounts).toEqual(["AW-827686682"]);
    expect(ads.conversionRules).toContain('page URL starts with "http(s)://idealsteelbuildingsofca.com" and event equals "page_view" and page URL starts with "http(s)://idealsteelbuildingsofca.com/financing/"');
    expect(ads.enhancedConversions).toEqual({ enabled: true, automatic: true, fields: ["email"] });
    expect(ads.linkedProperties).toEqual(["G-PZSWZ9GGGB", "G-VTJBS30WHM", "G-HG1WF0G9KV"]);
    expect(ads.merchantCenter).toEqual(["MC-G5PMX2CHVK"]);
    expect(report.unrecognized).toEqual([]);
  });

  it("accepts AW- IDs as input", async () => {
    const { parseInput } = await import("@/lib/ids");
    expect(parseInput("aw-827686682")).toEqual({ type: "id", id: "AW-827686682", kind: "AW" });
  });

  it("describes unknown expression codes without guessing", () => {
    expect(describeExpression({ type: 42, args: [{ contextValue: { keyParts: ["eventName"] } }, { stringValue: "x" }] })).toBe('event [op 42] "x"');
  });
});

describe("page tags and verification", () => {
  it("names known tags, keeps unknown third parties, and finds verification meta tags", () => {
    const html = `<html><head><script src="https://cdn.callrail.com/companies/123456789/abc/12/swap.js"></script><script src="https://unknown-vendor.example.net/t.js"></script><script src="/app.js"></script>
      <script>oaiq("init",{pixelId:"px_abc123"})</script></head><body><img src="https://px.ads.example.org/p.gif" width="1" height="1"><img src="https://images.example.org/hero.jpg"></body></html>`;
    const tags = readPageTags(html, "https://shop.example.com/");
    expect(tags.map((tag) => [tag.vendor, tag.kind, tag.host, tag.ids, tag.inHead])).toEqual([
      ["CallRail", "script", "cdn.callrail.com", ["123456789"], true],
      ["OpenAI Ads Pixel", "inline", null, ["px_abc123"], true],
      [null, "script", "unknown-vendor.example.net", [], true],
      [null, "pixel", "px.ads.example.org", [], false],
    ]);
    expect(readVerifications({ "google-site-verification": "a", "msvalidate.01": "b", "p:domain_verify": "c", "acme-site-verification": "d", description: "x" })).toEqual([
      { service: "Google Search Console", tag: "google-site-verification" },
      { service: "Bing Webmaster Tools", tag: "msvalidate.01" },
      { service: "Pinterest", tag: "p:domain_verify" },
      { service: "acme-site-verification", tag: "acme-site-verification" },
    ]);
  });
});

describe("site extensions and details", () => {
  it("names WordPress plugins from assets, comments and the REST index, and reads the theme header", async () => {
    const { wordpressExtensions } = await import("@/lib/site/extensions");
    const html = `<link href="https://x.com/wp-content/plugins/contact-form-7/includes/css/styles.css?ver=5.9.3" rel="stylesheet"><!-- This site is optimized with the Yoast SEO plugin v25.1 - https://yoast.com -->
      <link rel="stylesheet" href="https://x.com/wp-content/themes/astra-child/style.css?ver=1"><link rel="stylesheet" href="https://x.com/wp-content/themes/astra/main.css">`;
    const files: Record<string, string> = {
      "https://x.com/wp-json/": JSON.stringify({ name: "X", description: "Tagline", timezone_string: "Asia/Kolkata", namespaces: ["oembed/1.0", "wp/v2", "contact-form-7/v1", "wc/store/v1", "wccom-site/v3", "rankmath/v1", "v1", "acme-custom/v2"] }),
      "https://x.com/wp-content/themes/astra-child/style.css": "/*\nTheme Name: Astra Child\nVersion: 1.2\nAuthor: Studio\nTemplate: astra\n*/",
      "https://x.com/wp-content/themes/astra/style.css": "/*\nTheme Name: Astra\nVersion: 4.8\n*/",
    };
    const ext = await wordpressExtensions(html, "https://x.com", async (url) => (files[url] ? { ok: true, body: files[url] } : null));
    expect(ext.theme).toEqual({ slug: "astra-child", name: "Astra Child", version: "1.2", author: "Studio", parent: "astra" });
    expect(ext.site).toEqual({ name: "X", description: "Tagline", timezone: "Asia/Kolkata" });
    expect(ext.items.map((item) => [item.name, item.version, item.category, item.via.join("+")])).toEqual([
      ["Contact Form 7", "5.9.3", "Forms", "assets+REST API"],
      ["Yoast SEO", "25.1", "SEO", "HTML comment"],
      ["WooCommerce", null, "E-commerce", "REST API"],
      ["Rank Math SEO", null, "SEO", "REST API"],
      ["acme-custom", null, "REST API namespace", "REST API"],
    ]);
  });

  it("reads the favicon, profiles, contacts and organization", async () => {
    const { readDetails } = await import("@/lib/site/details");
    const html = `<head><link rel="icon" href="/favicon-32.png" sizes="32x32"><link rel="apple-touch-icon" href="/apple.png"><link rel="alternate" type="application/rss+xml" href="/feed/">
      <script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"WebSite","name":"Acme"},{"@type":"LocalBusiness","name":"Acme Barns","telephone":"+1 555 0100","address":{"streetAddress":"1 Main St","addressLocality":"Chico","addressRegion":"CA"}}]}</script></head>
      <body><a href="https://www.facebook.com/acmebarns">fb</a><a href="https://www.facebook.com/sharer/sharer.php?u=x">share</a><a href="https://twitter.com/intent/tweet">t</a><a href="tel:(530) 555-0100">call</a><a href="mailto:Sales@Acme.com?subject=hi">mail</a></body>`;
    const details = readDetails(html, { "og:site_name": "Acme" }, "https://acme.com/");
    expect(details.favicon).toBe("https://acme.com/apple.png");
    expect(details.socials).toEqual([{ network: "Facebook", url: "https://www.facebook.com/acmebarns" }]);
    expect(details.phones).toEqual(["(530) 555-0100"]);
    expect(details.emails).toEqual(["sales@acme.com"]);
    expect(details.feeds).toEqual(["https://acme.com/feed/"]);
    expect(details.organization).toMatchObject({ type: "LocalBusiness", name: "Acme Barns", telephone: "+1 555 0100", address: "1 Main St, Chico, CA" });
  });
});
