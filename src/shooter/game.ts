import * as THREE from "three";
import { ShooterSfx } from "./sfx";

/**
 * "Επιχείρηση Φάρος": a first-person, stand-and-shoot rail shooter.
 *
 * The camera walks by itself from stop to stop through three missions (the docks, the labs, the
 * lighthouse). At each stop enemies appear: robot guards rise from behind crates or run in,
 * drones fly in. When one aims at you a shrinking ring appears around it: shoot it before the
 * ring closes or you lose a heart. Hostages in white coats run across: don't shoot them.
 * The last stop is the boss, the AI "ΚΙΡΚΗ": shoot its four blue plates, then its core.
 *
 * Aim comes in as a point on the screen (-1…1 each way, from the phone or the mouse).
 * Units are metres; the route runs along -z.
 */

export type Level = "easy" | "normal" | "hard";
type V3 = [number, number, number];

export const SHOOT = {
  clip: 8,
  reloadTime: 0.8,
  health: 5,
  /** Walking speed between stops (m/s). */
  walkSpeed: 5.5,
  eye: 1.6,
  level: {
    easy: { windup: 2.6, orb: 4.2, label: "Εύκολο" },
    normal: { windup: 1.9, orb: 3.4, label: "Κανονικό" },
    hard: { windup: 1.35, orb: 2.7, label: "Δύσκολο" },
  },
  /** Two players: aim rings close faster, extra drones, tougher boss. */
  coop: { windup: 0.75, bossHp: 1.7, panelHp: 8, orb: 0.8 },
  points: { trooper: 100, heavy: 300, drone: 150, orb: 50, panel: 250, boss: 2000, hostage: 200 },
};

type Kind = "trooper" | "heavy" | "drone" | "civilian" | "orb" | "boss";

interface Spawn {
  kind: Kind;
  /** Seconds after arriving at the stop. */
  at: number;
  p: V3;
  /** Comes in from this side (−1 left, 1 right). */
  side?: number;
  /** Hides behind a crate (troopers). */
  cover?: boolean;
}

interface Stop {
  cam: [number, number];
  look: V3;
  radio?: string;
  spawns: Spawn[];
}

export interface Mission {
  title: string;
  /** The briefing over the radio, one paragraph per line. */
  brief: string[];
  start: { cam: [number, number]; look: V3 };
  stops: Stop[];
}

const T = (p: V3, at: number, cover = true, side = 1): Spawn => ({ kind: "trooper", p, at, cover, side });
const H = (p: V3, at: number, side = 1): Spawn => ({ kind: "heavy", p, at, side });
const D = (p: V3, at: number, side = 1): Spawn => ({ kind: "drone", p, at, side });
const C = (p: V3, at: number, side = 1): Spawn => ({ kind: "civilian", p, at, side });

export const STORY = {
  title: "Επιχείρηση Φάρος",
  intro: [
    "Νησί Αστερίδα, 3 τα ξημερώματα. Το ερευνητικό κέντρο του νησιού σταμάτησε να απαντά.",
    "Η τεχνητή νοημοσύνη του, η ΚΙΡΚΗ, πήρε τον έλεγχο των ρομπότ φρουρών και κρατά ομήρους τους επιστήμονες. Από την κορυφή του φάρου στέλνει σήμα για να ξυπνήσει ρομπότ σε όλο τον κόσμο.",
    "Είσαι ο πράκτορας «Γεράκι». Ο Διοικητής Βέργος σε καθοδηγεί από τον ασύρματο.",
  ],
  ending: [
    "Ο πυρήνας της ΚΙΡΚΗΣ έσβησε και το σήμα σταμάτησε.",
    "Οι επιστήμονες είναι ασφαλείς και το νησί ησύχασε. Ο ήλιος βγαίνει πάνω από τον φάρο.",
    "«Καλή δουλειά, Γεράκι. Γύρνα σπίτι.» — Διοικητής Βέργος",
  ],
};

export const MISSIONS: Mission[] = [
  {
    title: "Η Αποβάθρα",
    brief: [
      "📻 «Γεράκι, η βάρκα σε αφήνει στην αποβάθρα. Τα ρομπότ φρουροί κρύβονται πίσω από κιβώτια και κοντέινερ.»",
      "«Όταν κάποιος σε σημαδεύει, εμφανίζεται ένας κύκλος γύρω του που μικραίνει. Ρίξ' τον πριν κλείσει!»",
    ],
    start: { cam: [0, 9], look: [0, 1.5, -10] },
    stops: [
      {
        cam: [0, -2],
        look: [0, 1.3, -16],
        radio: "Φρουροί πίσω από τα κιβώτια!",
        spawns: [T([-3, 0, -13], 0.6), T([3.5, 0, -15], 1.4), T([0, 0, -19], 4, false, 1), D([-2, 3.4, -17], 6.5, -1), T([-3, 0, -13], 8), T([3.5, 0, -15], 9.5)],
      },
      {
        cam: [0.5, -28],
        look: [0, 1.6, -44],
        radio: "Drones από τη θάλασσα!",
        spawns: [D([-4, 3.6, -40], 0.4, -1), D([4, 3, -42], 1.2, 1), T([-2.5, 0, -40], 2.5), T([2.5, 0, -42], 3.2), H([0, 0, -47], 6, -1), D([0, 4.5, -45], 8, 1), T([-2.5, 0, -40], 9)],
      },
      {
        cam: [0, -56],
        look: [0, 1.6, -72],
        radio: "Η είσοδος των εργαστηρίων. Καθάρισέ την!",
        spawns: [T([-3, 0, -68], 0.5), T([3, 0, -69], 0.9), H([0, 0, -74], 3, 1), D([-3, 4, -70], 5, -1), D([3, 4.4, -71], 5.6, 1), T([-3, 0, -68], 7.5), T([3, 0, -69], 9)],
      },
    ],
  },
  {
    title: "Τα Εργαστήρια",
    brief: [
      "📻 «Μπήκες. Οι επιστήμονες είναι κάπου εδώ μέσα.»",
      "«Προσοχή: όσοι φορούν ΑΣΠΡΗ ΠΟΔΙΑ και έχουν τα χέρια ψηλά είναι όμηροι. ΜΗΝ τους πυροβολήσεις. Άσ' τους να περάσουν και σώζονται.»",
    ],
    start: { cam: [0, -60], look: [0, 1.5, -80] },
    stops: [
      {
        cam: [0, -86],
        look: [0, 1.4, -102],
        radio: "Άσπρες ποδιές = όμηροι. Μην τους χτυπήσεις!",
        spawns: [C([0, 0, -97], 0.5, 1), T([-3, 0, -99], 1.6), T([3, 0, -101], 2.2), C([0, 0, -100], 5, -1), T([0, 0, -105], 6, false, 1), D([0, 3.4, -103], 8, -1), T([-3, 0, -99], 9)],
      },
      {
        cam: [-1, -110],
        look: [0, 1.4, -127],
        spawns: [T([-3.5, 0, -122], 0.5), C([-1, 0, -121], 1.5, -1), T([3, 0, -124], 2), H([0, 0, -129], 4, -1), C([1, 0, -124], 6.5, 1), D([-2, 3.5, -125], 7, -1), D([2, 3.5, -127], 7.5, 1)],
      },
      {
        cam: [0, -134],
        look: [0, 1.5, -150],
        radio: "Οι τελευταίοι φρουροί πριν βγεις έξω.",
        spawns: [T([-3, 0, -145], 0.3), T([3, 0, -146], 0.7), C([0, 0, -144], 2, 1), H([0, 0, -149], 3, 1), T([-3, 0, -145], 6), C([0, 0, -146], 7, -1), T([3, 0, -146], 8)],
      },
    ],
  },
  {
    title: "Ο Φάρος",
    brief: [
      "📻 «Βγήκες στον γκρεμό. Η ΚΙΡΚΗ έχει μεταφερθεί σε έναν ιπτάμενο πυρήνα μπροστά στον φάρο.»",
      "«Η θωράκισή του έχει τέσσερις ΜΠΛΕ πλάκες. Σπάσ' τις, και μετά χτύπα τον πυρήνα. Πυροβόλα και τις πορτοκαλί σφαίρες ενέργειας που σου στέλνει.»",
    ],
    start: { cam: [0, -140], look: [0, 2, -160] },
    stops: [
      {
        cam: [0, -160],
        look: [0, 2, -178],
        radio: "Η ΚΙΡΚΗ στέλνει ό,τι της απέμεινε!",
        spawns: [D([-4, 4, -174], 0.5, -1), D([0, 5, -176], 1, 1), D([4, 4, -174], 1.5, 1), T([-3, 0, -173], 2.2), T([3, 0, -174], 2.8), H([0, 0, -180], 5, -1), H([2, 0, -181], 8, 1)],
      },
      {
        cam: [0, -180],
        look: [0, 4.8, -196],
        radio: "Χτύπα τις μπλε πλάκες, μετά τον πυρήνα!",
        spawns: [{ kind: "boss", p: [0, 6.2, -195], at: 0.8 }],
      },
    ],
  },
];

interface Target {
  kind: Kind;
  group: THREE.Group;
  hp: number;
  state: "enter" | "idle" | "aim" | "duck" | "hidden" | "dead";
  t0: number;
  /** How long this state lasts (s). */
  dur: number;
  base: THREE.Vector3;
  side: number;
  cover: boolean;
  phase: number;
  muzzle: THREE.Object3D;
  eye?: THREE.MeshStandardMaterial;
  laser?: THREE.Mesh;
  /** Crouch depth behind cover (m). */
  crouch: number;
  arms?: THREE.Object3D[];
  // orb
  from?: THREE.Vector3;
  flight?: number;
  // boss
  panels?: { mesh: THREE.Mesh; armor: THREE.Object3D; hp: number }[];
  core?: THREE.Mesh;
  nextOrb?: number;
  nextDrone?: number;
  hitAt: number;
}

interface Bit {
  obj: THREE.Object3D;
  vel: THREE.Vector3;
  spin: THREE.Vector3;
  until: number;
  gravity: number;
  grow?: number;
}

interface Popup {
  text: string;
  sub?: string;
  color: string;
  until: number;
  at: number;
}

/** One gun: player 1 (white / green) or player 2 (orange). */
interface Player {
  aim: THREE.Vector2;
  aimTarget: THREE.Vector2;
  ammo: number;
  reloadUntil: number;
  shotAt: number;
  hitMarkAt: number;
  hover: "enemy" | "hostage" | "";
  gun: THREE.Group;
  flash: THREE.Mesh;
  light: THREE.PointLight;
  shots: number;
  hits: number;
  kills: number;
  points: number;
}

export const PLAYER_COLORS = ["#ffffff", "#ffa94d"];
const GUN_ACCENT = [0x18f08a, 0xff8c1a];

export interface PlayerResult {
  shots: number;
  hits: number;
  kills: number;
  points: number;
}

export interface MissionResult {
  /** Per player (one entry when playing alone). */
  players: PlayerResult[];
  mission: number;
  score: number;
  total: number;
  kills: number;
  shots: number;
  hits: number;
  saved: number;
  lost: number;
  damage: number;
  stars: number;
  seconds: number;
}

const DEG = Math.PI / 180;

export class ShooterGame {
  readonly sfx = new ShooterSfx();
  state: "menu" | "play" | "over" = "menu";
  level: Level = "normal";
  mission = 0;
  onHurt?: () => void;
  onKill?: () => void;
  onMissionDone?: (r: MissionResult) => void;
  onFailed?: (r: MissionResult) => void;
  onVictory?: (r: MissionResult) => void;

  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private hud: CanvasRenderingContext2D;
  private world = new THREE.Group();
  /** Things a bullet stops on (crates, walls, floor…). */
  private solid: THREE.Object3D[] = [];
  private players: Player[] = [];
  private beam = new THREE.Group();
  private ray = new THREE.Raycaster();

  private now = 0;
  private last = 0;
  /** Two players: one gun each, shared hearts, harder enemies. */
  coop = false;
  private targets: Target[] = [];
  private bits: Bit[] = [];
  private popups: Popup[] = [];
  private radio: { text: string; until: number } | null = null;

  // route
  private stop = -1;
  private phase: "walk" | "fight" | "clear" | "off" = "off";
  private phaseAt = 0;
  private fromCam = new THREE.Vector3();
  private toCam = new THREE.Vector3();
  private fromLook = new THREE.Vector3();
  private toLook = new THREE.Vector3();
  private look = new THREE.Vector3();
  private walkDur = 1;
  private spawned = 0;
  /** This stop's spawns (plus the extra ones when two play), by time. */
  private queue: Spawn[] = [];

  // player
  private health = SHOOT.health;
  private hurtAt = -9;
  private score = 0;
  private missionStartScore = 0;
  private stats = { kills: 0, shots: 0, hits: 0, saved: 0, lost: 0, damage: 0, startAt: 0 };

  constructor(canvas: HTMLCanvasElement, hudCanvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.setSize(canvas.width, canvas.height, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.camera = new THREE.PerspectiveCamera(56, canvas.width / canvas.height, 0.05, 400);
    this.scene.add(this.camera);
    this.hud = hudCanvas.getContext("2d")!;
    this.scene.add(this.world);
    this.build();
    this.players = [this.buildGun(0), this.buildGun(1)];
    const s = MISSIONS[0].start;
    this.camera.position.set(s.cam[0], SHOOT.eye, s.cam[1]);
    this.look.set(...s.look);
    this.camera.lookAt(this.look);
  }

  // ------------------------------------------------------------ input

  /** Where player p aims: x, y from -1 (left / bottom) to 1 (right / top). */
  setAim(x: number, y: number, p = 0) {
    this.players[p].aimTarget.set(Math.max(-1, Math.min(1, x)), Math.max(-1, Math.min(1, y)));
  }

  /** Player 1's aim / ammo (for tests). */
  get aim() {
    return this.players[0].aim;
  }
  get ammo() {
    return this.players[0].ammo;
  }

  private get playing() {
    return this.coop ? 2 : 1;
  }

  fire(p = 0) {
    if (this.state !== "play" || p >= this.playing) return;
    const pl = this.players[p];
    this.sfx.unlock();
    if (this.now < pl.reloadUntil) return;
    const tag = this.coop ? `Π${p + 1}: ` : "";
    if (pl.ammo <= 0) {
      this.sfx.empty();
      this.popup(`${tag}Άδειο!`, "τίναξε το κινητό για γέμισμα", "#ffd43b", 0.8);
      if (this.level === "easy") this.reload(p);
      return;
    }
    pl.ammo--;
    pl.shots++;
    this.stats.shots++;
    pl.shotAt = this.now;
    this.sfx.shot();
    if (pl.ammo === 0 && this.level === "easy") setTimeout(() => this.reload(p), 250);

    this.ray.setFromCamera(pl.aim, this.camera);
    const live = this.targets.filter((t) => t.state !== "dead").map((t) => t.group);
    const hits = this.ray.intersectObjects([...live, ...this.solid], true);
    const h = hits.find((x) => x.object.visible && !(x.object.userData.ghost as boolean));
    if (!h) return;
    const tgt = this.targetOf(h.object);
    if (!tgt) {
      this.sparks(h.point, 0xffd27a, 5);
      return;
    }
    this.stats.hits++;
    pl.hits++;
    pl.hitMarkAt = this.now;
    this.damage(tgt, h.object, h.point, p);
  }

  reload(p = 0) {
    const pl = this.players[p];
    if (this.state !== "play" || this.now < pl.reloadUntil || pl.ammo === SHOOT.clip) return;
    pl.reloadUntil = this.now + SHOOT.reloadTime;
    this.sfx.reload();
    setTimeout(() => (pl.ammo = SHOOT.clip), SHOOT.reloadTime * 1000 - 20);
  }

  // ------------------------------------------------------------ flow

  /** Start mission i (from its beginning). */
  startMission(i: number, level: Level = this.level) {
    this.level = level;
    if (i === 0) this.score = 0;
    this.mission = i;
    this.clearTargets();
    this.missionStartScore = this.score;
    this.health = SHOOT.health;
    for (const pl of this.players) Object.assign(pl, { ammo: SHOOT.clip, reloadUntil: 0, shots: 0, hits: 0, kills: 0, points: 0 });
    this.stats = { kills: 0, shots: 0, hits: 0, saved: 0, lost: 0, damage: 0, startAt: this.now };
    this.popups = [];
    const m = MISSIONS[i];
    this.camera.position.set(m.start.cam[0], SHOOT.eye, m.start.cam[1]);
    this.look.set(...m.start.look);
    this.stop = -1;
    this.state = "play";
    this.sfx.stopMusic();
    this.nextStop();
    this.popup(`Αποστολή ${i + 1}: ${m.title}`, undefined, "#d7f34a", 2.5);
  }

  /** Back to the menu (scene keeps drawing). */
  toMenu() {
    this.state = "menu";
    this.phase = "off";
    this.clearTargets();
  }

  private clearTargets() {
    for (const t of this.targets) {
      this.world.remove(t.group);
      if (t.laser) this.world.remove(t.laser);
    }
    this.targets = [];
  }

  private nextStop() {
    const m = MISSIONS[this.mission];
    this.stop++;
    if (this.stop >= m.stops.length) return this.missionDone();
    const s = m.stops[this.stop];
    this.fromCam.copy(this.camera.position);
    this.toCam.set(s.cam[0], SHOOT.eye, s.cam[1]);
    this.fromLook.copy(this.look);
    this.toLook.set(...s.look);
    this.walkDur = Math.max(1.6, this.fromCam.distanceTo(this.toCam) / SHOOT.walkSpeed);
    this.phase = "walk";
    this.phaseAt = this.now;
  }

  private result(): MissionResult {
    const st = this.stats;
    const acc = st.shots ? st.hits / st.shots : 0;
    const stars = st.lost === 0 && st.damage <= 1 && acc >= 0.55 ? 3 : st.damage <= 3 && acc >= 0.35 ? 2 : 1;
    return {
      players: this.players.slice(0, this.playing).map((p) => ({ shots: p.shots, hits: p.hits, kills: p.kills, points: p.points })),
      mission: this.mission,
      score: Math.round(this.score - this.missionStartScore),
      total: Math.round(this.score),
      kills: st.kills,
      shots: st.shots,
      hits: st.hits,
      saved: st.saved,
      lost: st.lost,
      damage: st.damage,
      stars,
      seconds: Math.round(this.now - st.startAt),
    };
  }

  private missionDone() {
    this.phase = "off";
    const r = this.result();
    // Bonus: hearts left and accuracy.
    const bonus = this.health * 100 + Math.round((r.shots ? r.hits / r.shots : 0) * 500);
    this.score += bonus;
    r.score += bonus;
    r.total += bonus;
    this.state = "over";
    if (this.mission === MISSIONS.length - 1) {
      this.sfx.fanfare(true);
      const best = Number(localStorage.getItem("shooter-best") ?? 0);
      if (r.total > best) localStorage.setItem("shooter-best", String(r.total));
      this.onVictory?.(r);
    } else {
      this.sfx.fanfare(true);
      this.onMissionDone?.(r);
    }
  }

  private failed() {
    this.state = "over";
    this.phase = "off";
    this.sfx.fanfare(false);
    this.score = this.missionStartScore;
    for (const t of this.targets) if (t.laser) t.laser.visible = false;
    this.onFailed?.(this.result());
  }

  // ------------------------------------------------------------ simulation

  frame(nowMs: number) {
    this.now = nowMs / 1000;
    const dt = this.last ? Math.min(0.1, this.now - this.last) : 0;
    this.last = this.now;
    const k = 1 - Math.exp(-dt * 22);
    for (const pl of this.players) pl.aim.lerp(pl.aimTarget, k);
    if (this.state === "play") this.step(dt);
    this.animate(dt);
    this.render();
  }

  private step(dt: number) {
    const now = this.now;
    const m = MISSIONS[this.mission];
    const stop = m.stops[this.stop];
    if (this.phase === "walk") {
      const k = Math.min(1, (now - this.phaseAt) / this.walkDur);
      const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
      this.camera.position.lerpVectors(this.fromCam, this.toCam, e);
      this.camera.position.y = SHOOT.eye + Math.abs(Math.sin(k * this.walkDur * 5.5)) * 0.05 * Math.sin(k * Math.PI);
      this.look.lerpVectors(this.fromLook, this.toLook, Math.min(1, e * 1.3));
      if (k >= 1) {
        this.phase = "fight";
        this.phaseAt = now;
        this.spawned = 0;
        this.queue = [...stop.spawns];
        if (this.coop) {
          // Two guns: every guard / heavy brings a drone, every second drone a guard in the open.
          stop.spawns.forEach((sp, i) => {
            if (sp.kind === "trooper" || sp.kind === "heavy") this.queue.push(D([-sp.p[0] * 0.8 + (i % 2 ? 1.5 : -1.5), 3.6 + (i % 3) * 0.5, sp.p[2] - 2], sp.at + 1.3, i % 2 ? 1 : -1));
            else if (sp.kind === "drone" && i % 2 === 0) this.queue.push(T([sp.p[0] * -0.5, 0, sp.p[2] - 3], sp.at + 2, false, i % 4 ? 1 : -1));
          });
          this.queue.sort((a, b) => a.at - b.at);
        }
        if (stop.radio) this.say(stop.radio);
      }
    } else if (this.phase === "fight") {
      const t = now - this.phaseAt;
      while (this.spawned < this.queue.length && this.queue[this.spawned].at <= t) this.spawn(this.queue[this.spawned++]);
      const left = this.targets.some((x) => x.state !== "dead" && x.kind !== "civilian");
      if (this.spawned >= this.queue.length && !left) {
        this.phase = "clear";
        this.phaseAt = now;
        for (const x of this.targets) if (x.kind === "civilian" && x.state !== "dead") this.rescue(x);
      }
    } else if (this.phase === "clear" && now - this.phaseAt > 1.1) {
      this.clearTargets();
      this.nextStop();
      return;
    }
    this.updateTargets(dt);
  }

  private windup() {
    return SHOOT.level[this.level].windup * (this.coop ? SHOOT.coop.windup : 1);
  }

  private updateTargets(dt: number) {
    const now = this.now;
    const cam = this.camera.position;
    for (const t of this.targets) {
      if (t.state === "dead") continue;
      const since = now - t.t0;
      const g = t.group;
      switch (t.kind) {
        case "trooper":
        case "heavy": {
          if (t.state === "enter") {
            const k = Math.min(1, since / t.dur);
            if (t.cover) g.position.set(t.base.x, -t.crouch * (1 - k), t.base.z);
            else {
              g.position.set(t.base.x + t.side * 7 * (1 - k), Math.abs(Math.sin(since * 11)) * 0.08 * (1 - k), t.base.z);
            }
            if (k >= 1) this.setState(t, "idle", 0.35 + Math.random() * 0.6);
          } else if (t.state === "idle" && since > t.dur) this.startAim(t);
          else if (t.state === "aim" && since > t.dur) {
            this.enemyShot(t);
            if (t.cover) this.setState(t, "duck", 0.3);
            else this.setState(t, "idle", 1.1 + Math.random() * 1.2);
          } else if (t.state === "duck") {
            const k = Math.min(1, since / t.dur);
            g.position.y = -t.crouch * k;
            if (k >= 1) this.setState(t, "hidden", 1.3 + Math.random() * 1.6);
          } else if (t.state === "hidden" && since > t.dur) this.setState(t, "enter", 0.35);
          if (t.state === "idle" && !t.cover) {
            // Side-step a little so it's not a sitting duck.
            g.position.x = t.base.x + Math.sin(now * 1.3 + t.phase) * 0.6;
          }
          g.lookAt(cam.x, g.position.y, cam.z);
          break;
        }
        case "drone": {
          const hover = new THREE.Vector3(Math.sin(now * 0.9 + t.phase) * 2.4, Math.sin(now * 1.7 + t.phase) * 0.45, Math.cos(now * 0.6 + t.phase) * 0.8).add(t.base);
          if (t.state === "enter") {
            const k = Math.min(1, since / t.dur);
            const e = 1 - (1 - k) ** 3;
            const from = t.base.clone().add(new THREE.Vector3(t.side * 12, 7, -10));
            g.position.lerpVectors(from, hover, e);
            if (k >= 1) this.setState(t, "idle", 0.4 + Math.random() * 0.8);
          } else {
            g.position.lerp(hover, Math.min(1, dt * 3));
            if (t.state === "idle" && since > t.dur) this.startAim(t);
            else if (t.state === "aim" && since > t.dur) {
              this.enemyShot(t);
              this.setState(t, "idle", 1.3 + Math.random() * 1.2);
            }
          }
          g.lookAt(cam);
          g.children[1].rotation.y += dt * 25; // rotor ring
          break;
        }
        case "civilian": {
          const k = since / t.dur;
          g.position.set(t.base.x + t.side * 6 * (1 - 2 * k), Math.abs(Math.sin(since * 9)) * 0.06, t.base.z);
          g.rotation.y = t.side > 0 ? -Math.PI / 2 : Math.PI / 2;
          g.rotation.y += 0.5 * -t.side; // a bit towards you
          if (t.arms) for (const a of t.arms) a.rotation.z = Math.sin(since * 9) * 0.25 * (a.position.x > 0 ? 1 : -1);
          if (k >= 1) this.rescue(t);
          break;
        }
        case "orb": {
          const k = since / t.flight!;
          const to = cam.clone().add(new THREE.Vector3(0, -0.25, 0));
          g.position.lerpVectors(t.from!, to, k);
          g.position.y += Math.sin(k * Math.PI) * 1.2;
          g.rotation.x += dt * 4;
          g.rotation.y += dt * 5;
          g.scale.setScalar(0.8 + 0.15 * Math.sin(now * 20));
          if (k >= 1) {
            this.kill(t, false);
            this.hurt("Σε βρήκε σφαίρα ενέργειας!");
          }
          break;
        }
        case "boss": {
          const k = Math.min(1, since / 2.5);
          const hover = new THREE.Vector3(Math.sin(now * 0.45) * 3.5, Math.sin(now * 0.8) * 0.7 + (1 - k) * 12, 0).add(t.base);
          g.position.copy(hover);
          g.lookAt(cam);
          t.core!.rotation.y += dt * 1.2;
          const exposed = t.panels!.every((p) => p.hp <= 0);
          const cm = t.core!.material as THREE.MeshStandardMaterial;
          cm.emissiveIntensity = exposed ? 1.6 + Math.sin(now * 10) * 0.6 : 0.9 + Math.sin(now * 3) * 0.2;
          cm.emissive.setHex(exposed ? 0xff3355 : 0x9b4dff);
          if (k < 1) break;
          const lv = SHOOT.level[this.level];
          if (now > t.nextOrb!) {
            t.nextOrb = now + (exposed ? 1.6 : 2.4) * (lv.windup / 1.9) + Math.random() * 0.8;
            this.spawnOrb(t);
          }
          if (now > t.nextDrone!) {
            t.nextDrone = now + 9 + Math.random() * 4;
            if (this.targets.filter((x) => x.kind === "drone" && x.state !== "dead").length < 2) {
              this.spawn({ kind: "drone", p: [t.base.x + (Math.random() < 0.5 ? -5 : 5), 4 + Math.random() * 2, t.base.z + 8], at: 0, side: Math.random() < 0.5 ? -1 : 1 });
            }
          }
          break;
        }
      }
      // Laser sight while aiming.
      if (t.laser) {
        t.laser.visible = t.state === "aim";
        if (t.laser.visible) {
          const a = t.muzzle.getWorldPosition(new THREE.Vector3());
          const b = cam.clone().add(new THREE.Vector3(0.25, -0.35, 0));
          const k = Math.min(1, since / t.dur);
          t.laser.position.copy(a).lerp(b, 0.5);
          t.laser.scale.set(1, 1, a.distanceTo(b));
          t.laser.lookAt(b);
          const mat = t.laser.material as THREE.MeshBasicMaterial;
          mat.color.setRGB(1, 0.85 * (1 - k), 0.1 * (1 - k));
          mat.opacity = 0.25 + 0.55 * k;
        }
      }
      if (t.eye) t.eye.emissiveIntensity = t.state === "aim" ? 2 + Math.sin(now * 25) : 1;
    }
    this.targets = this.targets.filter((t) => {
      if (t.state !== "dead") return true;
      this.world.remove(t.group);
      if (t.laser) this.world.remove(t.laser);
      return false;
    });
  }

  private setState(t: Target, s: Target["state"], dur: number) {
    t.state = s;
    t.t0 = this.now;
    t.dur = dur;
  }

  private startAim(t: Target) {
    const k = t.kind === "drone" ? 1.1 : t.kind === "heavy" ? 1.15 : 1;
    this.setState(t, "aim", this.windup() * k * (0.9 + Math.random() * 0.2));
    this.sfx.lockOn();
  }

  private enemyShot(t: Target) {
    this.sfx.zap();
    const p = t.muzzle.getWorldPosition(new THREE.Vector3());
    this.flashAt(p, 0xff3030, 0.35);
    this.hurt(t.kind === "drone" ? "Σε χτύπησε drone!" : "Σε πέτυχαν!");
  }

  private hurt(what: string) {
    if (this.state !== "play" || this.now - this.hurtAt < 0.4) return;
    this.hurtAt = this.now;
    this.health--;
    this.stats.damage++;
    this.sfx.hurt();
    this.onHurt?.();
    if (this.health <= 0) return this.failed();
    this.popup(what, `${"❤️".repeat(this.health)} απομένουν`, "#ff6b6b", 1.3);
  }

  private rescue(t: Target) {
    t.state = "dead";
    this.stats.saved++;
    this.score += SHOOT.points.hostage;
    this.sfx.saved();
    this.popup("Όμηρος σώθηκε!", `+${SHOOT.points.hostage}`, "#74c0fc", 1.2);
  }

  private targetOf(o: THREE.Object3D | null): Target | null {
    while (o) {
      if (o.userData.target) return o.userData.target as Target;
      o = o.parent;
    }
    return null;
  }

  private damage(t: Target, part: THREE.Object3D, at: THREE.Vector3, by = 0) {
    if (t.kind === "civilian") {
      t.state = "dead";
      this.stats.lost++;
      this.sfx.oops();
      this.flashAt(at, 0xffffff, 0.3);
      this.breakUp(t.group, at, 0.6);
      this.hurtAt = -9;
      this.hurt("Χτύπησες όμηρο!");
      return;
    }
    if (t.kind === "boss") {
      const pi = part.userData.panel as number | undefined;
      const exposed = t.panels!.every((p) => p.hp <= 0);
      if (pi != null && t.panels![pi].hp > 0) {
        const p = t.panels![pi];
        p.hp--;
        this.sparks(at, 0x66d9ff, 8);
        this.sfx.ping();
        (p.mesh.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.5 + p.hp * 0.4;
        if (p.hp <= 0) {
          p.mesh.visible = false;
          this.breakUp(p.armor, at, 1);
          this.award(by, SHOOT.points.panel);
          this.sfx.breakApart(true);
          const left = t.panels!.filter((x) => x.hp > 0).length;
          if (left) this.popup("Πλάκα έσπασε!", `έμειναν ${left}`, "#66d9ff", 1.3);
          else {
            this.popup("Ο ΠΥΡΗΝΑΣ ΕΚΤΕΘΗΚΕ!", "χτύπα τον στο κέντρο!", "#ff4d6d", 2);
            this.sfx.alarm();
          }
        }
      } else if (exposed && part === t.core) {
        t.hp--;
        this.sparks(at, 0xff4d6d, 10);
        this.sfx.ping();
        t.hitAt = this.now;
        if (t.hp <= 0) {
          this.award(by, SHOOT.points.boss);
          this.stats.kills++;
          this.players[by].kills++;
          this.sfx.boom();
          for (let i = 0; i < 6; i++) {
            const p = t.group.position.clone().add(new THREE.Vector3((Math.random() - 0.5) * 4, (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 2));
            setTimeout(() => this.flashAt(p, 0xffa040, 2.2), i * 140);
          }
          t.state = "dead";
          this.breakUp(t.group, at, 1.5);
          for (const x of this.targets) if (x.state !== "dead") this.kill(x, false);
          this.popup("Η ΚΙΡΚΗ ΕΠΕΣΕ!", `+${SHOOT.points.boss}`, "#d7f34a", 3);
        }
      } else {
        this.sparks(at, 0xcccccc, 4);
        this.sfx.ping();
        if (!exposed) this.popup("Θωράκιση!", "χτύπα τις μπλε πλάκες", "#adb5bd", 0.7);
      }
      return;
    }
    t.hp--;
    t.hitAt = this.now;
    this.sparks(at, 0xffd27a, 6);
    if (t.hp > 0) {
      this.sfx.ping();
      this.popup("Θωρακισμένος!", `άλλες ${t.hp}`, "#ffa94d", 0.7);
      return;
    }
    this.kill(t, true, at, by);
  }

  private kill(t: Target, byYou: boolean, at?: THREE.Vector3, by = 0) {
    t.state = "dead";
    if (t.laser) t.laser.visible = false;
    const p = at ?? t.group.position.clone();
    if (t.kind === "orb") {
      this.flashAt(t.group.position, 0xffa040, byYou ? 0.8 : 0.5);
      if (byYou) {
        this.award(by, SHOOT.points.orb);
        this.sfx.breakApart();
      }
      return;
    }
    if (byYou) {
      const pts = SHOOT.points[t.kind as "trooper" | "heavy" | "drone"] ?? 100;
      this.award(by, pts);
      this.stats.kills++;
      this.players[by].kills++;
      this.onKill?.();
      this.popup(`+${pts}`, undefined, "#69db7c", 0.7);
    }
    this.sfx.breakApart(t.kind === "heavy");
    if (t.kind === "drone") this.flashAt(t.group.position, 0xffa040, 1.1);
    this.breakUp(t.group, p, t.kind === "heavy" ? 1.2 : 1);
  }

  private spawn(s: Spawn) {
    const base = new THREE.Vector3(...s.p);
    const t: Target = {
      kind: s.kind,
      group: new THREE.Group(),
      hp: 1,
      state: "enter",
      t0: this.now,
      dur: 0.45,
      base,
      side: s.side ?? 1,
      cover: !!s.cover,
      phase: Math.random() * 10,
      muzzle: new THREE.Object3D(),
      crouch: 1.05,
      hitAt: -9,
    };
    if (s.kind === "trooper" || s.kind === "heavy") this.makeRobot(t, s.kind === "heavy");
    else if (s.kind === "drone") this.makeDrone(t);
    else if (s.kind === "civilian") this.makeCivilian(t);
    else if (s.kind === "boss") this.makeBoss(t);
    if (!t.cover && (s.kind === "trooper" || s.kind === "heavy")) t.dur = 1.1;
    if (s.kind === "drone") t.dur = 1.6;
    if (s.kind === "civilian") {
      t.dur = 4.6;
      t.state = "idle";
    }
    t.group.userData.target = t;
    t.group.position.copy(base);
    if (t.cover) t.group.position.y = -t.crouch;
    this.world.add(t.group);
    if (s.kind !== "civilian" && s.kind !== "boss") {
      const laser = new THREE.Mesh(
        new THREE.BoxGeometry(0.018, 0.018, 1),
        new THREE.MeshBasicMaterial({ color: 0xff2020, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      laser.visible = false;
      t.laser = laser;
      this.world.add(laser);
    }
    this.targets.push(t);
  }

  private spawnOrb(boss: Target) {
    const from = boss.group.position.clone();
    const o: Target = {
      kind: "orb",
      group: new THREE.Group(),
      hp: 1,
      state: "aim",
      t0: this.now,
      dur: SHOOT.level[this.level].orb * (this.coop ? SHOOT.coop.orb : 1),
      base: from.clone(),
      side: 1,
      cover: false,
      phase: 0,
      muzzle: new THREE.Object3D(),
      crouch: 0,
      from,
      flight: SHOOT.level[this.level].orb * (this.coop ? SHOOT.coop.orb : 1),
      hitAt: -9,
    };
    const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.38, 1), new THREE.MeshStandardMaterial({ color: 0xffa040, emissive: 0xff7a1a, emissiveIntensity: 1.8, flatShading: true }));
    const halo = new THREE.Mesh(new THREE.SphereGeometry(0.7, 16, 12), new THREE.MeshBasicMaterial({ color: 0xff9a3a, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false }));
    halo.userData.ghost = true;
    // A slightly bigger invisible ball so it's easier to hit.
    const hit = new THREE.Mesh(new THREE.SphereGeometry(0.75, 8, 6), new THREE.MeshBasicMaterial({ visible: false }));
    o.group.add(core, halo, hit);
    o.group.userData.target = o;
    o.group.position.copy(from);
    this.world.add(o.group);
    this.targets.push(o);
    this.sfx.orb();
  }

  // ------------------------------------------------------------ models

  private mat(color: number, extra: THREE.MeshStandardMaterialParameters = {}) {
    return new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.3, ...extra });
  }

  private box(w: number, h: number, d: number, m: THREE.Material, x = 0, y = 0, z = 0, parent?: THREE.Object3D) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    b.position.set(x, y, z);
    (parent ?? this.world).add(b);
    return b;
  }

  private makeRobot(t: Target, heavy: boolean) {
    const g = t.group;
    const body = this.mat(heavy ? 0xd07a2a : 0x8d99a8, { metalness: 0.45, roughness: 0.45 });
    const dark = this.mat(0x3a4049, { metalness: 0.5 });
    const eye = new THREE.MeshStandardMaterial({ color: 0xff2a2a, emissive: 0xff2020, emissiveIntensity: 1 });
    this.box(0.22, 0.85, 0.24, dark, -0.16, 0.43, 0, g);
    this.box(0.22, 0.85, 0.24, dark, 0.16, 0.43, 0, g);
    this.box(0.62, 0.7, 0.36, body, 0, 1.2, 0, g);
    this.box(0.4, 0.14, 0.3, dark, 0, 1.6, 0, g);
    const head = this.box(0.34, 0.3, 0.32, body, 0, 1.78, 0, g);
    this.box(0.26, 0.06, 0.02, eye, 0, 0.02, 0.17, head);
    this.box(0.16, 0.6, 0.18, body, -0.42, 1.2, 0, g);
    const arm = new THREE.Group();
    arm.position.set(0.42, 1.45, 0);
    g.add(arm);
    this.box(0.16, 0.16, 0.6, body, 0, 0, 0.25, arm);
    this.box(0.12, 0.14, 0.5, dark, 0, 0.02, 0.6, arm);
    t.muzzle.position.set(0, 0.02, 0.88);
    arm.add(t.muzzle);
    if (heavy) {
      this.box(0.9, 0.16, 0.44, dark, 0, 1.5, 0, g);
      g.scale.setScalar(1.25);
      t.hp = this.coop ? 5 : 3;
      t.crouch = 1.35;
    }
    t.eye = eye;
  }

  private makeDrone(t: Target) {
    const g = t.group;
    const shell = new THREE.Mesh(new THREE.IcosahedronGeometry(0.42, 0), this.mat(0x59606b, { metalness: 0.7, roughness: 0.35, flatShading: true }));
    g.add(shell);
    const ring = new THREE.Group();
    g.add(ring);
    const ringMesh = new THREE.Mesh(new THREE.TorusGeometry(0.72, 0.05, 6, 24), this.mat(0x2a2f36));
    ringMesh.rotation.x = Math.PI / 2;
    ring.add(ringMesh);
    for (let i = 0; i < 4; i++) {
      const b = this.box(0.62, 0.02, 0.08, this.mat(0x9aa3ad), 0, 0.05, 0, ring);
      b.rotation.y = (i * Math.PI) / 4;
    }
    const eye = new THREE.MeshStandardMaterial({ color: 0xff3030, emissive: 0xff2020, emissiveIntensity: 1 });
    const e = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 8), eye);
    e.position.z = 0.36;
    g.add(e);
    t.muzzle.position.set(0, -0.1, 0.4);
    g.add(t.muzzle);
    t.eye = eye;
    // Bigger invisible shape: drones are small and fast.
    const hit = new THREE.Mesh(new THREE.SphereGeometry(0.8, 8, 6), new THREE.MeshBasicMaterial({ visible: false }));
    g.add(hit);
  }

  private makeCivilian(t: Target) {
    const g = t.group;
    const coat = this.mat(0xf1f3f5, { metalness: 0, roughness: 0.9 });
    const skin = this.mat(0xe0b089, { metalness: 0, roughness: 0.8 });
    const pants = this.mat(0x2b3a55, { metalness: 0 });
    this.box(0.2, 0.85, 0.22, pants, -0.13, 0.43, 0, g);
    this.box(0.2, 0.85, 0.22, pants, 0.13, 0.43, 0, g);
    this.box(0.56, 0.8, 0.32, coat, 0, 1.25, 0, g);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.17, 16, 12), skin);
    head.position.y = 1.85;
    g.add(head);
    this.box(0.3, 0.08, 0.3, this.mat(0x5a3b22, { metalness: 0 }), 0, 1.98, 0, g);
    t.arms = [];
    for (const sx of [-1, 1]) {
      const arm = new THREE.Group();
      arm.position.set(sx * 0.34, 1.55, 0);
      this.box(0.13, 0.62, 0.14, coat, 0, 0.3, 0, arm);
      g.add(arm);
      t.arms.push(arm);
    }
  }

  private makeBoss(t: Target) {
    const g = t.group;
    t.hp = Math.round(14 * (this.coop ? SHOOT.coop.bossHp : 1));
    const core = new THREE.Mesh(new THREE.IcosahedronGeometry(1.25, 1), new THREE.MeshStandardMaterial({ color: 0x2a0f45, emissive: 0x9b4dff, emissiveIntensity: 1, flatShading: true, metalness: 0.4, roughness: 0.3 }));
    g.add(core);
    t.core = core;
    const halo = new THREE.Mesh(new THREE.SphereGeometry(2.2, 24, 16), new THREE.MeshBasicMaterial({ color: 0x9b4dff, transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false }));
    halo.userData.ghost = true;
    g.add(halo);
    const frame = this.mat(0x30343b, { metalness: 0.8, roughness: 0.35 });
    t.panels = [];
    const spots: [number, number][] = [[-1.9, 0], [1.9, 0], [0, 1.9], [0, -1.9]];
    spots.forEach(([x, y], i) => {
      const armor = new THREE.Group();
      armor.position.set(x, y, 0.4);
      g.add(armor);
      const horiz = y === 0;
      this.box(horiz ? 0.9 : 1.6, horiz ? 1.6 : 0.9, 0.5, frame, 0, 0, 0, armor);
      const m = new THREE.MeshStandardMaterial({ color: 0x0b6b8f, emissive: 0x33ccff, emissiveIntensity: 2.4 });
      const spot = this.box(horiz ? 0.55 : 1.05, horiz ? 1.05 : 0.55, 0.12, m, 0, 0, 0.3, armor);
      spot.userData.panel = i;
      t.panels!.push({ mesh: spot, armor, hp: this.coop ? SHOOT.coop.panelHp : 5 });
    });
    // Spikes / ring around it.
    const ring = new THREE.Mesh(new THREE.TorusGeometry(2.6, 0.12, 8, 40), frame);
    g.add(ring);
    t.muzzle.position.set(0, 0, 1.4);
    g.add(t.muzzle);
    g.scale.setScalar(1.3);
    t.nextOrb = this.now + 3.2;
    t.nextDrone = this.now + 8;
    this.sfx.alarm();
  }

  private buildGun(p: number): Player {
    const g = new THREE.Group();
    const metal = this.mat(0x2b2f35, { metalness: 0.8, roughness: 0.35 });
    const grip = this.mat(0x1b1d21, { metalness: 0.2, roughness: 0.8 });
    const accent = new THREE.MeshStandardMaterial({ color: GUN_ACCENT[p], emissive: GUN_ACCENT[p], emissiveIntensity: 0.9 });
    this.box(0.07, 0.08, 0.36, metal, 0, 0, -0.1, g);
    this.box(0.05, 0.05, 0.12, metal, 0, 0.0, -0.33, g);
    const handle = this.box(0.06, 0.17, 0.08, grip, 0, -0.11, 0.03, g);
    handle.rotation.x = -0.25;
    this.box(0.02, 0.012, 0.22, accent, 0, 0.046, -0.12, g);
    const flash = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    flash.position.set(0, 0, -0.43);
    flash.visible = false;
    g.add(flash);
    const light = new THREE.PointLight(0xffc870, 0, 12, 1.5);
    light.position.set(0, 0, -0.5);
    g.add(light);
    g.scale.setScalar(0.75);
    g.visible = p === 0;
    this.camera.add(g);
    return {
      aim: new THREE.Vector2(),
      aimTarget: new THREE.Vector2(),
      ammo: SHOOT.clip,
      reloadUntil: 0,
      shotAt: -9,
      hitMarkAt: -9,
      hover: "",
      gun: g,
      flash,
      light,
      shots: 0,
      hits: 0,
      kills: 0,
      points: 0,
    };
  }

  /** Points for player p (and the team). */
  private award(p: number, pts: number) {
    this.score += pts;
    this.players[p].points += pts;
  }

  // ------------------------------------------------------------ the island

  private planks() {
    const c = document.createElement("canvas");
    c.width = c.height = 256;
    const g = c.getContext("2d")!;
    for (let i = 0; i < 8; i++) {
      const v = 70 + Math.floor(Math.random() * 25);
      g.fillStyle = `rgb(${v + 20},${v},${v - 25})`;
      g.fillRect(i * 32, 0, 32, 256);
      g.fillStyle = "rgba(0,0,0,0.5)";
      g.fillRect(i * 32, 0, 2, 256);
      g.fillRect(i * 32, Math.random() * 256, 32, 2);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private tiles() {
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const g = c.getContext("2d")!;
    g.fillStyle = "#8a9099";
    g.fillRect(0, 0, 128, 128);
    g.strokeStyle = "#5d636b";
    g.lineWidth = 3;
    g.strokeRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private build() {
    const sky = 0x0d1a33;
    this.scene.background = new THREE.Color(sky);
    this.scene.fog = new THREE.Fog(sky, 30, 110);
    this.scene.add(new THREE.HemisphereLight(0x9fb4e0, 0x2a2830, 1.8));
    const moon = new THREE.DirectionalLight(0xbcd0ff, 1.6);
    moon.position.set(-20, 30, 10);
    this.scene.add(moon);

    // Stars and moon.
    const sp: number[] = [];
    for (let i = 0; i < 700; i++) {
      const a = Math.random() * Math.PI * 2, e = Math.random() * 1.3 + 0.05;
      sp.push(Math.cos(a) * Math.cos(e) * 250, Math.sin(e) * 250, Math.sin(a) * Math.cos(e) * 250 - 120);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute("position", new THREE.Float32BufferAttribute(sp, 3));
    this.scene.add(new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xffffff, size: 1.2, sizeAttenuation: false, fog: false })));
    const moonBall = new THREE.Mesh(new THREE.SphereGeometry(8, 24, 16), new THREE.MeshBasicMaterial({ color: 0xf4f1dc, fog: false }));
    moonBall.position.set(-140, 120, -300);
    this.scene.add(moonBall);

    // Sea.
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(800, 800), new THREE.MeshStandardMaterial({ color: 0x0b2440, roughness: 0.25, metalness: 0.4 }));
    sea.rotation.x = -Math.PI / 2;
    sea.position.set(0, -1.4, -100);
    this.world.add(sea);
    this.solid.push(sea);

    this.buildDocks();
    this.buildLab();
    this.buildCliff();
    this.buildCovers();
  }

  private buildDocks() {
    const tex = this.planks();
    tex.repeat.set(2, 12);
    const dock = this.box(16, 0.6, 92, this.mat(0xffffff, { map: tex, metalness: 0, roughness: 0.9 }), 0, -0.3, -33);
    this.solid.push(dock);
    // Posts in the water.
    const post = this.mat(0x3d2f22, { metalness: 0 });
    for (let z = 10; z > -80; z -= 6) for (const x of [-8, 8]) this.box(0.4, 2.4, 0.4, post, x, -0.6, z);
    // Containers.
    const colors = [0x9c2f2f, 0x2f5f9c, 0x3f7f4a, 0xb08a2e, 0x6b4a8f];
    const cont = (x: number, z: number, y = 0, rot = 0, c = 0) => {
      const m = this.mat(colors[c % colors.length], { metalness: 0.5, roughness: 0.6 });
      const b = this.box(2.4, 2.6, 6, m, x, y + 1.3, z);
      b.rotation.y = rot;
      for (let i = -2; i <= 2; i++) this.box(2.44, 2.4, 0.08, this.mat(0x000000, { transparent: true, opacity: 0.25 }), 0, 0, i * 1.2, b);
      this.solid.push(b);
    };
    cont(-6, -20, 0, 0, 0);
    cont(-6, -20, 2.6, 0, 1);
    cont(6.2, -24, 0, 0.1, 2);
    cont(-6.2, -45, 0, -0.05, 3);
    cont(6, -48, 0, 0, 4);
    cont(6, -48, 2.6, 0.05, 0);
    cont(-6, -64, 0, 0, 1);
    cont(6.3, -66, 0, 0, 3);
    // Lamp posts with warm light.
    for (const [x, z] of [[-6.8, -9], [6.8, -36], [-6.8, -60]] as [number, number][]) {
      this.box(0.15, 5, 0.15, this.mat(0x222222), x, 2.5, z);
      this.box(0.5, 0.2, 0.3, new THREE.MeshStandardMaterial({ color: 0xffe2a8, emissive: 0xffc46b, emissiveIntensity: 2 }), x, 5, z);
      const l = new THREE.PointLight(0xffc46b, 30, 22, 1.4);
      l.position.set(x, 4.6, z);
      this.world.add(l);
    }
    // A boat at the start.
    const hull = this.box(3, 1.2, 7, this.mat(0xdedede), -10.5, -0.7, 6);
    hull.rotation.y = 0.15;
    this.box(1.6, 1, 2, this.mat(0x2b5d8a), 0, 1, 0.5, hull);
  }

  private buildLab() {
    const z0 = -80, z1 = -152, w = 7, h = 5;
    const wall = this.mat(0x6c7480, { metalness: 0.2, roughness: 0.8 });
    const tex = this.tiles();
    tex.repeat.set(7, 36);
    const floor = this.box(2 * w, 0.4, z0 - z1, this.mat(0xffffff, { map: tex, metalness: 0.1, roughness: 0.6 }), 0, -0.2, (z0 + z1) / 2);
    this.solid.push(floor);
    const len = z0 - z1;
    this.solid.push(this.box(0.4, h, len, wall, -w, h / 2, (z0 + z1) / 2));
    this.solid.push(this.box(0.4, h, len, wall, w, h / 2, (z0 + z1) / 2));
    this.solid.push(this.box(2 * w + 0.4, 0.3, len, this.mat(0x3a3f47), 0, h + 0.15, (z0 + z1) / 2));
    // Front and back walls with a big door.
    for (const z of [z0, z1]) {
      this.solid.push(this.box(w - 2.2, h, 0.4, wall, -(w + 2.2) / 2, h / 2, z));
      this.solid.push(this.box(w - 2.2, h, 0.4, wall, (w + 2.2) / 2, h / 2, z));
      this.solid.push(this.box(4.4, h - 3.4, 0.4, wall, 0, 3.4 + (h - 3.4) / 2, z));
    }
    // Sign over the entrance.
    const c = document.createElement("canvas");
    c.width = 512;
    c.height = 96;
    const g = c.getContext("2d")!;
    g.fillStyle = "#101820";
    g.fillRect(0, 0, 512, 96);
    g.fillStyle = "#7ff0ff";
    g.font = "bold 56px system-ui, sans-serif";
    g.textAlign = "center";
    g.fillText("ΚΕΝΤΡΟ ΚΙΡΚΗ", 256, 68);
    const st = new THREE.CanvasTexture(c);
    st.colorSpace = THREE.SRGBColorSpace;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 0.8), new THREE.MeshBasicMaterial({ map: st }));
    sign.position.set(0, 4.3, z0 + 0.22);
    this.world.add(sign);
    // Ceiling lights.
    const lamp = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xdff4ff, emissiveIntensity: 1.6 });
    for (let z = z0 - 5; z > z1; z -= 8) this.box(3, 0.08, 0.5, lamp, 0, h - 0.05, z);
    for (const z of [-92, -116, -140]) {
      const l = new THREE.PointLight(0xdff4ff, 40, 26, 1.3);
      l.position.set(0, h - 0.6, z);
      this.world.add(l);
    }
    // Lab benches, screens and glass tanks along the walls.
    const bench = this.mat(0xd9dde2, { metalness: 0.3 });
    const screen = new THREE.MeshStandardMaterial({ color: 0x0a2030, emissive: 0x2ad1ff, emissiveIntensity: 1.1 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x66e0ff, emissive: 0x1a8fb0, emissiveIntensity: 0.6, transparent: true, opacity: 0.45 });
    for (let z = z0 - 7; z > z1 + 4; z -= 9) {
      for (const x of [-5.6, 5.6]) {
        this.solid.push(this.box(1.6, 1, 3, bench, x, 0.5, z));
        this.box(0.06, 0.7, 1.2, screen, x - Math.sign(x) * 0.7, 1.6, z);
      }
    }
    for (const [x, z] of [[-5.5, -104], [5.5, -132], [-5.5, -128]] as [number, number][]) {
      const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.8, 3, 20), glass);
      tank.position.set(x, 1.5, z);
      this.world.add(tank);
    }
  }

  private buildCliff() {
    const grass = this.mat(0x26361f, { metalness: 0, roughness: 1 });
    const g = this.box(70, 1, 100, grass, 0, -0.5, -200);
    this.solid.push(g);
    const rock = this.mat(0x4a4d52, { metalness: 0, roughness: 1, flatShading: true });
    for (let i = 0; i < 26; i++) {
      const r = new THREE.Mesh(new THREE.DodecahedronGeometry(0.6 + Math.random() * 1.6, 0), rock);
      const side = Math.random() < 0.5 ? -1 : 1;
      r.position.set(side * (6 + Math.random() * 18), 0.2, -156 - Math.random() * 80);
      r.rotation.set(Math.random() * 3, Math.random() * 3, 0);
      this.world.add(r);
      this.solid.push(r);
    }
    // The lighthouse.
    const lz = -218;
    const white = this.mat(0xeeeeee, { metalness: 0, roughness: 0.7 });
    const red = this.mat(0xb22424, { metalness: 0, roughness: 0.7 });
    for (let i = 0; i < 6; i++) {
      const r0 = 3 - (i / 6) * 1, r1 = 3 - ((i + 1) / 6) * 1;
      const seg = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, 3, 24), i % 2 ? red : white);
      seg.position.set(0, 1.5 + i * 3, lz);
      this.world.add(seg);
      this.solid.push(seg);
    }
    const gallery = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 0.3, 24), this.mat(0x222222));
    gallery.position.set(0, 18.15, lz);
    this.world.add(gallery);
    const lampRoom = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 2.2, 16), new THREE.MeshStandardMaterial({ color: 0xfff2b0, emissive: 0xffe08a, emissiveIntensity: 2 }));
    lampRoom.position.set(0, 19.4, lz);
    this.world.add(lampRoom);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(1.9, 1.6, 16), red);
    roof.position.set(0, 21.3, lz);
    this.world.add(roof);
    // Rotating light beams.
    const beamMat = new THREE.MeshBasicMaterial({ color: 0xfff2b0, transparent: true, opacity: 0.06, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    for (const s of [1, -1]) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(6, 60, 24, 1, true), beamMat);
      cone.rotation.z = (s * Math.PI) / 2;
      cone.position.x = s * -30;
      cone.userData.ghost = true;
      this.beam.add(cone);
    }
    this.beam.position.set(0, 19.4, lz);
    this.world.add(this.beam);
    const l = new THREE.PointLight(0xffe08a, 60, 40, 1.2);
    l.position.set(0, 19, lz + 4);
    this.world.add(l);
  }

  /** A crate in front of every hiding place. */
  private buildCovers() {
    const wood = this.mat(0x7a5a36, { metalness: 0, roughness: 0.9 });
    const metal = this.mat(0x5b636e, { metalness: 0.6, roughness: 0.5 });
    const done = new Set<string>();
    MISSIONS.forEach((m, mi) =>
      m.stops.forEach((s) => {
        const cam = new THREE.Vector3(s.cam[0], 0, s.cam[1]);
        for (const sp of s.spawns) {
          if (!sp.cover) continue;
          const key = sp.p.join(",");
          if (done.has(key)) continue;
          done.add(key);
          const p = new THREE.Vector3(...sp.p);
          const dir = cam.clone().sub(p).setY(0).normalize();
          const c = p.clone().addScaledVector(dir, 0.75);
          const crate = this.box(1.5, 1.2, 0.9, mi === 1 ? metal : wood, c.x, 0.6, c.z);
          crate.lookAt(cam.x, 0.6, cam.z);
          if (mi !== 1) for (const y of [-0.45, 0.45]) this.box(1.52, 0.1, 0.92, this.mat(0x4a3520, { metalness: 0 }), 0, y, 0, crate);
          this.solid.push(crate);
        }
      }),
    );
  }

  // ------------------------------------------------------------ effects

  private sparks(at: THREE.Vector3, color: number, n: number) {
    const m = new THREE.MeshBasicMaterial({ color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    for (let i = 0; i < n; i++) {
      const s = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.05), m);
      s.position.copy(at);
      this.world.add(s);
      this.bits.push({
        obj: s,
        vel: new THREE.Vector3((Math.random() - 0.5) * 6, Math.random() * 5, (Math.random() - 0.5) * 6),
        spin: new THREE.Vector3(),
        until: this.now + 0.25 + Math.random() * 0.2,
        gravity: 12,
      });
    }
  }

  private flashAt(at: THREE.Vector3, color: number, size: number) {
    const f = new THREE.Mesh(new THREE.SphereGeometry(size * 0.5, 14, 10), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
    f.position.copy(at);
    this.world.add(f);
    this.bits.push({ obj: f, vel: new THREE.Vector3(), spin: new THREE.Vector3(), until: this.now + 0.3, gravity: 0, grow: 3 });
  }

  /** The model falls apart into its pieces. */
  private breakUp(obj: THREE.Object3D, from: THREE.Vector3, force: number) {
    const parts: THREE.Mesh[] = [];
    obj.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.visible && (m.material as THREE.Material).visible && !o.userData.ghost) parts.push(m);
    });
    for (const p of parts) {
      this.world.attach(p);
      const dir = p.getWorldPosition(new THREE.Vector3()).sub(from).normalize();
      this.bits.push({
        obj: p,
        vel: dir.multiplyScalar((2 + Math.random() * 3) * force).add(new THREE.Vector3(0, 2.5 + Math.random() * 2, 0)),
        spin: new THREE.Vector3(Math.random() * 10 - 5, Math.random() * 10 - 5, Math.random() * 10 - 5),
        until: this.now + 1.3 + Math.random() * 0.5,
        gravity: 9.8,
      });
    }
  }

  private popup(text: string, sub: string | undefined, color: string, secs = 1) {
    this.popups = this.popups.filter((p) => p.until > this.now).slice(-2);
    this.popups.push({ text, sub, color, until: this.now + secs, at: this.now });
  }

  private say(text: string) {
    this.radio = { text, until: this.now + 3.5 };
    this.sfx.radio();
  }

  // ------------------------------------------------------------ drawing

  private animate(dt: number) {
    for (const b of this.bits) {
      b.vel.y -= b.gravity * dt;
      b.obj.position.addScaledVector(b.vel, dt);
      b.obj.rotation.x += b.spin.x * dt;
      b.obj.rotation.y += b.spin.y * dt;
      b.obj.rotation.z += b.spin.z * dt;
      if (b.grow) {
        b.obj.scale.multiplyScalar(1 + b.grow * dt);
        const m = (b.obj as THREE.Mesh).material as THREE.MeshBasicMaterial;
        m.opacity = Math.max(0, (b.until - this.now) / 0.3);
      }
    }
    this.bits = this.bits.filter((b) => {
      if (b.until > this.now) return true;
      this.world.remove(b.obj);
      return false;
    });
    this.beam.rotation.y += dt * 0.6;
  }

  private render() {
    const now = this.now;
    // Look a little towards where you aim, plus a shake when hurt.
    const cam = this.camera;
    const fwd = this.look.clone().sub(cam.position).normalize();
    const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize();
    const shake = Math.max(0, 1 - (now - this.hurtAt) / 0.35) * 0.12;
    // With two players the view doesn't follow either crosshair.
    const sway = this.coop ? new THREE.Vector2() : this.players[0].aim;
    const tgt = this.look
      .clone()
      .addScaledVector(right, sway.x * 1.4 + (Math.random() - 0.5) * shake * 6)
      .add(new THREE.Vector3(0, sway.y * 0.8 + (Math.random() - 0.5) * shake * 6, 0));
    cam.lookAt(tgt);

    // Guns follow their crosshairs and kick on each shot. Player 2's gun is on the left.
    const halfH = Math.tan((cam.fov / 2) * DEG), halfW = halfH * cam.aspect;
    const live = this.targets.filter((t) => t.state !== "dead").map((t) => t.group);
    this.players.forEach((pl, i) => {
      pl.gun.visible = i < this.playing;
      pl.hover = "";
      if (!pl.gun.visible) return;
      const since = now - pl.shotAt;
      const kick = Math.max(0, 1 - since / 0.12);
      const reload = now < pl.reloadUntil ? Math.sin(((pl.reloadUntil - now) / SHOOT.reloadTime) * Math.PI) : 0;
      const aimDir = new THREE.Vector3(pl.aim.x * halfW, pl.aim.y * halfH, -1).normalize();
      const side = i === 0 ? 1 : -1;
      pl.gun.position.set(side * 0.3 + pl.aim.x * 0.08, -0.27 + pl.aim.y * 0.04 - reload * 0.12, -0.62 + kick * 0.05);
      pl.gun.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, -1), aimDir);
      pl.gun.rotateX(kick * 0.35 - reload * 0.7);
      pl.flash.visible = since < 0.05;
      pl.light.intensity = since < 0.06 ? 4 : 0;
      // What's under the crosshair?
      if (this.state === "play") {
        this.ray.setFromCamera(pl.aim, cam);
        const h = this.ray.intersectObjects([...live, ...this.solid], true).find((x) => x.object.visible && !x.object.userData.ghost);
        const t = h ? this.targetOf(h.object) : null;
        if (t) pl.hover = t.kind === "civilian" ? "hostage" : "enemy";
      }
    });

    this.renderer.render(this.scene, cam);
    this.drawHud();
  }

  private toScreen(p: THREE.Vector3, W: number, H: number) {
    const v = p.clone().project(this.camera);
    return { x: ((v.x + 1) / 2) * W, y: ((1 - v.y) / 2) * H, behind: v.z > 1 };
  }

  private drawHud() {
    const c = this.hud;
    const W = c.canvas.width, H = c.canvas.height;
    const now = this.now;
    c.clearRect(0, 0, W, H);
    c.textAlign = "center";
    c.textBaseline = "middle";

    // Hurt flash.
    const hurt = 1 - (now - this.hurtAt) / 0.6;
    if (hurt > 0) {
      const g = c.createRadialGradient(W / 2, H / 2, H * 0.25, W / 2, H / 2, H * 0.85);
      g.addColorStop(0, "rgba(255,0,0,0)");
      g.addColorStop(1, `rgba(255,0,0,${0.6 * hurt})`);
      c.fillStyle = g;
      c.fillRect(0, 0, W, H);
    }

    if (this.state === "play") {
      // Danger rings around the enemies that aim at you.
      for (const t of this.targets) {
        if (t.state !== "aim" || t.kind === "civilian") continue;
        const k = Math.min(1, (now - t.t0) / t.dur);
        const p = this.toScreen(t.kind === "orb" ? t.group.position : t.group.localToWorld(new THREE.Vector3(0, t.kind === "drone" ? 0 : 1.3, 0)), W, H);
        let x = p.x, y = p.y;
        if (p.behind) { x = W - x; y = H - 30; }
        x = Math.max(40, Math.min(W - 40, x));
        y = Math.max(40, Math.min(H - 40, y));
        const r = 20 + 60 * (1 - k);
        const col = `rgb(255,${Math.round(220 * (1 - k))},${Math.round(60 * (1 - k))})`;
        c.strokeStyle = col;
        c.lineWidth = 3 + 3 * k;
        c.beginPath();
        c.arc(x, y, r, 0, Math.PI * 2);
        c.stroke();
        c.beginPath();
        c.arc(x, y, 18, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - k));
        c.stroke();
      }

      // Crosshairs (player 2: orange, with a "2").
      this.players.slice(0, this.playing).forEach((pl, i) => {
        const cx = ((pl.aim.x + 1) / 2) * W, cy = ((1 - pl.aim.y) / 2) * H;
        const col = pl.hover === "enemy" ? "#ff4d4d" : pl.hover === "hostage" ? "#74c0fc" : PLAYER_COLORS[i];
        c.strokeStyle = col;
        c.lineWidth = 2.5;
        c.shadowColor = "#000";
        c.shadowBlur = 4;
        const gap = 7 + Math.max(0, 1 - (now - pl.shotAt) / 0.15) * 8;
        c.beginPath();
        c.arc(cx, cy, 16, 0, Math.PI * 2);
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          c.moveTo(cx + dx * gap, cy + dy * gap);
          c.lineTo(cx + dx * (gap + 14), cy + dy * (gap + 14));
        }
        c.stroke();
        c.fillStyle = col;
        c.fillRect(cx - 1.5, cy - 1.5, 3, 3);
        c.textAlign = "center";
        if (this.coop) {
          c.font = "bold 14px system-ui, sans-serif";
          c.fillStyle = PLAYER_COLORS[i];
          c.fillText(`Π${i + 1}`, cx + 26, cy - 22);
        }
        if (pl.hover === "hostage") {
          c.font = "bold 15px system-ui, sans-serif";
          c.fillStyle = col;
          c.fillText("ΟΜΗΡΟΣ", cx, cy + 36);
        }
        if (now - pl.hitMarkAt < 0.15) {
          c.strokeStyle = "#fff";
          c.lineWidth = 3;
          c.beginPath();
          for (const [dx, dy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
            c.moveTo(cx + dx * 8, cy + dy * 8);
            c.lineTo(cx + dx * 16, cy + dy * 16);
          }
          c.stroke();
        }
        c.shadowBlur = 0;
      });

      // Hearts, score, mission.
      c.textAlign = "left";
      c.font = "26px system-ui, sans-serif";
      c.fillText("❤️".repeat(Math.max(0, this.health)) + "🖤".repeat(Math.max(0, SHOOT.health - this.health)), 18, 32);
      c.textAlign = "right";
      c.font = "bold 28px system-ui, sans-serif";
      c.fillStyle = "#fff";
      c.fillText(String(Math.round(this.score)), W - 18, 32);
      c.textAlign = "center";
      c.font = "bold 17px system-ui, sans-serif";
      c.fillStyle = "#ffffffcc";
      const m = MISSIONS[this.mission];
      c.fillText(`Αποστολή ${this.mission + 1}/${MISSIONS.length} · ${m.title} · ${Math.min(this.stop + 1, m.stops.length)}/${m.stops.length}`, W / 2, 24);

      // Ammo: player 1 bottom right, player 2 bottom left.
      this.players.slice(0, this.playing).forEach((pl, i) => {
        const right = i === 0;
        const reloading = now < pl.reloadUntil;
        for (let k = 0; k < SHOOT.clip; k++) {
          c.fillStyle = k < pl.ammo && !reloading ? (right ? "#ffd43b" : "#ffa94d") : "#ffffff33";
          c.fillRect(right ? W - 24 - k * 16 : 15 + k * 16, H - 56, 9, 34);
        }
        c.textAlign = right ? "right" : "left";
        c.font = "bold 18px system-ui, sans-serif";
        const x = right ? W - 20 : 20;
        if (this.coop) {
          c.fillStyle = PLAYER_COLORS[i];
          c.fillText(`Π${i + 1} · ${pl.points}`, x, H - 100);
        }
        if (reloading) {
          c.fillStyle = "#fff";
          c.fillText("Γέμισμα…", x, H - 72);
        } else if (pl.ammo === 0 && Math.floor(now * 4) % 2) {
          c.fillStyle = "#ff6b6b";
          c.fillText(right && !this.coop ? "ΓΕΜΙΣΕ! τίναξε το κινητό / R" : "ΓΕΜΙΣΕ! τίναξε το κινητό", x, H - 72);
        }
      });

      // Radio.
      if (this.radio && now < this.radio.until) {
        c.textAlign = "center";
        c.font = "bold 20px system-ui, sans-serif";
        const text = `📻 ${this.radio.text}`;
        const w = c.measureText(text).width + 30;
        c.fillStyle = "#000000aa";
        c.fillRect(W / 2 - w / 2, H - 70, w, 40);
        c.fillStyle = "#b2f2bb";
        c.fillText(text, W / 2, H - 50);
      }
    }

    // Popups.
    c.textAlign = "center";
    let y = H * 0.3;
    for (const p of this.popups) {
      if (p.until < now) continue;
      const a = Math.min(1, (p.until - now) / 0.3);
      const s = 1 + Math.max(0, 0.25 - (now - p.at)) * 1.2;
      c.globalAlpha = a;
      c.font = `bold ${Math.round(34 * s)}px system-ui, sans-serif`;
      c.lineWidth = 5;
      c.strokeStyle = "#000a";
      c.strokeText(p.text, W / 2, y);
      c.fillStyle = p.color;
      c.fillText(p.text, W / 2, y);
      if (p.sub) {
        c.font = "bold 18px system-ui, sans-serif";
        c.strokeText(p.sub, W / 2, y + 30);
        c.fillStyle = "#fff";
        c.fillText(p.sub, W / 2, y + 30);
      }
      y += p.sub ? 72 : 50;
      c.globalAlpha = 1;
    }
  }
}
