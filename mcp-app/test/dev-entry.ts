// LOCAL TESTS ONLY (never deployed): serves the MCP App without OAuth as a fixed account, so the
// official basic-host (which has no sign-in) can render the view. ?as=photo signs in as a photography-only user.
import { createMcpHandler } from "@modelcontextprotocol/server";
import { createServer, ensureTables, type Env } from "../src/server";
import { verify, serveCustom } from "../src/lib";
import { ensureUserTables, getUser, createUser, listUsers } from "../src/auth";
export default {
  async fetch(req: Request, env: Env) {
    const url = new URL(req.url);
    if (url.pathname.startsWith("/lib/")) {
      const file = url.pathname.slice(1);
      if (!(await verify(env, file, url.searchParams.get("e"), url.searchParams.get("s")))) return new Response("expired", { status: 403 });
      return (await serveCustom(env, file)) || env.ASSETS!.fetch(new Request(url.origin + "/" + file));
    }
    await ensureTables(env.DB); await ensureUserTables(env.DB);
    let users = await listUsers(env.DB);
    if (!users.length) { await createUser(env.DB, "test-admin", "test-password-123", "super", []); await createUser(env.DB, "test-photo", "test-password-123", "user", ["photography"]); users = await listUsers(env.DB); }
    const u = users.find(x => x.username === (url.searchParams.get("as") === "photo" ? "test-photo" : "test-admin"))!;
    const h = new Headers({ "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "GET,POST,DELETE,OPTIONS", "Access-Control-Expose-Headers": "mcp-session-id" });
    if (req.method === "OPTIONS") return new Response(null, { headers: h });
    const fresh = (await getUser(env.DB, u.id))!;
    const r = await createMcpHandler(() => createServer(env, url.origin, fresh), { responseMode: "json" }).fetch(new Request(url.origin + "/mcp", req));
    const hh = new Headers(r.headers); h.forEach((v, k) => hh.set(k, v)); return new Response(r.body, { status: r.status, headers: hh });
  },
};
