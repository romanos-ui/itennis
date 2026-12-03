import QRCode from "qrcode";
import { VERSION } from "../config";
import { log } from "../shared/log";
import type { RawMsg, SwingMsg } from "../shared/protocol";
import { makeRoomCode } from "../shared/room";
import { PhoneLink } from "../game/link";
import { SwordGame, type Level, type Slash, type Theme } from "./game";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

$("version").textContent = `v${VERSION}`;
const room = makeRoomCode();
$("room").textContent = room;

// ---------- Phone link (same QR / relay as the tennis) ----------
function controllerUrl(): string {
  const url = new URL("../controller/", location.href);
  url.search = `?room=${room}`;
  if ((url.hostname === "localhost" || url.hostname === "127.0.0.1") && __LAN_IP__) url.hostname = __LAN_IP__;
  return url.toString();
}
const ctrlUrl = controllerUrl();
$<HTMLAnchorElement>("url").href = ctrlUrl;
$("url").textContent = ctrlUrl;
QRCode.toCanvas($<HTMLCanvasElement>("qr"), ctrlUrl, { width: 256, margin: 2 });

const game = new SwordGame($<HTMLCanvasElement>("world"), $<HTMLCanvasElement>("hud"));
(window as unknown as { sword: SwordGame }).sword = game; // for the console / tests

/** Forehand = blade going right → left (⬅), backhand = left → right (➡), overhead = top → down (⬇). */
const SLASH: Record<SwingMsg["side"], Slash> = { forehand: "left", backhand: "right", overhead: "down" };

let phoneGuardUntil = 0;
let keyGuard = false;
const phone = new PhoneLink(room, {
  game: "sword",
  onSwing: (ev) => onSwing(ev.side, ev.power),
  onToss: () => {},
  onStatus: (_text, ok) => {
    const el = $("status");
    el.textContent = ok ? "Το κινητό συνδέθηκε ✓ Πάτα «Calibrate» κρατώντας το μπροστά σου." : "Περιμένω το κινητό…";
    el.className = `status ${ok ? "ok" : ""}`;
    $("join").classList.toggle("connected", ok);
  },
  onRaw: (m: RawMsg) => {
    if (!m.zone) return;
    game.aim = { right: m.zone.right, elev: m.zone.elev };
    // Block: racket raised high and held (nearly) still.
    const r = m.rotationRate;
    if (m.zone.zone === "high" && Math.hypot(r.alpha, r.beta, r.gamma) < 160) phoneGuardUntil = performance.now() + 150;
  },
});

function onSwing(side: SwingMsg["side"], power: number) {
  if (game.state !== "play") {
    if (!$("menu").classList.contains("hidden")) start();
    return;
  }
  game.slash(SLASH[side], power);
}

setInterval(() => {
  const rtt = phone.rtt;
  $("ping").textContent = isFinite(rtt) ? `ping ${Math.round(rtt)} ms` : "ping: –";
}, 500);

game.onHurt = () => phone.send({ type: "vibrate", ms: 250 });
game.onKill = () => phone.send({ type: "vibrate", ms: 40 });
game.onOver = (r) => {
  log(`τέλος: σκορ ${Math.round(r.score)}, ${r.meters} m, ${r.kills} εχθροί`);
  setTimeout(() => {
    $("menu-title").textContent = r.newBest ? "🏆 Νέο ρεκόρ!" : "Τέλος!";
    const res = $("result");
    res.innerHTML = `Σκορ <b>${Math.round(r.score)}</b> · ${r.meters} μέτρα · ${r.kills} κακοί<br />Ρεκόρ: <b>${Math.round(r.best)}</b>`;
    res.classList.remove("hidden");
    $("play").textContent = "Ξανά ▶";
    $("menu").classList.remove("hidden");
    game.sfx.startMusic();
  }, 1500);
};

// ---------- Menu ----------
let theme = (localStorage.getItem("sword-theme") as Theme | null) ?? "sword";
let level = (localStorage.getItem("sword-level") as Level | null) ?? "normal";
const pick = (id: string, v: string) => $(id).querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.v === v));
pick("opt-theme", theme);
pick("opt-level", level);
for (const [id, set] of [
  ["opt-theme", (v: string) => localStorage.setItem("sword-theme", (theme = v as Theme))],
  ["opt-level", (v: string) => localStorage.setItem("sword-level", (level = v as Level))],
] as const) {
  $(id).addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest("button");
    if (!b) return;
    pick(id, b.dataset.v!);
    set(b.dataset.v!);
  });
}
function start() {
  $("menu").classList.add("hidden");
  game.start(theme, level);
}
$("play").addEventListener("click", start);

// ---------- Keyboard ----------
window.addEventListener("keydown", (e) => {
  game.sfx.unlock();
  if (e.key === " ") {
    e.preventDefault();
    keyGuard = true;
    return;
  }
  if (e.repeat) return;
  const map: Record<string, SwingMsg["side"]> = { ArrowLeft: "forehand", ArrowRight: "backhand", ArrowDown: "overhead" };
  if (map[e.key]) {
    e.preventDefault();
    onSwing(map[e.key], 0.7);
  }
  if (e.key.toLowerCase() === "m") showMute(game.sfx.toggleMute());
});
window.addEventListener("keyup", (e) => {
  if (e.key === " ") keyGuard = false;
});

// ---------- Sound ----------
window.addEventListener("pointerdown", () => game.sfx.unlock());
game.sfx.startMusic();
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
  if (!(e.target as HTMLElement).closest("button")) toggleFullscreen();
});
document.addEventListener("fullscreenchange", () => {
  $("fullscreen").textContent = document.fullscreenElement ? "⛶ Έξοδος από πλήρη οθόνη" : "⛶ Πλήρης οθόνη";
});

// ---------- Loop ----------
function frame() {
  const now = performance.now();
  game.guard = keyGuard || now < phoneGuardUntil;
  game.frame(now);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
log(`έκδοση ${VERSION}, δωμάτιο ${room}`);

