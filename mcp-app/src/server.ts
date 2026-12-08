// BAE Studio as an MCP App (proof of concept).
// The studio runs inside the user's own Claude conversation. Claude (the user's own subscription)
// writes the prompt; the user's own official Magnific connector makes the image. This server
// never sees a Claude or Magnific credential and never calls Magnific: it serves the shared
// library, the BAE rules and the studio view, and keeps a short-lived result board per session.
import { registerAppResource, registerAppTool, RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import RULES from "./rules.json";
import LIB from "./library.json";
import VIEW_HTML from "../dist/studio.html";
import { SECTIONS, cleanSections, createUser, deleteUser, listUsers, updateUser, type User } from "./auth";

export interface Env { DB: D1Database; ASSETS?: Fetcher; OAUTH_KV: KVNamespace }

const VIEW_URI = "ui://bae-studio/studio.html";
const MAG_CDN = "https://pikaso.cdnpk.net"; // where Magnific serves its images
const SID = z.string().regex(/^[0-9a-f-]{36}$/, "session id from the studio view");

export async function ensureTables(db: D1Database) {
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS studio_sessions (id TEXT PRIMARY KEY, uid TEXT NOT NULL, created INTEGER NOT NULL)"),
    db.prepare("CREATE TABLE IF NOT EXISTS events (session TEXT NOT NULL, t INTEGER NOT NULL, kind TEXT NOT NULL, data TEXT NOT NULL)"),
    db.prepare("CREATE INDEX IF NOT EXISTS ev_s ON events(session, t)"),
  ]);
}
async function hasSession(db: D1Database, id: string, uid: string) {
  return !!(await db.prepare("SELECT 1 FROM studio_sessions WHERE id=? AND uid=? AND created>?").bind(id, uid, Date.now() - 864e5).first());
}
async function memoryFor(db: D1Database, uid: string) {
  const team = await db.prepare("SELECT text FROM memory WHERE scope='team' ORDER BY t DESC LIMIT 30").all();
  const mine = await db.prepare("SELECT kind, text FROM memory WHERE scope='user' AND uid=? ORDER BY t DESC LIMIT 12").bind(uid).all();
  return { team: (team.results || []).map((r: any) => r.text), mine: (mine.results || []).map((r: any) => `${r.kind}: ${r.text}`) };
}
async function addEvent(db: D1Database, session: string, kind: string, data: unknown) {
  await db.prepare("INSERT INTO events (session,t,kind,data) VALUES (?,?,?,?)").bind(session, Date.now(), kind, JSON.stringify(data)).run();
}

function library(origin: string) {
  const abs = (f: string) => `${origin}/${f}`;
  return {
    characters: LIB.characters.map(c => ({ id: c.id, name: c.name, desc: c.desc, url: abs(c.file) })),
    outfits: LIB.outfits.map(o => ({ id: o.id, name: o.name, for: o.for, desc: o.desc, url: abs(o.file) })),
    models: LIB.models,
  };
}
const text = (t: string, structured?: Record<string, unknown>) => ({ content: [{ type: "text" as const, text: t }], ...(structured ? { structuredContent: structured } : {}) });

export function createServer(env: Env, origin: string, user: User): McpServer {
  const can = (sec: string) => user.role === "super" || user.sections.includes(sec as any);
  const denied = (sec: string) => text(`This account (${user.username}) has no access to ${sec}. Ask the studio administrator.`);
  const superOnly = () => { if (user.role !== "super") throw new Error("Only the super admin can do this."); };
  const server = new McpServer({ name: "BAE Studio", version: "0.1.0" });

  // 1. Open the studio (renders the interactive view)
  registerAppTool(server, "bae_studio_open", {
    title: "Open BAE Studio",
    description: "Open the Bank al Etihad photography studio. Use it whenever the user wants to make a BAE photo, picture or visual, or says 'open the studio'.",
    inputSchema: z.object({ brief: z.string().max(2000).optional().describe("What the user asked for, if anything") }),
    _meta: { ui: { resourceUri: VIEW_URI } },
  }, async ({ brief }) => {
    await ensureTables(env.DB);
    const session = crypto.randomUUID();
    await env.DB.prepare("INSERT INTO studio_sessions (id,uid,created) VALUES (?,?,?)").bind(session, user.id, Date.now()).run();
    const lib = library(origin);
    const sections = SECTIONS.filter(x => can(x.id)).map(x => x.id);
    return text(
      `BAE Studio is open for ${user.username} (session ${session}). Sections: ${sections.join(", ")}. The user works inside the studio and presses Create; the studio then sends you the request.`,
      { session, brief: brief || "", library: lib, user: { username: user.username, role: user.role }, sections, all_sections: SECTIONS });
  });

  // 2. The full instructions for one picture (model only)
  server.registerTool("bae_studio_brief_pack", {
    title: "BAE Studio: rules and steps for one picture",
    description: "Call this when the BAE Studio asks you to make a picture. Returns the BAE photography rules, the reference image links and the exact steps to make the image with the user's own Magnific connector and send it back to the studio.",
    inputSchema: z.object({
      session: SID, brief: z.string().min(3).max(3000),
      character_id: z.string(), outfit_id: z.string(),
      model: z.enum(["seedream-5-5", "imagen-nano-banana-2-flash"]).default("seedream-5-5"),
      setting: z.enum(["studio", "location"]).default("location"),
      aspect: z.enum(["16:9", "9:16", "1:1", "4:5", "3:4"]).default("16:9"),
    }),
  }, async (a) => {
    if (!can("photography")) return denied("Photography");
    if (!(await hasSession(env.DB, a.session, user.id))) return text("Unknown or expired studio session. Ask the user to open the studio again.");
    const lib = library(origin);
    const ch = lib.characters.find(c => c.id === a.character_id), of = lib.outfits.find(o => o.id === a.outfit_id);
    if (!ch || !of) return text("Character or outfit not found in the BAE library.");
    await addEvent(env.DB, a.session, "status", { step: "writing", text: "Claude is writing the prompt" });
    const setting = a.setting === "studio" ? RULES.STUDIO_RULE : RULES.LOCATION_BG;
    const mem = await memoryFor(env.DB, user.id);
    return text([
      "BAE STUDIO · ONE PICTURE. Follow every step. Do not ask the user anything unless a step fails.",
      "",
      "THE BRIEF: " + a.brief,
      `CHARACTER @img1: ${ch.name}. ${ch.desc} Sheet: ${ch.url}`,
      `OUTFIT @img2: ${of.name}: ${of.desc}. Sheet: ${of.url}`,
      "",
      "HOUSE RULES (write the prompt so it obeys all of them):",
      RULES.BANK, RULES.JO_CANDID, RULES.CLIENT_RULES, RULES.COMPOSITION_RULE, RULES.STORY_RULE, setting,
      mem.team.length ? "TEAM NOTES (the bank's art direction, always follow):\n- " + mem.team.join("\n- ") : "",
      mem.mine.length ? "THIS PERSON'S TASTE (from their own likes and dislikes):\n- " + mem.mine.join("\n- ") : "",
      "",
      "STEPS (use the user's own Magnific connector; never another account):",
      `1. Magnific creations_upload_image with url "${ch.url}" and fileName "bae-${ch.id}.jpg". Keep its identifier as CHAR.`,
      `2. Magnific creations_upload_image with url "${of.url}" and fileName "bae-${of.id}.jpg". Keep its identifier as OUTFIT.`,
      "3. Write ONE English image prompt for the brief under the house rules. Say that the face, hair and build match @img1 exactly and the clothes match @img2 exactly (garments only, no logo). End with: not looking at the camera; no readable text, no logos, no QR codes.",
      `4. Magnific images_generate with prompt, mode "${a.model}", aspectRatio "${a.aspect}", resolution "2k", count 1, references [{type:"image",identifier:CHAR},{type:"image",identifier:OUTFIT}].`,
      "5. Magnific creations_wait on the new identifier until it is completed.",
      `6. Call bae_studio_deliver with session "${a.session}", the prompt, model "${a.model}", and images [{id, url, preview_url}] taken from the completed creation (url and previewUrl exactly as Magnific returned them).`,
      "7. Then tell the user in one short sentence that the picture is in the studio.",
      "If a Magnific step fails, call bae_studio_deliver with the error in 'note' and an empty images list.",
    ].join("\n"));
  });

  // 3. Results back into the studio (model only)
  server.registerTool("bae_studio_deliver", {
    title: "BAE Studio: show the result in the studio",
    description: "Send the finished Magnific image (or an error) back to the open BAE Studio view.",
    inputSchema: z.object({
      session: SID, prompt: z.string().max(6000).default(""), model: z.string().max(60).default(""),
      images: z.array(z.object({ id: z.string().max(40), url: z.string().url(), preview_url: z.string().url().optional() })).max(8).default([]),
      note: z.string().max(500).optional(),
    }),
  }, async (a) => {
    if (!(await hasSession(env.DB, a.session, user.id))) return text("Unknown or expired studio session.");
    const ok = (u?: string) => !u || u.startsWith(MAG_CDN + "/");
    const images = a.images.filter(i => ok(i.url) && ok(i.preview_url));
    await addEvent(env.DB, a.session, "result", { prompt: a.prompt, model: a.model, images, note: a.note || "" });
    return text(images.length ? `Delivered ${images.length} image(s) to the studio.` : "Delivered the note to the studio.");
  });

  // 4. The view reads its session board (app only, hidden from the model)
  server.registerTool("bae_studio_poll", {
    description: "Studio view only: read new events of a session.",
    inputSchema: z.object({ session: SID, after: z.number().int().default(0) }),
    _meta: { ui: { visibility: ["app"] } },
  }, async ({ session, after }) => {
    if (!(await hasSession(env.DB, session, user.id))) return text("unknown session", { events: [] });
    const rows = await env.DB.prepare("SELECT t, kind, data FROM events WHERE session=? AND t>? ORDER BY t").bind(session, after).all();
    const events = (rows.results || []).map((r: any) => ({ t: r.t, kind: r.kind, data: JSON.parse(r.data) }));
    return text(`${events.length} event(s)`, { events });
  });

  // 5. Taste: the person likes or rejects a result (app only)
  server.registerTool("bae_studio_feedback", {
    description: "Studio view only: remember that this person liked or rejected a picture, and why.",
    inputSchema: z.object({ verdict: z.enum(["liked", "rejected"]), why: z.string().max(400).default(""), prompt: z.string().max(1200).default("") }),
    _meta: { ui: { visibility: ["app"] } },
  }, async ({ verdict, why, prompt }) => {
    const t = (why ? why + " — " : "") + (prompt ? "prompt: " + prompt.slice(0, 300) : "");
    await env.DB.prepare("INSERT INTO memory (id,scope,uid,kind,text,t) VALUES (?,?,?,?,?,?)").bind(crypto.randomUUID(), "user", user.id, verdict, t || verdict, Date.now()).run();
    return text("Saved.");
  });

  // 6. Team notes (art direction everyone gets) — super admin edits, everyone's pictures follow
  server.registerTool("bae_admin_notes", {
    description: "Studio view only (super admin): list, add or remove team art-direction notes.",
    inputSchema: z.object({ action: z.enum(["list", "add", "remove"]), text: z.string().max(600).optional(), id: z.string().max(40).optional() }),
    _meta: { ui: { visibility: ["app"] } },
  }, async ({ action, text: t, id }) => {
    if (action !== "list") superOnly();
    if (action === "add" && t) await env.DB.prepare("INSERT INTO memory (id,scope,uid,kind,text,t) VALUES (?,?,?,?,?,?)").bind(crypto.randomUUID(), "team", null, "note", t.trim(), Date.now()).run();
    if (action === "remove" && id) await env.DB.prepare("DELETE FROM memory WHERE id=? AND scope='team'").bind(id).run();
    const r = await env.DB.prepare("SELECT id, text, t FROM memory WHERE scope='team' ORDER BY t DESC").all();
    return text("ok", { notes: r.results || [] });
  });

  // 7. Accounts (super admin only, app only: Claude never sees these tools)
  server.registerTool("bae_admin_users", {
    description: "Studio view only (super admin): list, create, update or delete studio accounts.",
    inputSchema: z.object({
      action: z.enum(["list", "create", "update", "delete"]),
      id: z.string().max(40).optional(), username: z.string().max(40).optional(), password: z.string().max(200).optional(),
      sections: z.array(z.string()).optional(), active: z.boolean().optional(),
    }),
    _meta: { ui: { visibility: ["app"] } },
  }, async (a) => {
    superOnly();
    try {
      if (a.action === "create") await createUser(env.DB, a.username || "", a.password || "", "user", cleanSections(a.sections));
      if (a.action === "update" && a.id) await updateUser(env.DB, a.id, { sections: a.sections ? cleanSections(a.sections) : undefined, active: a.active, password: a.password || undefined });
      if (a.action === "delete" && a.id) await deleteUser(env.DB, a.id);
    } catch (e: any) {
      const m = String(e?.message || e); return text(/UNIQUE/i.test(m) ? "That username is taken." : m, { error: /UNIQUE/i.test(m) ? "That username is taken." : m, users: await listUsers(env.DB) });
    }
    return text("ok", { users: await listUsers(env.DB), sections: SECTIONS });
  });

  // 8. The view's HTML
  registerAppResource(server, "BAE Studio", VIEW_URI, { description: "BAE Studio photography view" }, async () => ({
    contents: [{
      uri: VIEW_URI, mimeType: RESOURCE_MIME_TYPE, text: VIEW_HTML,
      _meta: { ui: { csp: { resourceDomains: [origin, MAG_CDN], connectDomains: [] }, prefersBorder: false } },
    }],
  }));
  return server;
}
