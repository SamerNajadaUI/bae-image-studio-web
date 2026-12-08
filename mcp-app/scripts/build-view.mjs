import { build } from "esbuild"; import fs from "node:fs";
const r = await build({ entryPoints: ["view/studio.ts"], bundle: true, format: "esm", target: "es2022", minify: true, write: false });
const js = r.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
const html = fs.readFileSync("view/studio.html", "utf8").replace("{{LOGO}}", () => fs.readFileSync("view/logo.svg", "utf8")).replace("/*VIEW_JS*/", () => js);
fs.mkdirSync("dist", { recursive: true }); fs.writeFileSync("dist/studio.html", html);
console.log("view:", Math.round(html.length / 1024) + " KB");
