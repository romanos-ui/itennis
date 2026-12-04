import Peer, { type DataConnection } from "peerjs";
import { CONFIG, VERSION } from "../config";
import { log, watchIce } from "../shared/log";
import type { CalibrateMsg, ControllerToGame, GameKind, GameToController, RawMsg, SwingMsg, Vec3 } from "../shared/protocol";
import { normalizeRoom, peerIdForRoom, peerOptions } from "../shared/room";
import { makeRelay, type RelayLike } from "../shared/relay";
import { SwingDetector } from "./swing";
import { BodyMove } from "./body";
import { GunAim } from "./aim";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const startBtn = $<HTMLButtonElement>("start");
const calBtn = $<HTMLButtonElement>("calibrate");
const hint = $("hint");
const live = $("live");

function setStatus(text: string, kind: "" | "ok" | "err" = "") {
  // While the relay carries the data, WebRTC retry errors are only logged.
  if (kind !== "ok" && relayLinked && !text.includes("άδεια")) return;
  const el = $("status");
  el.textContent = text;
  el.className = `status ${kind}`;
}

// ---------- Room code ----------
let room = normalizeRoom(new URLSearchParams(location.search).get("room") ?? "");
log(`έκδοση ${VERSION}, δωμάτιο ${room || "–"}`);
if (!room) {
  $("room-form").hidden = false;
  setStatus("Γράψε τον κωδικό που δείχνει η οθόνη");
} else {
  setStatus(`Δωμάτιο ${room}`);
}

if (!window.isSecureContext) {
  setStatus("Η σελίδα πρέπει να ανοίξει με https:// για να δουλέψουν οι αισθητήρες.", "err");
}

// ---------- Sensor state ----------
const state = {
  rotationRate: { alpha: 0, beta: 0, gamma: 0 },
  acceleration: null as Vec3 | null,
  accelerationIncludingGravity: null as Vec3 | null,
  orientation: { alpha: 0, beta: 0, gamma: 0 },
  motionInterval: 0,
  motionEvents: 0,
  motionHz: 0,
  gotMotion: false,
};

const vec = (v: DeviceMotionEventAcceleration | null): Vec3 | null =>
  v && v.x != null ? { x: v.x, y: v.y ?? 0, z: v.z ?? 0 } : null;

function onMotion(e: DeviceMotionEvent) {
  state.gotMotion = true;
  state.motionEvents++;
  const r = e.rotationRate;
  if (r) state.rotationRate = { alpha: r.alpha ?? 0, beta: r.beta ?? 0, gamma: r.gamma ?? 0 };
  state.acceleration = vec(e.acceleration);
  state.accelerationIncludingGravity = vec(e.accelerationIncludingGravity);
  state.motionInterval = e.interval;

  const now = performance.now();
  const rot = state.rotationRate;
  body.update(now, state.acceleration, state.orientation, Math.hypot(rot.alpha, rot.beta, rot.gamma), gSign);
  const ev = detector.update({ t: now, rate: state.rotationRate, orientation: state.orientation, up: gravityUp(e) });
  if (game === "shooter") checkFlick(now, Math.hypot(rot.alpha, rot.beta, rot.gamma));
  else if (ev) onSwing(ev);
}

// ---------- Swing / serve detection ----------
// iPhones report the accelerometer with the opposite sign to Android.
const gSign = /iPhone|iPad|iPod/.test(navigator.userAgent) ? -1 : 1;
let gLow: [number, number, number] | null = null;
/** Unit "up" vector in phone axes from gravity (accel with gravity minus the user's own accel). */
function gravityUp(e: DeviceMotionEvent): [number, number, number] | undefined {
  const g = e.accelerationIncludingGravity;
  if (!g || g.x == null || g.y == null || g.z == null) return undefined;
  const a = e.acceleration;
  let v: [number, number, number];
  if (a && a.x != null && a.y != null && a.z != null) v = [g.x - a.x, g.y - (a.y ?? 0), g.z - (a.z ?? 0)];
  else {
    // No separate user acceleration: smooth the raw reading instead.
    const raw: [number, number, number] = [g.x, g.y, g.z];
    gLow = gLow ? (gLow.map((p, i) => p + 0.1 * (raw[i] - p)) as [number, number, number]) : raw;
    v = gLow;
  }
  const n = Math.hypot(...v);
  if (n < 3) return undefined;
  return [(gSign * v[0]) / n, (gSign * v[1]) / n, (gSign * v[2]) / n];
}
const detector = new SwingDetector();
const body = new BodyMove();
let bodyOn = localStorage.getItem("itennis-body") !== "0";
let lastSwingText = "";
function onSwing(ev: SwingMsg) {
  send(ev);
  const ms = CONFIG.vibrateMinMs + ev.power * (CONFIG.vibrateMaxMs - CONFIG.vibrateMinMs);
  navigator.vibrate?.(Math.round(ms));
  const pct = Math.round(ev.power * 100);
  const name = ev.side === "forehand" ? "FOREHAND" : ev.side === "backhand" ? "BACKHAND" : "ΑΠΟ ΨΗΛΑ";
  lastSwingText = `${name} ${pct}% · ύψος ${ev.verticalAngle}°`;
  log(lastSwingText);
  const el = $("swing");
  el.textContent = lastSwingText;
  el.classList.remove("flash");
  void el.offsetWidth; // restart the CSS animation
  el.classList.add("flash");
}

const gunAim = new GunAim();
function onOrientation(e: DeviceOrientationEvent) {
  state.orientation = { alpha: e.alpha ?? 0, beta: e.beta ?? 0, gamma: e.gamma ?? 0 };
  gunAim.update(state.orientation.alpha, state.orientation.beta, performance.now());
}

setInterval(() => {
  state.motionHz = state.motionEvents;
  state.motionEvents = 0;
}, 1000);

// iOS 13+ exposes requestPermission(); other browsers grant access directly.
type PermissionFn = () => Promise<"granted" | "denied">;
async function requestSensorPermission(): Promise<boolean> {
  const dm = DeviceMotionEvent as unknown as { requestPermission?: PermissionFn };
  const dor = DeviceOrientationEvent as unknown as { requestPermission?: PermissionFn };
  try {
    // Fire both requests in the same tap (iOS shows a single "Motion & Orientation" prompt).
    const results = await Promise.all([
      typeof dm.requestPermission === "function" ? dm.requestPermission() : "granted",
      typeof dor.requestPermission === "function" ? dor.requestPermission() : "granted",
    ]);
    return results.every((r) => r === "granted");
  } catch (err) {
    console.error(err);
    return false;
  }
}

// ---------- Screen: wake lock + landscape ----------
let wakeLock: { release(): Promise<void> } | null = null;
async function keepAwake() {
  try {
    const wl = (navigator as unknown as { wakeLock?: { request(t: "screen"): Promise<{ release(): Promise<void> }> } }).wakeLock;
    if (wl) wakeLock = await wl.request("screen");
  } catch (err) {
    console.warn("wake lock failed", err);
  }
}
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && wakeLock) keepAwake();
});

async function lockLandscape() {
  // Android Chrome needs fullscreen before it allows an orientation lock. iOS supports neither.
  try {
    if (document.documentElement.requestFullscreen && !document.fullscreenElement) {
      await document.documentElement.requestFullscreen({ navigationUI: "hide" });
    }
    const o = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
    await o.lock?.("landscape");
  } catch (err) {
    console.warn("orientation lock not available", err);
  }
}

// ---------- Connection ----------
let conn: DataConnection | null = null;
let peer: Peer | null = null;

// Fallback relay: starts if there's no direct link after CONFIG.directTimeoutMs.
let relay: RelayLike | null = null;
let relayLinked = false;
function startRelay() {
  if (relay || !room) return;
  log("δεν βρέθηκε απευθείας δρόμος, δοκιμάζω relay");
  relay = makeRelay(room, "phone", (m) => {
    const msg = m as GameToController;
    if (!relayLinked && !conn?.open) {
      relayLinked = true;
      log("συνδέθηκε με την οθόνη μέσω relay ✓");
      setStatus(`Συνδέθηκε με την οθόνη ${room} ✓ (relay)`, "ok");
    }
    handleGameMsg(msg);
  });
  relay.start();
  // Announce ourselves so the screen notices us even before sensor data starts.
  const hello = setInterval(() => {
    if (conn?.open) return clearInterval(hello);
    relay?.send({ type: "hello", userAgent: navigator.userAgent });
    if (relayLinked) clearInterval(hello);
  }, 1000);
}

function send(msg: ControllerToGame) {
  if (conn?.open) conn.send(msg);
  else relay?.send(msg);
}

function connect() {
  setTimeout(() => {
    if (!conn?.open) startRelay();
  }, CONFIG.directTimeoutMs);
  if (!peer) {
    peer = new Peer(peerOptions());
    log("σύνδεση στον server του PeerJS…");
    peer.on("open", () => {
      log("server PeerJS OK");
      openConnection();
    });
    peer.on("disconnected", () => setTimeout(() => peer && !peer.destroyed && peer.reconnect(), 1000));
    peer.on("error", (err) => {
      console.error(err);
      log(`σφάλμα: ${err.type}`);
      if (err.type === "peer-unavailable") setStatus(`Δεν βρέθηκε η οθόνη με κωδικό ${room}. Είναι ανοιχτή;`, "err");
      else setStatus(`Σφάλμα σύνδεσης: ${err.type}`, "err");
      retryLater();
    });
  } else if (peer.open) {
    openConnection();
  }
}

let retryTimer = 0;
function retryLater() {
  clearTimeout(retryTimer);
  retryTimer = window.setTimeout(() => {
    if (!conn?.open) connect();
  }, 3000);
}

function openConnection() {
  setStatus(`Σύνδεση με την οθόνη ${room}…`);
  conn?.close();
  const c = peer!.connect(peerIdForRoom(room), {
serialization: "json", reliable: true });
  conn = c;
  log(`σύνδεση με την οθόνη ${room}…`);
  watchIce(c.peerConnection);
  const timeout = setTimeout(() => {
    if (c.open || conn !== c) return;
    log("η οθόνη δεν απάντησε σε 10s, ξαναδοκιμάζω");
    setStatus("Η οθόνη δεν απαντάει. Ξαναδοκιμάζω…", "err");
    retryLater();
  }, 10000);
  c.on("open", () => {
    clearTimeout(timeout);
    log("συνδέθηκε με την οθόνη ✓");
    setStatus(`Συνδέθηκε με την οθόνη ${room} ✓`, "ok");
    send({ type: "hello", userAgent: navigator.userAgent });
  });
  c.on("data", (d) => {
    const msg = d as GameToController;
    handleGameMsg(msg);
  });
  c.on("close", () => {
    if (conn !== c) return;
    setStatus("Η σύνδεση χάθηκε. Ξαναδοκιμάζω…", "err");
    retryLater();
  });
}

// ---------- Sending raw frames ----------
function startStreaming() {
  setInterval(() => {
    const msg: RawMsg = {
      type: "raw",
      t: performance.now(),
      rotationRate: state.rotationRate,
      acceleration: state.acceleration,
      accelerationIncludingGravity: state.accelerationIncludingGravity,
      orientation: state.orientation,
      zone:
        game === "shooter"
          ? // The gun: smoothed, to 0.1° (whole degrees made the crosshair jump in steps).
            { zone: detector.zone, right: Math.round(gunAim.right * 10) / 10, elev: Math.round(gunAim.elev * 10) / 10 }
          : { zone: detector.zone, right: Math.round(detector.right), elev: Math.round(detector.elev) },
      motionInterval: state.motionInterval,
      motionHz: state.motionHz,
    };
    send(msg);
  }, 1000 / CONFIG.rawSendHz);

  setInterval(() => {
    const r = state.rotationRate, o = state.orientation;
    live.textContent =
      `rotationRate  α ${r.alpha.toFixed(0).padStart(5)}  β ${r.beta.toFixed(0).padStart(5)}  γ ${r.gamma.toFixed(0).padStart(5)} °/s\n` +
      `orientation   α ${o.alpha.toFixed(0).padStart(5)}  β ${o.beta.toFixed(0).padStart(5)}  γ ${o.gamma.toFixed(0).padStart(5)} °\n` +
      `αισθητήρας ${state.motionHz} Hz`;
  }, 100);
}

// ---------- Buttons ----------
startBtn.addEventListener("click", async () => {
  if (!room) {
    room = normalizeRoom($<HTMLInputElement>("room-input").value);
    if (!room) return setStatus("Γράψε πρώτα τον κωδικό", "err");
    $("room-form").hidden = true;
  }
  startBtn.disabled = true;
  log("πατήθηκε Έναρξη");

  // Must be called directly from the tap, before any other await, for iOS to show the prompt.
  const granted = await requestSensorPermission();
  if (!granted) {
    startBtn.disabled = false;
    setStatus("Δεν δόθηκε άδεια για τους αισθητήρες. Κλείσε και ξανάνοιξε τη σελίδα και πάτα «Επιτρέπεται».", "err");
    return;
  }

  log("άδεια αισθητήρων OK");
  window.addEventListener("devicemotion", onMotion);
  window.addEventListener("deviceorientation", onOrientation);
  // The gun is held like a TV remote: stay in portrait for it.
  if (game !== "shooter") lockLandscape();
  keepAwake();
  if (!peer) connect();
  startStreaming();

  startBtn.hidden = true;
  calBtn.hidden = false;
  $("toss").hidden = false;
  $("pad-wrap").hidden = false;
  $("body-wrap").hidden = false;
  $("gun-wrap").hidden = false;
  live.hidden = false;
  hint.textContent =
    game === "shooter"
      ? "Σημάδεψε το κέντρο της οθόνης και πάτα «🎯 Κέντρο». Πάτα ξανά όποτε το σημάδι φεύγει."
      : "Κράτα το κινητό σαν ρακέτα, σε ουδέτερη θέση, και πάτα «Calibrate».";

  setTimeout(() => {
    log(state.gotMotion ? `αισθητήρες OK (${state.motionHz} Hz)` : "κανένα δεδομένο κίνησης");
    if (!state.gotMotion) setStatus("Δεν έρχονται δεδομένα κίνησης από αυτή τη συσκευή/browser.", "err");
  }, 2000);
});

calBtn.addEventListener("click", () => {
  const msg: CalibrateMsg = { type: "calibrate", orientation: { ...state.orientation } };
  detector.setCalibration(state.orientation);
  gunAim.center();
  body.calibrate(state.orientation);
  send(msg);
  navigator.vibrate?.(40);
  hint.textContent = "Έγινε calibrate ✓ (μπορείς να το ξαναπατήσεις όποτε θέλεις)";
});

// Connect to the screen as soon as the page opens (sensors start only after "Έναρξη").
if (room) connect();

function handleGameMsg(msg: GameToController) {
  if (msg.type === "ping") send({ type: "pong", t: msg.t, phoneT: performance.now() });
  else if (msg.type === "vibrate") navigator.vibrate?.(msg.ms);
  else if (msg.type === "welcome" && msg.game) setGame(msg.game);
}

// ---------- Which game: the buttons differ ----------
let game: GameKind = "tennis";
function setGame(g: GameKind) {
  if (g === game) return;
  game = g;
  document.body.dataset.game = g;
  log(g === "sword" ? "παιχνίδι: σπαθί" : g === "shooter" ? "παιχνίδι: όπλο" : "παιχνίδι: τένις");
  document.title = g === "sword" ? "Σπαθί · κινητό" : g === "shooter" ? "Όπλο · κινητό" : "iTennis · Ρακέτα";
  if (g === "shooter") {
    calBtn.textContent = "🎯 Κέντρο";
    if (calBtn.hidden) hint.textContent = "Πάτα «Έναρξη» και μετά κράτα το κινητό σαν τηλεκοντρόλ, με την πάνω άκρη προς την οθόνη.";
  }
}

// ---------- Shooter: trigger, reload, flick ----------
let lastFireAt = -Infinity;
let flickUntil = 0;
function fire() {
  const t = performance.now();
  lastFireAt = t;
  const a = gunAim.before(t, CONFIG.shooter.fireLookbackMs);
  send({ type: "fire", t, right: Math.round(a.right * 10) / 10, elev: Math.round(a.elev * 10) / 10 });
  navigator.vibrate?.(25);
}
function reload() {
  send({ type: "reload" });
  navigator.vibrate?.([30, 60, 30]);
}
/** A quick flick of the wrist (fast spin) reloads, like snapping a new clip in. */
function checkFlick(t: number, rate: number) {
  if (rate < CONFIG.shooter.flickRate || t < flickUntil || t - lastFireAt < 250) return;
  flickUntil = t + CONFIG.shooter.flickCooldownMs;
  reload();
}
$("fire").addEventListener("pointerdown", (e) => {
  e.preventDefault();
  fire();
  $("fire").classList.add("down");
});
for (const ev of ["pointerup", "pointercancel", "pointerleave"]) $("fire").addEventListener(ev, () => $("fire").classList.remove("down"));
$("reload").addEventListener("pointerdown", (e) => {
  e.preventDefault();
  reload();
});

// ---------- Serve: tap to toss, then swing ----------
$("toss").addEventListener("pointerdown", () => {
  const t = performance.now();
  detector.toss(t);
  send({ type: "toss", t });
  navigator.vibrate?.(15);
});
setInterval(() => {
  if (game === "shooter") {
    const r = Math.round(gunAim.right), el = Math.round(gunAim.elev);
    $("ready").textContent = `στόχευση: ${r >= 0 ? "δεξιά" : "αριστερά"} ${Math.abs(r)}° · ${el >= 0 ? "πάνω" : "κάτω"} ${Math.abs(el)}°`;
    return;
  }
  if (game === "sword") {
    const swordNames = { left: "◀ ΑΡΙΣΤΕΡΑ: κόψε ➡", center: "● ΚΕΝΤΡΟ", right: "ΔΕΞΙΑ ▶: κόψε ⬅", high: "🛡️ ΑΜΥΝΑ (ή κόψε ⬇)" };
    $("ready").textContent = swordNames[detector.zone];
    return;
  }
  const names = { left: "◀ ΑΡΙΣΤΕΡΑ (backhand)", center: "● ΚΕΝΤΡΟ", right: "ΔΕΞΙΑ (forehand) ▶", high: "▲ ΨΗΛΑ (σερβίς / καρφί)" };
  $("ready").textContent = detector.overheadReady(performance.now())
    ? "⬆ Έτοιμο για σερβίς / καρφί: χτύπα προς τα κάτω!"
    : `θέση: ${names[detector.zone]}`;
}, 100);


// ---------- Running: thumb strip ----------
// Drag left/right from where the thumb first touched; let go = stand still.
const pad = $("pad");
const knob = $("knob");
let flip = localStorage.getItem("itennis-pad-flip") === "1";
let moveX = 0;
let sentX = 0;
let sentY = 0;
let sentAt = 0;
let padStart = 0;
const PAD_RANGE = 70; // px of drag for full speed
function setMove(x: number) {
  moveX = Math.max(-1, Math.min(1, x));
  if (Math.abs(moveX) < 0.12) moveX = 0;
  knob.style.transform = `translateX(${moveX * (pad.clientWidth / 2 - 40)}px)`;
  pushMove();
}
function pushMove(force = false) {
  const now = performance.now();
  // Thumb on the strip wins; otherwise small movements of the phone (if switched on).
  const useBody = bodyOn && !pad.classList.contains("active");
  const raw = useBody ? body.x : moveX;
  const x = Math.round((flip ? -raw : raw) * 100) / 100;
  const y = useBody ? Math.round(body.y * 100) / 100 : 0;
  const same = x === sentX && y === sentY;
  if (!force) {
    if (same && ((x === 0 && y === 0) || now - sentAt < 250)) return;
    if (!same && now - sentAt < 33) return; // at most ~30 a second; the timer sends the rest
  }
  send({ type: "move", x, y });
  sentX = x;
  sentY = y;
  sentAt = now;
  const arrows = `${y > 0 ? "⬆ μπροστά " : y < 0 ? "⬇ πίσω " : ""}${x > 0 ? "➡ δεξιά" : x < 0 ? "⬅ αριστερά" : ""}`;
  $("body-ind").textContent = arrows || (bodyOn ? "στέκεσαι" : "");
}
// Keep a held direction alive (the screen stops you if it hears nothing for a second).
setInterval(() => pushMove(), 40);
pad.addEventListener("pointerdown", (e) => {
  pad.setPointerCapture(e.pointerId);
  pad.classList.add("active");
  padStart = e.clientX;
});
pad.addEventListener("pointermove", (e) => {
  if (!pad.classList.contains("active")) return;
  setMove((e.clientX - padStart) / PAD_RANGE);
});
const padUp = () => {
  pad.classList.remove("active");
  setMove(0);
  pushMove(true);
};
pad.addEventListener("pointerup", padUp);
pad.addEventListener("pointercancel", padUp);
$("pad-flip").addEventListener("click", () => {
  flip = !flip;
  localStorage.setItem("itennis-pad-flip", flip ? "1" : "0");
  navigator.vibrate?.(20);
  log(flip ? "αντίχειρας: αντίστροφα" : "αντίχειρας: κανονικά");
});

const bodyBtn = $("body-toggle");
const showBody = () => (bodyBtn.textContent = bodyOn ? "🚶 Κίνηση με το σώμα: ΝΑΙ" : "🚶 Κίνηση με το σώμα: ΟΧΙ");
showBody();
bodyBtn.addEventListener("click", () => {
  bodyOn = !bodyOn;
  localStorage.setItem("itennis-body", bodyOn ? "1" : "0");
  showBody();
  log(bodyOn ? "κίνηση με το σώμα: ναι" : "κίνηση με το σώμα: όχι");
});
