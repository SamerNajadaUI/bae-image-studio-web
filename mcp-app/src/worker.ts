import { createMcpHandler } from "@modelcontextprotocol/server";
import { createServer, ensureTables, type Env } from "./server";

const LANDING = (origin: string) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>BAE Studio for Claude</title>
<style>body{font-family:system-ui,sans-serif;max-width:560px;margin:48px auto;padding:0 20px;color:#19181E;background:#FFFAF4;line-height:1.5}
code{background:#ECE8DF;padding:4px 8px;border-radius:6px;user-select:all}h1{font-weight:400}</style>
<h1>BAE Studio for Claude</h1>
<p>Add this address in Claude → Customize → Connectors → Add custom connector (no sign-in):</p>
<p><code>${origin}/mcp</code></p>
<p>Also connect Magnific (<code>https://mcp.magnific.com</code>) with your own Magnific account. Then ask Claude: <b>Open BAE Studio</b>.</p>`;

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url), origin = url.origin;
    if (url.pathname === "/mcp") {
      if (req.method === "OPTIONS") return new Response(null, { headers: cors() });
      await ensureTables(env.DB);
      const handler = createMcpHandler(() => createServer(env, origin), { responseMode: "json" });
      const res = await handler.fetch(req);
      const h = new Headers(res.headers); for (const [k, v] of Object.entries(cors())) h.set(k, v);
      return new Response(res.body, { status: res.status, headers: h });
    }
    if (url.pathname.startsWith("/lib/") && env.ASSETS) {
      const r = await env.ASSETS.fetch(req); const h = new Headers(r.headers);
      h.set("Access-Control-Allow-Origin", "*"); h.set("Cache-Control", "public, max-age=3600");
      return new Response(r.body, { status: r.status, headers: h });
    }
    if (url.pathname === "/") return new Response(LANDING(origin), { headers: { "content-type": "text/html; charset=utf-8" } });
    return new Response("Not found", { status: 404 });
  },
};
function cors() {
  return { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET,POST,DELETE,OPTIONS",
    "Access-Control-Allow-Headers": "*", "Access-Control-Expose-Headers": "mcp-session-id, mcp-protocol-version" };
}
