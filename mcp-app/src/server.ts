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

export interface Env { DB: D1Database; ASSETS?: Fetcher }

const VIEW_URI = "ui://bae-studio/studio.html";
const MAG_CDN = "https://pikaso.cdnpk.net"; // where Magnific serves its images
const SID = z.string().regex(/^[0-9a-f-]{36}$/, "session id from the studio view");

export async function ensureTables(db: D1Database) {
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, created INTEGER NOT NULL)"),
    db.prepare("CREATE TABLE IF NOT EXISTS events (session TEXT NOT NULL, t INTEGER NOT NULL, kind TEXT NOT NULL, data TEXT NOT NULL)"),
    db.prepare("CREATE INDEX IF NOT EXISTS ev_s ON events(session, t)"),
  ]);
}
async function hasSession(db: D1Database, id: string) {
  return !!(await db.prepare("SELECT 1 FROM sessions WHERE id=? AND created>?").bind(id, Date.now() - 864e5).first());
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

export function createServer(env: Env, origin: string): McpServer {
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
    await env.DB.prepare("INSERT INTO sessions (id,created) VALUES (?,?)").bind(session, Date.now()).run();
    const lib = library(origin);
    return text(
      `BAE Studio is open (session ${session}). The user picks a character, an outfit and writes the brief inside the studio, then presses Create; the studio will send you the request.`,
      { session, brief: brief || "", library: lib });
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
    if (!(await hasSession(env.DB, a.session))) return text("Unknown or expired studio session. Ask the user to open the studio again.");
    const lib = library(origin);
    const ch = lib.characters.find(c => c.id === a.character_id), of = lib.outfits.find(o => o.id === a.outfit_id);
    if (!ch || !of) return text("Character or outfit not found in the BAE library.");
    await addEvent(env.DB, a.session, "status", { step: "writing", text: "Claude is writing the prompt" });
    const setting = a.setting === "studio" ? RULES.STUDIO_RULE : RULES.LOCATION_BG;
    return text([
      "BAE STUDIO · ONE PICTURE. Follow every step. Do not ask the user anything unless a step fails.",
      "",
      "THE BRIEF: " + a.brief,
      `CHARACTER @img1: ${ch.name}. ${ch.desc} Sheet: ${ch.url}`,
      `OUTFIT @img2: ${of.name}: ${of.desc}. Sheet: ${of.url}`,
      "",
      "HOUSE RULES (write the prompt so it obeys all of them):",
      RULES.BANK, RULES.JO_CANDID, RULES.CLIENT_RULES, RULES.COMPOSITION_RULE, RULES.STORY_RULE, setting,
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
    if (!(await hasSession(env.DB, a.session))) return text("Unknown or expired studio session.");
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
    const rows = await env.DB.prepare("SELECT t, kind, data FROM events WHERE session=? AND t>? ORDER BY t").bind(session, after).all();
    const events = (rows.results || []).map((r: any) => ({ t: r.t, kind: r.kind, data: JSON.parse(r.data) }));
    return text(`${events.length} event(s)`, { events });
  });

  // 5. The view's HTML
  registerAppResource(server, "BAE Studio", VIEW_URI, { description: "BAE Studio photography view" }, async () => ({
    contents: [{
      uri: VIEW_URI, mimeType: RESOURCE_MIME_TYPE, text: VIEW_HTML,
      _meta: { ui: { csp: { resourceDomains: [origin, MAG_CDN], connectDomains: [] }, prefersBorder: false } },
    }],
  }));
  return server;
}
