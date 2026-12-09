// Cloudflare Worker entry. Deploy from this folder: npx wrangler deploy, then npx wrangler secret put RELAY_SECRET
import { handleRelay, type RelayEnv } from "./supabase/functions/_shared/page-relay.ts";

const worker = {
  fetch: (request: Request, env: RelayEnv) => handleRelay(request, env),
};

export default worker;
