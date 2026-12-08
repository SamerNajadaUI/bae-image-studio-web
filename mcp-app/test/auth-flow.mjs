// End-to-end sign-in test, the way Claude connects: discovery, registration, sign-in page, code, token, MCP calls.
import crypto from "node:crypto";
const B = process.env.BASE || "http://127.0.0.1:8787", CODE = process.env.SETUP_CODE || "local-test-code-123";
let ok = 0, bad = 0; const t = (n, c) => { c ? ok++ : bad++; console.log((c ? "PASS " : "FAIL ") + n); };
const form = o => new URLSearchParams(o);
const b64u = b => b.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
async function mcp(token, method, params, id = 1) {
  const r = await fetch(B + "/mcp", { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-06-18", ...(token ? { authorization: "Bearer " + token } : {}) }, body: JSON.stringify({ jsonrpc: "2.0", id, method, params }) });
  const txt = await r.text(); const line = txt.split("\n").find(l => l.startsWith("data: ")); return { status: r.status, headers: r.headers, body: line ? JSON.parse(line.slice(6)) : (txt.startsWith("{") ? JSON.parse(txt) : txt) };
}
async function signIn(username, password) {
  const reg = await (await fetch(B + "/oauth/register", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_name: "Claude", redirect_uris: ["https://claude.ai/api/mcp/auth_callback"], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] }) })).json();
  const verifier = b64u(crypto.randomBytes(32)), challenge = b64u(crypto.createHash("sha256").update(verifier).digest());
  const q = form({ response_type: "code", client_id: reg.client_id, redirect_uri: "https://claude.ai/api/mcp/auth_callback", code_challenge: challenge, code_challenge_method: "S256", state: "s1", scope: "studio", resource: B + "/mcp" });
  const g = await fetch(B + "/authorize?" + q, { redirect: "manual" });
  const html = await g.text(); const cookie = (g.headers.getSetCookie?.() || []).map(c => c.split(";")[0]).join("; ");
  const handle = (html.match(/name="handle" value="([^"]+)"/) || [])[1];
  const p = await fetch(B + "/authorize?" + q, { method: "POST", redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded", cookie, origin: B }, body: form({ handle, username, password, decision: "approve" }) });
  const loc = p.headers.get("location") || ""; const code = new URL(loc || "http://x/").searchParams.get("code");
  if (!code) return { page: html, status: p.status, body: await p.text() };
  const tok = await (await fetch(B + "/oauth/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: form({ grant_type: "authorization_code", code, redirect_uri: "https://claude.ai/api/mcp/auth_callback", client_id: reg.client_id, code_verifier: verifier, resource: B + "/mcp" }) })).json();
  return { token: tok.access_token, refresh: tok.refresh_token, page: html, loc };
}
const ADMIN = "samer-admin", APW = crypto.randomBytes(9).toString("hex");
// 1. setup
t("landing offers first setup", (await (await fetch(B + "/")).text()).includes("/setup"));
t("setup refuses a wrong code", (await fetch(B + "/setup", { method: "POST", body: form({ code: "nope", username: ADMIN, password: APW }) })).status === 401);
t("setup creates the super admin", (await (await fetch(B + "/setup", { method: "POST", body: form({ code: CODE, username: ADMIN, password: APW }) })).text()).includes("ready"));
t("setup is closed afterwards", (await fetch(B + "/setup")).status === 410);
// 2. unauthenticated
const un = await mcp(null, "tools/list", {});
t("MCP without sign-in answers 401 + challenge", un.status === 401 && /resource_metadata/.test(un.headers.get("www-authenticate") || ""));
t("discovery documents exist", (await fetch(B + "/.well-known/oauth-authorization-server")).ok && (await fetch(B + "/.well-known/oauth-protected-resource/mcp")).ok);
// 3. sign in as admin
const wrong = await signIn(ADMIN, "wrong-password-xx");
t("sign-in page shows the studio form", wrong.page.includes("Sign in to BAE Studio"));
t("wrong password refused, no code", !wrong.token && wrong.status === 401);
const a = await signIn(ADMIN, APW); t("admin gets a token", !!a.token && a.loc.includes("state=s1"));
await mcp(a.token, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } });
const tools = (await mcp(a.token, "tools/list", {})).body.result.tools.map(x => x.name);
t("tools listed for signed-in admin", tools.includes("bae_studio_open") && tools.includes("bae_admin_users"));
const appOnly = (await mcp(a.token, "tools/list", {})).body.result.tools.filter(x => x._meta?.ui?.visibility?.join() === "app").map(x => x.name);
t("admin tools are app-only (hidden from Claude)", ["bae_admin_users", "bae_admin_notes", "bae_studio_poll", "bae_studio_feedback"].every(n => appOnly.includes(n)));
const call = (tok, name, args) => mcp(tok, "tools/call", { name, arguments: args });
const ao = (await call(a.token, "bae_studio_open", {})).body.result.structuredContent;
t("admin sees all 8 sections", ao.sections.length === 8 && ao.user.role === "super");
// 4. admin makes a photography-only account
const PW2 = crypto.randomBytes(8).toString("hex");
const c1 = (await call(a.token, "bae_admin_users", { action: "create", username: "brodmann-test", password: PW2, sections: ["photography"] })).body.result.structuredContent;
t("admin creates a photography-only account", c1.users.some(u => u.username === "brodmann-test" && u.sections.join() === "photography"));
t("short password refused", !!(await call(a.token, "bae_admin_users", { action: "create", username: "x-short", password: "123", sections: [] })).body.result.structuredContent.error);
t("duplicate username refused", /taken/.test((await call(a.token, "bae_admin_users", { action: "create", username: "brodmann-test", password: PW2, sections: [] })).body.result.structuredContent.error || ""));
await call(a.token, "bae_admin_notes", { action: "add", text: "Never show a credit card." });
// 5. the photography user
const b = await signIn("brodmann-test", PW2); t("photography user signs in", !!b.token);
const bo = (await call(b.token, "bae_studio_open", {})).body.result.structuredContent;
t("photography user sees only photography", bo.sections.join() === "photography" && bo.user.role === "user");
const deny = (await call(b.token, "bae_admin_users", { action: "list" })).body;
t("photography user cannot use admin tools", !!deny.result?.isError || !!deny.error);
const pack = (await call(b.token, "bae_studio_brief_pack", { session: bo.session, brief: "she reads on a balcony", character_id: "sara", outfit_id: "of_01" })).body.result.content[0].text;
t("brief pack carries rules and team notes", pack.includes("CANDID LOCK") && pack.includes("Never show a credit card."));
t("another person's session is refused", (await call(b.token, "bae_studio_brief_pack", { session: ao.session, brief: "x y z", character_id: "sara", outfit_id: "of_01" })).body.result.content[0].text.includes("Unknown"));
await call(b.token, "bae_studio_feedback", { verdict: "rejected", why: "too dark", prompt: "p" });
const pack2 = (await call(b.token, "bae_studio_brief_pack", { session: bo.session, brief: "she reads on a balcony", character_id: "sara", outfit_id: "of_01" })).body.result.content[0].text;
t("personal taste reaches the next picture", pack2.includes("too dark"));
const apack = (await call(a.token, "bae_studio_brief_pack", { session: ao.session, brief: "a man at his desk", character_id: "sara", outfit_id: "of_01" })).body.result.content[0].text;
t("one person's taste stays private", !apack.includes("too dark"));
// 6. switch the photography section off, then the account off
const bid = c1.users.find(u => u.username === "brodmann-test").id;
await call(a.token, "bae_admin_users", { action: "update", id: bid, sections: [] });
t("removed section is refused at once", (await call(b.token, "bae_studio_brief_pack", { session: bo.session, brief: "she reads", character_id: "sara", outfit_id: "of_01" })).body.result.content[0].text.includes("no access"));
await call(a.token, "bae_admin_users", { action: "update", id: bid, active: false });
t("switched-off account is refused at once", (await call(b.token, "bae_studio_open", {})).status === 403);
t("switched-off account cannot sign in", !(await signIn("brodmann-test", PW2)).token);
t("super admin cannot be switched off", !!(await call(a.token, "bae_admin_users", { action: "update", id: c1.users.find(u => u.role === "super").id, active: false })).body.result.structuredContent.error);
console.log(`${ok} ok, ${bad} fail`); process.exit(bad ? 1 : 0);
