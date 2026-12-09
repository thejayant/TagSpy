import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { exportContainer } from "@/lib/gtm/export";
import { parseGtm } from "@/lib/gtm/parse";

// Real public gtm.js responses captured on 2026-09-24 (see tests/fixtures).
const fixture = (id: string) => fs.readFileSync(`tests/fixtures/gtm-${id}.js`, "utf8");

describe("parseGtm — GTM-N233G8C", () => {
  const source = fixture("GTM-N233G8C");
  const container = parseGtm(source, "GTM-N233G8C", "x");

  it("matches the counts shown by the reference site", () => {
    expect(container.version).toBe("80");
    expect(container.tags).toHaveLength(49);
    expect(container.triggers).toHaveLength(33);
    // 50 compiled macros: 7 are second copies of built-ins (Page URL, Click Element…) and one is GTM's gtm.triggers.
    expect(container.variables).toHaveLength(42);
    const builtIns = container.variables.filter((variable) => variable.builtIn).map((variable) => variable.name);
    expect(new Set(builtIns).size).toBe(builtIns.length);
    expect(container.stats.active).toBe(35);
    expect(container.stats.paused).toBe(14);
    expect(container.stats.unusedTriggers).toBe(1);
    expect(container.stats.customCode).toBe(8);
    expect(container.listenerCount).toBe(19);
  });

  it("names tags and links them to triggers", () => {
    const phone = container.tags.find((tag) => tag.name === "GA4 Event — Phone Call")!;
    expect(phone.identifiers).toEqual([{ label: "Event name", value: "Phone Call" }, { label: "Measurement ID", value: "G-YD3MXGJLTX" }]);
    expect(phone.firingTriggers.map((id) => container.triggers.find((trigger) => trigger.id === id)!.type)).toEqual(["All Elements", "Just Links"]);
    expect(container.tags.find((tag) => tag.vendor === "Microsoft Clarity")?.html).toContain("clarity.ms");
    const lead = container.tags.find((tag) => tag.name === "Custom HTML — Meta Pixel (Lead)")!;
    expect(lead.setupTag?.tag).toBe(container.tags.find((tag) => tag.name === "Custom HTML — Meta Pixel (PageView)")!.id);
  });

  it("rebuilds trigger conditions, including negated ones", () => {
    const contact = container.triggers.find((trigger) => trigger.name.startsWith("Page View — Page URL contains /thank-you-for-contact-us"))!;
    expect(contact.conditions.map((condition) => `${condition.left} ${condition.operator} ${condition.right}`)).toEqual([
      "Page URL contains /thank-you-for-contact-us",
      "Page URL does not contain form=subscribe_newsletter",
      "Page URL does not contain form=add_your_testimonial",
    ]);
    expect(contact.firesTags).toHaveLength(2);
    const scroll = container.triggers.find((trigger) => trigger.type === "Scroll Depth")!;
    expect(scroll.listener?.params.find((param) => param.key === "verticalThresholdsPercent")?.value).toEqual({ kind: "text", text: "15, 25, 50, 75, 100", refs: [] });
  });

  it("groups destinations with their IDs", () => {
    const byName = Object.fromEntries(container.destinations.map((group) => [group.name, group]));
    expect(byName["Google Analytics"].ids.map((item) => item.id)).toEqual(["UA-26445561-1", "G-YD3MXGJLTX"]);
    expect(byName["Google Ads"].ids.map((item) => item.id)).toEqual(["AW-16701540396"]);
    expect(byName["Meta Pixel"].ids.map((item) => item.id)).toEqual(["900429971548466"]);
  });

  it("exports a Tag Manager import file that references only known triggers", () => {
    const { json, skipped } = exportContainer(source, container);
    const version = (json as { containerVersion: { tag: { firingTriggerId: string[]; type: string; name: string; parameter: { key: string; value?: string }[] }[]; trigger: { triggerId: string; type: string; customEventFilter?: unknown[] }[]; variable: unknown[]; builtInVariable: { type: string }[] } }).containerVersion;
    // Paused tags are published without settings, so they are listed as skipped instead of importing empty.
    expect(skipped).toHaveLength(14);
    expect(skipped.every((item) => item.reason.startsWith("Paused tag"))).toBe(true);
    expect(version.tag).toHaveLength(35);
    expect(version.trigger).toHaveLength(33);
    const triggerIds = new Set(version.trigger.map((trigger) => trigger.triggerId));
    for (const tag of version.tag) for (const id of tag.firingTriggerId) expect(triggerIds.has(id)).toBe(true);
    expect(new Set(version.tag.map((tag) => tag.name)).size).toBe(35);
    const clarity = version.tag.find((tag) => tag.name === "Custom HTML — Microsoft Clarity")!;
    expect(clarity.parameter.find((param) => param.key === "html")?.value).not.toContain("text/gtmscript");
    expect(version.trigger.find((trigger) => trigger.type === "CUSTOM_EVENT")?.customEventFilter).toHaveLength(1);
    expect(version.builtInVariable.map((item) => item.type)).toContain("CLICK_URL");
  });
});

describe("parseGtm — GTM-KM3ML3HS", () => {
  const container = parseGtm(fixture("GTM-KM3ML3HS"), "GTM-KM3ML3HS", "x");

  it("matches the counts shown by the reference site", () => {
    expect(container.version).toBe("62");
    expect(container.tags).toHaveLength(67);
    expect(container.triggers).toHaveLength(45);
    expect(container.variables).toHaveLength(22); // 30 compiled: 7 duplicate built-ins and gtm.triggers folded away
    expect(container.stats.paused).toBe(7);
    expect(container.stats.unusedTriggers).toBe(0);
  });

  it("recognizes gallery templates by their parameters", () => {
    const meta = container.tags.filter((tag) => tag.fn.startsWith("cvt_"));
    expect(meta.length).toBe(4);
    expect(meta.every((tag) => tag.vendor === "Meta Pixel")).toBe(true);
  });
});

// Captured 2026-12-10. Loads Google tags for G-VTJBS30WHM and AW-827686682, so gtm.js also carries their settings.
describe("parseGtm — GTM-T28SJ9B3 (container with a Google tag)", () => {
  const source = fixture("GTM-T28SJ9B3");
  const container = parseGtm(source, "GTM-T28SJ9B3", "x");

  it("leaves out the Google tag's own settings and their values", () => {
    expect(container.tags).toHaveLength(21);
    expect(container.stats.active).toBe(16);
    expect(container.stats.paused).toBe(5);
    expect(container.triggers).toHaveLength(8);
    expect(container.googleTagSettings).toBe(34);
    expect(container.tags.some((tag) => /^(ogt|ccd)_/.test(tag.fn))).toBe(false);
    const names = container.variables.map((variable) => variable.name);
    expect(names).not.toContain("Constant — google.co.in");
    expect(names.some((name) => name.includes("gtm.triggers"))).toBe(false);
    expect(container.variables).toHaveLength(12);
  });

  it("names Microsoft UET and Custom HTML tags by what they load", () => {
    const uet = container.tags.find((tag) => tag.fn === "baut" && tag.ids.length)!;
    expect(uet.name).toBe("Microsoft Ads UET — 343135128");
    expect(container.destinations.find((group) => group.name === "Microsoft Advertising")?.ids).toEqual([{ label: "Microsoft Advertising", id: "343135128" }]);
    const custom = container.tags.find((tag) => tag.fn === "html")!;
    expect(custom.name).toBe("Custom HTML — reportingchat.zone");
  });

  it("decodes the Google tag settings compiled into the container", () => {
    const [tag] = container.googleTags;
    expect(tag.measurementId).toBe("G-VTJBS30WHM");
    expect(tag.createdEvents.map((rule) => rule.name)).toEqual(["estimator_form", "call_click", "generate_lead", "generate_lead"]);
    expect(tag.keyEvents).toContain("generate_lead");
    expect(container.serverSide).toEqual([]);
  });

  it("exports only tags Tag Manager can import", () => {
    const { json, skipped } = exportContainer(source, container);
    const types = (json as { containerVersion: { tag: { type: string }[] } }).containerVersion.tag.map((tag) => tag.type);
    expect(types.some((type) => ["dest_ga", "dest_aw", "rep", "zone", "ecl"].includes(type))).toBe(false);
    expect(types).toHaveLength(10);
    expect(skipped).toHaveLength(11);
  });
});

describe("vendor and server-side recognition", () => {
  it("finds server container URLs in settings tables", async () => {
    const { serverUrlsIn } = await import("@/lib/gtm/parse");
    expect(serverUrlsIn(JSON.stringify({ vtp_configSettingsTable: ["list", ["map", "parameter", "server_container_url", "parameterValue", "https://sgtm.example.com/"]] }))).toEqual(["https://sgtm.example.com"]);
    expect(serverUrlsIn(JSON.stringify({ vtp_eventSettingsTable: ["list", ["map", "parameter", "transport_url", "parameterValue", "https://data.example.com"]] }))).toEqual(["https://data.example.com"]);
    expect(serverUrlsIn("{}")).toEqual([]);
  });

  it("names ad, chat and tag-manager vendors in custom code", async () => {
    const { VENDORS } = await import("@/lib/gtm/catalog");
    const vendorOf = (code: string) => VENDORS.find((vendor) => vendor.pattern.test(code))?.name;
    const idsOf = (code: string) => { const vendor = VENDORS.find((item) => item.pattern.test(code))!; return [...code.matchAll(vendor.idPattern!)].map((match) => match.slice(1).find(Boolean)); };
    // Snippet shape from developers.openai.com/ads/measurement-pixel; the pixel ID is an opaque string.
    const openai = `(function(w,d,s,u){})(window,document,"script","https://bzrcdn.openai.com/sdk/oaiq.min.js"); oaiq("init", { pixelId: "px_abc123" }); oaiq("measure", "lead_created", { type: "contents" });`;
    expect(vendorOf(openai)).toBe("OpenAI Ads Pixel");
    expect(idsOf(openai)).toEqual(["px_abc123"]);
    expect(idsOf(`<img src="https://bzr.openai.com/v1/sdk/events?pid=px_9&event=page_viewed">`)).toEqual(["px_9"]);
    expect(vendorOf(`<script src="https://securepubads.g.doubleclick.net/tag/js/gpt.js"></script><script>googletag.defineSlot('/21812345/home', [300, 250])</script>`)).toBe("Google Ad Manager");
    expect(idsOf(`googletag.defineSlot('/21812345/home', [300, 250])`)).toEqual(["21812345"]);
    expect(idsOf(`<iframe src="https://12345.fls.doubleclick.net/activityi;src=1234567;type=sales;cat=buy"></iframe>`)).toEqual(["1234567"]);
    expect(idsOf(`window.__lc = window.__lc || {}; window.__lc.license = 12345678; (function(){ /* cdn.livechatinc.com/tracking.js */ })()`)).toEqual(["12345678"]);
    expect(vendorOf(`<script src="//tags.tiqcdn.com/utag/acme/main/prod/utag.js"></script>`)).toBe("Tealium iQ");
    expect(vendorOf(`<script src="https://c.amazon-adsystem.com/aat/amzn.js"></script>`)).toBe("Amazon Ads");
  });
});
