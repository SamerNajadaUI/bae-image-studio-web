// Copies the BAE Studio library (outfits, BAE references, built-in characters, camera angles)
// from the studio repo into public/lib and writes src/library.json. Run: node scripts/build-lib.mjs
import fs from "node:fs"; import path from "node:path";
const SRC = process.env.STUDIO || "/home/claude/bae-image-studio";
const app = fs.readFileSync(path.join(SRC, "app.js"), "utf8");
const grab = (name) => { const i = app.indexOf(`const ${name}=`); let j = app.indexOf("[", i), d = 0, k = j;
  for (; k < app.length; k++) { if (app[k] === "[") d++; else if (app[k] === "]" && --d === 0) break; } return eval(app.slice(j, k + 1)); };
const out = path.resolve("public/lib"); for (const d of ["outfits", "refs", "characters"]) fs.mkdirSync(path.join(out, d), { recursive: true });
const cp = (from, to) => fs.copyFileSync(path.join(SRC, "refs", from), path.join(out, to));
const outfits = grab("AT_OUTFITS").map(([id, name, cat, d]) => { cp(`${id}.jpg`, `outfits/${id}.jpg`); cp(`${id}_t.jpg`, `outfits/${id}_t.jpg`);
  return { id, name, cat, desc: d, file: `lib/outfits/${id}.jpg`, thumb: `lib/outfits/${id}_t.jpg` }; });
const refs = grab("BREFS").map(([id, , d]) => { cp(`${id}.jpg`, `refs/${id}.jpg`); return { id, desc: d, file: `lib/refs/${id}.jpg` }; });
for (const s of ["st_minimal_01", "st_minimal_02"]) { cp(`${s}.jpg`, `refs/${s}.jpg`); cp(`${s}_t.jpg`, `refs/${s}_t.jpg`); }
const shots = grab("AT_SHOTS").map(([name, d]) => ({ id: name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""), name, desc: d }));
const CH = { sara: ["Sara", "women"], lina: ["Lina", "women"], omar: ["Omar", "men"], wissam: ["Wissam", "men"] };
// The team's character sheets (from the studio's character library), with their descriptions
for (const f of fs.readdirSync(path.join(out, "characters"))) fs.unlinkSync(path.join(out, "characters", f));
const characters = JSON.parse(fs.readFileSync("scripts/characters.json", "utf8")).map(c => {
  for (const s of ["", "_t"]) fs.copyFileSync(`chars-src/${c.id}${s}.jpg`, path.join(out, "characters", `${c.id}${s}.jpg`));
  return { ...c, file: `lib/characters/${c.id}.jpg`, thumb: `lib/characters/${c.id}_t.jpg` }; });
const models = [{ id: "seedream-5-5", name: "Seedream 5.5", note: "BAE default for photography, 2k" },
  { id: "imagen-nano-banana-2-flash", name: "Nano Banana 2", note: "Google Nano Banana 2" }];
fs.writeFileSync("src/library.json", JSON.stringify({ characters, outfits, refs, studio_refs: ["lib/refs/st_minimal_01.jpg", "lib/refs/st_minimal_02.jpg"], shots, models }, null, 1));
console.log(`library: ${characters.length} characters, ${outfits.length} outfits, ${refs.length} refs, ${shots.length} shots`);
