// BAE Studio view (proof of concept). Runs inside Claude as an MCP App.
import { App, applyDocumentTheme, type McpUiHostContext } from "@modelcontextprotocol/ext-apps";

type Item = { id: string; name: string; desc: string; url: string; for?: string };
type Lib = { characters: Item[]; outfits: Item[]; models: { id: string; name: string }[] };
const S: { session: string; lib: Lib | null; ch: string; of: string; model: string; setting: string; aspect: string;
  after: number; busy: boolean; results: any[]; timer: any } =
  { session: "", lib: null, ch: "", of: "", model: "seedream-5-5", setting: "location", aspect: "16:9", after: 0, busy: false, results: [], timer: 0 };
const $ = (id: string) => document.getElementById(id)!;
const esc = (s: string) => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));

const app = new App({ name: "BAE Studio", version: "0.1.0" });

function say(t: string, kind = "") { const el = $("status"); el.textContent = t; el.className = "status " + kind; }

function draw() {
  const L = S.lib; if (!L) return;
  const card = (k: "ch" | "of", it: Item) => `<button class="pick${S[k] === it.id ? " on" : ""}" data-k="${k}" data-id="${esc(it.id)}" aria-pressed="${S[k] === it.id}">
      <img src="${esc(it.url)}" alt="" loading="lazy"><span>${esc(it.name)}</span></button>`;
  $("chars").innerHTML = L.characters.map(c => card("ch", c)).join("");
  $("outfits").innerHTML = L.outfits.map(o => card("of", o)).join("");
  $("model").innerHTML = L.models.map(m => `<option value="${m.id}"${m.id === S.model ? " selected" : ""}>${esc(m.name)}</option>`).join("");
  $("results").innerHTML = S.results.map(r => r.images.length
    ? r.images.map((i: any) => `<figure><img src="${esc(i.preview_url || i.url)}" alt="Generated picture"><figcaption>${esc(r.model)} · <a href="${esc(i.url)}" data-open>Full size</a></figcaption></figure>`).join("")
    : `<p class="note">${esc(r.note || "No image came back.")}</p>`).join("");
  ($("create") as HTMLButtonElement).disabled = S.busy || !S.session || !S.ch || !S.of;
}

document.addEventListener("click", async e => {
  const b = (e.target as HTMLElement).closest("[data-k]") as HTMLElement | null;
  if (b) { (S as any)[b.dataset.k!] = b.dataset.id; draw(); context(); return; }
  const a = (e.target as HTMLElement).closest("a[data-open]") as HTMLAnchorElement | null;
  if (a) { e.preventDefault(); try { await app.openLink({ url: a.href }); } catch { window.open(a.href, "_blank"); } }
});
for (const id of ["model", "setting", "aspect"]) $(id).addEventListener("change", e => { (S as any)[id] = (e.target as HTMLSelectElement).value; context(); });
$("full").addEventListener("click", async () => {
  try { const r = await app.requestDisplayMode({ mode: "fullscreen" }); say(r.mode === "fullscreen" ? "" : "Full screen is not available here."); } catch { say("Full screen is not available here."); }
});

// What Claude should know about the studio (push)
function context() {
  if (!S.session) return;
  app.updateModelContext({ structuredContent: { bae_studio: { session: S.session, character: S.ch, outfit: S.of, model: S.model, setting: S.setting, aspect: S.aspect, brief: ($("brief") as HTMLTextAreaElement).value } } }).catch(() => {});
}

$("create").addEventListener("click", async () => {
  const brief = ($("brief") as HTMLTextAreaElement).value.trim();
  if (brief.length < 3) { say("Write what the picture should show.", "warn"); return; }
  S.busy = true; draw(); say("Sent to Claude…");
  const msg = `BAE Studio request. Call bae_studio_brief_pack with session "${S.session}", brief "${brief.replace(/"/g, "'")}", character_id "${S.ch}", outfit_id "${S.of}", model "${S.model}", setting "${S.setting}", aspect "${S.aspect}", then follow its steps exactly.`;
  try { await app.sendMessage({ role: "user", content: [{ type: "text", text: msg }] }); poll(); }
  catch (err: any) { S.busy = false; draw(); say("Claude did not accept the request: " + (err?.message || err), "warn"); }
});

async function poll() {
  clearTimeout(S.timer); if (!S.session) return;
  try {
    const r = await app.callServerTool({ name: "bae_studio_poll", arguments: { session: S.session, after: S.after } });
    const ev = ((r.structuredContent as any)?.events || []) as any[];
    for (const e of ev) {
      S.after = Math.max(S.after, e.t);
      if (e.kind === "status") say(e.data.text + "…");
      if (e.kind === "result") { S.results.unshift(e.data); S.busy = false; say(e.data.images.length ? "Done. The picture is below." : "Claude reported a problem.", e.data.images.length ? "ok" : "warn"); }
    }
    draw();
  } catch { /* keep polling */ }
  S.timer = setTimeout(poll, S.busy ? 2500 : 8000);
}

app.ontoolresult = r => {
  const sc = r.structuredContent as any; if (!sc?.session) return;
  S.session = sc.session; S.lib = sc.library;
  S.ch = S.ch || S.lib!.characters[0]?.id || ""; S.of = S.of || S.lib!.outfits[0]?.id || "";
  if (sc.brief) ($("brief") as HTMLTextAreaElement).value = sc.brief;
  draw(); context(); poll(); say("");
};
app.onhostcontextchanged = (c: McpUiHostContext) => { if (c.theme) applyDocumentTheme(c.theme); };
app.onerror = console.error;
await app.connect();
const hc = app.getHostContext(); if (hc?.theme) applyDocumentTheme(hc.theme);
if (!app.getHostContext()?.availableDisplayModes?.includes?.("fullscreen")) $("full").hidden = true;
