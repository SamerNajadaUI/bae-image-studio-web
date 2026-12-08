// BAE Studio view inside Claude (MCP App). Home by account permissions, Photography, Admin.
import { App, applyDocumentTheme, type McpUiHostContext } from "@modelcontextprotocol/ext-apps";

type Item = { id: string; name: string; desc: string; url: string; for?: string };
type Lib = { characters: Item[]; outfits: Item[]; models: { id: string; name: string }[] };
type Sec = { id: string; name: string };
const CARD: Record<string, string> = {
  photography: "Tell me what you need, in your own words. I ask, you choose, I make it.",
  icons: "3D icons in the bank's style", brand: "Colours, logo, type and files to download", reels: "From an idea to a finished film",
  resize: "One picture, every screen size", upscale: "Make a picture larger", animation: "After Effects templates, English and Arabic", booth: "A booth from a floor plan",
};
const READY = new Set(["photography"]); // phase 1
const S = { session: "", lib: null as Lib | null, user: { username: "", role: "user" }, sections: [] as string[], all: [] as Sec[],
  ch: "", of: "", model: "seedream-5-5", setting: "location", aspect: "16:9", brief: "", talk: [] as { r: "u" | "a"; t: string }[],
  after: 0, busy: false, results: [] as any[], timer: 0 as any, sampling: false, users: [] as any[] };
const $ = (id: string) => document.getElementById(id)!;
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const app = new App({ name: "BAE Studio", version: "0.2.0" });

function show(v: "home" | "photo" | "admin") {
  for (const k of ["home", "photo", "admin"]) $("v-" + k).hidden = k !== v;
  if (v === "admin") loadAdmin(); window.scrollTo(0, 0);
}
$("home").addEventListener("click", () => show("home"));

function drawHome() {
  $("who").innerHTML = `<span class="chip">${esc(S.user.username)}${S.user.role === "super" ? " · admin" : ""}</span>`;
  $("hello").textContent = S.sections.length ? "Choose what you want to make." : "This account has no sections yet. Ask the studio administrator.";
  const cards = S.all.filter(s => S.sections.includes(s.id)).map(s => {
    const ready = READY.has(s.id), lead = s.id === "photography";
    return `<button class="card${lead ? " lead" : ""}${ready ? "" : " soon"}" type="button" data-open="${s.id}" ${ready ? "" : 'aria-disabled="true"'}>
      <b>${esc(lead ? "Make a picture" : s.name)}<span aria-hidden="true">${ready ? "→" : ""}</span></b><small>${esc(ready ? CARD[s.id] : "Coming to Claude soon")}</small></button>`;
  });
  if (S.user.role === "super") cards.push(`<button class="card" type="button" data-open="admin"><b>Admin<span aria-hidden="true">→</span></b><small>Accounts, what each one can open, team notes</small></button>`);
  $("cards").innerHTML = cards.join("");
}
document.addEventListener("click", e => {
  const c = (e.target as HTMLElement).closest("[data-open]") as HTMLElement | null; if (!c) return;
  const id = c.dataset.open!; if (id === "admin") show("admin"); else if (id === "photography") show("photo");
});

// ---------------- Photography
function drawPhoto() {
  const L = S.lib; if (!L) return;
  const card = (k: "ch" | "of", it: Item) => `<button class="pick${S[k] === it.id ? " on" : ""}" type="button" data-k="${k}" data-id="${esc(it.id)}" aria-pressed="${S[k] === it.id}">
    <img src="${esc(it.url)}" alt="" loading="lazy"><span>${esc(it.name)}</span></button>`;
  $("chars").innerHTML = L.characters.map(c => card("ch", c)).join("");
  $("outfits").innerHTML = L.outfits.map(o => card("of", o)).join("");
  ($("model") as unknown as HTMLSelectElement).innerHTML = L.models.map(m => `<option value="${m.id}"${m.id === S.model ? " selected" : ""}>${esc(m.name)}</option>`).join("");
  const ch = L.characters.find(c => c.id === S.ch), of = L.outfits.find(o => o.id === S.of);
  $("sum").innerHTML = [["Scene", S.brief || "Not yet: say what you need above"], ["Person", ch?.name || "—"], ["Clothes", of?.name || "—"]]
    .map(([k, v]) => `<li><b>${esc(k)}</b><span>${esc(v)}</span></li>`).join("");
  $("msgs").innerHTML = S.talk.map(m => `<div class="m ${m.r}" dir="auto">${esc(m.t)}</div>`).join("");
  $("msgs").scrollTop = 1e6;
  ($("create") as HTMLButtonElement).disabled = S.busy || !S.session || !S.brief || !S.ch || !S.of;
  $("results").innerHTML = (S.busy ? `<div class="skel" aria-label="Making the picture"></div>` : "") + S.results.map((r, i) => r.images.length
    ? r.images.map((im: any) => `<figure><img src="${esc(im.preview_url || im.url)}" alt="Generated picture"><figcaption>${esc(r.model)} ·
      <a href="${esc(im.url)}" data-link>Full size</a><button type="button" data-fb="liked" data-i="${i}">👍 Keep this</button><button type="button" data-fb="rejected" data-i="${i}">👎 Not right</button></figcaption></figure>`).join("")
    : `<p class="err">${esc(r.note || "No picture came back.")}</p>`).join("");
}
function say(t: string, kind = "") { const el = $("status"); el.textContent = t; el.className = "status " + kind; }
document.addEventListener("click", async e => {
  const t = e.target as HTMLElement;
  const b = t.closest("[data-k]") as HTMLElement | null;
  if (b) { (S as any)[b.dataset.k!] = b.dataset.id; drawPhoto(); context(); return; }
  const a = t.closest("a[data-link]") as HTMLAnchorElement | null;
  if (a) { e.preventDefault(); try { await app.openLink({ url: a.href }); } catch { /* host refused */ } return; }
  const fb = t.closest("[data-fb]") as HTMLElement | null;
  if (fb) {
    const r = S.results[+fb.dataset.i!]; const verdict = fb.dataset.fb!;
    const why = verdict === "rejected" ? (prompt("What is not right? (it helps the next picture)") || "") : "";
    await app.callServerTool({ name: "bae_studio_feedback", arguments: { verdict, why, prompt: r?.prompt || "" } }).catch(() => {});
    say(verdict === "liked" ? "Saved: the studio will remember you liked this." : "Saved: the studio will avoid this next time.", "ok");
  }
});
for (const id of ["model", "setting", "aspect"]) $(id).addEventListener("change", e => { (S as any)[id] = (e.target as HTMLSelectElement).value; context(); });

function context() {
  if (!S.session) return;
  app.updateModelContext({ structuredContent: { bae_studio: { session: S.session, character: S.ch, outfit: S.of, model: S.model, setting: S.setting, aspect: S.aspect, brief: S.brief } } }).catch(() => {});
}

// Talking: with sampling the art director answers inside the studio; without it the words become the scene
const AD = `You are the art director of Bank al Etihad's photo studio (Jordan). Talk in the user's language, short and warm.
Help the user describe ONE photograph: a real, candid moment, people never look at the camera, modern and calm place, Jordanian people.
Never invent bank products. Ask at most one short question when something important is missing. When the scene is clear, give it.
Reply ONLY as JSON: {"say":"<what you tell the user>","scene":"<one English sentence describing the photo, or empty>"}`;
async function send() {
  const ta = $("say") as HTMLTextAreaElement; const text = ta.value.trim(); if (!text) return;
  ta.value = ""; S.talk.push({ r: "u", t: text }); drawPhoto();
  if (!S.sampling) {
    S.brief = text; S.talk.push({ r: "a", t: "Got it. Check the summary below, pick the person and the clothes, then press Create picture." }); drawPhoto(); context(); return;
  }
  try {
    const r: any = await app.createSamplingMessage({
      systemPrompt: AD, maxTokens: 500,
      messages: S.talk.slice(-10).map(m => ({ role: m.r === "u" ? "user" : "assistant", content: { type: "text", text: m.t } })) as any,
    });
    const raw = (Array.isArray(r.content) ? r.content.find((c: any) => c.type === "text")?.text : r.content?.text) || "";
    let j: any = {}; try { j = JSON.parse(raw.replace(/^[^{]*/, "").replace(/[^}]*$/, "")); } catch { j = { say: raw }; }
    S.talk.push({ r: "a", t: j.say || "…" }); if (j.scene) S.brief = j.scene;
  } catch {
    S.sampling = false; mode(); S.brief = text;
    S.talk.push({ r: "a", t: "Got it. Check the summary below, then press Create picture." });
  }
  drawPhoto(); context();
}
$("send").addEventListener("click", send);
$("say").addEventListener("keydown", e => { if ((e as KeyboardEvent).key === "Enter" && !(e as KeyboardEvent).shiftKey) { e.preventDefault(); send(); } });
function mode() {
  $("mode").textContent = S.sampling
    ? "The art director answers here. When the scene is clear, press Create picture: Claude makes it with your Magnific account."
    : "Write the scene here. When you press Create picture, the request appears in Claude's message box: press send there once, and Claude makes the picture with your Magnific account.";
}

$("create").addEventListener("click", async () => {
  S.busy = true; drawPhoto(); say("Sent to Claude. If Claude shows the request in its message box, press send there.");
  const msg = `BAE Studio request. Call bae_studio_brief_pack with session "${S.session}", brief "${S.brief.replace(/"/g, "'")}", character_id "${S.ch}", outfit_id "${S.of}", model "${S.model}", setting "${S.setting}", aspect "${S.aspect}", then follow its steps exactly.`;
  try { await app.sendMessage({ role: "user", content: [{ type: "text", text: msg }] }); poll(); }
  catch (err: any) { S.busy = false; drawPhoto(); say("Claude did not accept the request: " + (err?.message || err), "warn"); }
});
async function poll() {
  clearTimeout(S.timer); if (!S.session) return;
  try {
    const r = await app.callServerTool({ name: "bae_studio_poll", arguments: { session: S.session, after: S.after } });
    for (const e of ((r.structuredContent as any)?.events || []) as any[]) {
      S.after = Math.max(S.after, e.t);
      if (e.kind === "status") say(e.data.text + "…");
      if (e.kind === "result") { S.results.unshift(e.data); S.busy = false; say(e.data.images.length ? "Done. The picture is below." : "Claude reported a problem.", e.data.images.length ? "ok" : "warn"); }
    }
    drawPhoto();
  } catch { /* keep polling */ }
  S.timer = setTimeout(poll, S.busy ? 2500 : 10000);
}

// ---------------- Admin (super admin only; the server refuses everyone else)
async function admin(args: any) {
  const r = await app.callServerTool({ name: "bae_admin_users", arguments: args });
  const sc: any = r.structuredContent || {}; $("aerr").textContent = sc.error || "";
  if (sc.users) { S.users = sc.users; drawUsers(); } return sc;
}
async function loadAdmin() { await admin({ action: "list" }); await notes({ action: "list" }); drawNewSecs(); }
function secBoxes(sel: string[], attrs: string, disabled = false) {
  return `<div class="secs">${S.all.map(s => `<label><input type="checkbox" value="${s.id}" ${attrs}${sel.includes(s.id) ? " checked" : ""}${disabled ? " disabled" : ""}>${esc(s.name)}</label>`).join("")}</div>`;
}
function drawUsers() {
  $("users").innerHTML = S.users.map(u => `<tr data-uid="${esc(u.id)}">
    <td>${esc(u.username)}${u.role === "super" ? ' <span class="chip">super admin</span>' : ""}<br><small style="color:var(--ink-med)">${u.last_login ? "last sign-in " + new Date(u.last_login).toLocaleDateString() : "never signed in"}</small></td>
    <td>${secBoxes(u.sections, 'data-sec', u.role === "super")}</td>
    <td>${u.role === "super" ? "On" : `<label><input type="checkbox" data-active ${u.active ? "checked" : ""}> On</label>`}</td>
    <td>${u.role === "super" ? `<button class="ghost" type="button" data-pw>New password</button>` : `<button class="ghost" type="button" data-pw>New password</button> <button class="ghost" type="button" data-del>Delete</button>`}</td></tr>`).join("");
}
function drawNewSecs() { $("nsecs").innerHTML = secBoxes(["photography"], "data-nsec"); }
$("users").addEventListener("change", async e => {
  const tr = (e.target as HTMLElement).closest("tr")!; const id = tr.dataset.uid!;
  if ((e.target as HTMLElement).matches("[data-active]")) return admin({ action: "update", id, active: (e.target as HTMLInputElement).checked });
  const sections = [...tr.querySelectorAll<HTMLInputElement>("[data-sec]:checked")].map(x => x.value);
  admin({ action: "update", id, sections });
});
$("users").addEventListener("click", async e => {
  const t = e.target as HTMLElement; const tr = t.closest("tr"); if (!tr) return; const id = tr.dataset.uid!;
  if (t.matches("[data-pw]")) { const p = prompt("New password (10 characters or more):"); if (p) { await admin({ action: "update", id, password: p }); if (!$("aerr").textContent) alertOk("Password changed."); } }
  if (t.matches("[data-del]") && confirm("Delete this account? The person can no longer sign in.")) admin({ action: "delete", id });
});
function alertOk(t: string) { $("aerr").textContent = t; ($("aerr") as HTMLElement).style.color = "var(--teal-dark)"; setTimeout(() => { $("aerr").textContent = ""; ($("aerr") as HTMLElement).style.color = ""; }, 3000); }
$("ncreate").addEventListener("click", async () => {
  const username = ($("nu") as HTMLInputElement).value, password = ($("np") as HTMLInputElement).value;
  const sections = [...document.querySelectorAll<HTMLInputElement>("[data-nsec]:checked")].map(x => x.value);
  const r = await admin({ action: "create", username, password, sections });
  if (!r.error) { ($("nu") as HTMLInputElement).value = ""; ($("np") as HTMLInputElement).value = ""; alertOk("Account created."); }
});
async function notes(args: any) {
  const r = await app.callServerTool({ name: "bae_admin_notes", arguments: args });
  const list = ((r.structuredContent as any)?.notes || []) as any[];
  $("notes").innerHTML = list.length ? list.map(n => `<li><span style="flex:1">${esc(n.text)}</span>${S.user.role === "super" ? `<button class="ghost" type="button" data-rm="${esc(n.id)}">Remove</button>` : ""}</li>`).join("") : `<li><span>No team notes yet.</span></li>`;
}
$("addnote").addEventListener("click", async () => { const t = ($("note") as HTMLTextAreaElement).value.trim(); if (!t) return; ($("note") as HTMLTextAreaElement).value = ""; await notes({ action: "add", text: t }); });
$("notes").addEventListener("click", e => { const b = (e.target as HTMLElement).closest("[data-rm]") as HTMLElement | null; if (b) notes({ action: "remove", id: b.dataset.rm }); });

// ---------------- connect
$("full").addEventListener("click", async () => { try { await app.requestDisplayMode({ mode: "fullscreen" }); } catch { /* not offered */ } });
app.ontoolresult = r => {
  const sc = r.structuredContent as any; if (!sc?.session) return;
  S.session = sc.session; S.lib = sc.library; S.user = sc.user; S.sections = sc.sections || []; S.all = sc.all_sections || [];
  S.ch = S.lib!.characters[0]?.id || ""; S.of = S.lib!.outfits[0]?.id || "";
  if (sc.brief) { S.brief = sc.brief; S.talk.push({ r: "u", t: sc.brief }); }
  drawHome(); drawPhoto(); context(); poll();
};
app.onhostcontextchanged = (c: McpUiHostContext) => { if (c.theme) applyDocumentTheme(c.theme); };
app.onerror = console.error;
await app.connect();
const hc = app.getHostContext(); if (hc?.theme) applyDocumentTheme(hc.theme);
$("full").hidden = !hc?.availableDisplayModes?.includes?.("fullscreen");
S.sampling = !!app.getHostCapabilities()?.sampling; mode();
