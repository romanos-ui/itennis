import { CONFIG } from "../config";
import { Score, type Who } from "./score";
import { Sfx } from "./audio";
import type { Court3D } from "./court3d";

/**
 * Step 3: the tennis match.
 *
 * Court units are metres. x = left/right (+ = right as seen by you), y = depth (0 = your
 * baseline, 23.77 = the opponent's), z = height. You (0) play from the bottom, the computer
 * (1) from the top. Like Wii Sports, your player runs to the ball by itself: you only time the
 * swing. The camera sits behind you.
 */

type Side = "forehand" | "backhand" | "overhead";
type V3 = { x: number; y: number; z: number };

const L = 23.77; // court length
const NET_Y = L / 2;
const HALF_W = 8.23 / 2; // singles
const HALF_W_DOUBLES = 10.97 / 2;
const SERVICE = 6.4; // service line distance from the net
const NET_H = 0.914;
const G = 9.81;
const HOME_Y: [number, number] = [-0.8, L + 0.8];

interface Ball {
  p: V3;
  v: V3;
  /** Ball is live (counts for the point). */
  live: boolean;
  visible: boolean;
}

interface Expect {
  who: Who;
  /** Game time (s) of the ideal contact. */
  t: number;
  at: V3;
  /** A high ball: an overhead swing here is a smash. */
  high: boolean;
  done: boolean;
}

interface Player {
  x: number;
  y: number;
  tx: number;
  ty: number;
  swingAt: number;
  swingSide: Side;
}

interface Popup {
  text: string;
  sub?: string;
  color: string;
  until: number;
  big?: boolean;
}

export interface LogEntry {
  t: number;
  kind: string;
  score: string;
  [k: string]: unknown;
}

type State = "menu" | "serve" | "toss" | "rally" | "pointOver" | "faultPause" | "matchOver";

export interface TennisOptions {
  /** Called when a human player hits the ball (to vibrate their phone). */
  onHit?: (who: Who, power: number) => void;
}

/** What the host screen sends to a friend's screen many times a second (online match). */
export interface Snapshot {
  state: State;
  ball: { p: V3; visible: boolean };
  players: { x: number; y: number; swingAge: number; swingSide: Side }[];
  score: Pick<Score, "points" | "games" | "sets" | "setHistory" | "tiebreak" | "server" | "bestOf">;
  callText: string;
  faults: number;
  names: [string, string];
  twoPlayer: boolean;
  difficulty: string;
  popups: { text: string; sub?: string; color: string; ttl: number; big?: boolean }[];
  fx: [string, unknown[]][];
}

export class Tennis {
  private ctx: CanvasRenderingContext2D;
  private state: State = "menu";
  private score = new Score(1);
  private difficulty: keyof typeof CONFIG.ai = "medium";
  private ball: Ball = { p: { x: 0, y: 0, z: 0 }, v: { x: 0, y: 0, z: 0 }, live: false, visible: false };
  private players: [Player, Player] = [
    { x: 0, y: HOME_Y[0], tx: 0, ty: HOME_Y[0], swingAt: -9, swingSide: "forehand" },
    { x: 0, y: HOME_Y[1], tx: 0, ty: HOME_Y[1], swingAt: -9, swingSide: "forehand" },
  ];
  private lastHitter: Who = 0;
  private bounces = 0;
  private serveFlight = false;
  private faults = 0;
  private expect: Expect | null = null;
  private tossApex = 0;
  private stateAt = 0;
  private aiReactAt = 0;
  private popups: Popup[] = [];
  private callText = "";
  private now = 0;
  private lastStep = 0;
  readonly sfx = new Sfx();
  /** Everything that happened in the match, for the stats screen and the report. */
  log: LogEntry[] = [];
  private matchStart = 0;
  private trail: V3[] = [];
  /** Which players are people (the other one is the computer). */
  private human: [boolean, boolean] = [true, false];
  names: [string, string] = ["Εσύ", "Υπολογιστής"];
  private spokenNames: [string, string] = ["εσύ", "υπολογιστής"];
  /** Whose side the camera is on (1 = friend's screen in an online match). */
  view: Who = 0;
  /** This screen only shows what the host sends (friend's screen in an online match). */
  remote = false;
  /** Extra time (s) to wait for a player's swing to arrive, e.g. a friend playing over the internet. */
  extraGrace: [number, number] = [0, 0];
  private fxQueue: [string, unknown[]][] = [];
  /** When set, the court is drawn in 3D and this canvas only carries the score and messages. */
  court3d: Court3D | null = null;

  get twoPlayer() {
    return this.human[1];
  }

  constructor(private canvas: HTMLCanvasElement, private opts: TennisOptions = {}) {
    this.ctx = canvas.getContext("2d")!;
  }

  get inMenu() {
    return this.state === "menu" || this.state === "matchOver";
  }

  start(difficulty: keyof typeof CONFIG.ai, sets: 1 | 3, twoPlayer = false) {
    this.difficulty = difficulty;
    this.human = [true, twoPlayer];
    this.names = twoPlayer ? ["Παίκτης 1", "Παίκτης 2"] : ["Εσύ", "Υπολογιστής"];
    this.spokenNames = twoPlayer ? ["παίκτης ένα", "παίκτης δύο"] : ["εσύ", "υπολογιστής"];
    this.score = new Score(sets);
    this.score.server = 0;
    this.popups = [];
    this.log = [];
    this.matchStart = this.now;
    this.sfx.stopMusic();
    this.record("start", { difficulty: twoPlayer ? "2 players" : difficulty, sets });
    this.newPoint();
  }

  private record(kind: string, data: Record<string, unknown> = {}) {
    const sc = this.score;
    this.log.push({ t: Math.round((this.now - this.matchStart) * 10) / 10, kind, score: `${sc.games[0]}-${sc.games[1]} ${sc.points[0]}-${sc.points[1]}`, ...data });
  }

  /** The player tapped "toss" on the phone (or pressed Space). t = game time in seconds. */
  toss(who: Who, t: number) {
    if (this.state !== "serve" || this.score.server !== who || !this.human[who]) return;
    const p = this.players[who];
    const d = who === 0 ? 1 : -1;
    this.ball = { p: { x: p.x + 0.3 * d, y: p.y + 0.4 * d, z: 1.2 }, v: { x: 0, y: 0, z: 5.6 }, live: false, visible: true };
    this.tossApex = t + 5.6 / G;
    this.setState("toss");
  }

  /** A swing from the phone or keyboard. t = game time (s) of the swing's peak. */
  swing(who: Who, side: Side, power: number, t: number, info: Record<string, unknown> = {}) {
    if (!this.human[who]) return;
    this.record("swing", { who, side, power: Math.round(power * 100), ...info });
    const entry = this.log[this.log.length - 1];
    const result = (r: string, extra: Record<string, unknown> = {}) => Object.assign(entry, { result: r, ...extra });
    const me = this.players[who];
    me.swingAt = this.now;
    me.swingSide = side;
    const H = CONFIG.hit;

    if (this.state === "serve" || this.state === "toss") {
      if (this.score.server !== who) return void result("ignored: opponent serving");
      const tossed = this.state === "toss";
      if (!tossed) {
        // No toss: serve straight away (a bit weaker), so serving never gets stuck.
        const p = this.players[who];
        const d = who === 0 ? 1 : -1;
        this.ball = { p: { x: p.x + 0.3 * d, y: p.y + 0.4 * d, z: 2.5 }, v: { x: 0, y: 0, z: 0 }, live: false, visible: true };
      }
      const err = tossed ? t - this.tossApex : 0;
      if (tossed && err < -H.window - 0.2) {
        result("serve too early", { errMs: Math.round(err * 1000) });
        return this.popup("Πολύ νωρίς", this.who(who, "περίμενε να ανέβει η μπάλα"), "#ffd43b");
      }
      result("serve", { tossed, errMs: tossed ? Math.round(err * 1000) : null });
      this.serveBall(who, side === "overhead" ? power : power * 0.6, err, tossed);
      return;
    }

    if (this.state !== "rally") return void result(`ignored: ${this.state}`);
    const e = this.expect;
    if (!e || e.who !== who || e.done) return void result("ignored: no ball to hit");
    const err = t - e.t;
    if (err < -H.window - 0.15) {
      result("too early", { errMs: Math.round(err * 1000) });
      return this.popup("Πολύ νωρίς!", this.who(who), "#ffd43b");
    }
    if (err > H.window) {
      e.done = true;
      result("too late", { errMs: Math.round(err * 1000) });
      return this.popup("Αργά!", this.who(who, "η μπάλα πέρασε"), "#ff8787");
    }
    e.done = true;
    const smash = side === "overhead" && e.high;
    result("hit", { errMs: Math.round(err * 1000), quality: this.quality(err).label, smash, highBall: e.high });
    this.playerShot(who, side, power, err, smash);
  }

  /** In a 2-player match, put the player's name in front of a message. */
  private who(w: Who, text?: string) {
    if (!this.twoPlayer) return text;
    return text ? `${this.names[w]} · ${text}` : this.names[w];
  }

  frame(nowMs: number) {
    const now = nowMs / 1000;
    if (this.remote) {
      this.now = now;
      this.render();
      return;
    }
    if (!this.lastStep) this.lastStep = now;
    // Fixed small physics steps so fast balls don't skip the net or a bounce.
    let dt = Math.min(0.25, now - this.lastStep);
    this.lastStep = now;
    while (dt > 0) {
      const h = Math.min(dt, 1 / 240);
      this.now += h;
      this.step(h);
      dt -= h;
    }
    this.now = now;
    this.render();
  }

  /** Game clock (s), same as performance.now()/1000. */
  get time() {
    return this.now;
  }

  // ---------------------------------------------------------------- game flow

  private setState(s: State) {
    this.state = s;
    this.stateAt = this.now;
  }

  private newPoint() {
    const sc = this.score;
    const server = sc.server;
    const deuce = sc.deuceCourt();
    // Server stands right of centre on the deuce court (from their own point of view).
    const sx = (server === 0 ? 1 : -1) * (deuce ? 0.8 : -0.8);
    this.players[server].x = this.players[server].tx = sx;
    this.players[server].y = this.players[server].ty = HOME_Y[server];
    const r = (1 - server) as Who;
    this.players[r].x = this.players[r].tx = (r === 0 ? 1 : -1) * (deuce ? 2.2 : -2.2);
    this.players[r].y = this.players[r].ty = HOME_Y[r];
    this.ball.visible = false;
    this.ball.live = false;
    this.expect = null;
    this.faults = 0;
    this.callText = sc.call();
    this.fx("say", sc.spoken(this.spokenNames));
    this.setState("serve");
  }

  private secondServe() {
    this.ball.visible = false;
    this.ball.live = false;
    this.expect = null;
    this.setState("serve");
  }

  private pointTo(w: Who, reason: string) {
    if (this.state === "pointOver" || this.state === "matchOver" || this.state === "faultPause") return;
    this.ball.live = false;
    this.expect = null;
    const hitterReason = reason;
    const ev = this.score.point(w);
    this.record("point", { winner: w, reason: hitterReason });
    const who = this.twoPlayer ? `Πόντος: ${this.names[w]}` : w === 0 ? "Πόντος για σένα!" : "Πόντος για τον υπολογιστή";
    // Crowd + umpire
    const great = /Winner|Άσος/.test(reason);
    if (this.twoPlayer) {
      if (w === this.lastHitter) this.fx("applause", great ? 1 : 0.6);
      else this.fx("groan");
    } else if (w === 0) this.fx("applause", great ? 1 : 0.6);
    else if (this.lastHitter === 0) this.fx("groan");
    else this.fx("applause", 0.3);
    const words: Record<string, string> = { "Άουτ!": "Άουτ", "Άουτ": "Άουτ", "Φιλέ!": "Φιλέ", "Διπλό λάθος": "Διπλό λάθος" };
    const who2 = this.spokenNames[w];
    if (ev === "match") this.fx("say", `Γκέιμ, σετ και αγώνας, ${who2}`);
    else if (ev === "set") this.fx("say", `Γκέιμ και σετ, ${who2}`);
    else if (ev === "game") this.fx("say", `Γκέιμ, ${who2}`);
    else if (words[reason]) this.fx("say", words[reason]);
    const good = this.twoPlayer ? (w === 0 ? "#74c0fc" : "#ff8787") : w === 0 ? "#69db7c" : "#ff8787";
    this.popup(reason, who, good, true);
    const gname = this.twoPlayer ? this.names[w] : w === 0 ? "για σένα" : "υπολογιστή";
    if (ev === "game") this.popup(`Game ${gname}`, this.score.gamesText(), "#d7f34a", true);
    if (ev === "set") this.popup(`Σετ ${gname}`, this.score.gamesText(), "#d7f34a", true);
    if (ev === "match") {
      this.setState("matchOver");
      this.popup(this.twoPlayer ? `🏆 Νικητής: ${this.names[w]}` : w === 0 ? "🏆 Κέρδισες τον αγώνα!" : "Ο υπολογιστής κέρδισε", this.score.setsText(), "#d7f34a", true);
      this.fx("fanfare", this.twoPlayer || w === 0);
      this.record("match over", { winner: w, sets: this.score.setsText() });
      return;
    }
    this.setState("pointOver");
  }

  private step(dt: number) {
    const now = this.now;
    if (this.state === "pointOver" && now - this.stateAt > 2.2) this.newPoint();
    if (this.state === "faultPause" && now - this.stateAt > 1.5) this.secondServe();

    // Computer serves.
    if (this.state === "serve" && this.score.server === 1 && !this.human[1] && now - this.stateAt > 1.3) {
      const ai = CONFIG.ai[this.difficulty];
      const p = this.players[1];
      this.ball = { p: { x: p.x - 0.3, y: p.y - 0.4, z: 2.6 }, v: { x: 0, y: 0, z: 0 }, live: false, visible: true };
      const fault = Math.random() < (this.faults ? ai.secondServeFault : ai.firstServeFault);
      this.serveBall(1, ai.servePower * (this.faults ? 0.75 : 1), fault ? (Math.random() < 0.5 ? -0.4 : 0.4) : (Math.random() - 0.5) * 0.12, true);
    }

    // Toss: the ball goes up and comes down; if you don't swing, toss again (no fault).
    if (this.state === "toss") {
      this.ball.v.z -= G * dt;
      this.ball.p.z += this.ball.v.z * dt;
      if (this.ball.p.z < 0.9) {
        this.ball.visible = false;
        this.setState("serve");
        this.popup("Ξαναπέτα την μπάλα", this.who(this.score.server, "και χτύπα όταν είναι ψηλά"), "#ffd43b");
      }
    }

    // Players move towards their targets.
    for (const w of [0, 1] as Who[]) {
      const pl = this.players[w];
      const speed = this.human[w] ? CONFIG.hit.runSpeed : CONFIG.ai[this.difficulty].runSpeed;
      const dx = pl.tx - pl.x, dy = pl.ty - pl.y;
      const d = Math.hypot(dx, dy);
      if (d > 1e-3) {
        const m = Math.min(d, speed * dt);
        pl.x += (dx / d) * m;
        pl.y += (dy / d) * m;
      }
    }

    // Computer starts running after its reaction time.
    const e = this.expect;
    if (e && e.who === 1 && !this.human[1] && !e.done && now >= this.aiReactAt) {
      const ai = CONFIG.ai[this.difficulty];
      this.players[1].tx = e.at.x + 0.5; // stand so the ball is on its forehand
      this.players[1].ty = Math.max(e.at.y, NET_Y + 3);
      if (now >= e.t) {
        e.done = true;
        const reach = Math.hypot(this.players[1].x + -0.5 - e.at.x, (this.players[1].y - e.at.y) * 0.5);
        if (reach <= ai.reach) this.aiShot(e);
      }
    }
    // People: run to the ball automatically (ball on the forehand side).
    if (e && this.human[e.who] && !e.done) {
      const pl = this.players[e.who];
      pl.tx = e.at.x + (e.who === 0 ? -0.5 : 0.5);
      pl.ty = e.who === 0 ? Math.min(e.at.y, NET_Y - 4) : Math.max(e.at.y, NET_Y + 4);
      if (now > e.t + CONFIG.hit.window + CONFIG.hit.latencyGraceS + this.extraGrace[e.who]) {
        e.done = true;
        this.popup("Δεν χτύπησες", this.who(e.who, "χτύπα όταν η μπάλα φτάνει δίπλα σου"), "#ff8787");
        this.record("no swing", { who: e.who });
      }
    }
    if (this.state === "rally" && !e) {
      // Drift back home between shots.
      for (const w of [0, 1] as Who[]) {
        if (w !== this.lastHitter) continue;
        this.players[w].tx *= 0.98;
        this.players[w].ty = HOME_Y[w];
      }
    }

    if (this.state !== "rally" && this.state !== "pointOver" && this.state !== "faultPause") return;
    this.moveBall(dt);
  }

  private moveBall(dt: number) {
    const b = this.ball;
    if (!b.visible) return;
    const prevY = b.p.y;
    b.v.z -= G * dt;
    b.p.x += b.v.x * dt;
    b.p.y += b.v.y * dt;
    b.p.z += b.v.z * dt;
    if (this.trail.length > 14) this.trail.shift();
    this.trail.push({ ...b.p });

    // Net
    if ((prevY - NET_Y) * (b.p.y - NET_Y) < 0 && b.p.z < NET_H && Math.abs(b.p.x) < HALF_W_DOUBLES + 0.9) {
      b.p.y = prevY;
      b.v.y *= -0.1;
      b.v.x *= 0.2;
      this.fx("net");
      if (b.live) {
        if (this.serveFlight) return this.fault("Φιλέ!");
        this.pointTo((1 - this.lastHitter) as Who, "Φιλέ!");
      }
    }

    // Bounce
    if (b.p.z < 0 && b.v.z < 0) {
      b.p.z = 0;
      b.v.z = -b.v.z * 0.72;
      b.v.x *= 0.86;
      b.v.y *= 0.86;
      if (Math.abs(b.v.z) < 0.8) b.v.z = 0;
      this.fx("bounce", b.p.y > NET_Y);
      if (b.live) this.onBounce();
    }
    // Ball got past the receiver after a good bounce: winner (don't wait for the second bounce).
    if (b.live && this.bounces >= 1 && !this.serveFlight && (b.p.y > L + 5 || b.p.y < -5 || Math.abs(b.p.x) > HALF_W_DOUBLES + 5)) {
      this.pointTo(this.lastHitter, this.winnerText());
    }
    if (Math.abs(b.p.y - NET_Y) > 40 || Math.abs(b.p.x) > 30) {
      b.visible = false;
      // Safety net: a live ball that leaves the picture without a decision.
      if (b.live) this.pointTo(this.bounces >= 1 ? this.lastHitter : ((1 - this.lastHitter) as Who), this.bounces >= 1 ? "Winner!" : "Άουτ!");
    }
  }

  private onBounce() {
    const b = this.ball;
    const side: Who = b.p.y < NET_Y ? 0 : 1;
    const hitter = this.lastHitter;
    if (side === hitter) return this.pointTo((1 - hitter) as Who, "Η μπάλα έμεινε στη μεριά του");
    if (this.serveFlight) {
      this.serveFlight = false;
      if (!this.inServiceBox(b.p, hitter)) return this.fault("Άουτ");
      this.bounces = 1;
      return;
    }
    this.bounces++;
    if (this.bounces === 1) {
      const inside = Math.abs(b.p.x) <= HALF_W + 0.03 && (side === 0 ? b.p.y >= -0.03 : b.p.y <= L + 0.03);
      if (!inside) return this.pointTo(side, "Άουτ!");
    } else {
      this.pointTo(hitter, this.winnerText());
    }
  }

  private wasServe = false;

  private winnerText() {
    if (this.lastHitter === 1 && !this.twoPlayer) return "Δεν την πρόλαβες";
    return this.wasServe ? "Άσος!" : "Winner!";
  }

  private fault(reason: string) {
    this.ball.live = false;
    this.expect = null;
    this.faults++;
    if (this.faults >= 2) return this.pointTo((1 - this.score.server) as Who, "Διπλό λάθος");
    this.popup(`${reason} · Λάθος`, "2ο σερβίς", "#ffd43b", true);
    this.record("fault", { server: this.score.server, reason });
    this.fx("say", reason === "Φιλέ!" ? "Φιλέ, λάθος" : "Λάθος");
    this.setState("faultPause");
  }

  private inServiceBox(p: V3, server: Who): boolean {
    const deuce = this.score.deuceCourt();
    // Receiver's deuce box is on the receiver's right.
    const receiverRightIsPlusX = server === 1; // you (receiver at the bottom) have +x on your right
    const wantPlus = receiverRightIsPlusX ? deuce : !deuce;
    const xOk = wantPlus ? p.x >= -0.03 && p.x <= HALF_W + 0.03 : p.x <= 0.03 && p.x >= -HALF_W - 0.03;
    const yOk = server === 0 ? p.y >= NET_Y && p.y <= NET_Y + SERVICE + 0.03 : p.y <= NET_Y && p.y >= NET_Y - SERVICE - 0.03;
    return xOk && yOk;
  }

  // ---------------------------------------------------------------- shots

  private serveBall(server: Who, power: number, err: number, tossed: boolean) {
    const H = CONFIG.hit;
    const deuce = this.score.deuceCourt();
    const dirY = server === 0 ? 1 : -1;
    // Target: the diagonal service box.
    const receiverPlus = server === 0 ? !deuce : deuce;
    const boxSign = receiverPlus ? 1 : -1;
    let tx = boxSign * (Math.random() < 0.5 ? 0.6 : HALF_W - 0.6);
    let ty = NET_Y + dirY * (SERVICE - 0.9);
    const quality = this.quality(err);
    let intoNet = false;
    if (this.human[server]) {
      if (Math.abs(err) > H.serveFaultErr || power < 0.08) {
        // Badly timed: long, wide or into the net.
        if (power < 0.08) {
          ty = NET_Y - dirY * 2;
          intoNet = true;
        } else if (err < 0) ty = NET_Y + dirY * (SERVICE + 1.2);
        else tx = boxSign * (HALF_W + 0.8);
      } else if (quality.label !== "Τέλειο!") {
        tx += (Math.random() - 0.5) * 1.2;
        tx = boxSign * Math.min(HALF_W - 0.3, Math.max(0.3, boxSign * tx));
      }
      this.popup(tossed ? quality.label : "Σερβίς", this.who(server, tossed ? quality.sub : "πάτα 🎾 πριν για καλύτερο σερβίς"), quality.color);
    } else if (Math.abs(err) > 0.2) {
      if (err < 0) ty = NET_Y - dirY * 1.5;
      else tx = boxSign * (HALF_W + 0.9);
    }
    const speed = H.serveSpeedMin + (H.serveSpeedMax - H.serveSpeedMin) * power;
    this.launch(this.ball.p, { x: tx, y: ty }, speed, Math.abs(err) > H.serveFaultErr || intoNet ? null : 1.0);
    this.ball.live = true;
    this.ball.visible = true;
    this.lastHitter = server;
    this.players[server].swingAt = this.now;
    this.players[server].swingSide = "overhead";
    this.serveFlight = true;
    this.wasServe = true;
    this.bounces = 0;
    this.setState("rally");
    this.fx("hit", power, server !== this.view);
    this.record("serve", { server, kmh: Math.round(Math.hypot(this.ball.v.x, this.ball.v.y) * 3.6), second: this.faults > 0 });
    if (this.human[server]) {
      this.opts.onHit?.(server, power);
      this.popup(`${Math.round(Math.hypot(this.ball.v.x, this.ball.v.y) * 3.6)} km/h`, undefined, "#fff");
    }
    this.planReturn((1 - server) as Who);
  }

  private quality(err: number) {
    const H = CONFIG.hit;
    const a = Math.abs(err);
    if (a <= H.perfect) return { label: "Τέλειο!", sub: undefined as string | undefined, color: "#69db7c" };
    if (a <= H.good) return { label: "Καλό", sub: err < 0 ? "λίγο νωρίς" : "λίγο αργά", color: "#a9e34b" };
    return { label: err < 0 ? "Νωρίς" : "Αργά", sub: undefined, color: "#ffd43b" };
  }

  private playerShot(who: Who, side: Side, power: number, err: number, smash: boolean) {
    const H = CONFIG.hit;
    const e = this.expect!;
    this.ball.p = { ...e.at };
    const q = this.quality(err);
    // Early forehand goes cross-court (left), late goes right; the opposite for a backhand.
    const s = side === "backhand" ? -1 : 1;
    let tx: number;
    // Worked out as if hitting from the bottom; mirrored below for the top player.
    const oppX = who === 0 ? this.players[1].x : -this.players[0].x;
    if (q.label === "Τέλειο!") tx = oppX > 0 ? -(HALF_W - 1.3) : HALF_W - 1.3;
    else tx = s * (err / H.window) * H.aimSpread;
    tx += (Math.random() - 0.5) * 0.6;
    let ty = L - 5.5 + power * 4.5 - (Math.abs(err) / H.window) * 2;
    let speed = H.shotSpeedMin + (H.shotSpeedMax - H.shotSpeedMin) * power + (q.label === "Τέλειο!" ? 3 : 0);
    let clear: number | null = 1.15;
    if (smash) {
      speed = H.smashSpeed;
      ty = L - 4 - Math.random() * 3;
      tx = oppX > 0 ? -2.8 : 2.8;
      clear = 0.95;
    }
    if (power < 0.06) {
      ty = NET_Y - 1;
      clear = null;
    }
    if (who === 1) {
      tx = -tx;
      ty = L - ty;
    }
    this.launch(this.ball.p, { x: tx, y: ty }, speed, clear);
    this.afterHit(who, power);
    this.opts.onHit?.(who, power);
    const name = smash ? "Καρφί!" : side === "forehand" ? "Forehand" : side === "backhand" ? "Backhand" : "Από ψηλά";
    this.popup(q.label, this.who(who, `${name} · ${Math.round(power * 100)}%${q.sub ? " · " + q.sub : ""}`), q.color);
    if (q.label === "Τέλειο!") this.fx("perfect");
  }

  private aiShot(e: Expect) {
    const ai = CONFIG.ai[this.difficulty];
    this.ball.p = { ...e.at };
    const pl = this.players[1];
    pl.swingAt = this.now;
    pl.swingSide = e.high ? "overhead" : e.at.x > pl.x ? "forehand" : "backhand";
    const err = Math.random() < ai.errorRate;
    let tx = (Math.random() * 2 - 1) * (HALF_W - 0.8);
    let ty = 1.2 + Math.random() * 4.5;
    let speed = ai.shotSpeedMin + Math.random() * (ai.shotSpeedMax - ai.shotSpeedMin);
    let clear: number | null = 1.15;
    if (e.high) speed *= 1.3;
    const lob = !e.high && Math.random() < ai.lobRate;
    if (lob) {
      speed = 9;
      ty = 2 + Math.random() * 3;
      clear = 4.5;
    }
    if (err) {
      const kind = Math.random();
      if (kind < 0.35) { ty = NET_Y + 1; clear = null; }
      else if (kind < 0.7) ty = -1.5 - Math.random() * 2;
      else tx = (Math.random() < 0.5 ? -1 : 1) * (HALF_W + 0.5 + Math.random());
    }
    this.launch(this.ball.p, { x: tx, y: ty }, speed, clear);
    this.afterHit(1, (speed - 10) / 20);
    this.record("cpu-shot", { lob, error: err, kmh: Math.round(speed * 3.6) });
  }

  private afterHit(who: Who, power: number) {
    this.lastHitter = who;
    this.bounces = 0;
    this.serveFlight = false;
    this.wasServe = false;
    this.ball.live = true;
    this.players[who].swingAt = this.now;
    this.fx("hit", power, who !== this.view);
    this.planReturn((1 - who) as Who);
  }

  /** Velocity so the ball lands at `to`, at about `speed` m/s, clearing the net by `clear` m. */
  private launch(from: V3, to: { x: number; y: number }, speed: number, clear: number | null) {
    const dx = to.x - from.x, dy = to.y - from.y;
    const dist = Math.hypot(dx, dy);
    let t = Math.max(0.25, dist / speed);
    let vz = 0;
    for (let i = 0; i < 40; i++) {
      vz = (0.5 * G * t * t - from.z) / t;
      if (clear == null) break;
      const tn = (NET_Y - from.y) / (dy / t);
      if (tn <= 0 || tn >= t) break;
      const zn = from.z + vz * tn - 0.5 * G * tn * tn;
      if (zn >= clear) break;
      t *= 1.06;
    }
    this.ball.v = { x: dx / t, y: dy / t, z: vz };
    this.trail = [];
  }

  /** Work out where and when `who` should hit the ball now in flight. */
  private planReturn(who: Who) {
    const sim = { p: { ...this.ball.p }, v: { ...this.ball.v } };
    let t = this.now;
    let bounced = false;
    let apex = 0;
    let rising = false;
    const dt = 1 / 240;
    for (let i = 0; i < 240 * 5; i++) {
      const prevY = sim.p.y;
      sim.v.z -= G * dt;
      sim.p.x += sim.v.x * dt;
      sim.p.y += sim.v.y * dt;
      sim.p.z += sim.v.z * dt;
      t += dt;
      if ((prevY - NET_Y) * (sim.p.y - NET_Y) < 0 && sim.p.z < NET_H) return (this.expect = null);
      if (sim.p.z < 0 && sim.v.z < 0) {
        if (bounced) break;
        sim.p.z = 0;
        sim.v.z = -sim.v.z * 0.72;
        sim.v.x *= 0.86;
        sim.v.y *= 0.86;
        bounced = true;
        rising = true;
        const side: Who = sim.p.y < NET_Y ? 0 : 1;
        const inside = Math.abs(sim.p.x) <= HALF_W && sim.p.y >= 0 && sim.p.y <= L;
        // Out balls (or balls landing on the wrong side) are left alone.
        if (side !== who || !inside) return (this.expect = null);
        continue;
      }
      if (!bounced) continue;
      if (rising && sim.v.z <= 0) {
        rising = false;
        apex = sim.p.z;
      }
      const high = apex > CONFIG.hit.smashHeight;
      const contactZ = high ? CONFIG.hit.smashHeight : 0.95;
      const behind = who === 0 ? sim.p.y < HOME_Y[0] - 2 : sim.p.y > HOME_Y[1] + 2;
      if ((!rising && sim.p.z <= contactZ) || behind) {
        this.expect = { who, t, at: { ...sim.p }, high, done: false };
        if (who === 1 && !this.human[1]) this.aiReactAt = this.now + CONFIG.ai[this.difficulty].reaction;
        return;
      }
    }
    this.expect = null;
  }

  // ---------------------------------------------------------------- sounds + online

  /** Play a sound here and also on the friend's screen (online match). */
  private fx(name: "hit" | "bounce" | "net" | "applause" | "groan" | "perfect" | "fanfare" | "say", ...args: unknown[]) {
    this.playFx(name, args);
    this.fxQueue.push([name, args]);
    if (this.fxQueue.length > 50) this.fxQueue.shift();
  }

  private playFx(name: string, args: unknown[]) {
    const f = (this.sfx as unknown as Record<string, (...a: unknown[]) => void>)[name];
    if (typeof f === "function") f.apply(this.sfx, args);
  }

  /** The whole visible game, for the friend's screen. Takes the sounds queued since last time. */
  snapshot(): Snapshot {
    const sc = this.score;
    const fx = this.fxQueue;
    this.fxQueue = [];
    return {
      state: this.state,
      ball: { p: { ...this.ball.p }, visible: this.ball.visible },
      players: this.players.map((p) => ({ x: p.x, y: p.y, swingAge: this.now - p.swingAt, swingSide: p.swingSide })),
      score: { points: sc.points, games: sc.games, sets: sc.sets, setHistory: sc.setHistory, tiebreak: sc.tiebreak, server: sc.server, bestOf: sc.bestOf },
      callText: this.callText,
      faults: this.faults,
      names: this.names,
      twoPlayer: this.twoPlayer,
      difficulty: this.difficulty,
      popups: this.popups.filter((p) => p.until > this.now).map((p) => ({ text: p.text, sub: p.sub, color: p.color, ttl: p.until - this.now, big: p.big })),
      fx,
    };
  }

  /** Friend's screen: show what the host sent. */
  applySnapshot(s: Snapshot) {
    const now = performance.now() / 1000;
    this.now = now;
    this.state = s.state;
    if (s.ball.visible && this.ball.visible) {
      if (this.trail.length > 14) this.trail.shift();
      this.trail.push({ ...s.ball.p });
    } else this.trail = [];
    this.ball.p = s.ball.p;
    this.ball.visible = s.ball.visible;
    s.players.forEach((p, i) => Object.assign(this.players[i], { x: p.x, y: p.y, swingAt: now - p.swingAge, swingSide: p.swingSide }));
    Object.assign(this.score, s.score);
    this.callText = s.callText;
    this.faults = s.faults;
    this.names = s.names;
    this.human = [true, s.twoPlayer];
    this.difficulty = s.difficulty as keyof typeof CONFIG.ai;
    this.popups = s.popups.map((p) => ({ text: p.text, sub: p.sub, color: p.color, until: now + p.ttl, big: p.big }));
    for (const [name, args] of s.fx) this.playFx(name, args);
  }

  // ---------------------------------------------------------------- stats

  stats(who: Who = 0) {
    const sw = this.log.filter((e) => e.kind === "swing" && (e.who ?? 0) === who);
    const hits = sw.filter((e) => e.result === "hit");
    const n = (f: (e: LogEntry) => boolean) => this.log.filter(f).length;
    const errs = hits.map((e) => e.errMs as number);
    const avg = errs.length ? Math.round(errs.reduce((a, b) => a + b, 0) / errs.length) : 0;
    const serves = sw.filter((e) => e.result === "serve");
    const kmh = this.log.filter((e) => e.kind === "serve" && e.server === who).map((e) => e.kmh as number);
    const o = 1 - who;
    return {
      swings: sw.length,
      hits: hits.length,
      perfect: hits.filter((e) => e.quality === "Τέλειο!").length,
      good: hits.filter((e) => e.quality === "Καλό").length,
      early: hits.filter((e) => e.quality === "Νωρίς").length + sw.filter((e) => e.result === "too early").length,
      late: hits.filter((e) => e.quality === "Αργά").length + sw.filter((e) => e.result === "too late").length,
      noSwing: n((e) => e.kind === "no swing" && (e.who ?? 0) === who),
      avgErrMs: avg,
      forehand: hits.filter((e) => e.side === "forehand").length,
      backhand: hits.filter((e) => e.side === "backhand").length,
      smash: hits.filter((e) => e.smash).length,
      overheadNotSmash: hits.filter((e) => e.side === "overhead" && !e.smash).length,
      serves: serves.length,
      fastestServe: kmh.length ? Math.max(...kmh) : 0,
      aces: n((e) => e.kind === "point" && e.winner === who && e.reason === "Άσος!"),
      winners: n((e) => e.kind === "point" && e.winner === who && e.reason === "Winner!"),
      faults: n((e) => e.kind === "fault" && e.server === who),
      doubleFaults: n((e) => e.kind === "point" && e.winner === o && e.reason === "Διπλό λάθος"),
      pointsWon: n((e) => e.kind === "point" && e.winner === who),
      pointsLost: n((e) => e.kind === "point" && e.winner === o),
      ignored: sw.filter((e) => String(e.result).startsWith("ignored")).length,
    };
  }

  /** Plain-text report of the whole match, to paste to Claude. */
  report(header: string) {
    const s = this.stats();
    const sc = this.score;
    const lines = [
      `iTennis report · ${header}`,
      `${this.twoPlayer ? "2 players" : `difficulty ${this.difficulty}`} · best of ${sc.bestOf} · sets ${sc.setsText() || "-"} · now ${sc.games[0]}-${sc.games[1]} (${sc.points[0]}-${sc.points[1]})`,
      `stats ${this.twoPlayer ? "P1 " : ""}${JSON.stringify(s)}`,
      ...(this.twoPlayer ? [`stats P2 ${JSON.stringify(this.stats(1))}`] : []),
      "events (t s · kind · games points · data):",
      ...this.log.map((e) => {
        const { t, kind, score, ...rest } = e;
        return `${t} ${kind} [${score}] ${JSON.stringify(rest)}`;
      }),
    ];
    return lines.join("\n");
  }

  // ---------------------------------------------------------------- feedback

  private popup(text: string, sub: string | undefined, color: string, big = false) {
    this.popups = this.popups.filter((p) => p.big !== big || big);
    this.popups.push({ text, sub, color, until: this.now + (big ? 2.2 : 1.3), big });
    if (this.popups.length > 4) this.popups.shift();
  }

  // ---------------------------------------------------------------- drawing

  private proj(x: number, y: number, z: number) {
    const W = this.canvas.width, H = this.canvas.height;
    if (this.view === 1) {
      x = -x;
      y = L - y;
    }
    const camY = -12, camZ = 5.6, F = W * 1.0;
    const d = Math.max(0.5, y - camY);
    return { x: W / 2 + (x * F) / d, y: H * 0.04 + ((camZ - z) * F) / d, s: F / d };
  }

  private line(pts: [number, number][], z = 0) {
    const c = this.ctx;
    c.beginPath();
    pts.forEach(([x, y], i) => {
      const p = this.proj(x, y, z);
      i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y);
    });
    c.stroke();
  }

  private render() {
    const c = this.ctx;
    const W = this.canvas.width, H = this.canvas.height;
    if (this.court3d) {
      this.court3d.render({
        ball: { ...this.ball.p, visible: this.ball.visible },
        trail: this.trail,
        players: this.players.map((p) => ({ x: p.x, y: p.y, swingAge: this.now - p.swingAt, swingSide: p.swingSide })),
        view: this.view,
        now: this.now,
      });
      c.clearRect(0, 0, W, H);
      this.drawHud();
      return;
    }
    // Sky / stands
    const sky = c.createLinearGradient(0, 0, 0, H * 0.35);
    sky.addColorStop(0, "#16324a");
    sky.addColorStop(1, "#2b5a3e");
    c.fillStyle = sky;
    c.fillRect(0, 0, W, H);
    // Ground around the court
    const g0 = this.proj(0, 60, 0);
    c.fillStyle = "#2f7d4f";
    c.fillRect(0, g0.y, W, H - g0.y);
    // Court surface (hard court blue with a green surround)
    c.fillStyle = "#3a6ea5";
    c.beginPath();
    for (const [x, y] of [[-HALF_W_DOUBLES - 1.5, -4], [HALF_W_DOUBLES + 1.5, -4], [HALF_W_DOUBLES + 1.5, L + 4], [-HALF_W_DOUBLES - 1.5, L + 4]]) {
      const p = this.proj(x, y, 0);
      c.lineTo(p.x, p.y);
    }
    c.fill();
    c.fillStyle = "#2c5d8f";
    c.beginPath();
    for (const [x, y] of [[-HALF_W_DOUBLES, 0], [HALF_W_DOUBLES, 0], [HALF_W_DOUBLES, L], [-HALF_W_DOUBLES, L]]) {
      const p = this.proj(x, y, 0);
      c.lineTo(p.x, p.y);
    }
    c.fill();
    // Lines
    c.strokeStyle = "#f4f4f4";
    c.lineWidth = 2;
    this.line([[-HALF_W_DOUBLES, 0], [HALF_W_DOUBLES, 0], [HALF_W_DOUBLES, L], [-HALF_W_DOUBLES, L], [-HALF_W_DOUBLES, 0]]);
    this.line([[-HALF_W, 0], [-HALF_W, L]]);
    this.line([[HALF_W, 0], [HALF_W, L]]);
    this.line([[-HALF_W, NET_Y - SERVICE], [HALF_W, NET_Y - SERVICE]]);
    this.line([[-HALF_W, NET_Y + SERVICE], [HALF_W, NET_Y + SERVICE]]);
    this.line([[0, NET_Y - SERVICE], [0, NET_Y + SERVICE]]);
    this.line([[0, 0], [0, 0.3]]);
    this.line([[0, L], [0, L - 0.3]]);

    // Far side first (painter's order): opponent, ball if far, net, ball if near, you.
    const near = this.view, far = (1 - near) as Who;
    const ballFar = near === 0 ? this.ball.p.y > NET_Y : this.ball.p.y < NET_Y;
    this.drawPlayer(far);
    if (ballFar) this.drawBall();
    this.drawNet();
    if (!ballFar) this.drawBall();
    this.drawPlayer(near);
    this.drawHud();
  }

  private drawNet() {
    const c = this.ctx;
    const a = this.proj(-HALF_W_DOUBLES - 0.9, NET_Y, 1.07);
    const b = this.proj(HALF_W_DOUBLES + 0.9, NET_Y, 1.07);
    const m = this.proj(0, NET_Y, NET_H);
    const a0 = this.proj(-HALF_W_DOUBLES - 0.9, NET_Y, 0);
    const b0 = this.proj(HALF_W_DOUBLES + 0.9, NET_Y, 0);
    c.fillStyle = "rgba(20, 20, 20, 0.45)";
    c.beginPath();
    c.moveTo(a0.x, a0.y);
    c.lineTo(a.x, a.y);
    c.lineTo(m.x, m.y);
    c.lineTo(b.x, b.y);
    c.lineTo(b0.x, b0.y);
    c.fill();
    c.strokeStyle = "#fff";
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(a.x, a.y);
    c.lineTo(m.x, m.y);
    c.lineTo(b.x, b.y);
    c.stroke();
    c.strokeStyle = "#ccc";
    c.lineWidth = 4;
    for (const p of [[a, a0], [b, b0]]) {
      c.beginPath();
      c.moveTo(p[0].x, p[0].y);
      c.lineTo(p[1].x, p[1].y);
      c.stroke();
    }
  }

  private drawBall() {
    const b = this.ball;
    if (!b.visible) return;
    const c = this.ctx;
    const sh = this.proj(b.p.x, b.p.y, 0);
    c.fillStyle = "rgba(0,0,0,0.35)";
    c.beginPath();
    c.ellipse(sh.x, sh.y, Math.max(2, 0.12 * sh.s), Math.max(1, 0.05 * sh.s), 0, 0, Math.PI * 2);
    c.fill();
    // Faint trail so fast balls are easy to follow.
    c.fillStyle = "rgba(230, 255, 80, 0.18)";
    for (const t of this.trail) {
      const q = this.proj(t.x, t.y, t.z);
      c.beginPath();
      c.arc(q.x, q.y, Math.max(1.5, 0.07 * q.s), 0, Math.PI * 2);
      c.fill();
    }
    const p = this.proj(b.p.x, b.p.y, b.p.z);
    c.fillStyle = "#e6ff50";
    c.strokeStyle = "#8a9a20";
    c.lineWidth = 1;
    c.beginPath();
    c.arc(p.x, p.y, Math.max(3, 0.11 * p.s), 0, Math.PI * 2);
    c.fill();
    c.stroke();
  }

  private drawPlayer(w: Who) {
    const c = this.ctx;
    const pl = this.players[w];
    const feet = this.proj(pl.x, pl.y, 0);
    const head = this.proj(pl.x, pl.y, 1.75);
    const s = feet.s;
    const base = w === 0 ? "77, 171, 247" : "255, 107, 107";
    const color = `rgba(${base}, ${w === this.view ? 0.55 : 1})`;
    c.fillStyle = "rgba(0,0,0,0.3)";
    c.beginPath();
    c.ellipse(feet.x, feet.y, 0.4 * s, 0.12 * s, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = color;
    const bw = 0.45 * s;
    c.fillRect(feet.x - bw / 2, head.y + 0.25 * s, bw, feet.y - head.y - 0.25 * s);
    c.beginPath();
    c.arc(head.x, head.y + 0.12 * s, 0.14 * s, 0, Math.PI * 2);
    c.fill();
    // Racket: swings through an arc for a moment after a hit.
    const since = this.now - pl.swingAt;
    const k = Math.min(1, since / 0.3);
    // Your forehand side is your right (+x); the opponent faces you, so its right is -x on screen.
    const facing = w === this.view ? 1 : -1;
    const side = pl.swingSide === "backhand" ? -1 : 1;
    let ang: number;
    if (pl.swingSide === "overhead" && since < 0.4) ang = -Math.PI / 2 + k * Math.PI * 0.9 * facing;
    else ang = since < 0.4 ? side * facing * (Math.PI * 0.5 - k * Math.PI * 0.9) : facing * 0.4;
    const hx = feet.x + facing * side * 0.3 * s, hy = head.y + 0.85 * s;
    const len = 0.75 * s;
    const ex = hx + Math.cos(ang) * len * (pl.swingSide === "overhead" ? 0.6 : 1);
    const ey = hy - Math.abs(Math.sin(ang)) * len * 0.6 - (pl.swingSide === "overhead" && since < 0.4 ? len * 0.6 : 0);
    c.strokeStyle = "#333";
    c.lineWidth = Math.max(2, 0.05 * s);
    c.beginPath();
    c.moveTo(hx, hy);
    c.lineTo(ex, ey);
    c.stroke();
    c.strokeStyle = w === this.view ? "#d7f34a" : "#fff";
    c.lineWidth = Math.max(1.5, 0.03 * s);
    c.beginPath();
    c.ellipse(ex, ey, 0.16 * s, 0.11 * s, ang, 0, Math.PI * 2);
    c.stroke();
  }

  private drawHud() {
    const c = this.ctx;
    const W = this.canvas.width, H = this.canvas.height;
    const sc = this.score;
    // Scoreboard
    c.fillStyle = "rgba(0, 0, 0, 0.6)";
    c.fillRect(14, 14, 300, 74);
    c.font = "bold 18px system-ui, sans-serif";
    c.textBaseline = "middle";
    const rows: [string, Who][] = [[this.names[0], 0], [this.names[1], 1]];
    rows.forEach(([name, w], i) => {
      const y = 33 + i * 34;
      c.fillStyle = sc.server === w && this.state !== "matchOver" ? "#e6ff50" : "transparent";
      c.beginPath();
      c.arc(26, y, 5, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = "#fff";
      c.textAlign = "left";
      c.fillText(name, 38, y);
      c.textAlign = "right";
      c.fillStyle = "#bbb";
      c.fillText(sc.setHistory.map((s) => s[w]).concat(sc.games[w]).join("  "), 250, y);
      c.fillStyle = "#e6ff50";
      c.fillText(sc.pointLabel(w), 302, y);
    });
    c.textAlign = "center";
    c.font = "15px system-ui, sans-serif";
    c.fillStyle = "rgba(255,255,255,0.8)";
    c.fillText(`${this.twoPlayer ? "2 παίκτες" : CONFIG.ai[this.difficulty].label} · ${sc.bestOf === 1 ? "1 σετ" : "3 σετ"}`, 164, 100);

    // Hints
    c.font = "18px system-ui, sans-serif";
    c.fillStyle = "#fff";
    if (this.state === "serve" && this.twoPlayer) {
      this.textBox(`${this.faults ? "2ο σερβίς. " : ""}Σερβίρει ${this.names[sc.server]}: πάτα 🎾 στο κινητό και χτύπα όταν η μπάλα είναι ψηλά`, W / 2, H - 28);
    } else if (this.state === "serve" && sc.server === 0) {
      this.textBox(`${this.faults ? "2ο σερβίς. " : ""}Πάτα 🎾 στο κινητό (ή Space) και χτύπα όταν η μπάλα είναι ψηλά`, W / 2, H - 28);
    } else if (this.state === "serve") {
      this.textBox(`Σερβίρει ο υπολογιστής${this.faults ? " (2ο σερβίς)" : ""}`, W / 2, H - 28);
    } else if (this.state === "toss") {
      this.textBox("Χτύπα τώρα!", W / 2, H - 28);
    }
    if (this.state === "serve" && this.callText) {
      c.font = "bold 22px system-ui, sans-serif";
      this.textBox(this.callText, W / 2, 30);
    }

    // Popups (newest at the top)
    const live = this.popups.filter((p) => p.until > this.now);
    let y = H * 0.42;
    for (const p of live.slice().reverse()) {
      const a = Math.min(1, (p.until - this.now) / 0.4);
      c.globalAlpha = a;
      c.textAlign = "center";
      c.font = `bold ${p.big ? 44 : 34}px system-ui, sans-serif`;
      c.lineWidth = 5;
      c.strokeStyle = "rgba(0,0,0,0.6)";
      c.strokeText(p.text, W / 2, y);
      c.fillStyle = p.color;
      c.fillText(p.text, W / 2, y);
      if (p.sub) {
        c.font = "18px system-ui, sans-serif";
        c.lineWidth = 4;
        c.strokeText(p.sub, W / 2, y + 32);
        c.fillStyle = "#fff";
        c.fillText(p.sub, W / 2, y + 32);
      }
      y += p.sub ? 76 : 52;
      c.globalAlpha = 1;
    }
  }

  private textBox(text: string, x: number, y: number) {
    const c = this.ctx;
    c.textAlign = "center";
    c.textBaseline = "middle";
    const w = c.measureText(text).width + 24;
    c.fillStyle = "rgba(0,0,0,0.55)";
    c.fillRect(x - w / 2, y - 17, w, 34);
    c.fillStyle = "#fff";
    c.fillText(text, x, y);
  }
}
