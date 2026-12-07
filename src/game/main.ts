import Peer, { type DataConnection } from "peerjs";
import QRCode from "qrcode";
import { CONFIG, VERSION } from "../config";
import { log, watchIce } from "../shared/log";
import type { Angles, ControllerToGame, GameToController, RawMsg, SwingMsg } from "../shared/protocol";
import { drawRacket } from "./racket";
import { Tennis, type Snapshot } from "./tennis";
import { HostLink, PhoneLink } from "./link";
import { Court3D } from "./court3d";
import { initCharacterUI } from "./charui";
import { makeRoomCode, normalizeRoom, peerIdForRoom, peerOptions } from "../shared/room";
import { makeRelay, type RelayLike } from "../shared/relay";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const room = makeRoomCode();
/** Online match: this screen belongs to the friend who opened the host's link (?join=CODE). */
const joinRoom = normalizeRoom(new URLSearchParams(location.search).get("join") ?? "");
const isRemote = joinRoom.length > 0;
$("version").textContent = `v${VERSION}`;
log(`έκδοση ${VERSION}, δωμάτιο ${room}`);
$("room").textContent = room;

// ---------- Controller URL + QR ----------
function controllerUrl(forRoom = room): string {
  const url = new URL(`../controller/?room=${forRoom}`, location.href);
  url.search = `?room=${forRoom}`;
  // On https://localhost the phone can't reach "localhost", so use the LAN IP instead.
  if ((url.hostname === "localhost" || url.hostname === "127.0.0.1") && __LAN_IP__) {
    url.hostname = __LAN_IP__;
  }
  // Netlify preview/draft addresses ("something--site.netlify.app") are private and the
  // phone can't open them, so always send the phone to the main site address.
  const preview = url.hostname.match(/^[^.]+--([^.]+\.netlify\.app)$/);
  if (preview) {
    url.hostname = preview[1];
    log(`προεπισκόπηση Netlify: το QR δείχνει στο ${preview[1]}`);
  }
  return url.toString();
}
const ctrlUrl = controllerUrl();
const urlEl = $<HTMLAnchorElement>("url");
urlEl.href = ctrlUrl;
urlEl.textContent = ctrlUrl;
QRCode.toCanvas($<HTMLCanvasElement>("qr"), ctrlUrl, { width: 256, margin: 2 });

function setStatus(text: string, kind: "" | "ok" | "err" = "") {
  const el = $("status");
  el.textContent = text;
  el.className = `status ${kind}`;
}

// ---------- PeerJS (WebRTC) ----------
let conn: DataConnection | null = null;
const peer = new Peer(peerIdForRoom(room), peerOptions());

log("σύνδεση στον server του PeerJS…");
peer.on("open", () => {
  log("server PeerJS OK, περιμένω το κινητό");
  setStatus("Περιμένω το κινητό…");
});
peer.on("disconnected", () => {
  // Lost the signalling server; existing phone connection keeps working, but reconnect for new joins.
  setTimeout(() => !peer.destroyed && peer.reconnect(), 1000);
});
peer.on("error", (err) => {
  console.error(err);
  log(`σφάλμα: ${err.type}`);
  if (err.type === "unavailable-id") setStatus("Ο κωδικός χρησιμοποιείται ήδη. Κάνε ανανέωση της σελίδας.", "err");
  else if (err.type === "network" || err.type === "server-error")
    setStatus("Δεν βρέθηκε ο server σηματοδότησης. Έλεγξε το ίντερνετ.", "err");
  else setStatus(`Σφάλμα: ${err.type}`, "err");
});

peer.on("connection", (c) => {
  // Only one phone in step 1: a new phone replaces the old one.
  if (conn && conn !== c) conn.close();
  conn = c;
  log("το κινητό ζητάει σύνδεση…");
  watchIce(c.peerConnection);
  c.on("open", () => {
    log("κινητό συνδέθηκε ✓");
    setStatus("Το κινητό συνδέθηκε ✓ Πάτα «Έναρξη» στο κινητό.", "ok");
    $("join").classList.add("connected");
    send({ type: "welcome", room, game: "tennis" });
  });
  c.on("data", (d) => onMessage(d as ControllerToGame));
  c.on("close", () => {
    log("η σύνδεση έκλεισε");
    if (conn !== c) return;
    conn = null;
    setStatus("Το κινητό αποσυνδέθηκε. Σκάναρε ξανά.", "err");
    $("join").classList.remove("connected");
    $("ping").textContent = "ping: –";
    pings.length = 0; uplink.length = 0; clockOffset = null; route = ""; networkRtt = NaN; latest = null;
  });
  c.on("error", (e) => {
    console.error("connection error", e);
    log(`σφάλμα σύνδεσης: ${e.type}`);
  });
});

// ---------- Fallback relay ----------
let lastRelayMsg = 0;
const relay: RelayLike = makeRelay(room, "game", (m) => {
  if (!viaRelay()) {
    log("κινητό συνδέθηκε μέσω relay ✓");
    setStatus("Το κινητό συνδέθηκε ✓ (μέσω relay)", "ok");
    $("join").classList.add("connected");
  }
  lastRelayMsg = performance.now();
  onMessage(m as ControllerToGame);
});
relay.start();
const viaRelay = () => !conn?.open && performance.now() - lastRelayMsg < 3000;

function send(msg: GameToController) {
  if (conn?.open) conn.send(msg);
  else relay.send(msg);
}

// ---------- Latency ----------
// Three numbers:
//  - ping: round trip game → phone → game, as JavaScript sees it.
//  - network: round trip measured by WebRTC itself (no JavaScript, no phone CPU).
//  - uplink: phone → game for sensor frames, the one that matters for gameplay.
//    The two clocks are lined up from the fastest ping (like NTP), then each frame's
//    send time is compared with its arrival time.
setInterval(() => send({ type: "ping", t: performance.now() }), CONFIG.pingIntervalMs);
const pings: { rtt: number; offset: number }[] = [];
let clockOffset: number | null = null; // phone clock minus game clock
const uplink: number[] = [];

function onPong(t: number, phoneT: number) {
  const now = performance.now();
  const rtt = now - t;
  pings.push({ rtt, offset: phoneT - (t + rtt / 2) });
  if (pings.length > 40) pings.shift();
  clockOffset = pings.reduce((a, b) => (b.rtt < a.rtt ? b : a)).offset;
}

const median = (xs: number[]) => {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

let route = "";
let networkRtt = NaN;
async function readRoute() {
  const pc = conn?.peerConnection;
  if (!pc) return;
  const stats = await pc.getStats();
  let pair: any = null;
  stats.forEach((s: any) => {
    if (s.type === "transport" && s.selectedCandidatePairId) pair = stats.get(s.selectedCandidatePairId);
  });
  if (!pair) stats.forEach((s: any) => {
    if (s.type === "candidate-pair" && s.nominated && s.state === "succeeded") pair = s;
  });
  if (!pair) return;
  const local = stats.get(pair.localCandidateId), remote = stats.get(pair.remoteCandidateId);
  const types = [local?.candidateType, remote?.candidateType];
  route = types.includes("relay")
    ? "μέσω relay server (αργό)"
    : types.every((t) => t === "host")
      ? "απευθείας στο WiFi"
      : "απευθείας, μέσω router (STUN)";
  networkRtt = pair.currentRoundTripTime != null ? pair.currentRoundTripTime * 1000 : NaN;
}
setInterval(readRoute, 2000);

function renderLatency() {
  const el = $("ping");
  if ((!conn?.open && !viaRelay()) || !pings.length) return;
  const rtt = median(pings.slice(-10).map((p) => p.rtt));
  const up = median(uplink);
  const parts = [
    `κινητό→οθόνη ≈ ${isNaN(up) ? "–" : Math.round(up)} ms`,
    `ping ${Math.round(rtt)} ms`,
  ];
  if (conn?.open) parts.push(`δίκτυο ${isNaN(networkRtt) ? "–" : Math.round(networkRtt)} ms`);
  if (conn?.open && route) parts.push(route);
  else if (viaRelay()) parts.push(CONFIG.relayWsUrl ? "μέσω relay (Cloudflare)" : "μέσω δημόσιου relay");
  el.textContent = parts.join(" · ");
  el.style.color = !isNaN(up) && up < 50 ? "#8f8" : "#f88";
}
setInterval(renderLatency, 250);

// ---------- Incoming data ----------
const history: { t: number; a: number; b: number; g: number; m: number }[] = [];
let recvCount = 0;
let latest: RawMsg | null = null;

function onMessage(msg: ControllerToGame) {
  switch (msg.type) {
    case "hello":
      $("device").textContent = shortUa(msg.userAgent);
      break;
    case "pong":
      onPong(msg.t, msg.phoneT);
      break;
    case "swing":
      onSwing(msg, false);
      break;
    case "move":
      if (isRemote) hostLink?.send(msg);
      else tennis.setMove(0, msg.x, msg.y ?? 0);
      break;
    case "toss": {
      if (isRemote) hostLink?.send({ type: "toss", t: toGameTime(msg.t) - hostDelay() });
      else tennis.toss(0, toGameTime(msg.t) / 1000);
      const banner = $("swing-banner");
      banner.innerHTML = "<b>🎾 Μπάλα στον αέρα…</b><span>χτύπα τώρα για σερβίς</span>";
      log("toss");
      break;
    }
    case "calibrate":
      calibration = { ...msg.orientation };
      $("cal-a").textContent = fmt(msg.orientation.alpha);
      $("cal-b").textContent = fmt(msg.orientation.beta);
      $("cal-g").textContent = fmt(msg.orientation.gamma);
      break;
    case "raw": {
      if (!latest) {
        setStatus("Το κινητό συνδέθηκε ✓", "ok");
        log("έρχονται δεδομένα αισθητήρων ✓");
      }
      recvCount++;
      if (clockOffset != null) {
        uplink.push(performance.now() - (msg.t - clockOffset));
        if (uplink.length > 120) uplink.shift();
      }
      if (latest && msg.t < latest.t) break; // unordered channel: skip frames older than what we show
      latest = msg;
      if (msg.zone && !isRemote) tennis.setAim(0, msg.zone.right, msg.zone.elev);
      const r = msg.rotationRate;
      history.push({ t: performance.now(), a: r.alpha, b: r.beta, g: r.gamma, m: Math.hypot(r.alpha, r.beta, r.gamma) });
      break;
    }
  }
}

setInterval(() => {
  $("recv-hz").textContent = String(recvCount);
  recvCount = 0;
}, 1000);

// ---------- Rendering ----------
const fmt = (v: number | null | undefined) => (v == null ? "–" : v.toFixed(1));

function renderNumbers() {
  if (!latest) return;
  const m = latest;
  $("rr-a").textContent = fmt(m.rotationRate.alpha);
  $("rr-b").textContent = fmt(m.rotationRate.beta);
  $("rr-g").textContent = fmt(m.rotationRate.gamma);
  $("acc-x").textContent = fmt(m.acceleration?.x);
  $("acc-y").textContent = fmt(m.acceleration?.y);
  $("acc-z").textContent = fmt(m.acceleration?.z);
  $("accg-x").textContent = fmt(m.accelerationIncludingGravity?.x);
  $("accg-y").textContent = fmt(m.accelerationIncludingGravity?.y);
  $("accg-z").textContent = fmt(m.accelerationIncludingGravity?.z);
  $("ori-a").textContent = fmt(m.orientation.alpha);
  $("ori-b").textContent = fmt(m.orientation.beta);
  $("ori-g").textContent = fmt(m.orientation.gamma);
  $("rr-mag").textContent = fmt(history.at(-1)?.m);
  $("motion-hz").textContent = String(Math.round(m.motionHz));
}

const graph = $<HTMLCanvasElement>("graph");
const g = graph.getContext("2d")!;

function renderGraph() {
  const w = graph.width, h = graph.height, now = performance.now();
  const span = CONFIG.graphSeconds * 1000;
  while (history.length && history[0].t < now - span) history.shift();

  g.clearRect(0, 0, w, h);
  const max = CONFIG.swing.fullPowerRate; // deg/s shown at the top/bottom edge
  const y = (v: number) => h / 2 - (v / max) * (h / 2);
  g.strokeStyle = "#ffffff22";
  g.beginPath(); g.moveTo(0, h / 2); g.lineTo(w, h / 2); g.stroke();
  // Swing threshold (applies to the white magnitude line).
  g.setLineDash([6, 6]);
  g.strokeStyle = "#ffffff88";
  g.beginPath(); g.moveTo(0, y(CONFIG.swing.startThreshold)); g.lineTo(w, y(CONFIG.swing.startThreshold)); g.stroke();
  g.setLineDash([]);
  // Swing markers at the peak time.
  while (swingMarks.length && swingMarks[0].t < now - span) swingMarks.shift();
  for (const s of swingMarks) {
    const px = w - ((now - s.t) / span) * w;
    g.strokeStyle = "#d7f34a";
    g.lineWidth = 2;
    g.beginPath(); g.moveTo(px, 0); g.lineTo(px, h); g.stroke();
    g.fillStyle = "#d7f34a";
    g.font = "12px system-ui";
    g.fillText(s.label, px + 4, 14);
  }

  const series: [keyof (typeof history)[0], string][] = [["a", "#ff6b6b"], ["b", "#4dabf7"], ["g", "#ffd43b"], ["m", "#ffffff"]];
  for (const [key, color] of series) {
    g.strokeStyle = color;
    g.lineWidth = key === "m" ? 2 : 1.5;
    g.beginPath();
    history.forEach((p, i) => {
      const px = w - ((now - p.t) / span) * w;
      const py = y(p[key]);
      i ? g.lineTo(px, py) : g.moveTo(px, py);
    });
    g.stroke();
  }
}

// ---------- Swings + racket ----------
/** A lob = steep low-to-high swing that started with the racket pointing down. */
const isLob = (ev: SwingMsg) => ev.verticalAngle >= CONFIG.hit.lobAngle && (ev.lowestElev == null || ev.lowestElev <= CONFIG.hit.lobLowElev);
let calibration: Angles = { alpha: 0, beta: 0, gamma: 0 };
const swingMarks: { t: number; label: string }[] = [];
let flashUntil = 0;

/** Phone clock → game clock (falls back to "now" until the clocks are lined up). */
const toGameTime = (phoneT: number) => (clockOffset == null ? performance.now() : phoneT - clockOffset);

function onSwing(ev: SwingMsg, local: boolean) {
  const t = local ? ev.peakTimestamp : toGameTime(ev.peakTimestamp);
  if (isRemote) hostLink?.send({ ...ev, peakTimestamp: t - hostDelay() });
  else if (!$("menu").classList.contains("hidden")) startMatch();
  else {
    const lob = isLob(ev);
    tennis.swing(0, ev.side, ev.power, t / 1000, local ? { keyboard: true, lob } : { vert: ev.verticalAngle, rate: ev.peakRate, ms: ev.durationMs, lagMs: Math.round(performance.now() - t), lob });
  }
  const pct = Math.round(ev.power * 100);
  // In step 3 an overhead becomes a serve or a smash depending on the game situation.
  const name = ev.side === "forehand" ? "Forehand" : ev.side === "backhand" ? "Backhand" : "Σερβίς / Καρφί";
  const label = `${name} ${pct}%`;
  swingMarks.push({ t, label });
  flashUntil = performance.now() + 400;
  const lag = Math.round(performance.now() - t);
  const detail = `face ${ev.faceAngle}° · ύψος ${ev.verticalAngle}° · ${ev.peakRate}°/s · ${ev.durationMs}ms`;
  const banner = $("swing-banner");
  banner.innerHTML = `<b>${label}</b><span>${detail}${local ? " · πληκτρολόγιο" : ` · έφτασε ${lag}ms μετά`}</span>`;
  banner.classList.remove("flash");
  void banner.offsetWidth;
  banner.classList.add("flash");
  log(`${label} (${detail})`);
}

const racketCanvas = $<HTMLCanvasElement>("racket");
const rc = racketCanvas.getContext("2d")!;
let mouseYaw = 0;
racketCanvas.addEventListener("mousemove", (e) => {
  const r = racketCanvas.getBoundingClientRect();
  mouseYaw = ((e.clientX - r.left) / r.width - 0.5) * 140;
});

function renderRacket() {
  const flash = Math.max(0, (flashUntil - performance.now()) / 400);
  const o: Angles = latest ? latest.orientation : { alpha: -mouseYaw, beta: 0, gamma: 0 };
  drawRacket(rc, o, latest ? calibration : { alpha: 0, beta: 0, gamma: 0 }, flash);
  if (latest?.zone) drawZones(latest.zone);
}

/** Three zones along the bottom (left = backhand, centre, right = forehand) and HIGH on top. */
function drawZones(z: NonNullable<RawMsg["zone"]>) {
  const W = rc.canvas.width, H = rc.canvas.height;
  const boxes: [string, string, number, number, number, number][] = [
    ["left", "◀ BACKHAND", 10, H - 46, 200, 36],
    ["center", "ΚΕΝΤΡΟ", W / 2 - 100, H - 46, 200, 36],
    ["right", "FOREHAND ▶", W - 210, H - 46, 200, 36],
    ["high", "▲ ΣΕΡΒΙΣ / ΚΑΡΦΙ", W / 2 - 110, 10, 220, 36],
  ];
  rc.save();
  rc.font = "bold 16px system-ui, sans-serif";
  rc.textAlign = "center";
  rc.textBaseline = "middle";
  for (const [name, label, x, y, w, h] of boxes) {
    const on = z.zone === name;
    rc.fillStyle = on ? "rgba(255, 214, 10, 0.9)" : "rgba(0, 0, 0, 0.25)";
    rc.fillRect(x, y, w, h);
    rc.fillStyle = on ? "#111" : "rgba(255, 255, 255, 0.6)";
    rc.fillText(label, x + w / 2, y + h / 2);
  }
  rc.fillStyle = "rgba(255, 255, 255, 0.7)";
  rc.font = "13px system-ui, sans-serif";
  rc.fillText(`δεξιά ${z.right}° · ύψος ${z.elev}°`, W / 2, H - 58);
  rc.restore();
}

// ---------- Keyboard fallback + debug toggle ----------
// F = forehand, B = backhand, S = overhead, Space = toss, D = debug panels.
window.addEventListener("keydown", (e) => {
  if (e.repeat) return;
  const k = e.key.toLowerCase();
  if (k === "d") {
    $("debug").classList.toggle("hidden");
    $("racket-card").classList.toggle("hidden");
    return;
  }
  if (k === " ") {
    e.preventDefault();
    if (isRemote) hostLink?.send({ type: "toss", t: performance.now() - hostDelay() });
    else tennis.toss(0, performance.now() / 1000);
    return;
  }
  // Player 2 on the same keyboard: J / K / L, Enter = toss.
  if (!isRemote && "jkli".includes(k) && k.length === 1) {
    tennis.swing(1, k === "j" || k === "i" ? "forehand" : k === "k" ? "backhand" : "overhead", e.shiftKey ? 1 : 0.7, performance.now() / 1000, { keyboard: true, lob: k === "i" });
    return;
  }
  if (!isRemote && e.key === "Enter") return tennis.toss(1, performance.now() / 1000);
  if (!"fbsu".includes(k) || k.length !== 1) return;
  const now = performance.now();
  onSwing({
    type: "swing", power: e.shiftKey ? 1 : 0.7, side: k === "f" || k === "u" ? "forehand" : k === "b" ? "backhand" : "overhead",
    faceAngle: 0, verticalAngle: k === "s" ? -60 : k === "u" ? 60 : 0, peakTimestamp: now, peakRate: 0, durationMs: 0,
  }, true);
});

// Running with the arrow keys (← →), for playing without the thumb strip.
const arrows = { left: false, right: false };
function arrowMove(e: KeyboardEvent, down: boolean) {
  if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
  e.preventDefault();
  if (e.repeat) return;
  arrows[e.key === "ArrowLeft" ? "left" : "right"] = down;
  const x = (arrows.right ? 1 : 0) - (arrows.left ? 1 : 0);
  if (isRemote) hostLink?.send({ type: "move", x });
  else tennis.setMove(0, x);
}
window.addEventListener("keydown", (e) => arrowMove(e, true));
window.addEventListener("keyup", (e) => arrowMove(e, false));
// Held arrow: repeat so the screen doesn't think the key was let go.
setInterval(() => {
  const x = (arrows.right ? 1 : 0) - (arrows.left ? 1 : 0);
  if (!x) return;
  if (isRemote) hostLink?.send({ type: "move", x });
  else tennis.setMove(0, x);
}, 250);

// ---------- The match ----------
const tennis = new Tennis($<HTMLCanvasElement>("court"), {
  onHit: (who, power) => {
    const msg = { type: "vibrate" as const, ms: Math.round(CONFIG.vibrateMinMs + power * (CONFIG.vibrateMaxMs - CONFIG.vibrateMinMs)) };
    if (who === 0) send(msg);
    else p2?.send(msg);
  },
});
let mode: "cpu" | "2p" = "cpu";
const chars = initCharacterUI((looks) => (tennis.looks = looks));
let difficulty: "easy" | "medium" | "hard" = "medium";
let sets: 1 | 3 = 1;
let assist = (localStorage.getItem("itennis-assist") as "auto" | "half" | "manual" | null) ?? "half";
let powers = localStorage.getItem("itennis-powers") === "1";
const preselect = (id: string, v: string) =>
  $(id).querySelectorAll("button").forEach((x) => x.classList.toggle("on", x.dataset.v === v));
preselect("opt-assist", assist);
preselect("opt-powers", powers ? "1" : "0");
for (const [id, set] of [
  ["opt-assist", (v: string) => localStorage.setItem("itennis-assist", (assist = v as typeof assist))],
  ["opt-powers", (v: string) => {
    powers = v === "1";
    localStorage.setItem("itennis-powers", v);
  }],
  ["opt-diff", (v: string) => (difficulty = v as typeof difficulty)],
  ["opt-sets", (v: string) => (sets = Number(v) as 1 | 3)],
  ["opt-mode", (v: string) => {
    mode = v as typeof mode;
    $("opt-diff").classList.toggle("hidden", mode === "2p");
    $("p2").classList.toggle("highlight", mode === "2p");
    chars.setTwoPlayer(mode === "2p");
  }],
] as const) {
  $(id).addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest("button");
    if (!b) return;
    $(id).querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
    set(b.dataset.v!);
  });
}
(window as unknown as { tennis: Tennis }).tennis = tennis; // for debugging in the console
function startMatch() {
  $("menu").classList.add("hidden");
  tennis.assist = assist;
  tennis.powersOn = powers;
  tennis.looks = chars.looks();
  tennis.start(difficulty, sets, mode === "2p");
}

// ---------- Player 2: second phone on this screen, or a friend's screen over the internet ----------
let p2: PhoneLink | null = null;
let hostLink: HostLink | null = null;
/** Friend's screen: the host's picture reaches us this late, so swings are dated back by it. */
const hostDelay = () => (hostLink && isFinite(hostLink.rtt) ? hostLink.rtt / 2 : 0);

if (!isRemote) {
  const room2 = makeRoomCode();
  const p2Url = controllerUrl(room2);
  QRCode.toCanvas($<HTMLCanvasElement>("qr2"), p2Url, { width: 200, margin: 2 });
  const friend = new URL(location.href);
  friend.search = `?join=${room2}`;
  friend.hash = "";
  $<HTMLInputElement>("friend-link").value = friend.toString();
  $("copy-friend").addEventListener("click", async () => {
    const inp = $<HTMLInputElement>("friend-link");
    inp.select();
    try {
      await navigator.clipboard.writeText(inp.value);
      $("copy-friend").textContent = "✓ Αντιγράφηκε";
    } catch {
      document.execCommand("copy");
    }
  });
  p2 = new PhoneLink(room2, {
    onSwing: (ev, gameT) => {
      if (!tennis.inMenu) tennis.swing(1, ev.side, ev.power, gameT / 1000, { vert: ev.verticalAngle, rate: ev.peakRate, lagMs: Math.round(performance.now() - gameT), remote: p2?.isScreen, lob: isLob(ev) });
    },
    onToss: (gameT) => tennis.toss(1, gameT / 1000),
    onMove: (x, y) => tennis.setMove(1, x, y),
    // Live racket direction for Player 2's 3D arm.
    onRaw: (m) => {
      if (m.zone) tennis.setAim(1, m.zone.right, m.zone.elev);
    },
    onStatus: (text, ok) => {
      const el = $("p2-status");
      el.textContent = text;
      el.className = `status ${ok ? "ok" : ""}`;
      if (ok) {
        // Someone joined as Player 2: switch the menu to a 2-player match.
        ($("opt-mode").querySelector('[data-v="2p"]') as HTMLButtonElement | null)?.click();
      }
    },
    onScreen: () => {
      tennis.extraGrace[1] = 0.25;
    },
  });
  // Player 2's connection numbers, to see why it feels slow.
  setInterval(() => {
    if (!p2?.connected || p2.isScreen) return;
    const up = p2.uplink, rtt = p2.rtt;
    const el = $("p2-net");
    el.textContent = `κινητό→οθόνη ≈ ${isNaN(up) ? "–" : Math.round(up)} ms · ping ${isNaN(rtt) ? "–" : Math.round(rtt)} ms · αισθητήρας ${p2.motionHz || "–"} Hz`;
    el.style.color = !isNaN(up) && up < 80 ? "#8f8" : "#f88";
  }, 500);
  // Friend's screen: send what to draw, 60 times a second.
  setInterval(() => {
    if (p2?.isScreen && p2.connected) p2.send({ type: "state", s: { ...tennis.snapshot(), rtt: p2.rtt } });
  }, 1000 / 60);
} else {
  // This is the friend's screen: show the host's match from Player 2's side.
  tennis.remote = true;
  tennis.view = 1;
  $("menu").classList.add("hidden");
  $("p2").classList.add("hidden");
  $("remote-wait").classList.remove("hidden");
  document.querySelector("#join h2")!.textContent = "Σκάναρε με το κινητό σου (Παίκτης 2)";
  hostLink = new HostLink(joinRoom, {
    onState: (raw) => {
      const s = raw as Snapshot & { rtt: number };
      tennis.applySnapshot(s);
      hostLink?.setRtt(s.rtt);
      const waiting = s.state === "menu" || s.state === "matchOver";
      $("remote-wait").classList.toggle("hidden", !waiting);
      if (waiting) $("remote-wait-text").textContent = s.state === "menu" ? "Περιμένω τον φίλο σου να ξεκινήσει τον αγώνα…" : "Τέλος αγώνα. Περιμένω τον φίλο σου για νέο αγώνα…";
    },
    onVibrate: (ms) => send({ type: "vibrate", ms }),
    onStatus: (text, ok) => {
      $("remote-status").textContent = text;
      $("remote-status").className = `status ${ok ? "ok" : ""}`;
    },
  });
}
$("play").addEventListener("click", startMatch);

// ---------- 3D / 2D ----------
let court3d: Court3D | null = null;
function setGraphics(want3d: boolean) {
  if (want3d && !court3d) {
    try {
      court3d = new Court3D($<HTMLCanvasElement>("court3d"));
    } catch (e) {
      console.error(e);
      log("Το 3D δεν υποστηρίζεται εδώ, μένω στο 2D");
      want3d = false;
    }
  }
  tennis.court3d = want3d ? court3d : null;
  document.querySelector(".court-wrap")!.classList.toggle("is3d", want3d);
  $("gfx").textContent = want3d ? "🧊 3D (πάτα για 2D)" : "▭ 2D (πάτα για 3D)";
  localStorage.setItem("itennis-gfx", want3d ? "3d" : "2d");
}
setGraphics(localStorage.getItem("itennis-gfx") !== "2d");
$("gfx").addEventListener("click", () => setGraphics(!tennis.court3d));
window.addEventListener("keydown", (e) => {
  if (e.key.toLowerCase() === "g") setGraphics(!tennis.court3d);
});

// ---------- Sound, stats, report ----------
const sfx = tennis.sfx;
const unlock = () => sfx.unlock();
window.addEventListener("pointerdown", unlock);
window.addEventListener("keydown", unlock);
sfx.startMusic(); // menu tune, starts after the first click
const muteBtn = $("mute");
const showMute = () => (muteBtn.textContent = sfx.muted ? "🔇 Χωρίς ήχο" : "🔊 Ήχος");
showMute();
muteBtn.addEventListener("click", () => {
  sfx.toggleMute();
  showMute();
});
window.addEventListener("keydown", (e) => {
  if (e.key.toLowerCase() === "m") {
    sfx.toggleMute();
    showMute();
  }
});
setInterval(() => {
  $("sound-hint").textContent = !sfx.muted && !sfx.ready ? "κάνε ένα κλικ στη σελίδα για να ακούγεται ο ήχος" : "";
}, 500);

function reportText() {
  return tennis.report(`v${VERSION} · ${new Date().toLocaleString("el-GR")} · ${$("ping").textContent} · ${$("device").textContent} · Π2: ${$("p2-net").textContent || "–"}`);
}
$("copy-report").addEventListener("click", async () => {
  const text = reportText();
  const ta = $<HTMLTextAreaElement>("report-text");
  ta.value = text;
  try {
    await navigator.clipboard.writeText(text);
    $("copy-msg").textContent = "✓ Αντιγράφηκε. Επικόλλησέ το στο chat με τον Claude.";
    ta.classList.add("hidden");
  } catch {
    // Clipboard blocked: show the text so it can be copied by hand.
    ta.classList.remove("hidden");
    ta.select();
    $("copy-msg").textContent = "Πάτα Ctrl+C για αντιγραφή.";
  }
});

function showStats() {
  const s = tennis.stats();
  if (!s.swings) return;
  const box = $("stats");
  const cell = (label: string, v: string | number) => `<span>${label}</span><b>${v}</b>`;
  box.innerHTML = [
    cell("Πόντοι", `${s.pointsWon} - ${s.pointsLost}`),
    cell("Χτυπήματα", `${s.hits} / ${s.swings}`),
    cell("Τέλειο", s.perfect),
    cell("Καλό", s.good),
    cell("Νωρίς", s.early),
    cell("Αργά", s.late),
    cell("Μέσο timing", `${s.avgErrMs > 0 ? "+" : ""}${s.avgErrMs} ms ${s.avgErrMs < -30 ? "(νωρίς)" : s.avgErrMs > 30 ? "(αργά)" : ""}`),
    cell("Δεν χτύπησες", s.noSwing),
    cell("Μακριά (δεν έφτασες)", s.tooFar),
    ...(s.powers ? [cell("Σούπερ δυνάμεις", s.powers)] : []),
    cell("Forehand", s.forehand),
    cell("Backhand", s.backhand),
    cell("Καρφιά", s.smash),
    cell("Winners", s.winners),
    cell("Άσοι", s.aces),
    cell("Πιο γρήγορο σερβίς", s.fastestServe ? `${s.fastestServe} km/h` : "-"),
    cell("Λάθη σερβίς", s.faults),
    cell("Διπλά λάθη", s.doubleFaults),
  ].join("");
  box.classList.remove("hidden");
}
let menuShownFor = false;

function frame() {
  tennis.frame(performance.now());
  if (!isRemote && tennis.inMenu && $("menu").classList.contains("hidden") && !menuShownFor && !chars.open()) {
    // Match over: bring the menu back after the result has been on screen for a bit.
    menuShownFor = true;
    setTimeout(() => {
      if (chars.open()) return void (menuShownFor = false);
      $("menu-title").textContent = "Ξανά;";
      showStats();
      sfx.startMusic();
      $("menu").classList.remove("hidden");
      menuShownFor = false;
    }, 4000);
  }
  renderNumbers();
  renderGraph();
  renderRacket();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

function shortUa(ua: string): string {
  if (/iPhone|iPad/.test(ua)) return "· iPhone/iPad";
  const m = ua.match(/Android [\d.]+; ([^;)]+)/);
  if (m) return `· Android ${m[1]}`;
  return "";
}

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
  const on = !!document.fullscreenElement;
  $("fullscreen").textContent = on ? "⛶ Έξοδος από πλήρη οθόνη" : "⛶ Πλήρης οθόνη";
  // Sharper 3D on a big screen.
  if (court3d) court3d.setSharpness(on ? Math.min(2.5, (screen.width * (window.devicePixelRatio || 1)) / 1100) : Math.min(2, window.devicePixelRatio || 1));
});
