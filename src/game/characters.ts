/**
 * Player characters: how each tennis player looks (skin, hair, beard, clothes, name).
 * Built-in ones live in PRESETS; the ones made or changed on this computer are kept in localStorage.
 */

export type HairStyle = "none" | "buzz" | "short" | "side" | "spiky" | "curly" | "afro" | "long" | "bob" | "ponytail" | "bun" | "mohawk";
export type Beard = "none" | "stubble" | "full" | "goatee" | "moustache";
export type Headwear = "none" | "cap" | "headband";
export type Pattern = "none" | "floral" | "stripes" | "dots";

export interface Look {
  id: string;
  name: string;
  /** A cat stands on two legs and plays too: skin = fur, pattern = stripes, lensColor = eye colour. */
  species?: "human" | "cat";
  /** Half-closed eyes (cats). */
  sleepy?: boolean;
  skin: string;
  hair: HairStyle;
  hairColor: string;
  beard: Beard;
  beardColor: string;
  shirt: string;
  /** Print on the shirt, in patternColor (flowers also get green leaves). */
  pattern: Pattern;
  patternColor: string;
  necklace: boolean;
  shorts: string;
  shoes: string;
  headwear: Headwear;
  headwearColor: string;
  glasses: boolean;
  /** Dark lenses (with or without the glasses frame look). */
  sunglasses: boolean;
  /** Optional colours for the glasses frame and the (sun)glasses lenses. */
  frameColor?: string;
  lensColor?: string;
  /** 0.88 … 1.12: how tall. */
  height: number;
  /** 0.85 … 1.3: how broad. */
  build: number;
  /** Optional 3D model (GLB) that replaces the built-in figure: a site URL or "idb:<key>" (see models.ts). */
  model?: string;
  /** Extra turn of the 3D model in degrees, if it faces the wrong way. */
  modelTurn?: number;
}

export const SKINS = ["#f6d7c3", "#eec1a0", "#e0b48a", "#c98e62", "#a86b45", "#7a4a2c", "#4f2f1d"];
export const HAIR_COLORS = ["#1b1512", "#3b2516", "#6b4226", "#a0682f", "#d9b26a", "#b5462a", "#8d8d8d", "#e8e4dc"];
export const CLOTHES = ["#2f7fd8", "#e0483f", "#f2f2f2", "#222831", "#2b9348", "#f5c400", "#ff7f11", "#8e44ad", "#ff5fa2", "#16b6c9", "#8b5a2b", "#0b1f4d"];

export const HAIR_STYLES: [HairStyle, string][] = [
  ["none", "Φαλακρός"], ["buzz", "Ξυρισμένο"], ["short", "Κοντό"], ["side", "Χωρίστρα"], ["spiky", "Καρφάκια"], ["curly", "Σγουρό"],
  ["afro", "Αφρό"], ["long", "Μακρύ"], ["bob", "Καρέ με αφέλειες"], ["ponytail", "Αλογοουρά"], ["bun", "Κότσος"], ["mohawk", "Μοϊκανό"],
];
export const BEARDS: [Beard, string][] = [["none", "Τίποτα"], ["stubble", "Αξύριστος"], ["full", "Γένια"], ["goatee", "Μουσάκι"], ["moustache", "Μουστάκι"]];
export const PATTERNS: [Pattern, string][] = [["none", "Μονόχρωμη"], ["floral", "Λουλούδια"], ["stripes", "Ρίγες"], ["dots", "Πουά"]];
export const HEADWEAR: [Headwear, string][] = [["none", "Τίποτα"], ["cap", "Καπέλο"], ["headband", "Κορδέλα"]];

const base: Omit<Look, "id" | "name"> = {
  skin: "#e0b48a", hair: "short", hairColor: "#3b2516", beard: "none", beardColor: "#3b2516",
  shirt: "#2f7fd8", pattern: "none", patternColor: "#f5c400", necklace: false, shorts: "#f2f2f2", shoes: "#ffffff", headwear: "none", headwearColor: "#2f7fd8", glasses: false, sunglasses: false, height: 1, build: 1,
};

/** Built-in characters. Friends' presets go here too. */
export const PRESETS: Look[] = [
  { ...base, id: "p1", name: "Εσύ", headwear: "cap", headwearColor: "#2f7fd8" },
  { ...base, id: "cpu", name: "Υπολογιστής", shirt: "#e0483f", shorts: "#222831", headwear: "cap", headwearColor: "#e0483f", hair: "short" },
  { ...base, model: "models/marianna.glb", id: "marianna", name: "Μαριάννα", skin: "#d9a47c", hair: "bob", hairColor: "#24160f", shirt: "#fbf8ee", pattern: "floral", patternColor: "#f0cf55", necklace: true, shorts: "#f4f1e8", headwear: "none", height: 0.95, build: 0.88 },
  { ...base, model: "models/akis.glb", id: "akis", name: "Άκης", skin: "#cf9a72", hair: "buzz", hairColor: "#1e1510", beard: "full", beardColor: "#1e1510", shirt: "#3d6f8e", pattern: "dots", patternColor: "#dfeef2", shorts: "#cbb894", build: 1.22, height: 1.0 },
  { ...base, id: "giannis", name: "Γιάννης", skin: "#efc6a4", hair: "curly", hairColor: "#3a2417", beard: "none", glasses: true, sunglasses: true, shirt: "#f7f8f5", pattern: "stripes", patternColor: "#7fcac0", shorts: "#ebe7dc", build: 1.0, height: 1.06 },
  { ...base, id: "nefeli", name: "Νεφέλη", skin: "#e4b394", hair: "long", hairColor: "#2a1a12", glasses: true, sunglasses: true, frameColor: "#d9a21b", lensColor: "#f4c430", shirt: "#f2d36b", shorts: "#f4a7c0", shoes: "#f2f2f2", height: 0.95, build: 0.9 },
  { ...base, model: "models/romanos.glb", id: "romanos", name: "Ρωμανός", skin: "#e0b08c", hair: "curly", hairColor: "#2a1b12", beard: "full", beardColor: "#2a1b12", shirt: "#1f2a44", shorts: "#5a4636", shoes: "#d8d8d8", build: 1.05 },
  { ...base, id: "akis-old", name: "Άκης ο γέρος", skin: "#e2b392", hair: "none", hairColor: "#9a9a9a", beard: "full", beardColor: "#a8a8a8", glasses: true, shirt: "#22252b", shorts: "#5b4a3a", shoes: "#3a2a20", build: 1.12, height: 0.96 },
  { ...base, id: "kontessa", name: "Κοντέσα", species: "cat", sleepy: true, skin: "#8a8378", hair: "none", shirt: "#8a8378", pattern: "stripes", patternColor: "#4a443d", shorts: "#8a8378", shoes: "#c9c2b6", lensColor: "#d9b13a", height: 0.8, build: 1.15 },
  { ...base, id: "kimberly", name: "Κίμπερλι", species: "cat", skin: "#c98a3f", hair: "none", shirt: "#c98a3f", pattern: "stripes", patternColor: "#8a5520", shorts: "#c98a3f", shoes: "#f0dcc0", lensColor: "#e0b23a", height: 0.82, build: 1.2 },
  { ...base, id: "bjorn", name: "Ο Ψηλός", skin: "#f6d7c3", hair: "long", hairColor: "#d9b26a", headwear: "headband", headwearColor: "#f2f2f2", shirt: "#f5c400", shorts: "#0b1f4d", height: 1.1, build: 0.9 },
  { ...base, id: "rafa", name: "Ο Ταύρος", skin: "#c98e62", hair: "long", hairColor: "#1b1512", headwear: "headband", headwearColor: "#ff7f11", shirt: "#2b9348", shorts: "#222831", build: 1.2, beard: "stubble", beardColor: "#1b1512" },
  { ...base, id: "grandpa", name: "Ο Παππούς", skin: "#eec1a0", hair: "side", hairColor: "#e8e4dc", beard: "moustache", beardColor: "#e8e4dc", glasses: true, shirt: "#f2f2f2", shorts: "#f2f2f2", height: 0.94, build: 1.15 },
  { ...base, id: "afro", name: "Η Αστραπή", skin: "#7a4a2c", hair: "afro", hairColor: "#1b1512", shirt: "#ff5fa2", shorts: "#222831", build: 0.9, height: 1.04 },
];

const STORE = "itennis-characters";
const SEL = "itennis-selected";

function loadSaved(): Look[] {
  try {
    const v = JSON.parse(localStorage.getItem(STORE) || "[]");
    return Array.isArray(v) ? v.filter((x) => x && typeof x.id === "string") : [];
  } catch {
    return [];
  }
}

/** Every character: built-ins (possibly edited here) first, then the ones made here. */
export function allLooks(): Look[] {
  const saved = loadSaved();
  const byId = new Map(saved.map((l) => [l.id, l]));
  const out = PRESETS.map((p) => ({ ...p, ...(byId.get(p.id) ?? {}) }));
  for (const l of saved) if (!PRESETS.some((p) => p.id === l.id)) out.push({ ...base, ...l });
  // Only characters with a real 3D model are offered (Roman, 5 Dec); the others stay in the code.
  return out.filter((l) => l.model);
}

export function saveLook(look: Look) {
  const saved = loadSaved().filter((l) => l.id !== look.id);
  saved.push(look);
  localStorage.setItem(STORE, JSON.stringify(saved));
}

/** Removes a character made here; for a built-in one, undoes the changes made here. */
export function deleteLook(id: string) {
  localStorage.setItem(STORE, JSON.stringify(loadSaved().filter((l) => l.id !== id)));
}

export const isPreset = (id: string) => PRESETS.some((p) => p.id === id);

export function newLook(): Look {
  return { ...base, id: `c${Date.now().toString(36)}`, name: "Νέος παίκτης", shirt: CLOTHES[Math.floor(Math.random() * CLOTHES.length)] };
}

export function getLook(id: string | undefined, fallback: string): Look {
  const all = allLooks();
  return all.find((l) => l.id === id) ?? all.find((l) => l.id === fallback) ?? all[0] ?? PRESETS[0];
}

export function loadSelection(): [string, string] {
  try {
    const v = JSON.parse(localStorage.getItem(SEL) || "null");
    if (Array.isArray(v) && v.length === 2) return [String(v[0]), String(v[1])];
  } catch {
    /* ignore */
  }
  return [DEFAULT_IDS[0], DEFAULT_IDS[1]];
}

/** Who plays when nothing was chosen yet. */
export const DEFAULT_IDS = ["romanos", "marianna"] as const;

export const saveSelection = (sel: [string, string]) => localStorage.setItem(SEL, JSON.stringify(sel));

// ------------------------------------------------------------ 2D portrait (menu cards, 2D court)

/** A round head-and-shoulders portrait of the character, centred at (cx, cy) with radius r. */
export function drawAvatar(c: CanvasRenderingContext2D, l: Look, cx: number, cy: number, r: number) {
  c.save();
  c.beginPath();
  c.arc(cx, cy, r, 0, Math.PI * 2);
  c.clip();
  c.fillStyle = "#1d3b2c";
  c.fillRect(cx - r, cy - r, r * 2, r * 2);
  // Shoulders in the shirt colour
  c.fillStyle = l.shirt;
  c.beginPath();
  c.ellipse(cx, cy + r * 1.05, r * 0.85 * l.build, r * 0.55, 0, 0, Math.PI * 2);
  c.fill();
  if (l.pattern !== "none") {
    c.save();
    c.clip();
    c.fillStyle = l.patternColor;
    for (let i = 0; i < 14; i++) {
      const px = cx - r + ((i * 37) % 20) / 20 * r * 2, py = cy + r * 0.6 + ((i * 13) % 7) / 7 * r * 0.4;
      if (l.pattern === "stripes") c.fillRect(cx - r, cy + r * 0.55 + i * r * 0.09, r * 2, r * 0.035);
      else {
        c.beginPath();
        c.arc(px, py, r * (l.pattern === "floral" ? 0.07 : 0.05), 0, Math.PI * 2);
        c.fill();
      }
    }
    c.restore();
  }
  if (l.necklace) {
    c.strokeStyle = "#fffdf5";
    c.lineWidth = Math.max(1, r * 0.04);
    c.beginPath();
    c.arc(cx, cy + r * 0.38, r * 0.2, 0.15 * Math.PI, 0.85 * Math.PI);
    c.stroke();
  }
  const hx = cx, hy = cy - r * 0.08, hr = r * 0.42;
  // Hair behind the head
  c.fillStyle = l.hairColor;
  if (l.hair === "bob") c.fillRect(hx - hr * 1.12, hy - hr * 0.2, hr * 2.24, hr * 1.5);
  if (l.hair === "long") c.fillRect(hx - hr * 1.08, hy - hr * 0.2, hr * 2.16, hr * 1.9);
  if (l.hair === "afro") {
    c.beginPath();
    c.arc(hx, hy - hr * 0.35, hr * 1.5, 0, Math.PI * 2);
    c.fill();
  }
  if (l.hair === "bun") {
    c.beginPath();
    c.arc(hx, hy - hr * 1.15, hr * 0.42, 0, Math.PI * 2);
    c.fill();
  }
  if (l.hair === "ponytail") {
    c.beginPath();
    c.ellipse(hx + hr * 1.05, hy + hr * 0.3, hr * 0.28, hr * 0.7, -0.3, 0, Math.PI * 2);
    c.fill();
  }
  // Head
  c.fillStyle = l.skin;
  c.beginPath();
  c.ellipse(hx, hy, hr, hr * 1.12, 0, 0, Math.PI * 2);
  c.fill();
  // Beard
  if (l.beard !== "none") {
    c.fillStyle = l.beardColor;
    c.globalAlpha = l.beard === "stubble" ? 0.45 : 1;
    c.beginPath();
    if (l.beard === "full" || l.beard === "stubble") {
      c.ellipse(hx, hy + hr * 0.35, hr * 0.98, hr * 0.8, 0, 0.05 * Math.PI, 0.95 * Math.PI);
      c.fill();
    } else if (l.beard === "goatee") {
      c.ellipse(hx, hy + hr * 0.85, hr * 0.28, hr * 0.28, 0, 0, Math.PI * 2);
      c.fill();
    }
    c.globalAlpha = 1;
    if (l.beard === "moustache" || l.beard === "goatee" || l.beard === "full") {
      c.fillRect(hx - hr * 0.38, hy + hr * 0.38, hr * 0.76, hr * 0.14);
    }
    // keep the mouth visible on a full beard
    if (l.beard === "full") {
      c.fillStyle = "#7a3b2e";
      c.fillRect(hx - hr * 0.2, hy + hr * 0.6, hr * 0.4, hr * 0.08);
    }
  }
  // Hair on top
  c.fillStyle = l.hairColor;
  const top = (from: number, to: number, scale = 1.04) => {
    c.beginPath();
    c.ellipse(hx, hy, hr * scale, hr * 1.12 * scale, 0, from, to);
    c.closePath();
    c.fill();
  };
  switch (l.hair) {
    case "buzz":
      c.globalAlpha = 0.6;
      top(Math.PI * 1.05, Math.PI * 1.95, 1.01);
      c.globalAlpha = 1;
      break;
    case "short":
    case "ponytail":
    case "bun":
    case "long":
      top(Math.PI * 0.98, Math.PI * 2.02, 1.06);
      break;
    case "bob":
      top(Math.PI * 0.98, Math.PI * 2.02, 1.07);
      // curtain bangs parted in the middle, framing the face
      for (const sd of [-1, 1]) {
        c.beginPath();
        c.moveTo(hx, hy - hr * 1.12);
        c.quadraticCurveTo(hx + sd * hr * 0.55, hy - hr * 0.75, hx + sd * hr * 0.98, hy + hr * 0.3);
        c.lineTo(hx + sd * hr * 1.12, hy - hr * 0.3);
        c.closePath();
        c.fill();
      }
      break;
    case "side":
      top(Math.PI * 0.98, Math.PI * 2.02, 1.06);
      c.fillStyle = l.skin;
      c.beginPath();
      c.ellipse(hx + hr * 0.25, hy - hr * 0.2, hr * 0.6, hr * 0.25, -0.2, 0, Math.PI * 2);
      c.fill();
      break;
    case "spiky":
      top(Math.PI * 1.0, Math.PI * 2.0, 1.04);
      for (let i = -2; i <= 2; i++) {
        c.beginPath();
        c.moveTo(hx + i * hr * 0.38 - hr * 0.2, hy - hr * 0.85);
        c.lineTo(hx + i * hr * 0.42, hy - hr * 1.45);
        c.lineTo(hx + i * hr * 0.38 + hr * 0.2, hy - hr * 0.85);
        c.fill();
      }
      break;
    case "curly":
      for (let a = Math.PI * 1.0; a <= Math.PI * 2.0; a += Math.PI / 7) {
        c.beginPath();
        c.arc(hx + Math.cos(a) * hr * 0.95, hy + Math.sin(a) * hr * 1.05, hr * 0.32, 0, Math.PI * 2);
        c.fill();
      }
      top(Math.PI * 1.05, Math.PI * 1.95, 1.0);
      break;
    case "afro":
      top(Math.PI * 1.0, Math.PI * 2.0, 1.1);
      break;
    case "mohawk":
      c.fillRect(hx - hr * 0.16, hy - hr * 1.5, hr * 0.32, hr * 0.8);
      break;
  }
  if (l.species === "cat") {
    drawCatFace(c, l, hx, hy, hr);
    c.restore();
    return;
  }
  // Eyes
  c.fillStyle = "#1a1a1a";
  for (const s of [-1, 1]) {
    c.beginPath();
    c.arc(hx + s * hr * 0.36, hy - hr * 0.02, hr * 0.09, 0, Math.PI * 2);
    c.fill();
  }
  if (l.glasses || l.sunglasses) {
    if (l.sunglasses) {
      c.fillStyle = l.lensColor ?? "#2a2a33";
      for (const s of [-1, 1]) {
        c.beginPath();
        c.arc(hx + s * hr * 0.36, hy - hr * 0.02, hr * 0.25, 0, Math.PI * 2);
        c.fill();
      }
    }
    c.strokeStyle = l.frameColor ?? (l.sunglasses ? "#cfd3d6" : "#111");
    c.lineWidth = Math.max(1, hr * 0.08);
    for (const s of [-1, 1]) {
      c.beginPath();
      c.arc(hx + s * hr * 0.36, hy - hr * 0.02, hr * 0.24, 0, Math.PI * 2);
      c.stroke();
    }
    c.beginPath();
    c.moveTo(hx - hr * 0.12, hy - hr * 0.04);
    c.lineTo(hx + hr * 0.12, hy - hr * 0.04);
    c.stroke();
  }
  // Headwear
  if (l.headwear === "cap") {
    c.fillStyle = l.headwearColor;
    top(Math.PI * 1.02, Math.PI * 1.98, 1.1);
    c.fillRect(hx - hr * 1.1, hy - hr * 0.62, hr * 2.2, hr * 0.22);
  } else if (l.headwear === "headband") {
    c.fillStyle = l.headwearColor;
    c.fillRect(hx - hr * 1.02, hy - hr * 0.72, hr * 2.04, hr * 0.26);
  }
  c.restore();
}

function drawCatFace(c: CanvasRenderingContext2D, l: Look, hx: number, hy: number, hr: number) {
  // Ears
  c.fillStyle = l.skin;
  for (const s of [-1, 1]) {
    c.beginPath();
    c.moveTo(hx + s * hr * 0.35, hy - hr * 0.85);
    c.lineTo(hx + s * hr * 0.95, hy - hr * 1.45);
    c.lineTo(hx + s * hr * 1.0, hy - hr * 0.4);
    c.fill();
  }
  c.beginPath();
  c.ellipse(hx, hy, hr * 1.15, hr * 1.0, 0, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = l.patternColor;
  for (const s of [-1, 0, 1]) c.fillRect(hx + s * hr * 0.25 - hr * 0.05, hy - hr * 0.95, hr * 0.1, hr * 0.4);
  // Muzzle, nose, eyes, whiskers
  c.fillStyle = "#f3ead8";
  c.beginPath();
  c.ellipse(hx, hy + hr * 0.42, hr * 0.5, hr * 0.32, 0, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = "#e27a8c";
  c.beginPath();
  c.ellipse(hx, hy + hr * 0.25, hr * 0.12, hr * 0.08, 0, 0, Math.PI * 2);
  c.fill();
  for (const s of [-1, 1]) {
    c.fillStyle = l.lensColor ?? "#e8c13a";
    c.beginPath();
    c.ellipse(hx + s * hr * 0.42, hy - hr * 0.1, hr * 0.2, hr * (l.sleepy ? 0.08 : 0.2), 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = "#111";
    c.fillRect(hx + s * hr * 0.42 - hr * 0.03, hy - hr * (l.sleepy ? 0.13 : 0.25), hr * 0.06, hr * (l.sleepy ? 0.06 : 0.3));
    c.strokeStyle = "#fff";
    c.lineWidth = Math.max(1, hr * 0.03);
    for (const a of [-0.1, 0.12]) {
      c.beginPath();
      c.moveTo(hx + s * hr * 0.3, hy + hr * 0.4);
      c.lineTo(hx + s * hr * 1.1, hy + hr * (0.4 + a));
      c.stroke();
    }
  }
}
