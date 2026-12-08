// The BAE library: built-in pictures (public/lib, from the studio repo) + the team's own
// characters and outfits added by the super admin (D1 for the list, KV for the pictures).
// Every picture link is signed and expires, so the library is not an open folder on the web.
import LIB from "./library.json";

export type Kind = "character" | "outfit";
export interface Item { id: string; kind: Kind; name: string; cat: string; desc: string; url: string; thumb: string; builtin: boolean }
type KVEnv = { DB: D1Database; OAUTH_KV: KVNamespace };

const TTL = 6 * 3600 * 1000; // links work for six hours
const enc = new TextEncoder();

async function signKey(env: KVEnv) {
  let k = await env.OAUTH_KV.get("baelib:signkey");
  if (!k) { k = [...crypto.getRandomValues(new Uint8Array(32))].map(b => b.toString(16).padStart(2, "0")).join(""); await env.OAUTH_KV.put("baelib:signkey", k); }
  return crypto.subtle.importKey("raw", enc.encode(k), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
export async function sign(env: KVEnv, origin: string, file: string) {
  const exp = Date.now() + TTL; const key = await signKey(env);
  const sig = hex(await crypto.subtle.sign("HMAC", key, enc.encode(`${file}|${exp}`))).slice(0, 32);
  return `${origin}/${file}?e=${exp}&s=${sig}`;
}
export async function verify(env: KVEnv, file: string, e: string | null, s: string | null) {
  if (!e || !s || +e < Date.now()) return false;
  const key = await signKey(env);
  return hex(await crypto.subtle.sign("HMAC", key, enc.encode(`${file}|${e}`))).slice(0, 32) === s;
}

export async function ensureLibTable(db: D1Database) {
  await db.prepare("CREATE TABLE IF NOT EXISTS lib_items (id TEXT PRIMARY KEY, kind TEXT NOT NULL, name TEXT NOT NULL, cat TEXT NOT NULL, descr TEXT NOT NULL, mime TEXT NOT NULL, t INTEGER NOT NULL, hidden INTEGER NOT NULL DEFAULT 0)").run();
}

/** Full library with signed links, as the view and Claude see it. */
export async function library(env: KVEnv, origin: string) {
  await ensureLibTable(env.DB);
  const rows = (await env.DB.prepare("SELECT * FROM lib_items ORDER BY t").all()).results as any[];
  const hidden = new Set(rows.filter(r => r.hidden && r.id.startsWith("b:")).map(r => r.id.slice(2)));
  const s = (f: string) => sign(env, origin, f);
  const characters: Item[] = [], outfits: Item[] = [];
  for (const c of LIB.characters) if (!hidden.has(c.id)) characters.push({ id: c.id, kind: "character", name: c.name, cat: c.cat, desc: c.look, url: await s(c.file), thumb: await s(c.thumb), builtin: true });
  for (const o of LIB.outfits) if (!hidden.has(o.id)) outfits.push({ id: o.id, kind: "outfit", name: o.name, cat: o.cat, desc: o.desc, url: await s(o.file), thumb: await s(o.thumb), builtin: true });
  for (const r of rows) {
    if (r.id.startsWith("b:") || r.hidden) continue;
    const it: Item = { id: r.id, kind: r.kind, name: r.name, cat: r.cat, desc: r.descr, url: await s(`lib/u/${r.id}`), thumb: await s(`lib/u/${r.id}/t`), builtin: false };
    (r.kind === "character" ? characters : outfits).push(it);
  }
  const refs = [];
  for (const r of LIB.refs) refs.push({ id: r.id, desc: r.desc, url: await s(r.file) });
  return { characters, outfits, refs, shots: LIB.shots, models: LIB.models, studio_refs: await Promise.all(LIB.studio_refs.map(s)) };
}

/** Serve /lib/u/<id> and /lib/u/<id>/t from KV (custom items). */
export async function serveCustom(env: KVEnv, path: string) {
  const m = path.match(/^lib\/u\/([a-z0-9-]{6,40})(\/t)?$/); if (!m) return null;
  const v = await env.OAUTH_KV.getWithMetadata<{ mime: string }>(`baelib:img:${m[1]}${m[2] ? ":t" : ""}`, "arrayBuffer");
  if (!v.value) return new Response("not found", { status: 404 });
  return new Response(v.value, { headers: { "content-type": v.metadata?.mime || "image/jpeg", "cache-control": "private, max-age=3600" } });
}

/** Admin: chunked upload, edit, hide/delete. */
export async function adminLibrary(env: KVEnv, a: any) {
  await ensureLibTable(env.DB);
  const KV = env.OAUTH_KV;
  if (a.action === "begin") {
    const id = crypto.randomUUID().slice(0, 18);
    await KV.put(`baelib:up:${id}`, JSON.stringify({ parts: 0 }), { expirationTtl: 3600 });
    return { id };
  }
  if (a.action === "chunk") {
    if (!/^[a-z0-9-]{6,40}$/.test(a.id || "")) throw new Error("bad id");
    await KV.put(`baelib:up:${a.id}:${a.which}:${a.n}`, a.data, { expirationTtl: 3600 });
    return { ok: true };
  }
  if (a.action === "finish") {
    const join = async (which: string, parts: number) => {
      let s = ""; for (let i = 0; i < parts; i++) { const p = await KV.get(`baelib:up:${a.id}:${which}:${i}`); if (p == null) throw new Error("A part of the picture is missing. Try again."); s += p; }
      const bin = Uint8Array.from(atob(s), c => c.charCodeAt(0)); return bin.buffer;
    };
    const mime = /^image\/(jpeg|png|webp)$/.test(a.mime || "") ? a.mime : "image/jpeg";
    const img = await join("i", a.parts), th = await join("t", a.tparts);
    if (img.byteLength > 20 * 1024 * 1024) throw new Error("The picture is larger than 20 MB.");
    await KV.put(`baelib:img:${a.id}`, img, { metadata: { mime } });
    await KV.put(`baelib:img:${a.id}:t`, th, { metadata: { mime: "image/jpeg" } });
    await env.DB.prepare("INSERT INTO lib_items (id,kind,name,cat,descr,mime,t) VALUES (?,?,?,?,?,?,?)")
      .bind(a.id, a.kind === "outfit" ? "outfit" : "character", String(a.name || "").slice(0, 60) || "Untitled", String(a.cat || "").slice(0, 20), String(a.desc || "").slice(0, 600), mime, Date.now()).run();
    return { ok: true };
  }
  if (a.action === "update") {
    if (String(a.id).startsWith("b:")) throw new Error("Built-in items cannot be renamed.");
    await env.DB.prepare("UPDATE lib_items SET name=COALESCE(?,name), cat=COALESCE(?,cat), descr=COALESCE(?,descr) WHERE id=?")
      .bind(a.name ?? null, a.cat ?? null, a.desc ?? null, a.id).run();
    return { ok: true };
  }
  if (a.action === "delete") {
    const builtin = [...LIB.characters, ...LIB.outfits].some(x => x.id === a.id);
    if (builtin) { await env.DB.prepare("INSERT OR REPLACE INTO lib_items (id,kind,name,cat,descr,mime,t,hidden) VALUES (?,?,?,?,?,?,?,1)").bind("b:" + a.id, "hidden", a.id, "", "", "", Date.now()).run(); }
    else { await env.DB.prepare("DELETE FROM lib_items WHERE id=?").bind(a.id).run(); await KV.delete(`baelib:img:${a.id}`); await KV.delete(`baelib:img:${a.id}:t`); }
    return { ok: true };
  }
  if (a.action === "restore") { await env.DB.prepare("DELETE FROM lib_items WHERE id=?").bind("b:" + a.id).run(); return { ok: true }; }
  return {};
}
