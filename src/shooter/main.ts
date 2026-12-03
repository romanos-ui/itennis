import QRCode from "qrcode";
import { VERSION } from "../config";
import { log } from "../shared/log";
import type { RawMsg } from "../shared/protocol";
import { makeRoomCode } from "../shared/room";
import { PhoneLink } from "../game/link";
import { MISSIONS, PLAYER_COLORS, STORY, ShooterGame, type Level, type MissionResult } from "./game";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

$("version").textContent = `v${VERSION}`;
const room = makeRoomCode();
$("room").textContent = room;

// ---------- Phone links: one room (and QR) per player ----------
function controllerUrl(code: string): string {
  const url = new URL("../controller/", location.href);
  url.search = `?room=${code}`;
  if ((url.hostname === "localhost" || url.hostname === "127.0.0.1") && __LAN_IP__) url.hostname = __LAN_IP__;
  return url.toString();
}
const ctrlUrl = controllerUrl(room);
$<HTMLAnchorElement>("url").href = ctrlUrl;
$("url").textContent = ctrlUrl;
QRCode.toCanvas($<HTMLCanvasElement>("qr"), ctrlUrl, { width: 256, margin: 2 });
const room2 = makeRoomCode();
const ctrlUrl2 = controllerUrl(room2);
$("room2").textContent = room2;
$<HTMLAnchorElement>("url2").href = ctrlUrl2;
$("url2").textContent = ctrlUrl2;
QRCode.toCanvas($<HTMLCanvasElement>("qr2"), ctrlUrl2, { width: 200, margin: 2 });

const game = new ShooterGame($<HTMLCanvasElement>("world"), $<HTMLCanvasElement>("hud"));
(window as unknown as { shooter: ShooterGame }).shooter = game; // for the console / tests

// ---------- Aim: phone angles → point on the screen ----------
let range = Number(localStorage.getItem("shooter-aim") ?? 26);
let lastPhoneAt = -Infinity;

/** One phone = one gun (p = 0 for player 1, 1 for player 2). */
function gunLink(code: string, p: number, statusId: string) {
  /** Elevation of the phone when "Κέντρο" was pressed (left/right is zeroed on the phone). */
  let elev0 = 0;
  let lastElev = 0;
  // Vertical range a bit smaller: the screen is wider than tall.
  const aimFrom = (right: number, elev: number) => game.setAim(right / range, (elev - elev0) / (range * 0.62), p);
  const link: PhoneLink = new PhoneLink(code, {
    game: "shooter",
    onSwing: () => {},
    onToss: () => {},
    onStatus: (_text, ok) => {
      const el = $(statusId);
      el.textContent = ok
        ? `${p ? "Παίκτης 2" : "Το κινητό"} συνδέθηκε ✓ Σημάδεψε τη μέση της οθόνης και πάτα «🎯 Κέντρο».`
        : p ? "Περιμένω το κινητό του Παίκτη 2…" : "Περιμένω το κινητό…";
      el.className = `status ${ok ? "ok" : ""}`;
      if (p === 1) onPlayer2(ok);
      else $("join").classList.toggle("connected", ok);
    },
    onRaw: (m: RawMsg) => {
      if (!m.zone) return;
      if (p === 0) lastPhoneAt = performance.now();
      lastElev = m.zone.elev;
      aimFrom(m.zone.right, m.zone.elev);
    },
    onFire: (m) => {
      aimFrom(m.right, m.elev);
      trigger(p);
    },
    onReload: () => game.reload(p),
    onCalibrate: () => {
      elev0 = lastElev;
      game.setAim(0, 0, p);
      log(`Π${p + 1}: κέντρο στόχευσης ✓`);
    },
  });
  return link;
}
const phone = gunLink(room, 0, "status");
const phone2 = gunLink(room2, 1, "status2");

/** Player 2 joined (or left): two guns and harder enemies from now on. */
function onPlayer2(ok: boolean) {
  if (ok && !game.coop) {
    game.coop = true;
    log("Παίκτης 2 μπήκε: πιο δύσκολο!");
  } else if (!ok && game.state !== "play") game.coop = false;
  $("coop-note").classList.toggle("hidden", !game.coop);
}

/** Fire, or press the menu's button if the menu is showing. */
function trigger(p = 0) {
  if (game.state === "play") return game.fire(p);
  if (!$("menu").classList.contains("hidden") && performance.now() - menuShownAt > 900) $("play").click();
}

setInterval(() => {
  const rtt = phone.rtt;
  if (phone2.connected && isFinite(phone2.rtt)) return ($("ping").textContent = `ping ${Math.round(rtt)} / ${Math.round(phone2.rtt)} ms`);
  $("ping").textContent = isFinite(rtt) ? `ping ${Math.round(rtt)} ms` : "ping: –";
}, 500);

game.onHurt = () => {
  phone.send({ type: "vibrate", ms: 300 });
  if (game.coop) phone2.send({ type: "vibrate", ms: 300 });
};
game.onKill = () => phone.send({ type: "vibrate", ms: 40 });

// ---------- Screens: title → briefing → mission → result … ----------
let level = (localStorage.getItem("shooter-level") as Level | null) ?? "normal";
let menuShownAt = 0;
let next: () => void = () => {};
const para = (lines: string[]) => lines.map((l) => `<p>${l}</p>`).join("");

function showMenu(opts: { title: string; story?: string[]; result?: string; button: string; options?: boolean; action: () => void }) {
  $("menu-title").textContent = opts.title;
  $("story").innerHTML = opts.story ? para(opts.story) : "";
  const res = $("result");
  res.innerHTML = opts.result ?? "";
  res.classList.toggle("hidden", !opts.result);
  $("opts").classList.toggle("hidden", !opts.options);
  $("help").classList.toggle("hidden", !opts.options);
  $("play").textContent = opts.button;
  $("menu").classList.remove("hidden");
  $("wrap").classList.remove("playing");
  menuShownAt = performance.now();
  next = opts.action;
}
$("play").addEventListener("click", () => {
  game.sfx.unlock();
  next();
});

function titleScreen() {
  game.toMenu();
  game.sfx.startMusic();
  const best = Number(localStorage.getItem("shooter-best") ?? 0);
  showMenu({
    title: `🎯 ${STORY.title}`,
    story: STORY.intro,
    result: best ? `Ρεκόρ: <b>${best}</b>` : undefined,
    button: "Ξεκίνα ▶",
    options: true,
    action: () => briefing(0),
  });
}

function briefing(i: number) {
  const m = MISSIONS[i];
  showMenu({ title: `Αποστολή ${i + 1}: ${m.title}`, story: m.brief, button: "Πάμε! ▶", action: () => play(i) });
}

function play(i: number) {
  game.coop = phone2.connected;
  $("coop-note").classList.toggle("hidden", !game.coop);
  $("menu").classList.add("hidden");
  $("wrap").classList.add("playing");
  game.startMission(i, level);
}

const stars = (n: number) => `<div class="stars">${"★".repeat(n)}${"☆".repeat(3 - n)}</div>`;
function summary(r: MissionResult) {
  const acc = r.shots ? Math.round((100 * r.hits) / r.shots) : 0;
  const hostages = r.saved || r.lost ? ` · όμηροι: σώθηκαν <b>${r.saved}</b>${r.lost ? `, χτυπήθηκαν <b>${r.lost}</b>` : ""}` : "";
  const each =
    r.players.length > 1
      ? "<br />" +
        r.players
          .map((p, i) => `<span style="color:${PLAYER_COLORS[i]}">Π${i + 1}: <b>${p.points}</b> πόντοι · ${p.kills} ρομπότ · ευστοχία ${p.shots ? Math.round((100 * p.hits) / p.shots) : 0}%</span>`)
          .join("<br />")
      : "";
  return `${stars(r.stars)}Πόντοι αποστολής <b>${r.score}</b> · σύνολο <b>${r.total}</b><br />Ρομπότ <b>${r.kills}</b> · ευστοχία <b>${acc}%</b> · χτυπήματα που δέχτηκες <b>${r.damage}</b>${hostages}${each}`;
}

game.onMissionDone = (r) => {
  log(`αποστολή ${r.mission + 1}: ${r.score} πόντοι`);
  setTimeout(() => {
    showMenu({ title: `✅ ${MISSIONS[r.mission].title}: εξουδετερώθηκε`, result: summary(r), button: "Επόμενη αποστολή ▶", action: () => briefing(r.mission + 1) });
  }, 900);
};
game.onFailed = (r) => {
  setTimeout(() => {
    showMenu({
      title: "❌ Η αποστολή απέτυχε",
      story: ["📻 «Γεράκι, σε χτύπησαν πολύ. Γύρνα πίσω και ξαναδοκίμασε από την αρχή της αποστολής.»"],
      result: summary(r),
      button: "Ξαναδοκίμασε ▶",
      action: () => play(r.mission),
    });
  }, 1200);
};
game.onVictory = (r) => {
  setTimeout(() => {
    const best = Number(localStorage.getItem("shooter-best") ?? 0);
    showMenu({
      title: r.total >= best ? "🏆 Αποστολή εξετελέσθη! Νέο ρεκόρ!" : "🏆 Αποστολή εξετελέσθη!",
      story: STORY.ending,
      result: summary(r),
      button: "Από την αρχή ▶",
      action: titleScreen,
    });
    game.sfx.startMusic();
  }, 2500);
};

// ---------- Options ----------
const pick = (id: string, v: string) => $(id).querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.v === v));
pick("opt-level", level);
pick("opt-aim", String(range));
for (const [id, set] of [
  ["opt-level", (v: string) => localStorage.setItem("shooter-level", (level = v as Level))],
  ["opt-aim", (v: string) => localStorage.setItem("shooter-aim", String((range = Number(v))))],
] as const) {
  $(id).addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest("button");
    if (!b) return;
    pick(id, b.dataset.v!);
    set(b.dataset.v!);
  });
}

// ---------- Mouse / keyboard (no phone) ----------
const wrap = $("wrap");
wrap.addEventListener("mousemove", (e) => {
  if (performance.now() - lastPhoneAt < 1500) return; // the phone is aiming
  const r = $("world").getBoundingClientRect();
  game.setAim(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2);
});
wrap.addEventListener("mousedown", (e) => {
  if (game.state !== "play" || (e.target as HTMLElement).closest("button")) return;
  e.preventDefault();
  if (e.button === 2) game.reload();
  else if (e.button === 0) game.fire();
});
wrap.addEventListener("contextmenu", (e) => e.preventDefault());
window.addEventListener("keydown", (e) => {
  game.sfx.unlock();
  if (e.repeat) return;
  if (e.key.toLowerCase() === "r") game.reload();
  if (e.key === " " || e.key === "Enter") {
    e.preventDefault();
    trigger();
  }
  if (e.key.toLowerCase() === "m") showMute(game.sfx.toggleMute());
});

// ---------- Sound ----------
window.addEventListener("pointerdown", () => game.sfx.unlock());
const showMute = (m = game.sfx.muted) => ($("mute").textContent = m ? "🔇 Χωρίς ήχο" : "🔊 Ήχος");
showMute();
$("mute").addEventListener("click", () => showMute(game.sfx.toggleMute()));
setInterval(() => {
  $("sound-hint").textContent = !game.sfx.muted && !game.sfx.ready ? "κάνε ένα κλικ στη σελίδα για να ακούγεται ο ήχος" : "";
}, 500);

// ---------- Full screen ----------
const stage = $("stage");
function toggleFullscreen() {
  if (document.fullscreenElement) void document.exitFullscreen();
  else void stage.requestFullscreen?.().catch((e) => log(`πλήρης οθόνη: ${e}`));
}
$("fullscreen").addEventListener("click", toggleFullscreen);
$("fs-exit").addEventListener("click", toggleFullscreen);
stage.addEventListener("dblclick", (e) => {
  if (game.state === "play" || (e.target as HTMLElement).closest("button")) return;
  toggleFullscreen();
});
document.addEventListener("fullscreenchange", () => {
  $("fullscreen").textContent = document.fullscreenElement ? "⛶ Έξοδος από πλήρη οθόνη" : "⛶ Πλήρης οθόνη";
});

// ---------- Loop ----------
function frame() {
  game.frame(performance.now());
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
titleScreen();
log(`έκδοση ${VERSION}, δωμάτιο ${room}`);
