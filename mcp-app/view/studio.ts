// BAE Studio view (MCP App) for Claude and ChatGPT: home by permissions, Photography with the
// live summary card, pickers for the full library, Admin (accounts, library, team notes).
// The person talks to the art director in the host's own chat; this view shows and edits the card.
import { App, applyDocumentTheme, type McpUiHostContext } from "@modelcontextprotocol/ext-apps";

type Item = { id: string; name: string; cat: string; desc: string; url: string; thumb: string; builtin?: boolean };
type Ref = { id: string; desc: string; url: string };
type Lib = { characters: Item[]; outfits: Item[]; refs: Ref[]; shots: { id: string; name: string; desc: string }[]; models: { id: string; name: string }[] };
type Card = { scene?: string; people?: { who?: string; character?: string; outfit?: string; action?: string }[]; place?: string; camera?: string; light?: string; colours?: string; style?: string;
  refs?: { id: string; role: string }[]; setting?: string; aspect?: string; count?: number; model?: string; ready?: boolean };
type Sec = { id: string; name: string };

const $ = (id: string) => document.getElementById(id)!;
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const app = new App({ name: "BAE Studio", version: "0.3.0" });
const READY = new Set(["photography"]);
const S = {
  session: "", lib: null as Lib | null, user: { username: "", role: "user" }, sections: [] as string[], all: [] as Sec[],
  card: {} as Card, prev: {} as Card, after: 0, busy: false, results: [] as any[], timer: 0 as any, users: [] as any[],
  lang: (localStorage.getItem("bae_mcp_lang") || (navigator.language?.startsWith("ar") ? "ar" : "en")) as "ar" | "en",
  level: (localStorage.getItem("bae_mcp_level") || "guided") as "guided" | "expert",
  theme: localStorage.getItem("bae_mcp_theme") || "", hostTheme: "light", libKind: "character",
  pick: null as null | { tab: string; person?: number; role?: string }, edit: "", flash: new Set<string>(),
};

// ---------------- words (English / Arabic)
const AR: Record<string, string> = {
  g_h: "خطوة وحدة قبل: وصّل Magnific", g_p: "الصور بتنعمل على حساب Magnific تبعك. وصّله مرة وحدة وبيفتح الاستوديو.", g_1: "اكبس «وصّل Magnific» وسجّل دخول بحساب Magnific تبعك.", g_2: "ارجع لهون وشغّل Magnific بهاي المحادثة من زر +.", g_3: "اكبس «وصّلته».", g_c: "وصّل Magnific", g_d: "وصّلته", g_chk: "عم نتأكد…", g_no: "لسا مش ظاهر بهاي المحادثة. شغّله من زر + وجرّب مرة ثانية.", g_ok: "Magnific موصول. يلا نبلّش.", g_open: "إذا ما انفتح، روح على الإعدادات ← Connectors وأضف Magnific.",
  full: "ملء الشاشة", h1a: "صور بتشبه البنك.", h1b: "معمولة بعناية.", howwork: "كيف بدك أشتغل معك؟", guided: "خذني خطوة بخطوة", expert: "بعرف شغلي",
  more: "أدوات ثانية", back: "← الاستوديو", makepic: "اعمل صورة", talk1: "احكي معي بالمحادثة تحت.", talk2: "قول شو بدك بكلامك. أنا بعبّي هالملخص وإحنا بنحكي، وفيك تكبس على أي سطر وتختار بنفسك.",
  summary: "الملخص", people: "الأشخاص", lookrefs: "الألوان والإضاءة من صور البنك", onloc: "برّا", studio: "ستوديو", create: "اعمل الصورة", pictures: "الصور", done: "تم",
  lead_b: "اعمل صورة", lead_s: "قول شو بدك بكلامك. أنا بسأل، إنت بتختار، وأنا بعملها.", soon: "قريباً على Claude", admin_s: "الحسابات، الأقسام، المكتبة وملاحظات الفريق",
  scene: "المشهد", place: "المكان", camera: "زاوية الكاميرا", light: "الإضاءة", colours: "الألوان", style: "الستايل", notyet: "لسا: احكي معي تحت",
  choose: "اختار", edit: "عدّل", add: "+ أضف شخص", person: "شخص", outfit: "اللبس", byrules: "حسب قواعد البراند", chars: "الشخصيات", outfits: "اللبس", angles: "زوايا الكاميرا", brefs: "صور البنك",
  sent: "انبعت الطلب. إذا طلع بصندوق المحادثة، اكبس إرسال.", waiting: "عم نستنى الصورة…", donepic: "خلصت. الصورة هون.", problem: "صار في مشكلة.", keep: "👍 عجبتني", notright: "👎 مش مزبوطة",
  fullsize: "الحجم الكامل", nores: "لسا ما في صور. لما يجهز الملخص اكبس «اعمل الصورة».", needpeople: "اختار شخص واحد على الأقل وقول شو المشهد.", addref: "+ صورة من البنك",
  r_grade: "الألوان", r_light: "الإضاءة", r_angle: "الزاوية", r_style: "الستايل", r_composition: "التكوين", r_place: "المكان", all: "الكل",
};
const EN: Record<string, string> = {
  g_chk: "Checking…", g_no: "Not in this chat yet. Turn it on from the + button and try again.", g_ok: "Magnific is connected. Let's start.", g_open: "If nothing opened, go to Settings → Connectors and add Magnific.",
  onloc: "On location", studio: "Studio",
  lead_b: "Make a picture", lead_s: "Tell me what you need, in your own words. I ask, you choose, I make it.", soon: "Coming to Claude soon", admin_s: "Accounts, sections, the library and team notes",
  scene: "Scene", place: "Place", camera: "Camera", light: "Light", colours: "Colours", style: "Style", notyet: "Not yet: talk to me below",
  choose: "Choose", edit: "Edit", add: "+ Add a person", person: "Person", outfit: "Clothes", byrules: "by the brand rules", chars: "Characters", outfits: "Outfits", angles: "Camera angles", brefs: "BAE photos",
  sent: "Sent. If the request appears in the chat box, press send.", waiting: "Waiting for the picture…", donepic: "Done. The picture is here.", problem: "Something went wrong.", keep: "👍 Keep this", notright: "👎 Not right",
  fullsize: "Full size", nores: "No pictures yet. When the summary is ready, press Create picture.", needpeople: "Choose at least one person and say what the scene is.", addref: "+ A BAE photo",
  r_grade: "Colours", r_light: "Light", r_angle: "Angle", r_style: "Style", r_composition: "Framing", r_place: "Place", all: "All",
};
const T = (k: string) => (S.lang === "ar" ? AR[k] : EN[k]) || EN[k] || k;
const CARD: Record<string, [string, string]> = {
  icons: ["3D icons in the bank's style", "أيقونات ثلاثية الأبعاد"], brand: ["Colours, logo, type and files", "الألوان واللوجو والملفات"], reels: ["From an idea to a finished film", "من فكرة لفيلم جاهز"],
  resize: ["One picture, every screen size", "صورة وحدة لكل المقاسات"], upscale: ["Make a picture larger", "كبّر الصورة"], animation: ["After Effects templates", "قوالب أفتر إفكتس"], booth: ["A booth from a floor plan", "بوث من المخطط"],
};
function lang() {
  document.documentElement.lang = S.lang; document.documentElement.dir = S.lang === "ar" ? "rtl" : "ltr";
  document.querySelectorAll<HTMLElement>("[data-t]").forEach(el => {
    if (!el.dataset.en) el.dataset.en = el.childNodes.length === 1 || !el.querySelector("*") ? el.textContent || "" : (el.firstChild?.textContent || "");
    const ar = AR[el.dataset.t!]; const val = S.lang === "ar" && ar ? ar : el.dataset.en;
    if (el.querySelector("[data-t]")) el.firstChild!.textContent = val!; else el.textContent = val!;
  });
  document.querySelectorAll<HTMLElement>("[data-lang]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.lang === S.lang)));
  document.querySelectorAll<HTMLElement>("[data-level]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.level === S.level)));
}
function theme() { const t = S.theme || S.hostTheme; document.documentElement.dataset.theme = t; $("theme").textContent = t === "dark" ? "☾" : "☼"; }

// ---------------- views
let gate = false;
function show(v: "home" | "photo" | "admin") {
  $("v-gate").hidden = !gate;
  for (const k of ["home", "photo", "admin"]) $("v-" + k).hidden = gate || k !== v;
  if (gate) return;
  if (v === "admin") loadAdmin(); window.scrollTo(0, 0);
}
function drawHome() {
  $("who").innerHTML = S.user.username ? `<span class="chip">${esc(S.user.username)}${S.user.role === "super" ? " · admin" : ""}</span>` : "";
  const photo = S.sections.includes("photography");
  $("leadSlot").innerHTML = photo ? `<button class="lead" type="button" data-open="photography"><b>${esc(T("lead_b"))}</b><span class="arrow" aria-hidden="true">${S.lang === "ar" ? "←" : "→"}</span><small>${esc(T("lead_s"))}</small></button>` : "";
  const cards = S.all.filter(s => s.id !== "photography" && S.sections.includes(s.id)).map(s => {
    const ready = READY.has(s.id), d = CARD[s.id] || ["", ""];
    return `<button class="card${ready ? "" : " soon"}" type="button" data-open="${s.id}" ${ready ? "" : 'aria-disabled="true"'}><b>${esc(s.name)}</b><i aria-hidden="true">${S.lang === "ar" ? "←" : "→"}</i><small>${esc(ready ? d[S.lang === "ar" ? 1 : 0] : T("soon"))}</small></button>`;
  });
  if (S.user.role === "super") cards.push(`<button class="card" type="button" data-open="admin"><b>Admin</b><i aria-hidden="true">→</i><small>${esc(T("admin_s"))}</small></button>`);
  $("cards").innerHTML = cards.join(""); $("moreh").hidden = !cards.length;
}

// ---------------- Photography: the summary card
const L = () => S.lib!;
const ch = (id?: string) => L().characters.find(c => c.id === id);
const of = (id?: string) => L().outfits.find(o => o.id === id);
type Who = "man" | "woman" | "boy" | "girl" | "elder";
const WHO: Record<Who, [string, string]> = { man: ["Man", "شب"], woman: ["Woman", "صبية"], boy: ["Boy", "ولد"], girl: ["Girl", "بنت صغيرة"], elder: ["Elderly man", "ختيار"] };
const CH_CAT: Record<Who, string[]> = { man: ["men"], woman: ["women"], boy: ["boys", "kids"], girl: ["girls", "kids"], elder: ["elderly men", "elderly"] };
const OF_CAT: Record<Who, string> = { man: "men", woman: "women", boy: "boys", girl: "girls", elder: "men" };
const whoName = (w?: string) => (WHO[(w || "woman") as Who] || WHO.woman)[S.lang === "ar" ? 1 : 0];
const W = (en: string, ar: string) => S.lang === "ar" ? ar : en;
// "Woman", or "Woman 1" / "Woman 2" when there are two of a kind
function label(i: number) {
  const pp = S.card.people || [], w = (pp[i] as any)?.who || "woman";
  const same = pp.filter((p: any) => (p.who || "woman") === w); if (same.length < 2) return whoName(w);
  return `${whoName(w)} ${pp.slice(0, i + 1).filter((p: any) => (p.who || "woman") === w).length}`;
}
const put = (id: string, html: string) => { const el = $(id); if ((el as any)._h !== html) { (el as any)._h = html; el.innerHTML = html; } };
const btn = (k: string, text: string) => `<button class="mini" type="button" data-ed="${k}">${esc(text)}</button>`;
function row(k: string, name: string, val: string, acts: string, opt: { img?: string; sub?: boolean; empty?: boolean } = {}) {
  if (S.edit === k) {
    const cur = k === "scene" || k === "place" || k === "camera" || k === "light" || k === "colours" ? (S.card as any)[k] || "" : "";
    return `<li class="ed" data-k="${k}"><b>${esc(name)}</b><div class="edbox"><textarea id="edtext" dir="auto">${esc(cur)}</textarea>
      <div class="acts" style="justify-content:flex-start"><button class="btn" type="button" data-save="${k}" style="min-height:40px;padding:8px 18px;font-size:14px">${esc(W("Save", "احفظ"))}</button><button class="ghost" type="button" data-cancel>${esc(W("Cancel", "إلغاء"))}</button></div></div></li>`;
  }
  const changed = S.flash.has(k) ? " chg" : "";
  return `<li class="${opt.sub ? "sub" : ""}${opt.empty ? " empty" : ""}${changed}" data-k="${k}"><b>${esc(name)}</b><div class="val">${opt.img ? `<img src="${esc(opt.img)}" alt="">` : ""}<span dir="auto">${esc(val)}</span></div><div class="acts">${acts}</div></li>`;
}
function drawPhoto() {
  if (!S.lib) return;
  const c = S.card, rows: string[] = [], pp = c.people || [];
  rows.push(row("scene", T("scene"), c.scene || T("notyet"), btn("scene", T("edit")), { empty: !c.scene }));
  pp.forEach((p: any, i) => {
    const a = ch(p.character), o = of(p.outfit);
    rows.push(row(`p${i}`, label(i), a ? a.name : W("A new face (no library sheet)", "وجه جديد (مش من المكتبة)"),
      btn(`p${i}`, T("edit")) + `<button class="mini" type="button" data-rmp="${i}" aria-label="${esc(W("Remove", "شيل"))}">×</button>`, { img: a?.thumb }));
    rows.push(row(`o${i}`, `${W("Clothes", "لبس")} · ${label(i)}`, o ? o.name : T("byrules"), btn(`o${i}`, T("edit")), { img: o?.thumb, sub: true }));
  });
  rows.push(row("place", T("place"), c.place || W("From the scene", "حسب المشهد"), btn("place", T("edit")), { empty: !c.place }));
  rows.push(row("camera", W("Camera angle", "زاوية الكاميرا"), c.camera || "", btn("camera", W("Choose", "اختار")) + btn("camera_t", W("Write", "اكتب"))));
  const refOf = (role: string) => (c.refs || []).find(r => r.role === role || r.role === "both");
  for (const [k, role, name] of [["colours", "grade", W("Colour grade", "تدرّج الألوان")], ["light", "light", W("Lighting", "الإضاءة")]] as const) {
    const R = refOf(role), Rp = R && L().refs.find(x => x.id === R.id);
    rows.push(row(k, name, Rp ? W(`BAE photo ${Rp.id}`, `صورة ${Rp.id}`) + (R!.role === "both" ? W(" · colours + light", " · ألوان وإضاءة") : "") : (c as any)[k] || "",
      btn(k, T("edit")) + btn(`${k}_ref`, W("Take from a photo", "خذ من صورة")) + (R ? `<button class="mini" type="button" data-rmref="${role}" aria-label="${esc(W("Remove photo", "شيل الصورة"))}">×</button>` : ""), { img: Rp?.url }));
  }
  const A = ["16:9", "9:16", "1:1", "4:5", "3:4", "4:3", "3:2", "21:9"];
  rows.push(`<li data-k="aspect"><b>${esc(W("Size", "المقاس"))}</b><div class="val"><select id="aspect" aria-label="Size">${A.map(x => `<option${x === (c.aspect || "16:9") ? " selected" : ""}>${x}</option>`).join("")}</select></div><i></i></li>`);
  rows.push(`<li data-k="count"><b>${esc(W("How many", "كم صورة"))}</b><div class="val"><div class="seg" role="group" aria-label="How many">${[1, 2, 4, 8].map(n => `<button type="button" data-n="${n}" aria-pressed="${(c.count || 1) === n}">${n}</button>`).join("")}</div></div><i></i></li>`);
  rows.push(`<li data-k="where"><b>${esc(W("Where", "وين"))}</b><div class="val"><div class="seg" role="group" aria-label="Setting"><button type="button" data-set="location" aria-pressed="${(c.setting || "location") === "location"}">${esc(T("onloc"))}</button><button type="button" data-set="studio" aria-pressed="${c.setting === "studio"}">${esc(T("studio"))}</button></div></div><i></i></li>`);
  rows.push(`<li data-k="model"><b>${esc(W("Model", "الموديل"))}</b><div class="val"><select id="model" aria-label="Model">${L().models.map(m => `<option value="${m.id}"${m.id === (c.model || "seedream-5-5") ? " selected" : ""}>${esc(m.name)}</option>`).join("")}</select></div><i></i></li>`);
  put("sum", rows.join(""));
  put("addrow", `<span>${esc(W("Add a person:", "أضف شخص:"))}</span>` + (["woman", "man", "girl", "boy", "elder"] as Who[]).map(w => `<button class="ghost" type="button" data-add="${w}">+ ${esc(whoName(w))}</button>`).join(""));
  ($("create") as HTMLButtonElement).disabled = S.busy || !S.session || !pp.length;
  put("results", (S.busy ? `<div class="skel" aria-label="${esc(T("waiting"))}"></div>` : "") + (S.results.length ? S.results.map((r, i) => r.images.length
    ? r.images.map((im: any) => `<figure><img src="${esc(im.preview_url || im.url)}" alt="" loading="lazy"><figcaption>${esc(r.model)} · <a href="${esc(im.url)}" data-link>${esc(T("fullsize"))}</a>
      <button class="ghost" type="button" data-fb="liked" data-i="${i}">${esc(T("keep"))}</button><button class="ghost" type="button" data-fb="rejected" data-i="${i}">${esc(T("notright"))}</button></figcaption></figure>`).join("")
    : `<p class="err">${esc(r.note || T("problem"))}</p>`).join("") : (S.busy ? "" : `<p class="empty-res">${esc(T("nores"))}</p>`)));
  if (S.edit) { const ta = document.getElementById("edtext") as HTMLTextAreaElement | null; if (ta && document.activeElement !== ta) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); } }
}
// which lines changed between two cards, so they flash once
function diff(a: Card, b: Card) {
  const out = new Set<string>(); for (const k of ["scene", "place", "camera", "light", "colours"]) if ((a as any)[k] !== (b as any)[k]) out.add(k);
  const pa: any[] = a.people || [], pb: any[] = b.people || [];
  pb.forEach((p, i) => { if (p.character !== pa[i]?.character) out.add("p" + i); if (p.outfit !== pa[i]?.outfit) out.add("o" + i); });
  if (JSON.stringify(a.refs || []) !== JSON.stringify(b.refs || [])) { out.add("colours"); out.add("light"); }
  return out;
}
function takeCard(c: Card) { if (!c) return; S.flash = diff(S.card, c); S.card = c; drawPhoto(); setTimeout(() => { S.flash.clear(); }, 1300); }
function say(t: string, kind = "") { const el = $("status"); el.textContent = t; el.className = "status " + kind; }

async function setCard(patch: Partial<Card> & Record<string, unknown>, tell = true) {
  Object.assign(S.card, patch); drawPhoto();
  try { const r = await app.callServerTool({ name: "bae_studio_set", arguments: { session: S.session, ...patch } }); const c = (r.structuredContent as any)?.card; if (c) takeCard(c); } catch { /* keep the local copy */ }
  if (tell) context();
}
function context() {
  if (!S.session) return;
  const c = S.card;
  const words = `BAE Studio (session ${S.session}). The person changed the summary in the studio. Summary now: scene "${c.scene || ""}"; people ${(c.people || []).map((p: any, i) => `${label(i)}: ${ch(p.character)?.name || "new face"} in ${of(p.outfit)?.name || "brand-rule clothes"}`).join("; ") || "none"}; place ${c.place || "-"}; camera ${c.camera || "-"}; light ${c.light || "-"}; colours ${c.colours || "-"}; references ${(c.refs || []).map(r => r.id + "=" + r.role).join(", ") || "-"}; size ${c.aspect || "16:9"}; count ${c.count || 1}; ${c.setting || "location"}. Keep these choices unless the person asks to change them.`;
  app.updateModelContext({ content: [{ type: "text", text: words }], structuredContent: { bae_studio: { session: S.session, card: c, level: S.level, lang: S.lang } } }).catch(() => {});
}

// ---------------- picker sheet: one person's face, one person's clothes, the camera, or a BAE photo
function openPick(tab: string, person?: number, role?: string) { S.pick = { tab, person, role: role || "grade" }; drawPick(); $("sheet").hidden = false; ($("sheetx") as HTMLElement).focus(); }
function closePick() { S.pick = null; $("sheet").hidden = true; }
function drawPick() {
  const P = S.pick; if (!P || !S.lib) return;
  const p: any = (S.card.people || [])[P.person ?? -1], who = (p?.who || "woman") as Who;
  const tabs = P.tab === "refs" ? [] : P.tab === "angles" ? [] : [["characters", T("chars"), L().characters.length], ["outfits", T("outfits"), L().outfits.length]];
  $("tabs").innerHTML = tabs.map(([k, n, c]) => `<button type="button" data-ptab="${k}" aria-pressed="${P.tab === k}">${esc(n)} <em>${c}</em></button>`).join("");
  $("sheeth").textContent = P.tab === "refs" ? (P.role === "light" ? W("Take the light from a BAE photo", "خذ الإضاءة من صورة للبنك") : W("Take the colours from a BAE photo", "خذ الألوان من صورة للبنك"))
    : P.tab === "angles" ? W("Camera angle", "زاوية الكاميرا") : P.person !== undefined ? label(P.person) : "";
  $("roles").hidden = P.tab !== "refs";
  $("roles").innerHTML = ([["grade", W("Colours only", "الألوان بس")], ["light", W("Light only", "الإضاءة بس")], ["both", W("Colours + light", "الألوان والإضاءة")]] as const)
    .map(([r, n]) => `<button class="ghost" type="button" data-role="${r}" aria-pressed="${P.role === r}" style="${P.role === r ? "background:var(--ink);color:var(--orange-light)" : ""}">${esc(n)}</button>`).join("");
  // matching kind first, then everything else
  const first = <X extends { cat: string }>(list: X[], ok: (x: X) => boolean) => [...list.filter(ok), ...list.filter(x => !ok(x))];
  let html = "";
  if (P.tab === "characters") html = first(L().characters, c => CH_CAT[who].includes((c.cat || "").toLowerCase())).map(c => `<button class="tile${p?.character === c.id ? " on" : ""}" type="button" data-pc="${esc(c.id)}"><img src="${esc(c.thumb)}" alt="" loading="lazy"><span dir="auto">${esc(c.name)}</span><small>${esc(c.cat)}</small></button>`).join("");
  if (P.tab === "outfits") html = `<button class="tile txt${p && !p.outfit ? " on" : ""}" type="button" data-po=""><span>${esc(T("byrules"))}</span><small>—</small></button>` +
    first(L().outfits, o => (o.cat || "").toLowerCase() === OF_CAT[who]).map(o => `<button class="tile${p?.outfit === o.id ? " on" : ""}" type="button" data-po="${esc(o.id)}"><img src="${esc(o.thumb)}" alt="" loading="lazy"><span>${esc(o.name)}</span><small>${esc(o.cat)}</small></button>`).join("");
  if (P.tab === "angles") html = L().shots.map(s => `<button class="tile txt${S.card.camera === s.name ? " on" : ""}" type="button" data-pa="${esc(s.name)}"><span>${esc(s.name)}</span><small>${esc(s.desc)}</small></button>`).join("");
  if (P.tab === "refs") html = L().refs.map(r => `<button class="tile${(S.card.refs || []).some(x => x.id === r.id) ? " on" : ""}" type="button" data-pr="${esc(r.id)}"><img src="${esc(r.url)}" alt="" loading="lazy"><small style="padding:10px 12px">${esc(r.desc)}</small></button>`).join("");
  $("tgrid").innerHTML = html;
}
$("sheet").addEventListener("click", e => {
  const t = e.target as HTMLElement; const P = S.pick; if (!P) return;
  if (t === $("sheet") || t.closest("#sheetx")) return closePick();
  const tab = t.closest("[data-ptab]") as HTMLElement | null; if (tab) { P.tab = tab.dataset.ptab!; return drawPick(); }
  const role = t.closest("[data-role]") as HTMLElement | null; if (role) { P.role = role.dataset.role!; return drawPick(); }
  const people: any[] = [...(S.card.people || [])]; const i = P.person ?? 0;
  const c = t.closest("[data-pc]") as HTMLElement | null;
  if (c) { people[i] = { ...(people[i] || {}), character: c.dataset.pc! }; setCard({ people }); return closePick(); }
  const o = t.closest("[data-po]") as HTMLElement | null;
  if (o && people[i]) { people[i] = { ...people[i], outfit: o.dataset.po || "" }; setCard({ people }); return closePick(); }
  const a = t.closest("[data-pa]") as HTMLElement | null; if (a) { setCard({ camera: a.dataset.pa }); return closePick(); }
  const r = t.closest("[data-pr]") as HTMLElement | null;
  if (r) { // one photo per job: colours, light, or both
    const role = P.role || "grade";
    const refs = (S.card.refs || []).filter(x => !(role === "both" || x.role === "both" || x.role === role) && x.id !== r.dataset.pr);
    refs.push({ id: r.dataset.pr!, role }); setCard({ refs: refs.slice(0, 4) }); return closePick();
  }
});
addEventListener("keydown", e => {
  if (e.key === "Escape") { if (S.pick) closePick(); else if (S.edit) { S.edit = ""; drawPhoto(); } }
  if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && S.edit) (document.querySelector("[data-save]") as HTMLElement | null)?.click();
});

// ---------------- clicks on the page
document.addEventListener("click", async e => {
  const t = e.target as HTMLElement;
  if (t.closest("#sheet")) return;
  const open = t.closest("[data-open]") as HTMLElement | null;
  if (open) { const id = open.dataset.open!; if (id === "admin") show("admin"); else if (id === "photography") { show("photo"); drawPhoto(); } return; }
  if (t.closest("[data-go]")) return show("home");
  const lg = t.closest("[data-lang]") as HTMLElement | null; if (lg) { S.lang = lg.dataset.lang as any; localStorage.setItem("bae_mcp_lang", S.lang); lang(); drawHome(); drawPhoto(); context(); return; }
  const lv = t.closest("[data-level]") as HTMLElement | null; if (lv) { S.level = lv.dataset.level as any; localStorage.setItem("bae_mcp_level", S.level); lang(); context(); return; }
  const ed = t.closest("[data-ed]") as HTMLElement | null;
  if (ed) { const k = ed.dataset.ed!;
    if (/^p\d+$/.test(k)) return openPick("characters", +k.slice(1));
    if (/^o\d+$/.test(k)) return openPick("outfits", +k.slice(1));
    if (k === "camera") return openPick("angles");
    if (k === "colours_ref") return openPick("refs", undefined, "grade");
    if (k === "light_ref") return openPick("refs", undefined, "light");
    S.edit = k === "camera_t" ? "camera" : k; drawPhoto(); return; }
  const sv = t.closest("[data-save]") as HTMLElement | null;
  if (sv) { const k = sv.dataset.save!, v = (document.getElementById("edtext") as HTMLTextAreaElement).value.trim(); S.edit = "";
    const patch: any = { [k]: v };
    if (k === "colours" || k === "light") patch.refs = (S.card.refs || []).filter(r => !(r.role === "both" || r.role === (k === "colours" ? "grade" : "light"))); // words replace the photo
    return setCard(patch); }
  if (t.closest("[data-cancel]")) { S.edit = ""; return drawPhoto(); }
  const add = t.closest("[data-add]") as HTMLElement | null;
  if (add) { const people: any[] = [...(S.card.people || []), { who: add.dataset.add }]; return setCard({ people: people.slice(0, 6) }); }
  const rmp = t.closest("[data-rmp]") as HTMLElement | null; if (rmp) { const people = [...(S.card.people || [])]; people.splice(+rmp.dataset.rmp!, 1); return setCard({ people }); }
  const rr = t.closest("[data-rmref]") as HTMLElement | null;
  if (rr) { const role = rr.dataset.rmref!; return setCard({ refs: (S.card.refs || []).flatMap(r => r.role === role ? [] : r.role === "both" ? [{ id: r.id, role: role === "grade" ? "light" : "grade" }] : [r]) }); }
  const n = t.closest("[data-n]") as HTMLElement | null; if (n) return setCard({ count: +n.dataset.n! });
  const st = t.closest("[data-set]") as HTMLElement | null; if (st) return setCard({ setting: st.dataset.set });
  const a = t.closest("a[data-link]") as HTMLAnchorElement | null;
  if (a) { e.preventDefault(); try { await app.openLink({ url: a.href }); } catch { /* host refused */ } return; }
  const fb = t.closest("[data-fb]") as HTMLElement | null;
  if (fb) { const r = S.results[+fb.dataset.i!]; const verdict = fb.dataset.fb!;
    await app.callServerTool({ name: "bae_studio_feedback", arguments: { verdict, why: "", prompt: r?.prompt || "" } }).catch(() => {});
    say(verdict === "liked" ? W("Saved: the studio will remember you liked this.", "انحفظ: رح أتذكر إنها عجبتك.") : W("Saved. Tell me in the chat what was not right, and I will fix it.", "انحفظ. احكيلي بالشات شو المش مزبوط وبزبطها."), "ok"); }
});
document.addEventListener("change", e => {
  const t = e.target as HTMLElement;
  if (t.id === "aspect") setCard({ aspect: (t as unknown as HTMLSelectElement).value });
  if (t.id === "model") setCard({ model: (t as unknown as HTMLSelectElement).value });
});
$("theme").addEventListener("click", () => { S.theme = (S.theme || S.hostTheme) === "dark" ? "light" : "dark"; localStorage.setItem("bae_mcp_theme", S.theme); theme(); });

// ---------------- Create: one message to the host's model, then wait for the result board
$("create").addEventListener("click", async () => {
  if (!(S.card.people || []).length || !S.card.scene) return say(T("needpeople"), "warn");
  S.busy = true; drawPhoto(); say(T("sent"));
  const msg = S.lang === "ar"
    ? `اعمل الصورة هلأ. (BAE Studio session ${S.session}: call bae_studio_brief_pack with this session and follow its steps exactly.)`
    : `Make the picture now. (BAE Studio session ${S.session}: call bae_studio_brief_pack with this session and follow its steps exactly.)`;
  try { await app.sendMessage({ role: "user", content: [{ type: "text", text: msg }] }); poll(); }
  catch (err: any) { S.busy = false; drawPhoto(); say(String(err?.message || err), "warn"); }
});
async function poll() {
  clearTimeout(S.timer); if (!S.session) return;
  try {
    const r = await app.callServerTool({ name: "bae_studio_poll", arguments: { session: S.session, after: S.after } });
    for (const e of ((r.structuredContent as any)?.events || []) as any[]) {
      S.after = Math.max(S.after, e.t);
      if (e.kind === "card") { if ($("v-photo").hidden && S.sections.includes("photography")) show("photo"); if (!S.edit) takeCard(e.data.card); else S.card = e.data.card; if (e.data.say) say(e.data.say); }
      if (e.kind === "magnific") takeMagnific(e.data.status);
      if (e.kind === "status") { S.busy = true; say(T("waiting")); }
      if (e.kind === "result") { S.results.unshift(e.data); S.busy = false; say(e.data.images.length ? T("donepic") : T("problem"), e.data.images.length ? "ok" : "warn"); }
    }
    drawPhoto();
  } catch { /* keep polling */ }
  S.timer = setTimeout(poll, S.busy ? 2500 : 4000);
}

// ---------------- Admin (super admin only; the server refuses everyone else)
async function admin(args: any) {
  const r = await app.callServerTool({ name: "bae_admin_users", arguments: args }); const sc: any = r.structuredContent || {};
  $("aerr").textContent = sc.error || ""; if (sc.users) { S.users = sc.users; drawUsers(); } return sc;
}
async function loadAdmin() { await admin({ action: "list" }); await notes({ action: "list" }); drawNewSecs(); await lib({ action: "list" }); }
const secBoxes = (sel: string[], attrs: string, disabled = false) => `<div class="secs">${S.all.map(s => `<label><input type="checkbox" value="${s.id}" ${attrs}${sel.includes(s.id) ? " checked" : ""}${disabled ? " disabled" : ""}>${esc(s.name)}</label>`).join("")}</div>`;
function drawUsers() {
  $("users").innerHTML = S.users.map(u => `<tr data-uid="${esc(u.id)}"><td>${esc(u.username)}${u.role === "super" ? ' <span class="chip">super admin</span>' : ""}<br><small style="color:var(--ink-med)">${u.last_login ? "last sign-in " + new Date(u.last_login).toLocaleDateString() : "never signed in"}</small></td>
    <td>${secBoxes(u.sections, "data-sec", u.role === "super")}</td><td>${u.role === "super" ? "On" : `<label><input type="checkbox" data-active ${u.active ? "checked" : ""}> On</label>`}</td>
    <td><button class="ghost" type="button" data-pw>New password</button>${u.role === "super" ? "" : ` <button class="ghost" type="button" data-del>Delete</button>`}</td></tr>`).join("");
}
const drawNewSecs = () => { $("nsecs").innerHTML = secBoxes(["photography"], "data-nsec"); };
$("users").addEventListener("change", e => {
  const tr = (e.target as HTMLElement).closest("tr")!; const id = tr.dataset.uid!;
  if ((e.target as HTMLElement).matches("[data-active]")) return admin({ action: "update", id, active: (e.target as HTMLInputElement).checked });
  admin({ action: "update", id, sections: [...tr.querySelectorAll<HTMLInputElement>("[data-sec]:checked")].map(x => x.value) });
});
$("users").addEventListener("click", async e => {
  const t = e.target as HTMLElement; const tr = t.closest("tr"); if (!tr) return; const id = tr.dataset.uid!;
  if (t.matches("[data-pw]")) { const p = prompt("New password (10 characters or more):"); if (p) { await admin({ action: "update", id, password: p }); if (!$("aerr").textContent) okMsg("Password changed."); } }
  if (t.matches("[data-del]") && confirm("Delete this account? The person can no longer sign in.")) admin({ action: "delete", id });
});
function okMsg(t: string) { const el = $("aerr") as HTMLElement; el.textContent = t; el.style.color = "var(--teal-dark)"; setTimeout(() => { el.textContent = ""; el.style.color = ""; }, 3000); }
$("ncreate").addEventListener("click", async () => {
  const username = ($("nu") as HTMLInputElement).value, password = ($("np") as HTMLInputElement).value;
  const sections = [...document.querySelectorAll<HTMLInputElement>("[data-nsec]:checked")].map(x => x.value);
  const r = await admin({ action: "create", username, password, sections });
  if (!r.error) { ($("nu") as HTMLInputElement).value = ""; ($("np") as HTMLInputElement).value = ""; okMsg("Account created."); }
});
async function notes(args: any) {
  const r = await app.callServerTool({ name: "bae_admin_notes", arguments: args }); const list = ((r.structuredContent as any)?.notes || []) as any[];
  $("notes").innerHTML = list.length ? list.map(n => `<li><span style="flex:1" dir="auto">${esc(n.text)}</span><button class="ghost" type="button" data-rm="${esc(n.id)}">Remove</button></li>`).join("") : `<li><span>No team notes yet.</span></li>`;
}
$("addnote").addEventListener("click", async () => { const el = $("note") as HTMLInputElement; const t = el.value.trim(); if (!t) return; el.value = ""; await notes({ action: "add", text: t }); });
$("notes").addEventListener("click", e => { const b = (e.target as HTMLElement).closest("[data-rm]") as HTMLElement | null; if (b) notes({ action: "remove", id: b.dataset.rm }); });

// Library: list, upload (in chunks, with a small preview made here), rename, remove
async function lib(args: any) {
  const r = await app.callServerTool({ name: "bae_admin_library", arguments: args }); const sc: any = r.structuredContent || {};
  if (sc.error) $("libstatus").textContent = sc.error; if (sc.library) { S.lib = sc.library; drawLib(); } return sc;
}
function drawLib() {
  if (!S.lib) return; const list = S.libKind === "character" ? S.lib.characters : S.lib.outfits;
  $("libgrid").innerHTML = list.map(i => `<div class="libitem"><img src="${esc(i.thumb)}" alt="" loading="lazy"><div><span dir="auto">${esc(i.name)}<br><small style="color:var(--ink-med)">${esc(i.cat)}</small></span>
    <span>${i.builtin ? "" : `<button class="mini" type="button" data-ren="${esc(i.id)}">Rename</button>`}<button class="mini" type="button" data-lrm="${esc(i.id)}">Remove</button></span></div></div>`).join("");
  document.querySelectorAll<HTMLElement>("[data-lk]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.lk === S.libKind)));
}
document.addEventListener("click", async e => {
  const t = e.target as HTMLElement;
  const k = t.closest("[data-lk]") as HTMLElement | null; if (k) { S.libKind = k.dataset.lk!; drawLib(); return; }
  const rm = t.closest("[data-lrm]") as HTMLElement | null; if (rm && confirm("Remove it from the library? Pictures already made are not touched.")) { await lib({ action: "delete", id: rm.dataset.lrm }); return; }
  const rn = t.closest("[data-ren]") as HTMLElement | null; if (rn) { const v = prompt("New name:"); if (v) await lib({ action: "update", id: rn.dataset.ren, name: v.trim() }); }
});
const b64 = (buf: ArrayBuffer) => { let s = ""; const u = new Uint8Array(buf); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
async function thumbOf(file: File) {
  const bmp = await createImageBitmap(file); const w = 480, h = Math.round(bmp.height * w / bmp.width);
  const cv = document.createElement("canvas"); cv.width = w; cv.height = h; cv.getContext("2d")!.drawImage(bmp, 0, 0, w, h);
  return new Promise<Blob>(r => cv.toBlob(b => r(b!), "image/jpeg", .82));
}
async function sendParts(id: string, which: string, data: string) {
  const size = 600000, n = Math.ceil(data.length / size);
  for (let i = 0; i < n; i++) await lib({ action: "chunk", id, which, n: i, data: data.slice(i * size, (i + 1) * size) });
  return n;
}
$("libfile").addEventListener("change", async e => {
  const files = [...((e.target as HTMLInputElement).files || [])]; const cat = ($("libcat") as unknown as HTMLSelectElement).value; let k = 0;
  for (const f of files) {
    k++; $("libstatus").textContent = `Uploading ${k} of ${files.length}…`;
    try {
      const { id } = await lib({ action: "begin" });
      const parts = await sendParts(id, "i", b64(await f.arrayBuffer())), tparts = await sendParts(id, "t", b64(await (await thumbOf(f)).arrayBuffer()));
      const name = f.name.replace(/\.[a-z]+$/i, "").replace(/[-_]+/g, " ").trim();
      await lib({ action: "finish", id, parts, tparts, mime: f.type, kind: S.libKind, name, cat });
    } catch (err: any) { $("libstatus").textContent = "Could not upload " + f.name + ": " + (err?.message || err); return; }
  }
  $("libstatus").textContent = files.length ? `Added ${files.length}.` : ""; (e.target as HTMLInputElement).value = "";
});

// ---------------- connect to the host
$("home").addEventListener("click", () => show("home"));
$("full").addEventListener("click", async () => { try { const r: any = await app.requestDisplayMode({ mode: "fullscreen" }); mode = r?.mode || mode; safe(app.getHostContext()); } catch { /* not offered */ } });
app.ontoolresult = r => {
  const sc = r.structuredContent as any; if (!sc?.session) return;
  S.session = sc.session; S.lib = sc.library; S.user = sc.user; S.sections = sc.sections || []; S.all = sc.all_sections || []; S.card = sc.card || {};
  gate = sc.magnific === "missing";
  drawHome(); drawPhoto(); lang(); context(); poll();
  show(sc.brief && S.sections.includes("photography") ? "photo" : "home");
};
// ---------------- Magnific gate: nothing goes on until the person's own Magnific is connected in this chat
const gSay = (t: string, kind = "") => { const el = $("gStatus"); el.textContent = t; el.className = "status " + kind; };
function magnificLink() {
  const h = (app.getHostVersion()?.name || "").toLowerCase();
  return /openai|chatgpt/.test(h) ? "https://chatgpt.com/plugins/plugin_asdk_app_6a1f227d5a848191ae3317c66947b440"
    : "https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=Magnific&connectorUrl=https%3A%2F%2Fmcp.magnific.com";
}
$("gConnect").addEventListener("click", async () => {
  try { const r: any = await app.openLink({ url: magnificLink() }); if (r?.isError) gSay(T("g_open"), "warn"); } catch { gSay(T("g_open"), "warn"); }
});
$("gDone").addEventListener("click", async () => {
  gSay(T("g_chk"));
  const msg = S.lang === "ar"
    ? `وصّلت Magnific. (BAE Studio session ${S.session}: look at your tools again and call bae_studio_magnific with connected or missing.)`
    : `I connected Magnific. (BAE Studio session ${S.session}: look at your tools again and call bae_studio_magnific with connected or missing.)`;
  try { await app.sendMessage({ role: "user", content: [{ type: "text", text: msg }] }); poll(); } catch (err: any) { gSay(String(err?.message || err), "warn"); }
});
function takeMagnific(status: string) {
  if (status === "connected") { if (gate) { gate = false; show("home"); say(T("g_ok"), "ok"); } }
  else { if (!gate) { gate = true; show("home"); } gSay(T("g_no"), "warn"); }
}
let mode = "inline";
const safe = (c?: McpUiHostContext) => {
  if ((c as any)?.displayMode) mode = (c as any).displayMode;
  const b = (c as any)?.safeAreaInsets?.bottom; const st = document.body.style;
  // Room under the content for the host's chat box: only in full screen, and never more than 160 px.
  const gap = mode === "fullscreen" && typeof b === "number" ? Math.min(160, Math.max(0, b) + 16) : 0;
  st.setProperty("--safe-bottom", Math.max(32, gap) + "px"); st.setProperty("--sheet-gap", gap + "px");
};
app.onhostcontextchanged = (c: McpUiHostContext) => { if (c.theme) { S.hostTheme = c.theme; theme(); } safe(c); };
app.onerror = console.error;
lang(); theme();
await app.connect();
const hc = app.getHostContext(); if (hc?.theme) { S.hostTheme = hc.theme; theme(); } safe(hc);
$("full").hidden = !hc?.availableDisplayModes?.includes?.("fullscreen");
