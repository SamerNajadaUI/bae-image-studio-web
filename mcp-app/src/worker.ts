// BAE Studio for Claude: one Worker that is both the sign-in server (OAuth 2.1) and the MCP App.
import { OAuthProvider } from "@cloudflare/workers-oauth-provider";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { createServer, ensureTables, type Env } from "./server";
import { verify, serveCustom } from "./lib";
import { resetPage, superAdmins, updateUser, checkLogin, createUser, ensureUserTables, getUser, page, setupPage, signInPage, userCount, esc, SECTIONS } from "./auth";

const SCOPE = "studio";
const providers = new Map<string, OAuthProvider<Env>>();

// The MCP endpoint: only reached with a valid token; ctx.props.uid is the signed-in account
const mcpApi = {
  async fetch(req: Request, env: Env, ctx: any): Promise<Response> {
    const origin = new URL(req.url).origin;
    await ensureTables(env.DB); await ensureUserTables(env.DB);
    const user = await getUser(env.DB, String(ctx.props?.uid || ""));
    if (!user || !user.active) return new Response(JSON.stringify({ error: "account_disabled" }), { status: 403, headers: { "content-type": "application/json" } });
    const handler = createMcpHandler(() => createServer(env, origin, user), { responseMode: "json" });
    return handler.fetch(req);
  },
};

// Everything else: landing, first setup, sign-in page, shared library files
const site = {
  async fetch(req: Request, env: Env & { OAUTH_PROVIDER: any; SETUP_CODE?: string }): Promise<Response> {
    const url = new URL(req.url), origin = url.origin;
    await ensureUserTables(env.DB);
    if (url.pathname === "/authorize") return authorize(req, env);
    if (url.pathname === "/setup") return setup(req, env);
    if (url.pathname === "/reset") return reset(req, env);
    if (url.pathname.startsWith("/lib/")) {
      // library pictures: only with a valid signed link (made by the studio, six hours)
      const file = url.pathname.slice(1);
      if (!(await verify(env, file, url.searchParams.get("e"), url.searchParams.get("s")))) return new Response("This link has expired.", { status: 403 });
      const custom = await serveCustom(env, file);
      const r = custom || (env.ASSETS ? await env.ASSETS.fetch(new Request(origin + "/" + file)) : new Response("not found", { status: 404 }));
      const h = new Headers(r.headers); h.set("Access-Control-Allow-Origin", "*"); h.set("Cache-Control", "private, max-age=3600");
      return new Response(r.body, { status: r.status, headers: h });
    }
    if (url.pathname === "/") {
      const n = await userCount(env.DB);
      const add = "https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=" + encodeURIComponent("BAE STUDIO") + "&connectorUrl=" + encodeURIComponent(origin + "/mcp");
      const mag = "https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=Magnific&connectorUrl=https%3A%2F%2Fmcp.magnific.com";
      const btn = "display:inline-block;padding:14px 26px;border-radius:999px;background:#C13A23;color:#fff;text-decoration:none;font-size:17px";
      return html(page("BAE STUDIO", `<div class="mark"><b>●</b> Studio</div><h1>BAE STUDIO</h1>
<p><b>1.</b> Add the studio to Claude. The name and the address are filled in for you: press Add, then Connect, and sign in with the username and password you were given.</p>
<p><a href="${add}" target="_blank" rel="noopener" style="${btn}">Add BAE STUDIO to Claude</a></p>
<p><b>2.</b> Connect your own Magnific account (the pictures are made on it). The studio checks this when it opens.</p>
<p><a href="${mag}" target="_blank" rel="noopener">Add Magnific to Claude</a></p>
<p><b>3.</b> In a chat, turn both on from the + button and write: <b>Open BAE STUDIO</b>.</p>
<p style="margin-top:28px;color:#6b6a72">ChatGPT (Business or Enterprise, Developer mode): Settings → Apps → Create, name <b>BAE STUDIO</b>, address <code style="user-select:all">${esc(origin)}/mcp</code>, sign-in OAuth.</p>
${n === 0 ? `<p><a href="/setup">First time: create the admin account</a></p>` : `<p><a href="/reset">Forgot the admin password?</a></p>`}`));
    }
    return new Response("Not found", { status: 404 });
  },
};

async function authorize(req: Request, env: Env & { OAUTH_PROVIDER: any }) {
  const oauth = env.OAUTH_PROVIDER;
  if (req.method === "GET") {
    const ar = await oauth.parseAuthRequest(req);
    const d = await oauth.describeConsent(ar);
    const tx = await oauth.beginConsent(ar);
    tx.headers.set("Content-Type", "text/html; charset=utf-8");
    return new Response(signInPage({ handle: tx.handle, client: d.clientDomain || d.clientName, host: d.redirectHost }), { headers: tx.headers });
  }
  const f = await req.formData();
  const handle = String(f.get("handle") || "");
  if (f.get("decision") !== "approve") {
    const denied = await oauth.denyConsent(req, handle);
    return new Response(null, { status: 302, headers: denied.headers });
  }
  const username = String(f.get("username") || ""), password = String(f.get("password") || "");
  const user = await checkLogin(env.DB, username, password);
  if (!user) return html(signInPage({ handle, client: "Claude", host: "claude.ai", username, error: "Wrong username or password, or the account is switched off." }), 401);
  const approved = await oauth.approveConsent(req, handle, { scope: [SCOPE] });
  const { redirectTo } = await oauth.completeAuthorization({
    request: approved.request, userId: user.id, metadata: { username: user.username },
    scope: approved.request.scope, props: { uid: user.id },
  });
  approved.headers.set("Location", redirectTo);
  return new Response(null, { status: 302, headers: approved.headers });
}

async function setup(req: Request, env: Env & { SETUP_CODE?: string }) {
  if ((await userCount(env.DB)) > 0) return html(page("BAE Studio", `<h1>Setup is closed</h1><p>The admin account exists. Sign in from Claude.</p>`), 410);
  if (!env.SETUP_CODE || env.SETUP_CODE.length < 8)
    return html(page("BAE Studio", `<h1>Setup code missing</h1><p>In Cloudflare: this Worker → Settings → Variables and secrets → Add. Type <b>Secret</b>, name <code>SETUP_CODE</code>, any value of 8+ characters you choose. Save, then open this page again.</p>`), 503);
  if (req.method !== "POST") return html(setupPage());
  const f = await req.formData();
  if (String(f.get("code") || "") !== env.SETUP_CODE) return html(setupPage("That setup code is not right."), 401);
  try { await createUser(env.DB, String(f.get("username") || ""), String(f.get("password") || ""), "super", SECTIONS.map(s => s.id)); }
  catch (e: any) { return html(setupPage(e.message || "Could not create the account."), 400); }
  return html(setupPage(undefined, true));
}
async function reset(req: Request, env: Env & { SETUP_CODE?: string }) {
  if (!env.SETUP_CODE || env.SETUP_CODE.length < 8)
    return html(page("BAE Studio", `<h1>Setup code missing</h1><p>In Cloudflare: this Worker → Settings → Variables and secrets → Add. Type <b>Secret</b>, name <code>SETUP_CODE</code>, any value of 8+ characters you choose. Save, then open this page again.</p>`), 503);
  if (req.method !== "POST") return html(resetPage());
  const f = await req.formData(); const code = String(f.get("code") || "");
  const a = new TextEncoder().encode(code), b = new TextEncoder().encode(env.SETUP_CODE);
  let d = a.length ^ b.length; for (let i = 0; i < b.length; i++) d |= (a[i] || 0) ^ b[i];
  if (d) { await new Promise(r => setTimeout(r, 1500)); return html(resetPage("That setup code is not right."), 401); }
  const admins = await superAdmins(env.DB); if (!admins.length) return html(resetPage("No admin account yet. Use the setup page."), 404);
  try { await updateUser(env.DB, admins[0].id, { password: String(f.get("password") || "") }); }
  catch (e: any) { return html(resetPage(e.message || "Could not save it."), 400); }
  return html(resetPage(undefined, admins[0].username));
}
const html = (s: string, status = 200) => new Response(s, { status, headers: { "content-type": "text/html; charset=utf-8", "X-Frame-Options": "DENY" } });

export default {
  fetch(req: Request, env: Env, ctx: ExecutionContext) {
    const origin = new URL(req.url).origin;
    let p = providers.get(origin);
    if (!p) {
      p = new OAuthProvider<Env>({
        apiRoute: "/mcp", apiHandler: mcpApi as any, defaultHandler: site as any,
        authorizeEndpoint: "/authorize", tokenEndpoint: "/oauth/token", clientRegistrationEndpoint: "/oauth/register",
        scopesSupported: [SCOPE, "offline_access"], requiredScopes: [SCOPE],
        resourceMetadata: { resource: `${origin}/mcp`, authorization_servers: [origin] } as any,
        clientIdMetadataDocumentEnabled: true,
        accessTokenTTL: 3600, refreshTokenTTL: 60 * 60 * 24 * 30,
      });
      providers.set(origin, p);
    }
    return p.fetch(req, env, ctx);
  },
};
