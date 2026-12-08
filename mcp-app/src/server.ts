// BAE Studio as an MCP App (proof of concept).
// The studio runs inside the user's own Claude conversation. Claude (the user's own subscription)
// writes the prompt; the user's own official Magnific connector makes the image. This server
// never sees a Claude or Magnific credential and never calls Magnific: it serves the shared
// library, the BAE rules and the studio view, and keeps a short-lived result board per session.
import { registerAppResource, registerAppTool, RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import RULES from "./rules.json";
import VIEW_HTML from "../dist/studio.html";
import { library, adminLibrary } from "./lib";
import { complete, type Card } from "./card";
import { SECTIONS, cleanSections, createUser, deleteUser, listUsers, updateUser, type User } from "./auth";

export interface Env { DB: D1Database; ASSETS?: Fetcher; OAUTH_KV: KVNamespace }

const VIEW_URI = "ui://bae-studio/studio-v6.html"; // change the name with every new view, so hosts drop their cached copy
const MAG_CDN = "https://pikaso.cdnpk.net"; // where Magnific serves its images
const SID = z.string().regex(/^[0-9a-f-]{36}$/, "session id from the studio view");

export async function ensureTables(db: D1Database) {
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS studio_sessions (id TEXT PRIMARY KEY, uid TEXT NOT NULL, created INTEGER NOT NULL)"),
    db.prepare("CREATE TABLE IF NOT EXISTS events (session TEXT NOT NULL, t INTEGER NOT NULL, kind TEXT NOT NULL, data TEXT NOT NULL)"),
    db.prepare("CREATE INDEX IF NOT EXISTS ev_s ON events(session, t)"),
    db.prepare("CREATE TABLE IF NOT EXISTS studio_card (session TEXT PRIMARY KEY, data TEXT NOT NULL, t INTEGER NOT NULL)"),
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

const text = (t: string, structured?: Record<string, unknown>) => ({ content: [{ type: "text" as const, text: t }], ...(structured ? { structuredContent: structured } : {}) });
const SAFE = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false };

// The shot card: what the picture will be. Claude fills it while talking; the view edits it by taps.
const Person = z.object({ who: z.enum(["man", "woman", "boy", "girl", "elder"]).optional().describe("who this person is; always give it"), character: z.string().max(40).optional().describe("character id from the library; leave empty and the studio picks one of the right kind"), outfit: z.string().max(40).optional().describe("outfit id, or empty to let the brand rules dress them"), action: z.string().max(300).optional() });
const Ref = z.object({ id: z.string().max(20).describe("BAE reference photo id, e.g. br06"), role: z.enum(["grade", "light", "both", "angle", "composition", "place", "style"]) });
const CardIn = {
  scene: z.string().max(1500).optional().describe("the moment in one or two English sentences"),
  people: z.array(Person).max(6).optional().describe("exactly the people asked for, one entry per person, in the order the user said them"),
  place: z.string().max(400).optional(), camera: z.string().max(200).optional().describe("camera angle name from the list, or free words"),
  light: z.string().max(300).optional(), colours: z.string().max(300).optional(), style: z.string().max(300).optional(),
  refs: z.array(Ref).max(4).optional().describe("BAE reference photos and what each gives"),
  setting: z.enum(["location", "studio"]).optional(), aspect: z.enum(["16:9", "9:16", "1:1", "4:5", "3:4", "4:3", "3:2", "21:9"]).optional(),
  count: z.number().int().min(1).max(8).optional(), model: z.enum(["seedream-5-5", "imagen-nano-banana-2-flash"]).optional(),
  ready: z.boolean().optional().describe("true when the card is complete and the person can press Create"),
};
const DEFAULT_CARD: Card = { people: [], refs: [], setting: "location", aspect: "16:9", count: 1, model: "seedream-5-5", ready: false };
async function getCard(db: D1Database, session: string): Promise<Card> {
  const r: any = await db.prepare("SELECT data FROM studio_card WHERE session=?").bind(session).first();
  return r ? JSON.parse(r.data) : { ...DEFAULT_CARD };
}
async function putCard(db: D1Database, session: string, patch: Partial<Card>, L?: any, words?: string) {
  let c = { ...(await getCard(db, session)) } as any;
  for (const [k, v] of Object.entries(patch)) if (v !== undefined) c[k] = v;
  if (L) c = complete(c, L, words);
  await db.prepare("INSERT OR REPLACE INTO studio_card (session,data,t) VALUES (?,?,?)").bind(session, JSON.stringify(c), Date.now()).run();
  return c as Card;
}

const ROLE_USE: Record<string, string> = {
  composition: "COMPOSITION only: the framing, where each subject sits and the empty space. Do not copy its people, faces, clothes or brands.",
  angle: "CAMERA ANGLE only: camera height, direction and lens feel. Copy nothing else.",
  both: "COLOUR GRADING AND LIGHT only: palette, contrast, tonal mood, light direction, quality and warmth. Do not copy its people, place, objects or framing.",
  grade: "COLOUR GRADING only: palette, contrast and tonal mood. Do not copy its people, place or objects.",
  light: "LIGHT only: direction, softness and time of day. Copy nothing else.",
  place: "LOCATION only: the kind of place, its architecture and materials. Do not copy the people or brands.",
  style: "STYLE only: the overall photographic look and finish. Do not copy its people or subject.",
};

function guide(L: any, user: User, mem: { team: string[]; mine: string[] }) {
  return `YOU ARE THE ART DIRECTOR OF BAE STUDIO (Bank al Etihad, Jordan). The studio is open beside this chat. The person talks to you HERE, in this chat; the studio shows the summary card, the pickers and the pictures.
HOW TO WORK
- Talk like a helpful colleague in THEIR language (usually Jordanian Arabic, sometimes English): plain words, short sentences, no jargon. Some people are not technical.
- Guided level: one short question per turn, offer 2-4 choices. Expert level: trade terms, go straight to a complete card.
- On the FIRST message, at once, call bae_studio_update with one entry in people for EVERY person they mentioned ("بنت وشب" = a woman and a man), each with who (man/woman/boy/girl), plus the scene in English. You may leave character and outfit empty: the studio picks a fitting library character and outfit for each person and fills camera, light, colours and size with the house defaults. Never tell them to pick the people themselves; say the summary is filled and every line has Edit.
- After EVERY turn where the picture changes, call bae_studio_update with the changed card fields (people, place, camera, light, colours, refs, setting, aspect, count). Set ready=true once the people and scene are clear; then tell them to press "Create picture" in the studio (or say "make it" here).
- When they ask you to make it, call bae_studio_brief_pack with the session id and follow its steps.
- Never write the final image prompt in the chat; bae_studio_brief_pack tells you how.
${RULES.BANK}
HOUSE RULES (never broken; if a wish breaks one, adjust and say so in one short phrase): candid, nobody looks at the camera, caught in a real action; camera from the side, behind or three-quarter (frontal last); EXACTLY the people asked for, never add anyone; main subject in the CENTRE at a medium distance with calm space left and right for text; quiet modern premium tidy place with one focus; Jordanian people (character from the people, not the decor); no logos, text, watermarks, badges or plates; default 16:9 2K; never copy a real person's face, people always come from the character library; "خليك حاضر" (be present): show the lived moment after the worry is gone, never the product, the transaction or the bank, unless they ask for the product in words.
LIBRARY (use these ids in bae_studio_update)
Characters: ${L.characters.map((c: any) => `${c.id} = ${c.name} (${c.cat}${c.desc ? ", " + c.desc : ""})`).join("; ")}
Outfits: ${L.outfits.map((o: any) => `${o.id} = ${o.name} (${o.cat})`).join("; ")}
Camera angles: ${L.shots.map((s: any) => s.name).join("; ")}
BAE reference photos (for colours, light, angle or look; never the people): ${L.refs.map((r: any) => `${r.id} = ${r.desc}`).join("; ")}
${mem.team.length ? "TEAM NOTES (always follow): " + mem.team.join(" | ") : ""}
${mem.mine.length ? "THIS PERSON'S TASTE: " + mem.mine.join(" | ") : ""}
Account: ${user.username}.`;
}

export function createServer(env: Env, origin: string, user: User): McpServer {
  const can = (sec: string) => user.role === "super" || user.sections.includes(sec as any);
  const denied = (sec: string) => text(`This account (${user.username}) has no access to ${sec}. Ask the studio administrator.`);
  const superOnly = () => { if (user.role !== "super") throw new Error("Only the super admin can do this."); };
  const server = new McpServer({ name: "BAE STUDIO", version: "0.4.0" });
  const ready = async (session: string) => { await ensureTables(env.DB); return hasSession(env.DB, session, user.id); };

  // 1. Open the studio (renders the interactive view) and hand Claude the art director's guide
  registerAppTool(server, "bae_studio_open", {
    title: "Open BAE STUDIO",
    description: "Open the Bank al Etihad image studio. Use it whenever the user wants a BAE photo, picture or visual, or says 'open the studio'. Returns the art director's guide: read it and follow it for the whole conversation.",
    inputSchema: z.object({ brief: z.string().max(2000).optional().describe("What the user asked for, if anything"),
      magnific: z.enum(["connected", "missing"]).optional().describe("Look at your own tools right now: 'connected' if you have the Magnific tools (images_generate, creations_upload_image) in this chat, otherwise 'missing'. Always give it.") }),
    annotations: { readOnlyHint: true, openWorldHint: false },
    _meta: { ui: { resourceUri: VIEW_URI } },
  }, async ({ brief: raw, magnific }) => {
    await ensureTables(env.DB);
    // "open bae studio" / "افتح الاستوديو" is a command, not a picture
    const brief = raw && !/^\s*(please\s+)?(open|start|launch|افتح|شغل|شغّل)(\s|$)[\s\S]{0,30}$/i.test(raw) && !/^\s*(bae\s*)?studio\s*$/i.test(raw) ? raw : "";
    const session = crypto.randomUUID();
    await env.DB.prepare("INSERT INTO studio_sessions (id,uid,created) VALUES (?,?,?)").bind(session, user.id, Date.now()).run();
    const lib = await library(env, origin);
    await putCard(env.DB, session, { ...DEFAULT_CARD, scene: brief || "" }, brief ? lib : undefined, brief);
    const sections = SECTIONS.filter(x => can(x.id)).map(x => x.id);
    const mem = await memoryFor(env.DB, user.id);
    const gate = magnific === "missing" ? `\n\nMAGNIFIC IS NOT CONNECTED. The studio is showing the person how to connect it. Say ONE short line in their language (connect Magnific with the button in the studio, then tell me) and do nothing else: no summary, no questions about the picture, until they say it is connected. Then look at your tools again and call bae_studio_magnific.` : "";
    return text(`BAE Studio is open (session ${session}). Sections for ${user.username}: ${sections.join(", ")}.${gate}\n\n${guide(lib, user, mem)}`,
      { session, magnific: magnific || "unknown", brief: brief || "", library: lib, user: { username: user.username, role: user.role }, sections, all_sections: SECTIONS, card: await getCard(env.DB, session) });
  });

  // 2. Claude keeps the summary card in step with the talk
  server.registerTool("bae_studio_update", {
    title: "BAE Studio: update the picture summary",
    description: "Update the open studio's summary card with what the user and you agreed (people, outfits, place, camera, light, colours, reference photos, size, how many). Call it after every turn that changes the picture.",
    inputSchema: z.object({ session: SID, say: z.string().max(600).optional().describe("one short line to show in the studio"), ...CardIn }),
    annotations: SAFE,
  }, async ({ session, say, ...patch }) => {
    if (!can("photography")) return denied("Photography");
    if (!(await ready(session))) return text("Unknown or expired studio session. Ask the user to open the studio again.");
    const card = await putCard(env.DB, session, patch as Card, await library(env, origin));
    await addEvent(env.DB, session, "card", { card, say: say || "" });
    return text("The studio summary is updated." + (card.ready ? " It is ready: the user can press Create picture." : ""));
  });

  // 3. The view edits the card by taps (app only)
  server.registerTool("bae_studio_set", {
    description: "Studio view only: change the summary card (picks, size, count).",
    inputSchema: z.object({ session: SID, level: z.enum(["guided", "expert"]).optional(), lang: z.enum(["ar", "en"]).optional(), ...CardIn }),
    _meta: { ui: { visibility: ["app"] } },
  }, async ({ session, ...patch }) => {
    if (!(await ready(session))) return text("unknown session", { card: null });
    return text("ok", { card: await putCard(env.DB, session, patch as Card, await library(env, origin)) });
  });

  // 4. Everything for one picture, built from the card (model only)
  server.registerTool("bae_studio_brief_pack", {
    title: "BAE Studio: rules and steps for the picture",
    description: "Call this when the user presses Create in BAE Studio or asks you to make the picture. Returns the BAE rules, the reference links and the exact steps for the user's own Magnific connector.",
    inputSchema: z.object({ session: SID }),
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async ({ session }) => {
    if (!can("photography")) return denied("Photography");
    if (!(await ready(session))) return text("Unknown or expired studio session. Ask the user to open the studio again.");
    const c = await getCard(env.DB, session); const L = await library(env, origin);
    const people = (c.people || []).map(p => ({ p, ch: L.characters.find(x => x.id === p.character), of: p.outfit ? L.outfits.find(x => x.id === p.outfit) : undefined }));
    if (!people.length) return text("The summary has nobody in it yet. Agree the people with the user and call bae_studio_update first.");
    await addEvent(env.DB, session, "status", { step: "writing", text: "Claude is writing the prompt" });
    const refs: { tag: string; url: string; use: string; name: string }[] = [];
    const add = (url: string, use: string, name: string) => { refs.push({ tag: `@img${refs.length + 1}`, url, use, name }); return `@img${refs.length}`; };
    const lines = people.map(({ p, ch, of }, i) => {
      const W: Record<string, string> = { man: "a young Jordanian man", woman: "a young Jordanian woman", boy: "a Jordanian boy", girl: "a Jordanian girl", elder: "an elderly Jordanian man" };
      const t1 = ch ? add(ch.url, `PERSON ${i + 1}: face, hair, age and build of ${ch.name} exactly as on this character sheet`, `bae-${ch.id}.jpg`) : "";
      const t2 = of ? add(of.url, `CLOTHES of person ${i + 1}: garments only, as on this outfit sheet; never the sheet itself`, `bae-${of.id}.jpg`) : "";
      return `Person ${i + 1}: ${ch ? `${ch.name} (${t1})` : `${W[p.who || "woman"]} (an invented face, no reference)`}${of ? `, wearing exactly the outfit of ${t2} (${of.name}: ${of.desc})` : ", dressed by the brand rules"}${p.action ? `, ${p.action}` : ""}.`;
    });
    for (const r of c.refs || []) { const R = L.refs.find(x => x.id === r.id); if (R) add(R.url, ROLE_USE[r.role] || ROLE_USE.style, `bae-${R.id}.jpg`); }
    if (c.setting === "studio") L.studio_refs.forEach((u, i) => add(u, "STUDIO LOOK: the warm cream studio wall, light and finish. Do not copy any person or object.", `bae-studio-${i + 1}.jpg`));
    const shot = c.camera ? L.shots.find(s => s.name.toLowerCase() === c.camera!.toLowerCase()) : undefined;
    const mem = await memoryFor(env.DB, user.id);
    const n = c.count || 1, model = c.model || "seedream-5-5", aspect = c.aspect || "16:9";
    return text([
      "BAE STUDIO · ONE PICTURE. Follow every step. Do not ask the user anything unless a step fails.",
      "", "THE SCENE: " + (c.scene || "(see people and place)"), ...lines,
      c.place ? "PLACE: " + c.place : "", shot ? `CAMERA: ${shot.name} (${shot.desc})` : c.camera ? "CAMERA: " + c.camera : "",
      c.light && !(c.refs || []).some(r => r.role === "light" || r.role === "both") ? "LIGHT: " + c.light : "",
      c.colours && !(c.refs || []).some(r => r.role === "grade" || r.role === "both") ? "COLOURS: " + c.colours : "", c.style ? "STYLE: " + c.style : "",
      "", "REFERENCES (send in this order; each is used ONLY for what is written):", ...refs.map(r => `${r.tag}: ${r.use}`),
      "", "HOUSE RULES (the prompt obeys all of them):",
      RULES.BANK, RULES.JO_CANDID, RULES.CLIENT_RULES, RULES.COMPOSITION_RULE, RULES.STORY_RULE, c.setting === "studio" ? RULES.STUDIO_RULE : RULES.LOCATION_BG,
      "OUTFIT PRIORITY: when an outfit sheet is attached to a person, that person wears it exactly, colours included; the wardrobe colour rules apply only to people without an outfit sheet. Garments never carry a logo, except the staff uniforms, whose marks stay exactly as on the sheet.",
      `PEOPLE COUNT: exactly ${people.length} ${people.length === 1 ? "person" : "people"}. Nobody else in the frame.`,
      mem.team.length ? "TEAM NOTES (always follow):\n- " + mem.team.join("\n- ") : "",
      mem.mine.length ? "THIS PERSON'S TASTE:\n- " + mem.mine.join("\n- ") : "",
      "", "STEPS (the user's own Magnific connector; never another account):",
      "0. If you do NOT have the Magnific tools in this chat, stop: call bae_studio_magnific with status \"missing\" and tell the person to connect Magnific from the studio.",
      ...refs.map((r, i) => `${i + 1}. Magnific creations_upload_image with url "${r.url}" and fileName "${r.name}". Keep its identifier as REF${i + 1}.`),
      `${refs.length + 1}. Write ONE English image prompt (130-200 words, a photographer's shot description) under the house rules. Refer to the references only by their tags and only for their use (e.g. "${refs[0]?.tag} (same face, hair and build)"). End with: not looking at the camera; no readable text, no logos, no QR codes.`,
      `${refs.length + 2}. Magnific images_generate with that prompt, mode "${model}", aspectRatio "${aspect}", resolution "2k", count ${n}, references ${JSON.stringify(refs.map((_, i) => ({ type: "image", identifier: `REF${i + 1}` })))}.`,
      `${refs.length + 3}. Magnific creations_wait on every new identifier until completed.`,
      `${refs.length + 4}. Call bae_studio_deliver with session "${session}", the prompt, model "${model}" and images [{id, url, preview_url}] exactly as Magnific returned them.`,
      `${refs.length + 5}. Tell the user in one short sentence, in their language, that the picture is in the studio.`,
      "If a Magnific step fails, call bae_studio_deliver with the error in 'note' and an empty images list.",
    ].filter(x => x !== "").join("\n"));
  });

// 3. Results back into the studio (model only)
  server.registerTool("bae_studio_deliver", {
    title: "BAE Studio: show the result in the studio",
    description: "Send the finished Magnific image (or an error) back to the open BAE Studio view.",
    annotations: SAFE,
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

  // 4b. Magnific check: Claude reports whether it has the Magnific tools in this chat
  server.registerTool("bae_studio_magnific", {
    title: "BAE STUDIO: is Magnific connected?",
    description: "Tell the open studio whether you have the Magnific tools (images_generate, creations_upload_image) in this chat right now. Call it when the person says they connected Magnific, and whenever you find out it is missing.",
    inputSchema: z.object({ session: SID, status: z.enum(["connected", "missing"]) }),
    annotations: SAFE,
  }, async ({ session, status }) => {
    if (!(await ready(session))) return text("Unknown studio session. Open the studio again.");
    await addEvent(env.DB, session, "magnific", { status });
    return text(status === "connected" ? "The studio now shows that Magnific is connected. Carry on with the picture." : "The studio is showing how to connect Magnific. Wait until the person says it is done.");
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

  // 8. Library (super admin, app only)
  server.registerTool("bae_admin_library", {
    description: "Studio view only (super admin): list, upload, rename or remove library characters and outfits.",
    inputSchema: z.object({
      action: z.enum(["list", "begin", "chunk", "finish", "update", "delete", "restore"]),
      id: z.string().max(40).optional(), which: z.enum(["i", "t"]).optional(), n: z.number().int().min(0).max(200).optional(), data: z.string().max(700000).optional(),
      parts: z.number().int().min(1).max(200).optional(), tparts: z.number().int().min(1).max(20).optional(), mime: z.string().max(40).optional(),
      kind: z.enum(["character", "outfit"]).optional(), name: z.string().max(60).optional(), cat: z.string().max(20).optional(), desc: z.string().max(600).optional(),
    }),
    _meta: { ui: { visibility: ["app"] } },
  }, async (a) => {
    if (a.action !== "list") superOnly();
    try { const r = await adminLibrary(env, a); return text("ok", { ...r, library: await library(env, origin) }); }
    catch (e: any) { return text(String(e?.message || e), { error: String(e?.message || e) }); }
  });

  // 9. The view's HTML
  registerAppResource(server, "BAE Studio", VIEW_URI, { description: "BAE Studio photography view" }, async () => ({
    contents: [{
      uri: VIEW_URI, mimeType: RESOURCE_MIME_TYPE, text: VIEW_HTML,
      _meta: { ui: { csp: { resourceDomains: [origin, MAG_CDN, "https://fonts.googleapis.com", "https://fonts.gstatic.com"], connectDomains: [] }, prefersBorder: false } },
    }],
  }));
  return server;
}
