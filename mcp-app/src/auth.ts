// Accounts, passwords and the sign-in page. Passwords are stored only as PBKDF2-SHA256 hashes.
export const SECTIONS = [
  { id: "photography", name: "Photography" },
  { id: "icons", name: "Icons" },
  { id: "brand", name: "Brand identity" },
  { id: "reels", name: "Reels" },
  { id: "resize", name: "BAE Resize" },
  { id: "upscale", name: "BAE Upscale" },
  { id: "animation", name: "Animation" },
  { id: "booth", name: "3D Booth" },
] as const;
export type SectionId = typeof SECTIONS[number]["id"];
export type User = { id: string; username: string; role: "super" | "user"; sections: SectionId[]; active: boolean; created: number; last_login: number | null };

const enc = new TextEncoder();
const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
export async function hashPassword(password: string, saltHex?: string) {
  const salt = saltHex ? Uint8Array.from(saltHex.match(/../g)!.map(h => parseInt(h, 16))) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: 100000 }, key, 256);
  return { hash: hex(bits), salt: hex(salt) };
}
function same(a: string, b: string) { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }

export async function ensureUserTables(db: D1Database) {
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL, pass_hash TEXT NOT NULL, salt TEXT NOT NULL, role TEXT NOT NULL, sections TEXT NOT NULL, active INTEGER NOT NULL, created INTEGER NOT NULL, last_login INTEGER)"),
    db.prepare("CREATE TABLE IF NOT EXISTS memory (id TEXT PRIMARY KEY, scope TEXT NOT NULL, uid TEXT, kind TEXT NOT NULL, text TEXT NOT NULL, t INTEGER NOT NULL)"),
  ]);
}
const row2user = (r: any): User => ({ id: r.id, username: r.username, role: r.role, sections: JSON.parse(r.sections), active: !!r.active, created: r.created, last_login: r.last_login });
export async function userCount(db: D1Database) { const r: any = await db.prepare("SELECT COUNT(*) n FROM users").first(); return r?.n || 0; }
export async function getUser(db: D1Database, id: string) { const r = await db.prepare("SELECT * FROM users WHERE id=?").bind(id).first(); return r ? row2user(r) : null; }
export async function listUsers(db: D1Database) { const r = await db.prepare("SELECT * FROM users ORDER BY role DESC, username").all(); return (r.results || []).map(row2user); }
export async function checkLogin(db: D1Database, username: string, password: string) {
  const r: any = await db.prepare("SELECT * FROM users WHERE username=?").bind(username.trim().toLowerCase()).first();
  if (!r) { await hashPassword(password); return null; } // same time whether or not the name exists
  const { hash } = await hashPassword(password, r.salt);
  if (!same(hash, r.pass_hash) || !r.active) return null;
  await db.prepare("UPDATE users SET last_login=? WHERE id=?").bind(Date.now(), r.id).run();
  return row2user(r);
}
export const cleanSections = (s: unknown): SectionId[] => (Array.isArray(s) ? s : []).filter((x): x is SectionId => SECTIONS.some(z => z.id === x));
export function checkUsername(u: string) { const v = u.trim().toLowerCase(); if (!/^[a-z0-9._-]{3,32}$/.test(v)) throw new Error("Username: 3 to 32 letters, numbers, dot, dash or underscore."); return v; }
export function checkPassword(p: string) { if (p.length < 10) throw new Error("Password: at least 10 characters."); return p; }
export async function createUser(db: D1Database, username: string, password: string, role: "super" | "user", sections: SectionId[]) {
  const u = checkUsername(username); checkPassword(password);
  const { hash, salt } = await hashPassword(password); const id = crypto.randomUUID();
  await db.prepare("INSERT INTO users (id,username,pass_hash,salt,role,sections,active,created) VALUES (?,?,?,?,?,?,1,?)")
    .bind(id, u, hash, salt, role, JSON.stringify(role === "super" ? SECTIONS.map(s => s.id) : sections), Date.now()).run();
  return id;
}
export async function updateUser(db: D1Database, id: string, patch: { sections?: SectionId[]; active?: boolean; password?: string }) {
  const u = await getUser(db, id); if (!u) throw new Error("No such account.");
  if (u.role === "super" && patch.active === false) throw new Error("The super admin cannot be switched off.");
  if (patch.sections && u.role !== "super") await db.prepare("UPDATE users SET sections=? WHERE id=?").bind(JSON.stringify(patch.sections), id).run();
  if (typeof patch.active === "boolean") await db.prepare("UPDATE users SET active=? WHERE id=?").bind(patch.active ? 1 : 0, id).run();
  if (patch.password) { checkPassword(patch.password); const { hash, salt } = await hashPassword(patch.password); await db.prepare("UPDATE users SET pass_hash=?, salt=? WHERE id=?").bind(hash, salt, id).run(); }
}
export async function deleteUser(db: D1Database, id: string) {
  const u = await getUser(db, id); if (!u) return; if (u.role === "super") throw new Error("The super admin cannot be deleted.");
  await db.prepare("DELETE FROM users WHERE id=?").bind(id).run();
}

// ---------- pages (sign-in and first setup), in the studio's look
export const esc = (v: string) => String(v).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
export function page(title: string, body: string) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>:root{--o:#FA6428;--od:#C13A23;--ol:#FFFAF4;--st:#CCC3B4;--ink:#19181E;--im:#4F4E62}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;font-family:"GT Walsheim","Avenir Arabic",system-ui,-apple-system,"Segoe UI",sans-serif;font-weight:400;color:var(--ink);
background:radial-gradient(60% 70% at 100% 30%,#FA6428 0,rgba(250,100,40,.55) 35%,rgba(253,203,180,.35) 60%,rgba(255,250,244,0) 80%),var(--ol)}
.c{width:min(420px,100%);background:#fff;border-radius:20px;box-shadow:0 1px 2px rgba(25,24,30,.05),0 10px 30px rgba(25,24,30,.08);padding:32px 28px;display:grid;gap:14px}
h1{font-size:22px;font-weight:400;margin:0}p{margin:0;font-size:14px;color:var(--im);line-height:1.5}
label{display:grid;gap:6px;font-size:14px;color:var(--im)}input{font:inherit;font-size:16px;padding:12px 14px;min-height:48px;border-radius:12px;border:1px solid var(--st);color:var(--ink)}
input:focus-visible{outline:2px solid var(--od);outline-offset:1px}
button{font:inherit;font-size:16px;min-height:48px;border:0;border-radius:999px;background:var(--od);color:#fff;cursor:pointer}button.ghost{background:transparent;color:var(--ink);box-shadow:inset 0 0 0 1px var(--st)}
.err{color:#C13A23;font-size:14px;margin:0}.mark{font-size:24px;color:var(--ink)}.mark b{color:var(--o);font-weight:400}.small{font-size:12px}
</style></head><body><main class="c">${body}</main></body></html>`;
}
export function signInPage(o: { handle: string; client: string; host: string; error?: string; username?: string }) {
  return page("Sign in · BAE Studio", `<div class="mark"><b>●</b> Studio</div>
<h1>Sign in to BAE Studio</h1>
<p><strong>${esc(o.client)}</strong> is asking to use the studio for you. Access goes to <strong>${esc(o.host)}</strong>.</p>
<form method="post" style="display:grid;gap:14px">
<input type="hidden" name="handle" value="${esc(o.handle)}">
<label>Username<input name="username" autocomplete="username" autocapitalize="off" spellcheck="false" required value="${esc(o.username || "")}"></label>
<label>Password<input name="password" type="password" autocomplete="current-password" required></label>
${o.error ? `<p class="err" role="alert">${esc(o.error)}</p>` : ""}
<button name="decision" value="approve">Sign in and allow</button>
<button class="ghost" name="decision" value="deny" formnovalidate>Cancel</button>
</form><p class="small">Accounts are made by the studio's administrator.</p>`);
}
export function setupPage(error?: string, done?: boolean) {
  if (done) return page("BAE Studio is ready", `<div class="mark"><b>●</b> Studio</div><h1>Your admin account is ready</h1><p>Now add the studio in Claude and sign in with it. You can make the other accounts from the studio's Admin page.</p>`);
  return page("Set up BAE Studio", `<div class="mark"><b>●</b> Studio</div>
<h1>Create the super admin account</h1>
<p>This page works once, before any account exists. It needs the setup code you saved in Cloudflare as <code>SETUP_CODE</code>.</p>
<form method="post" style="display:grid;gap:14px">
<label>Setup code<input name="code" type="password" required autocomplete="off"></label>
<label>Username<input name="username" autocomplete="username" autocapitalize="off" spellcheck="false" required></label>
<label>Password (10 characters or more)<input name="password" type="password" autocomplete="new-password" required minlength="10"></label>
${error ? `<p class="err" role="alert">${esc(error)}</p>` : ""}
<button>Create the admin account</button></form>`);
}

// Forgotten password: the super admin sets a new one with the setup code kept in Cloudflare.
export async function superAdmins(db: D1Database) { const r = await db.prepare("SELECT id, username FROM users WHERE role='super' ORDER BY created").all(); return (r.results || []) as { id: string; username: string }[]; }
export function resetPage(error?: string, doneUser?: string) {
  if (doneUser) return page("Password changed", `<div class="mark"><b>●</b> Studio</div><h1>Your new password is saved</h1><p>Your username is <b>${esc(doneUser)}</b>. Sign in with it and the new password in Claude or ChatGPT.</p>`);
  return page("Forgot the password", `<div class="mark"><b>●</b> Studio</div>
<h1>Set a new admin password</h1>
<p>This needs the setup code saved in Cloudflare as <code>SETUP_CODE</code>. If you forgot it too, put a new value there first (this Worker → Settings → Variables and secrets → SETUP_CODE → Edit), then come back.</p>
<form method="post" style="display:grid;gap:14px">
<label>Setup code<input name="code" type="password" required autocomplete="off"></label>
<label>New password (10 characters or more)<input name="password" type="password" autocomplete="new-password" required minlength="10"></label>
${error ? `<p class="err" role="alert">${esc(error)}</p>` : ""}
<button>Save the new password</button></form>`);
}
