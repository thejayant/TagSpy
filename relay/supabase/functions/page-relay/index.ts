// Supabase Edge Function entry. Deploy: supabase functions deploy page-relay --no-verify-jwt
import { handleRelay } from "../_shared/page-relay.ts";

declare const Deno: { serve(handler: (request: Request) => Response | Promise<Response>): void; env: { get(name: string): string | undefined } };

Deno.serve((request) => handleRelay(request, { RELAY_SECRET: Deno.env.get("RELAY_SECRET") }));
