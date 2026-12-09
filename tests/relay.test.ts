import { afterEach, describe, expect, it, vi } from "vitest";
import { handleRelay, refuseTarget } from "../relay/supabase/functions/_shared/page-relay";

const SECRET = "test-secret-0123456789";
const call = (body: unknown, token = SECRET, fetcher?: typeof fetch) =>
  handleRelay(new Request("https://relay.test/", { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(body) }), { RELAY_SECRET: SECRET }, fetcher);

describe("page relay (deployed function)", () => {
  it("refuses unsafe targets", () => {
    expect(refuseTarget("https://example.com/")).toBeNull();
    for (const bad of ["ftp://example.com/", "http://127.0.0.1/", "http://[::1]/", "http://localhost/", "http://db.internal/", "http://example.com:8080/", "https://u:p@example.com/", "http://metadata/"]) {
      expect(refuseTarget(bad)).not.toBeNull();
    }
  });

  it("requires the shared secret", async () => {
    expect((await call({ url: "https://example.com/" }, "wrong-secret-0123456789")).status).toBe(401);
    const unconfigured = await handleRelay(new Request("https://relay.test/", { method: "POST", body: "{}" }), {});
    expect(unconfigured.status).toBe(500);
  });

  it("follows redirects, re-checking each one, and passes the page back", async () => {
    const fetcher = vi.fn(async (url: string | URL | Request) => {
      if (String(url) === "https://shop.example/") return new Response(null, { status: 301, headers: { location: "https://www.shop.example/" } });
      return new Response("<html>GTM-T28SJ9B3</html>", { headers: { "content-type": "text/html", "set-cookie": "a=b" } });
    }) as unknown as typeof fetch;
    const data = await (await call({ url: "https://shop.example/" }, SECRET, fetcher)).json();
    expect(data).toEqual({ status: 200, finalUrl: "https://www.shop.example/", headers: { "content-type": "text/html" }, body: "<html>GTM-T28SJ9B3</html>" });

    const toPrivate = vi.fn(async () => new Response(null, { status: 302, headers: { location: "http://169.254.169.254/" } })) as unknown as typeof fetch;
    expect((await call({ url: "https://shop.example/" }, SECRET, toPrivate)).status).toBe(502);
  });
});

describe("page relay (TagSpy side)", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  it("asks the relay when the site refuses this server", async () => {
    vi.stubEnv("SCANNER_ALLOW_PRIVATE_HOSTS", "true");
    vi.stubEnv("FETCH_RELAY_URL", "https://relay-a.test/, https://relay-b.test/");
    vi.stubEnv("FETCH_RELAY_SECRET", SECRET);
    const seen: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      seen.push(url);
      if (url === "https://shop.example/") return new Response("Just a moment...", { status: 403, headers: { server: "cloudflare" } });
      if (url === "https://relay-a.test/") return Response.json({ status: 403, finalUrl: "https://shop.example/", headers: {}, body: "challenge" });
      if (url === "https://relay-b.test/") return Response.json({ status: 200, finalUrl: "https://shop.example/", headers: { "content-type": "text/html" }, body: "<script>(function(w,i,g){})(window,'GTM-T28SJ9B3','google_tags_first_party');</script>" });
      throw new Error(`unexpected ${url}`);
    }));
    const { discoverIds } = await import("@/lib/discover");
    expect(await discoverIds("https://shop.example/", () => {})).toEqual([{ id: "GTM-T28SJ9B3", kind: "GTM", via: "page HTML" }]);
    expect(seen).toEqual(["https://shop.example/", "https://relay-a.test/", "https://relay-b.test/"]);
  });

  it("does not use relays when none are configured", async () => {
    vi.stubEnv("SCANNER_ALLOW_PRIVATE_HOSTS", "true");
    vi.stubEnv("FETCH_RELAY_URL", "");
    const { fetchViaRelay } = await import("@/lib/relay");
    expect(await fetchViaRelay("https://shop.example/", () => {})).toBeNull();
  });
});
