import Peer, { type DataConnection } from "peerjs";
import { CONFIG } from "../config";
import { log } from "../shared/log";
import type { ControllerToGame, FireMsg, GameKind, GameToController, RawMsg, SwingMsg } from "../shared/protocol";
import { peerIdForRoom, peerOptions } from "../shared/room";
import { makeRelay, type RelayLike } from "../shared/relay";

/**
 * Connection to one extra phone (Player 2), in its own room. Same transports as Player 1:
 * WebRTC first, our Cloudflare relay as fallback. Only what the match needs: swings, toss,
 * clock sync and vibration. The phone page is the same as Player 1's.
 */
export class PhoneLink {
  private conn: DataConnection | null = null;
  private relay: RelayLike;
  private lastRelayMsg = 0;
  private pings: { rtt: number; offset: number }[] = [];
  private clockOffset: number | null = null;
  connected = false;
  /** The other end is a friend's game screen (online match), not a phone. */
  isScreen = false;

  constructor(
    readonly room: string,
    private handlers: {
      onSwing: (ev: SwingMsg, gameT: number) => void;
      onToss: (gameT: number) => void;
      /** Thumb strip on the phone: -1 … 1. */
      onMove?: (x: number, y: number) => void;
      onStatus: (text: string, ok: boolean) => void;
      /** A friend's game screen (online match) rather than a phone connected. */
      onScreen?: () => void;
      /** Sensor frames (the sword game draws the blade from them). */
      onRaw?: (m: RawMsg) => void;
      /** Shooter: trigger, reload, re-centre the aim. */
      onFire?: (m: FireMsg) => void;
      onReload?: () => void;
      onCalibrate?: () => void;
      /** Which game this screen runs (told to the phone). */
      game?: GameKind;
    },
  ) {
    const peer = new Peer(peerIdForRoom(room), peerOptions());
    peer.on("open", () => handlers.onStatus("Περιμένω το κινητό του Παίκτη 2…", false));
    peer.on("disconnected", () => setTimeout(() => !peer.destroyed && peer.reconnect(), 1000));
    peer.on("error", (e) => log(`Π2 σφάλμα: ${e.type}`));
    peer.on("connection", (c) => {
      if (this.conn && this.conn !== c) this.conn.close();
      this.conn = c;
      c.on("open", () => {
        this.setConnected("Παίκτης 2 συνδέθηκε ✓");
        this.send({ type: "welcome", room, game: handlers.game ?? "tennis" });
      });
      c.on("data", (d) => this.onMessage(d as ControllerToGame));
      c.on("close", () => {
        if (this.conn !== c) return;
        this.conn = null;
        this.connected = false;
        handlers.onStatus("Το κινητό του Παίκτη 2 αποσυνδέθηκε", false);
      });
    });
    this.relay = makeRelay(room, "game", (m) => {
      if (!this.viaRelay()) {
        this.setConnected("Παίκτης 2 συνδέθηκε ✓ (μέσω relay)");
        this.relay.send({ type: "welcome", room, game: handlers.game ?? "tennis" });
      }
      this.lastRelayMsg = performance.now();
      this.onMessage(m as ControllerToGame);
    });
    this.relay.start();
    setInterval(() => this.send({ type: "ping", t: performance.now() }), CONFIG.pingIntervalMs);
  }

  private setConnected(text: string) {
    if (!this.connected) log(text);
    this.connected = true;
    this.handlers.onStatus(text, true);
  }

  private viaRelay() {
    return !this.conn?.open && performance.now() - this.lastRelayMsg < 3000;
  }

  /** Round trip in ms (median of the last few pings), NaN if unknown. */
  get rtt() {
    const r = this.pings.slice(-10).map((p) => p.rtt).sort((a, b) => a - b);
    return r.length ? r[Math.floor(r.length / 2)] : NaN;
  }

  send(msg: GameToController) {
    if (this.conn?.open) this.conn.send(msg);
    else this.relay.send(msg);
  }

  /** Phone → screen delay of sensor frames (ms, median of the last ones), NaN if unknown. */
  get uplink() {
    const u = [...this.uplinks].sort((a, b) => a - b);
    return u.length ? u[Math.floor(u.length / 2)] : NaN;
  }
  private uplinks: number[] = [];
  /** Sensor rate the phone reports (Hz). */
  motionHz = 0;

  private toGameTime(phoneT: number) {
    return this.clockOffset == null ? performance.now() : phoneT - this.clockOffset;
  }

  private onMessage(msg: ControllerToGame) {
    switch (msg.type) {
      case "hello":
        if (msg.screen && !this.isScreen) {
          this.isScreen = true;
          this.setConnected("Ο φίλος σου συνδέθηκε από τον υπολογιστή του ✓");
          this.handlers.onScreen?.();
        }
        break;
      case "pong": {
        const rtt = performance.now() - msg.t;
        this.pings.push({ rtt, offset: msg.phoneT - (msg.t + rtt / 2) });
        if (this.pings.length > 40) this.pings.shift();
        this.clockOffset = this.pings.reduce((a, b) => (b.rtt < a.rtt ? b : a)).offset;
        break;
      }
      case "swing":
        this.handlers.onSwing(msg, this.toGameTime(msg.peakTimestamp));
        break;
      case "toss":
        this.handlers.onToss(this.toGameTime(msg.t));
        break;
      case "move":
        this.handlers.onMove?.(msg.x, msg.y ?? 0);
        break;
      case "raw":
        if (!this.connected) this.setConnected("Παίκτης 2 συνδέθηκε ✓");
        if (this.clockOffset != null) {
          this.uplinks.push(performance.now() - (msg.t - this.clockOffset));
          if (this.uplinks.length > 120) this.uplinks.shift();
        }
        this.motionHz = msg.motionHz;
        this.handlers.onRaw?.(msg);
        break;
      case "fire":
        this.handlers.onFire?.(msg);
        break;
      case "reload":
        this.handlers.onReload?.();
        break;
      case "calibrate":
        this.handlers.onCalibrate?.();
        break;
    }
  }
}

/**
 * Friend's screen (online match): connection to the host's game, in the host's Player 2 room.
 * Looks like a phone to the host: answers pings with its own clock and sends swings/tosses
 * stamped with its own clock. Receives the game state to draw.
 */
export class HostLink {
  private peer: Peer;
  private conn: DataConnection | null = null;
  private relay: RelayLike | null = null;
  private lastRelayMsg = 0;
  private pings: number[] = [];

  constructor(
    readonly room: string,
    private handlers: {
      onState: (s: unknown) => void;
      onVibrate: (ms: number) => void;
      onStatus: (text: string, ok: boolean) => void;
    },
  ) {
    this.peer = new Peer(peerOptions());
    this.peer.on("open", () => this.open());
    this.peer.on("disconnected", () => setTimeout(() => !this.peer.destroyed && this.peer.reconnect(), 1000));
    this.peer.on("error", (e) => {
      log(`σύνδεση με τον φίλο: ${e.type}`);
      if (e.type === "peer-unavailable") handlers.onStatus("Δεν βρέθηκε ο αγώνας. Είναι ανοιχτή η σελίδα του φίλου σου;", false);
    });
    setTimeout(() => {
      if (!this.conn?.open) this.startRelay();
    }, CONFIG.directTimeoutMs);
    handlers.onStatus("Σύνδεση με τον αγώνα του φίλου σου…", false);
  }

  private open() {
    const c = this.peer.connect(peerIdForRoom(this.room), { serialization: "json", reliable: true });
    this.conn = c;
    c.on("open", () => {
      log("συνδέθηκα με τον φίλο (WebRTC) ✓");
      this.handlers.onStatus("Συνδέθηκες με τον αγώνα του φίλου σου ✓", true);
      this.send({ type: "hello", userAgent: navigator.userAgent, screen: true });
    });
    c.on("data", (d) => this.onMessage(d as GameToController));
    c.on("close", () => {
      if (this.conn === c) this.handlers.onStatus("Η σύνδεση με τον φίλο χάθηκε. Κάνε ανανέωση.", false);
    });
  }

  private startRelay() {
    if (this.relay) return;
    this.relay = makeRelay(this.room, "phone", (m) => {
      if (performance.now() - this.lastRelayMsg > 3000) {
        this.handlers.onStatus("Συνδέθηκες με τον αγώνα του φίλου σου ✓ (μέσω relay)", true);
        this.send({ type: "hello", userAgent: navigator.userAgent, screen: true });
      }
      this.lastRelayMsg = performance.now();
      this.onMessage(m as GameToController);
    });
    this.relay.start();
    // Say hello until the host answers.
    const hi = setInterval(() => {
      if (performance.now() - this.lastRelayMsg < 3000 || this.conn?.open) return clearInterval(hi);
      this.send({ type: "hello", userAgent: navigator.userAgent, screen: true });
    }, 1000);
  }

  /** Round trip to the host (ms), median of recent pings. */
  get rtt() {
    const r = [...this.pings].sort((a, b) => a - b);
    return r.length ? r[Math.floor(r.length / 2)] : NaN;
  }

  send(msg: ControllerToGame) {
    if (this.conn?.open) this.conn.send(msg);
    else this.relay?.send(msg);
  }

  private onMessage(msg: GameToController) {
    switch (msg.type) {
      case "ping": {
        this.send({ type: "pong", t: msg.t, phoneT: performance.now() });
        break;
      }
      case "state":
        this.handlers.onState(msg.s);
        break;
      case "vibrate":
        this.handlers.onVibrate(msg.ms);
        break;
    }
  }

  /** Host tells us the round trip it measured (sent inside the state). */
  setRtt(ms: number) {
    if (!isFinite(ms)) return;
    this.pings.push(ms);
    if (this.pings.length > 20) this.pings.shift();
  }
}
