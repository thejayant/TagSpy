# Page relay

Bot protection (Cloudflare, Akamai, DataDome, …) often refuses whole hosting networks such as Render, Vercel and AWS.
The same page usually loads fine from another network. A page relay is a tiny function on a different network that
fetches one public page for TagSpy. TagSpy only calls it after a site has refused a direct request.

The relay does not solve CAPTCHAs or JavaScript challenges. If a site challenges the relay as well, TagSpy falls back to
the site's latest Internet Archive copy, and then to asking the visitor for the tag ID or the page source.

One function, two hosts (`supabase/functions/_shared/page-relay.ts`). Deploy one or both; TagSpy tries them in order.

## 1. Pick a secret

Use any random string of 16 or more characters, e.g. `openssl rand -hex 24`. The same value goes in the relay
(`RELAY_SECRET`) and in TagSpy (`FETCH_RELAY_SECRET`).

## 2a. Supabase Edge Function (free tier)

```bash
cd relay
npx supabase login
npx supabase functions deploy page-relay --project-ref <your-project-ref> --no-verify-jwt
npx supabase secrets set RELAY_SECRET=<secret> --project-ref <your-project-ref>
```

URL: `https://<your-project-ref>.supabase.co/functions/v1/page-relay`

## 2b. Cloudflare Worker (free tier: 100,000 requests a day)

```bash
cd relay
npx wrangler deploy
npx wrangler secret put RELAY_SECRET
```

URL: `https://tagspy-page-relay.<your-subdomain>.workers.dev`

Requests from a Worker carry a `CF-Worker` header naming your workers.dev zone, and some Cloudflare-protected sites
refuse them. Supabase is the better first choice; keep the Worker as a second relay.

## 3. Point TagSpy at it

```
FETCH_RELAY_URL=https://<ref>.supabase.co/functions/v1/page-relay,https://tagspy-page-relay.<sub>.workers.dev
FETCH_RELAY_SECRET=<secret>
```

Redeploy TagSpy. When a site refuses TagSpy, the scan log shows "asking a page relay on another network", then
"Relay … read the page".

## Test it

```bash
curl -s -X POST "$FETCH_RELAY_URL" -H "Authorization: Bearer $FETCH_RELAY_SECRET" -H "Content-Type: application/json" -d '{"url":"https://example.com"}' | head -c 300
```

## Safety

POST only, behind the shared secret; http(s) on the default ports; hostnames only (no IP addresses, no local or internal
names); every redirect is checked again (at most 5); 4 MB per page; 15 s timeout. TagSpy also checks each URL, and the
final address, against private and reserved networks before using a relay's answer.
