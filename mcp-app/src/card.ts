// The summary card is always complete: people are read from the words when nobody was named,
// each person gets a library character and an outfit of the right kind, and camera, light,
// colours and size get the house defaults. Every line stays editable in the studio.
export type Who = "man" | "woman" | "boy" | "girl" | "elder";
export type Person = { who?: Who; character?: string; outfit?: string; action?: string };
export type Card = { scene?: string; people?: Person[]; place?: string; camera?: string; light?: string; colours?: string; style?: string;
  refs?: { id: string; role: string }[]; setting?: string; aspect?: string; count?: number; model?: string; ready?: boolean; level?: string; lang?: string };

export const DEFAULTS = {
  camera: "3/4 View",
  light: "Soft natural daylight from the side, gentle shadows",
  colours: "BAE natural grade: warm cream and light wood, soft contrast, true skin tones",
};
const CH_CAT: Record<Who, string[]> = { man: ["men"], woman: ["women"], boy: ["boys", "kids"], girl: ["girls", "kids"], elder: ["elderly men", "elderly"] };
const OF_CAT: Record<Who, string> = { man: "men", woman: "women", boy: "boys", girl: "girls", elder: "men" };

export function whoOf(cat?: string): Who | undefined {
  const c = (cat || "").toLowerCase();
  if (c.startsWith("elderly")) return "elder";
  if (c.startsWith("men") || c === "man" || c === "elderly men") return "man";
  if (c.startsWith("women") || c === "woman") return "woman";
  if (c.startsWith("boy")) return "boy";
  if (c.startsWith("girl")) return "girl";
  return undefined;
}

// Who is in the picture, from plain words (Jordanian Arabic or English). Counts duals and numbers.
const WORDS: [RegExp, Who, number][] = [
  [/(ختيار|ختيارية|عجوز|كبير بالسن|كبير بالعمر|\bجد\b|جده|جدو|old man|elderly man|grandfather|grandpa)/gi, "elder", 1],
  [/(شبين|شابين|رجلين|زلمتين)/g, "man", 2], [/(بنتين|صبيتين|ستين|امرأتين|سيدتين)/g, "woman", 2],
  [/(ولدين|طفلين)/g, "boy", 2], [/(طفلتين)/g, "girl", 2],
  [/(حفيدة|حفيدته|حفيدتها|طفلة|بنت صغيرة|بنية صغيرة|little girl|young girl|daughter)/gi, "girl", 1],
  [/(حفيد(?!ة|ت)|حفيده|طفل(?!ة)|ولد صغير|ولد|little boy|young boy|\bson\b|\bboy\b|\bkid\b)/gi, "boy", 1],
  [/(شب(?!ا)|شاب|رجل|زلمة|زلمه|أب\b|ابو |أبو |جوز|\bman\b|\bguy\b|father|husband|\bdad\b)/gi, "man", 1],
  [/(بنت|صبية|امرأة|مرأة|سيدة|\bست\b|أم\b|ام |مرت|زوجة|woman|lady|\bgirl\b|mother|\bmom\b|wife)/gi, "woman", 1],
];
const NUM: Record<string, number> = { two: 2, three: 3, four: 4, اثنين: 2, ثنين: 2, تلات: 3, ثلاث: 3, ثلاثة: 3, اربع: 4, أربع: 4 };
export function peopleFromWords(text: string): Who[] {
  let s = " " + (text || "") + " "; const out: Who[] = [];
  const nm = s.match(/(\d|two|three|four|اثنين|ثنين|تلات|ثلاثة?|[اأ]ربع)\s+(men|women|boys|girls|kids|شباب|رجال|بنات|صبايا|نساء|ستات|اولاد|أولاد|اطفال|أطفال)/i);
  if (nm) {
    const n = Math.min(6, +nm[1] || NUM[nm[1].toLowerCase()] || 2), w = nm[2].toLowerCase();
    const who: Who = /men|شباب|رجال/.test(w) && !/women/.test(w) ? "man" : /women|girls|بنات|صبايا|نساء|ستات/.test(w) ? (/girls/.test(w) ? "girl" : "woman") : "boy";
    for (let i = 0; i < n; i++) out.push(who);
    s = s.replace(nm[0], " ".repeat(nm[0].length));
  }
  const hits: [number, Who][] = [];
  for (const [re, who, n] of WORDS) s = s.replace(re, (m, _g, at: number) => { for (let i = 0; i < n; i++) hits.push([at, who]); return " ".repeat(m.length); });
  hits.sort((a, b) => a[0] - b[0]).forEach(h => out.push(h[1]));
  return out.slice(0, 6);
}

type Lib = { characters: { id: string; cat: string }[]; outfits: { id: string; cat: string }[] };
export function complete(c: Card, L: Lib, words?: string): Card {
  const card: Card = { ...c, people: (c.people || []).map(p => ({ ...p })) };
  if (!card.people!.length) card.people = peopleFromWords(words || card.scene || "").map(who => ({ who }));
  const usedCh = new Set(card.people!.map(p => p.character).filter(Boolean));
  const usedOf = new Set(card.people!.map(p => p.outfit).filter(Boolean));
  for (const p of card.people!) {
    const ch = L.characters.find(x => x.id === p.character);
    if (ch && !p.who) p.who = whoOf(ch.cat);
    if (!p.who) p.who = "woman";
    if (!ch) {
      const pick = L.characters.find(x => CH_CAT[p.who!].includes((x.cat || "").toLowerCase()) && !usedCh.has(x.id));
      if (pick) { p.character = pick.id; usedCh.add(pick.id); } else delete p.character; // no match: an invented Jordanian person
    }
    if (p.outfit === undefined) {
      const pick = L.outfits.find(x => (x.cat || "").toLowerCase() === OF_CAT[p.who!] && !usedOf.has(x.id));
      if (pick) { p.outfit = pick.id; usedOf.add(pick.id); }
    }
  }
  card.camera ||= DEFAULTS.camera; card.light ||= DEFAULTS.light; card.colours ||= DEFAULTS.colours;
  card.aspect ||= "16:9"; card.count ||= 1; card.model ||= "seedream-5-5"; card.setting ||= "location";
  return card;
}
