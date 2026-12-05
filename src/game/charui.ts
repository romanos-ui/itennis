/**
 * Character picker on the match menu: two cards (Player 1 / opponent), a grid to choose from, and an
 * editor with a turning 3D preview to make or change a character.
 */
import {
  BEARDS, CLOTHES, HAIR_COLORS, HAIR_STYLES, HEADWEAR, PATTERNS, SKINS,
  allLooks, deleteLook, drawAvatar, getLook, isPreset, loadSelection, newLook, saveLook, saveSelection, DEFAULT_IDS, type Look,
} from "./characters";
import { CharacterPreview } from "./court3d";
import { deleteModelFile, forgetModelUrl, putModelFile } from "./models";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export interface CharacterUI {
  /** The chosen characters for Player 1 and the opponent. */
  looks(): [Look, Look];
  /** Label the second card for a match with the computer or with a friend. */
  setTwoPlayer(two: boolean): void;
  /** True while the picker or editor covers the menu. */
  open(): boolean;
}

export function initCharacterUI(onChange: (looks: [Look, Look]) => void): CharacterUI {
  let sel = loadSelection();
  let two = false;
  let slot: 0 | 1 = 0;
  let editing: Look | null = null;
  let preview: CharacterPreview | null = null;

  const current = (): [Look, Look] => [getLook(sel[0], DEFAULT_IDS[0]), getLook(sel[1], DEFAULT_IDS[1])];
  /** Live 3D heads on the two menu cards, and the turning figures in the picker. */
  const cardViews: (CharacterPreview | null)[] = [null, null];
  const cardShown: string[] = ["", ""];
  let tileViews: CharacterPreview[] = [];
  const closeTiles = () => {
    tileViews.forEach((v) => v.dispose());
    tileViews = [];
  };

  function paintCards() {
    const looks = current();
    document.querySelectorAll<HTMLButtonElement>("#char-row .char-card").forEach((card) => {
      const i = Number(card.dataset.slot) as 0 | 1;
      const cv = card.querySelector("canvas")!;
      const key = JSON.stringify(looks[i]);
      if (cardShown[i] !== key) {
        cardShown[i] = key;
        cardViews[i] ??= new CharacterPreview(cv, { closeUp: true, clickToZoom: false, swing: false });
        cardViews[i]!.show(looks[i]);
      }
      card.querySelector("b")!.textContent = looks[i].name;
      card.querySelector("small")!.textContent = i === 0 ? "Παίκτης 1" : two ? "Παίκτης 2" : "Υπολογιστής";
    });
    onChange(looks);
  }

  function show(id: "menu" | "chars" | "editor") {
    for (const p of ["menu", "chars", "editor"]) $(p).classList.toggle("hidden", p !== id);
    if (id !== "editor") preview?.stop();
    if (id !== "chars") closeTiles();
  }

  function openGrid(s: 0 | 1) {
    slot = s;
    $("chars-title").textContent = `Διάλεξε χαρακτήρα για: ${s === 0 ? "Παίκτη 1" : two ? "Παίκτη 2" : "τον υπολογιστή"}`;
    const grid = $("chars-grid");
    closeTiles();
    grid.innerHTML = "";
    for (const l of allLooks()) {
      const tile = document.createElement("button");
      tile.className = "char-tile";
      if (l.id === sel[slot]) tile.classList.add("on");
      else if (l.id === sel[1 - slot]) tile.classList.add("taken");
      const cv = document.createElement("canvas");
      cv.width = 240;
      cv.height = 320;
      const name = document.createElement("b");
      name.textContent = l.name;
      tile.append(cv, name);
      const view = new CharacterPreview(cv, { clickToZoom: false });
      view.show(l);
      tileViews.push(view);
      tile.addEventListener("click", () => {
        sel[slot] = l.id;
        saveSelection(sel);
        paintCards();
        show("menu");
      });
      grid.append(tile);
    }
    show("chars");
  }

  // ---------- editor ----------
  const form = $("edit-form");
  const refresh: (() => void)[] = [];
  const changed = () => {
    if (!editing) return;
    refresh.forEach((f) => f());
    preview?.show(editing);
  };

  function row(label: string, el: HTMLElement) {
    const span = document.createElement("span");
    span.textContent = label;
    form.append(span, el);
  }

  function colours(label: string, key: keyof Look, palette: string[]) {
    const box = document.createElement("div");
    box.className = "swatches";
    for (const col of palette) {
      const b = document.createElement("button");
      b.className = "swatch";
      b.style.background = col;
      b.title = col;
      b.addEventListener("click", () => {
        (editing as unknown as Record<string, unknown>)[key] = col;
        changed();
      });
      box.append(b);
    }
    const pick = document.createElement("input");
    pick.type = "color";
    pick.title = "Άλλο χρώμα";
    pick.addEventListener("input", () => {
      (editing as unknown as Record<string, unknown>)[key] = pick.value;
      changed();
    });
    box.append(pick);
    refresh.push(() => {
      const v = String(editing![key]).toLowerCase();
      box.querySelectorAll<HTMLButtonElement>(".swatch").forEach((b) => b.classList.toggle("on", b.title.toLowerCase() === v));
      pick.value = v;
    });
    row(label, box);
  }

  function choices<T extends string>(label: string, key: keyof Look, list: [T, string][]) {
    const box = document.createElement("div");
    box.className = "choices";
    for (const [v, text] of list) {
      const b = document.createElement("button");
      b.textContent = text;
      b.dataset.v = v;
      b.addEventListener("click", () => {
        (editing as unknown as Record<string, unknown>)[key] = v;
        changed();
      });
      box.append(b);
    }
    refresh.push(() => box.querySelectorAll<HTMLButtonElement>("button").forEach((b) => b.classList.toggle("on", b.dataset.v === String(editing![key]))));
    row(label, box);
  }

  function slider(label: string, key: "height" | "build", min: number, max: number, left: string, right: string) {
    const box = document.createElement("div");
    box.className = "choices";
    const r = document.createElement("input");
    r.type = "range";
    r.min = String(min);
    r.max = String(max);
    r.step = "0.01";
    r.addEventListener("input", () => {
      editing![key] = Number(r.value);
      changed();
    });
    const a = document.createElement("small");
    a.textContent = left;
    const b = document.createElement("small");
    b.textContent = right;
    box.append(a, r, b);
    refresh.push(() => (r.value = String(editing![key])));
    row(label, box);
  }

  choices("Είδος", "species" as keyof Look, [["human", "🧑 Άνθρωπος"], ["cat", "🐱 Γάτα"]]);
  colours("Δέρμα / γούνα", "skin", [...SKINS, "#8a8378", "#c98a3f", "#1b1512", "#f2f2f2"]);
  choices("Μαλλιά", "hair", HAIR_STYLES);
  colours("Χρώμα μαλλιών", "hairColor", HAIR_COLORS);
  choices("Γένια", "beard", BEARDS);
  colours("Χρώμα γενιών", "beardColor", HAIR_COLORS);
  colours("Μπλούζα", "shirt", CLOTHES);
  choices("Σχέδιο μπλούζας", "pattern", PATTERNS);
  colours("Χρώμα σχεδίου", "patternColor", CLOTHES);
  colours("Σορτς / φούστα", "shorts", CLOTHES);
  colours("Παπούτσια", "shoes", ["#ffffff", "#222831", ...CLOTHES.slice(0, 6)]);
  choices("Στο κεφάλι", "headwear", HEADWEAR);
  colours("Χρώμα καπέλου", "headwearColor", CLOTHES);
  choices("Γυαλιά", "glasses" as keyof Look, [["false", "Όχι"], ["true", "Ναι"]]);
  choices("Γυαλιά ηλίου", "sunglasses" as keyof Look, [["false", "Όχι"], ["true", "Ναι"]]);
  choices("Νυσταγμένα μάτια", "sleepy" as keyof Look, [["false", "Όχι"], ["true", "Ναι"]]);
  choices("Κολιέ", "necklace" as keyof Look, [["false", "Όχι"], ["true", "Ναι"]]);
  // 3D model from a file (e.g. Tripo export), kept in this browser.
  {
    const box = document.createElement("div");
    box.className = "choices";
    const file = document.createElement("input");
    file.type = "file";
    file.accept = ".glb,.gltf,model/gltf-binary";
    file.style.display = "none";
    const pick = document.createElement("button");
    pick.textContent = "📂 Φόρτωσε αρχείο GLB";
    pick.addEventListener("click", () => file.click());
    const turn = document.createElement("button");
    turn.textContent = "↻ Γύρνα το";
    turn.title = "Αν το μοντέλο κοιτάει ανάποδα";
    turn.addEventListener("click", () => {
      editing!.modelTurn = ((editing!.modelTurn ?? 0) + 90) % 360;
      changed();
    });
    const remove = document.createElement("button");
    remove.textContent = "✕ Χωρίς μοντέλο";
    remove.addEventListener("click", () => {
      editing!.model = undefined;
      changed();
    });
    const info = document.createElement("small");
    file.addEventListener("change", async () => {
      const f = file.files?.[0];
      if (!f || !editing) return;
      info.textContent = "Αποθήκευση…";
      const key = `${editing.id}-${Date.now().toString(36)}`;
      try {
        await putModelFile(key, f);
      } catch {
        info.textContent = "Δεν αποθηκεύτηκε (πολύ μεγάλο;)";
        return;
      }
      editing.model = `idb:${key}`;
      forgetModelUrl(editing.model);
      file.value = "";
      changed();
    });
    box.append(file, pick, turn, remove, info);
    refresh.push(() => {
      const m = editing!.model;
      info.textContent = m ? (m.startsWith("idb:") ? "✓ μοντέλο από αρχείο" : "✓ μοντέλο του παιχνιδιού") : "χωρίς (απλός παίκτης)";
      turn.classList.toggle("hidden", !m);
      remove.classList.toggle("hidden", !m);
    });
    row("3D μοντέλο", box);
  }
  slider("Ύψος", "height", 0.88, 1.12, "κοντός", "ψηλός");
  slider("Σωματότυπος", "build", 0.82, 1.3, "λεπτός", "γεροδεμένος");

  // Booleans come back from the buttons as "true"/"false" strings.
  const fixBooleans = () => {
    if (!editing) return;
    editing.glasses = String(editing.glasses) === "true";
    editing.necklace = String(editing.necklace) === "true";
    editing.sunglasses = String(editing.sunglasses) === "true";
    editing.sleepy = String(editing.sleepy) === "true";
    editing.species ??= "human";
  };
  refresh.unshift(fixBooleans);

  const nameInput = $<HTMLInputElement>("ed-name");
  // Typing a name must not reach the game's keyboard controls (Space, F, B, …).
  nameInput.addEventListener("keydown", (e) => e.stopPropagation());
  nameInput.addEventListener("keyup", (e) => e.stopPropagation());
  nameInput.addEventListener("input", () => {
    if (editing) editing.name = nameInput.value;
  });

  function openEditor(l: Look) {
    editing = { ...l };
    nameInput.value = editing.name;
    $("ed-delete").textContent = isPreset(l.id) ? "↺ Επαναφορά" : "🗑 Διαγραφή";
    $("ed-delete").classList.toggle("hidden", !allLooks().some((x) => x.id === l.id) || (isPreset(l.id) && !hasLocalEdit(l.id)));
    show("editor");
    preview ??= new CharacterPreview($<HTMLCanvasElement>("preview"));
    changed();
    nameInput.focus();
  }

  const hasLocalEdit = (id: string) => (localStorage.getItem("itennis-characters") || "").includes(`"id":"${id}"`);

  $("ed-save").addEventListener("click", () => {
    if (!editing) return;
    editing.name = editing.name.trim() || "Παίκτης";
    saveLook(editing);
    sel[slot] = editing.id;
    saveSelection(sel);
    editing = null;
    paintCards();
    show("menu");
  });
  $("ed-cancel").addEventListener("click", () => {
    editing = null;
    openGrid(slot);
  });
  $("ed-delete").addEventListener("click", () => {
    if (!editing) return;
    const saved = allLooks().find((x) => x.id === editing!.id);
    if (saved?.model?.startsWith("idb:")) deleteModelFile(saved.model.slice(4)).catch(() => {});
    deleteLook(editing.id);
    if (!isPreset(editing.id)) sel = sel.map((id, i) => (id === editing!.id ? DEFAULT_IDS[i] : id)) as [string, string];
    saveSelection(sel);
    editing = null;
    paintCards();
    openGrid(slot);
  });
  $("chars-back").addEventListener("click", () => show("menu"));
  document.querySelectorAll<HTMLButtonElement>("#char-row .char-card").forEach((card) =>
    card.addEventListener("click", () => openGrid(Number(card.dataset.slot) as 0 | 1)),
  );

  paintCards();
  return {
    looks: current,
    setTwoPlayer(t) {
      two = t;
      paintCards();
    },
    open: () => !$("chars").classList.contains("hidden") || !$("editor").classList.contains("hidden"),
  };
}
