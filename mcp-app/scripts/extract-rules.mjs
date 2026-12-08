// Copies the studio's own brand locks (the exact texts in app.js) into src/rules.json, so the
// MCP App uses the same system instructions as the artifact studio. Run before every deploy.
import fs from "node:fs";
const src = process.argv[2] || "../bae-image-studio/app.js";
const js = fs.readFileSync(src, "utf8");
const names = ["JO_CANDID","CLIENT_RULES","COMPOSITION_RULE","STORY_RULE","STUDIO_RULE","LOCATION_BG","BANK"];
const out = {};
for (const n of names) {
  const m = js.match(new RegExp("const\\s+" + n + "\\s*=\\s*`([\\s\\S]*?)`\\s*;"));
  if (!m) { console.error("missing " + n); process.exit(1); }
  out[n] = m[1].replace(/\$\{[^}]*\}/g, "").trim();
}
fs.writeFileSync("src/rules.json", JSON.stringify(out, null, 1));
console.log("rules:", Object.entries(out).map(([k,v]) => k + " " + v.length).join(", "));
