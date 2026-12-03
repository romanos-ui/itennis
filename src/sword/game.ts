import * as THREE from "three";
import { SwordSfx } from "./sfx";

/**
 * The sword / lightsaber running game.
 *
 * You run forward by yourself along a road (medieval, with a sword) or a space-station corridor
 * (with a lightsaber). Enemies come at you. Each one shows an arrow: slash in that direction to cut
 * it down (⬅ = forehand, ➡ = backhand, ⬇ = from above). The wrong direction hits its shield.
 * If it gets to strike, raise the racket high and hold it still to block. Archers / droids shoot
 * from a distance: block the shot (or slash right as it arrives). Three hits and the run is over.
 *
 * Units are metres. The run goes along -z in Three.js: distance s along the track is z = -s.
 */

export type Theme = "sword" | "saber";
export type Slash = "left" | "right" | "down";
type Need = Slash | "any";
export type Level = "easy" | "normal" | "hard";

const ARROW: Record<Need, string> = { left: "⬅", right: "➡", down: "⬇", any: "✱" };
const ARROW_COLOR: Record<Need, string> = { left: "#4dd2ff", right: "#ffa94d", down: "#d0a4ff", any: "#ffffff" };

/** Tunables. */
export const SWORD = {
  runSpeed: 6,
  runSpeedMax: 9.5,
  /** Seconds until the game reaches its hardest. */
  rampSeconds: 150,
  /** Distance between enemies at the start / at the hardest (m). */
  gapStart: 15,
  gapEnd: 7,
  /** How far your blade reaches (m). */
  reach: 3.4,
  /** An enemy this close starts its attack (m). */
  attackRange: 2.4,
  /** Its wind-up before the strike (s), at the start / at the hardest. */
  windupStart: 1.4,
  windupEnd: 0.75,
  shotSpeed: 13,
  /** Slashing this close in time to a shot's arrival also deflects it (s). */
  deflectWindow: 0.3,
  hearts: 3,
  level: {
    easy: { speed: 0.85, windup: 1.3, gap: 1.25, label: "Εύκολο" },
    normal: { speed: 1, windup: 1, gap: 1, label: "Κανονικό" },
    hard: { speed: 1.15, windup: 0.8, gap: 0.8, label: "Δύσκολο" },
  },
};

interface Enemy {
  kind: "grunt" | "heavy" | "shooter";
  s: number;
  x: number;
  needs: Need[];
  state: "walk" | "windup" | "recover" | "dead";
  stateAt: number;
  nextShot: number;
  deathDir: Slash;
  group: THREE.Group;
  arm: THREE.Object3D;
  tag: THREE.Sprite;
  glow: THREE.MeshStandardMaterial;
}

interface Shot {
  s: number;
  x: number;
  y: number;
  from: Enemy;
  back: boolean;
  until: number;
  mesh: THREE.Object3D;
}

interface Popup {
  text: string;
  sub?: string;
  color: string;
  until: number;
}

interface Swoosh {
  dir: Slash;
  at: number;
}

export interface RunResult {
  score: number;
  meters: number;
  kills: number;
  best: number;
  newBest: boolean;
}

const THEMES = {
  sword: {
    sky: ["#f3a35c", "#7b3f6e", "#241634"],
    fog: 0x6e4a5e,
    ground: "dirt",
    hemi: [0xffd9b0, 0x3a2a20, 1.1],
    sun: 0xffc48a,
    enemyBody: 0x8a9099,
    enemyCloth: 0x9b1d20,
    enemyEye: 0xff3b30,
    shot: 0x6b4a2b,
  },
  saber: {
    sky: ["#000000", "#06061a", "#120a2a"],
    fog: 0x070a1c,
    ground: "metal",
    hemi: [0x9fb8ff, 0x303050, 1.6],
    sun: 0xb0c8ff,
    enemyBody: 0xe8e8ec,
    enemyCloth: 0x22252b,
    enemyEye: 0xff2a2a,
    shot: 0xff3030,
  },
} as const;

export class SwordGame {
  readonly sfx = new SwordSfx();
  state: "menu" | "play" | "over" = "menu";
  theme: Theme = "sword";
  level: Level = "normal";
  /** Blocking: racket held high and still (or Space). Set by the page every frame. */
  guard = false;
  /** Where the phone points (deg): right of centre, above the horizon. */
  aim = { right: 0, elev: 0 };
  onHurt?: () => void;
  onKill?: () => void;
  onOver?: (r: RunResult) => void;

  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private hud: CanvasRenderingContext2D;
  private world = new THREE.Group();
  private ground!: THREE.Mesh;
  private groundTex!: THREE.Texture;
  private props: { obj: THREE.Object3D; s: number }[] = [];
  private blade = new THREE.Group();
  private bladeGlow: THREE.Mesh | null = null;
  private tagTex = new Map<string, THREE.Texture>();

  private now = 0;
  private last = 0;
  private startAt = 0;
  private d = 0;
  private speed = 0;
  private nextSpawn = 20;
  private enemies: Enemy[] = [];
  private shots: Shot[] = [];
  private hearts = SWORD.hearts;
  private score = 0;
  private kills = 0;
  private combo = 0;
  private hurtAt = -9;
  private lastSlashAt = -9;
  private swooshes: Swoosh[] = [];
  private popups: Popup[] = [];
  private bladeSlash: Swoosh | null = null;

  constructor(private canvas: HTMLCanvasElement, hudCanvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.setSize(canvas.width, canvas.height, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.camera = new THREE.PerspectiveCamera(70, canvas.width / canvas.height, 0.05, 300);
    this.camera.position.set(0, 1.65, 0);
    this.scene.add(this.camera);
    this.camera.add(this.blade);
    this.hud = hudCanvas.getContext("2d")!;
    this.scene.add(this.world);
    this.build("sword");
  }

  // ------------------------------------------------------------ flow

  start(theme: Theme, level: Level) {
    if (theme !== this.theme) this.build(theme);
    this.level = level;
    for (const e of this.enemies) this.world.remove(e.group);
    for (const s of this.shots) this.world.remove(s.mesh);
    this.enemies = [];
    this.shots = [];
    this.d = 0;
    this.speed = 0;
    this.nextSpawn = 22;
    this.hearts = SWORD.hearts;
    this.score = 0;
    this.kills = 0;
    this.combo = 0;
    this.popups = [];
    this.startAt = this.now;
    this.state = "play";
    this.sfx.stopMusic();
    if (theme === "saber") this.sfx.humOn();
    else this.sfx.humOff();
    this.popup(theme === "saber" ? "Ενεργοποίηση lightsaber!" : "Στον δρόμο!", "κόψε προς την κατεύθυνση του βέλους", "#d7f34a");
  }

  /** A swing from the phone / keyboard. */
  slash(dir: Slash, power: number) {
    if (this.state !== "play") return;
    const saber = this.theme === "saber";
    this.lastSlashAt = this.now;
    this.swooshes.push({ dir, at: this.now });
    this.bladeSlash = { dir, at: this.now };
    this.sfx.swoosh(power, saber);
    // Deflect a shot that is just arriving.
    for (const sh of this.shots) {
      if (!sh.back && sh.s - this.d < 2.2) this.deflect(sh);
    }
    // The nearest enemy within reach.
    let target: Enemy | null = null;
    for (const e of this.enemies) {
      if (e.state === "dead") continue;
      const r = e.s - this.d;
      if (r > -0.5 && r < SWORD.reach && (!target || r < target.s - this.d)) target = e;
    }
    if (!target) return;
    const need = target.needs[0];
    if (need === dir || need === "any") {
      target.needs.shift();
      if (!target.needs.length) return this.killEnemy(target, dir);
      // A heavy one: one more cut.
      this.sfx.clang(saber);
      this.setTag(target);
      target.state = "recover";
      target.stateAt = this.now;
      target.s += 0.4;
      this.popup("Ακόμα ένα!", `κόψε ${ARROW[target.needs[0]]}`, "#ffd43b");
    } else {
      this.sfx.clang(saber);
      this.combo = 0;
      this.popup("Ασπίδα!", `λάθος μεριά · κόψε ${ARROW[need]}`, "#ff8787");
    }
  }

  private killEnemy(e: Enemy, dir: Slash) {
    e.state = "dead";
    e.stateAt = this.now;
    e.deathDir = dir;
    this.kills++;
    this.combo++;
    const pts = (e.kind === "heavy" ? 30 : e.kind === "shooter" ? 20 : 10) * Math.min(5, 1 + Math.floor(this.combo / 3));
    this.score += pts;
    this.sfx.kill(this.theme === "saber");
    this.onKill?.();
    if (this.combo >= 3 && this.combo % 3 === 0) this.popup(`Combo x${Math.min(5, 1 + this.combo / 3)}!`, `${this.combo} στη σειρά`, "#69db7c");
    else this.popup(`+${pts}`, undefined, "#69db7c");
  }

  private deflect(sh: Shot) {
    sh.back = true;
    sh.until = this.now + 1.2;
    this.score += 15;
    this.sfx.deflect(this.theme === "saber");
    this.popup("Απόκρουση!", "+15", "#74c0fc");
  }

  private hurt(what: string) {
    if (this.now - this.hurtAt < 0.5) return;
    this.hurtAt = this.now;
    this.hearts--;
    this.combo = 0;
    this.sfx.hurt();
    this.onHurt?.();
    if (this.hearts <= 0) return this.gameOver();
    this.popup(what, `${"❤️".repeat(this.hearts)} απομένουν`, "#ff6b6b");
  }

  private gameOver() {
    this.state = "over";
    this.sfx.humOff();
    this.sfx.fanfare(false);
    const key = `sword-best-${this.theme}`;
    const best = Number(localStorage.getItem(key) ?? 0);
    const newBest = this.score > best;
    if (newBest) localStorage.setItem(key, String(this.score));
    this.onOver?.({ score: this.score, meters: Math.round(this.d), kills: this.kills, best: Math.max(best, this.score), newBest });
  }

  // ------------------------------------------------------------ simulation

  frame(nowMs: number) {
    this.now = nowMs / 1000;
    const dt = this.last ? Math.min(0.1, this.now - this.last) : 0;
    this.last = this.now;
    if (this.state === "play") this.step(dt);
    else this.speed *= 0.9;
    this.render(dt);
  }

  private ramp() {
    return Math.min(1, (this.now - this.startAt) / SWORD.rampSeconds);
  }

  private step(dt: number) {
    const k = this.ramp();
    const lv = SWORD.level[this.level];
    // Run, but stop to fight when an enemy is close.
    const blocked = this.enemies.some((e) => e.state !== "dead" && e.s - this.d < SWORD.reach - 0.4);
    const want = blocked ? 0 : (SWORD.runSpeed + (SWORD.runSpeedMax - SWORD.runSpeed) * k) * lv.speed;
    this.speed += (want - this.speed) * Math.min(1, dt * (blocked ? 10 : 2));
    this.d += this.speed * dt;
    this.score += this.speed * dt * 0.5;

    // New enemies ahead.
    while (this.d + 55 > this.nextSpawn) {
      this.spawn(this.nextSpawn, k);
      const gap = (SWORD.gapStart + (SWORD.gapEnd - SWORD.gapStart) * k) * lv.gap;
      this.nextSpawn += gap * (0.75 + Math.random() * 0.5);
    }

    const windup = (SWORD.windupStart + (SWORD.windupEnd - SWORD.windupStart) * k) * lv.windup;
    for (const e of this.enemies) {
      const r = e.s - this.d;
      const since = this.now - e.stateAt;
      if (e.state === "dead") continue;
      if (e.kind === "shooter") {
        if (r > 3 && r < 32 && this.now >= e.nextShot) this.fire(e);
        continue;
      }
      // Walk towards you.
      if (r < 22 && r > SWORD.attackRange - 0.6) e.s -= 1.6 * dt;
      if (e.state === "walk" && r < SWORD.attackRange) {
        e.state = "windup";
        e.stateAt = this.now;
      } else if (e.state === "windup" && since > windup) {
        // Strike!
        if (this.guard) {
          this.sfx.clang(this.theme === "saber");
          this.score += 5;
          this.popup("Απόκρουση!", "τώρα κόψε!", "#74c0fc");
        } else this.hurt("Σε χτύπησε!");
        e.state = "recover";
        e.stateAt = this.now;
        e.s += 0.6;
      } else if (e.state === "recover" && since > 0.8) {
        e.state = "walk";
        e.stateAt = this.now;
      }
    }

    // Shots in the air.
    for (const sh of this.shots) {
      if (sh.back) {
        sh.s += SWORD.shotSpeed * 1.4 * dt;
        sh.y += 1.5 * dt;
        // A shot sent back hits its shooter.
        if (sh.from.state !== "dead" && Math.abs(sh.s - sh.from.s) < 0.6) {
          this.killEnemy(sh.from, "left");
          sh.until = 0;
        }
        continue;
      }
      sh.s -= SWORD.shotSpeed * (1 + 0.3 * k) * dt;
      sh.x += (0.35 - sh.x) * Math.min(1, dt * 2);
      const r = sh.s - this.d;
      if (r < 0.7) {
        if (this.guard || this.now - this.lastSlashAt < SWORD.deflectWindow) this.deflect(sh);
        else {
          sh.until = 0;
          this.hurt(this.theme === "saber" ? "Σε πέτυχε το blaster!" : "Σε βρήκε βέλος!");
        }
      }
    }
    this.shots = this.shots.filter((sh) => {
      const keep = sh.back ? this.now < sh.until : sh.until !== 0;
      if (!keep) this.world.remove(sh.mesh);
      return keep;
    });
    // Remove enemies far behind / finished falling.
    this.enemies = this.enemies.filter((e) => {
      const gone = (e.state === "dead" && this.now - e.stateAt > 1.2) || e.s < this.d - 6;
      if (gone) this.world.remove(e.group);
      return !gone;
    });
  }

  private spawn(s: number, k: number) {
    const r = Math.random();
    const kind: Enemy["kind"] = k > 0.1 && r < 0.22 ? "shooter" : k > 0.2 && r < 0.4 ? "heavy" : "grunt";
    const dirs: Slash[] = ["left", "right", "down"];
    const pick = () => dirs[Math.floor(Math.random() * 3)];
    const needs: Need[] = kind === "heavy" ? [pick(), pick()] : kind === "shooter" ? ["any"] : [pick()];
    const x = kind === "shooter" ? (Math.random() < 0.5 ? -1 : 1) * (1.6 + Math.random() * 1.4) : (Math.random() - 0.5) * 1.4;
    const e = this.makeEnemy(kind, needs, s, x);
    e.nextShot = this.now + 0.8 + Math.random();
    this.enemies.push(e);
  }

  private fire(e: Enemy) {
    e.nextShot = this.now + 2.4 + Math.random() * 1.4;
    const t = THEMES[this.theme];
    let mesh: THREE.Object3D;
    if (this.theme === "saber") {
      mesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.6, 4, 8), new THREE.MeshBasicMaterial({ color: t.shot }));
      mesh.rotation.x = Math.PI / 2;
      const halo = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.7, 4, 8), new THREE.MeshBasicMaterial({ color: t.shot, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }));
      mesh.add(halo);
    } else {
      const g = new THREE.Group();
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.75, 6), new THREE.MeshStandardMaterial({ color: t.shot }));
      shaft.rotation.x = Math.PI / 2;
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.1, 6), new THREE.MeshStandardMaterial({ color: 0x999999, metalness: 0.8 }));
      tip.rotation.x = Math.PI / 2;
      tip.position.z = 0.42;
      const fl = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.002, 0.12), new THREE.MeshStandardMaterial({ color: 0xeeeeee }));
      fl.position.z = -0.33;
      g.add(shaft, tip, fl);
      mesh = g;
    }
    this.world.add(mesh);
    this.shots.push({ s: e.s - 0.5, x: e.x, y: 1.45, from: e, back: false, until: 1, mesh });
    e.arm.rotation.x = -1.4;
    this.sfx.shoot(this.theme === "saber");
  }

  private popup(text: string, sub: string | undefined, color: string) {
    this.popups.push({ text, sub, color, until: this.now + 1.2 });
    if (this.popups.length > 3) this.popups.shift();
  }

  // ------------------------------------------------------------ building the world

  private build(theme: Theme) {
    this.theme = theme;
    const t = THEMES[theme];
    // Clear the old world.
    this.world.clear();
    this.scene.children.filter((c) => c !== this.camera && c !== this.world).forEach((c) => this.scene.remove(c));
    this.props = [];
    this.scene.background = skyTexture(t.sky);
    this.scene.fog = new THREE.Fog(t.fog, 18, 75);
    const [sky, gnd, inten] = t.hemi;
    this.scene.add(new THREE.HemisphereLight(sky, gnd, inten));
    const sun = new THREE.DirectionalLight(t.sun, theme === "saber" ? 0.8 : 1.6);
    sun.position.set(-4, 10, 3);
    this.scene.add(sun);

    // Ground: one long strip that follows the camera; its texture scrolls.
    this.groundTex = theme === "saber" ? metalTexture() : dirtTexture();
    this.groundTex.wrapS = this.groundTex.wrapT = THREE.RepeatWrapping;
    this.groundTex.repeat.set(1, 30);
    const gMat = new THREE.MeshStandardMaterial({ map: this.groundTex, roughness: theme === "saber" ? 0.5 : 0.95, metalness: theme === "saber" ? 0.15 : 0 });
    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(theme === "saber" ? 9 : 40, 240), gMat);
    this.ground.rotation.x = -Math.PI / 2;
    this.scene.add(this.ground);

    const oldStars = this.camera.getObjectByName("stars");
    if (oldStars) this.camera.remove(oldStars);
    if (theme === "saber") {
      // Stars far away, corridor walls and ceiling.
      const pts = new Float32Array(900);
      for (let i = 0; i < 300; i++) {
        pts[i * 3] = (Math.random() - 0.5) * 200;
        pts[i * 3 + 1] = 10 + Math.random() * 80;
        pts[i * 3 + 2] = -60 - Math.random() * 100;
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(pts, 3));
      const stars = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xffffff, size: 0.6, fog: false }));
      this.camera.add(stars);
      stars.name = "stars";
    }

    // Side props, recycled as you run past them.
    const spacing = theme === "saber" ? 5 : 4;
    const count = 36;
    for (let i = 0; i < count; i++) {
      const side = i % 2 ? 1 : -1;
      const obj = theme === "saber" ? pillar(i % 4 < 2 ? 0x2ee6ff : 0xff3df0) : i % 6 === 0 ? torch() : tree();
      obj.position.x = side * (theme === "saber" ? 4.2 : 4.5 + Math.random() * 6);
      if (theme === "saber") obj.scale.x = side;
      this.world.add(obj);
      this.props.push({ obj, s: Math.floor(i / 2) * spacing * 2 + (side > 0 ? spacing : 0) });
    }
    if (theme === "saber") {
      for (const side of [-1, 1]) {
        const wall = new THREE.Mesh(new THREE.PlaneGeometry(240, 6), new THREE.MeshStandardMaterial({ color: 0x3a4262, metalness: 0.2, roughness: 0.6, emissive: 0x0c1020 }));
        wall.rotation.y = -side * Math.PI / 2;
        wall.position.set(side * 4.5, 3, 0);
        wall.name = "wall";
        this.scene.add(wall);
      }
    }

    // Your blade, held in front of you.
    this.blade.clear();
    this.bladeGlow = null;
    const hilt = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.22, 10), new THREE.MeshStandardMaterial({ color: theme === "saber" ? 0x9aa0a8 : 0x4a2c16, metalness: theme === "saber" ? 0.9 : 0.1, roughness: 0.4 }));
    hilt.position.y = -0.11;
    this.blade.add(hilt);
    if (theme === "saber") {
      const core = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 1.0, 10), new THREE.MeshBasicMaterial({ color: 0xffffff }));
      core.position.y = 0.5;
      const glow = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 1.04, 12), new THREE.MeshBasicMaterial({ color: 0x2f8bff, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }));
      glow.position.y = 0.5;
      this.blade.add(core, glow);
      this.bladeGlow = glow;
    } else {
      const steel = new THREE.MeshStandardMaterial({ color: 0xe8ecf2, metalness: 0.35, roughness: 0.3, emissive: 0x3a3f48 });
      const bl = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.9, 0.03), steel);
      const edge = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.86, 0.034), new THREE.MeshBasicMaterial({ color: 0xffffff }));
      edge.position.y = 0.47;
      this.blade.add(edge);
      bl.position.y = 0.47;
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.1, 4), steel);
      tip.position.y = 0.97;
      tip.scale.z = 0.2;
      const guardBar = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.03, 0.03), new THREE.MeshStandardMaterial({ color: 0xc9a227, metalness: 0.8, roughness: 0.3 }));
      this.blade.add(bl, tip, guardBar);
    }
    this.blade.position.set(0.32, -0.42, -0.75);
  }

  private makeEnemy(kind: Enemy["kind"], needs: Need[], s: number, x: number): Enemy {
    const t = THEMES[this.theme];
    const saber = this.theme === "saber";
    const g = new THREE.Group();
    const big = kind === "heavy" ? 1.25 : 1;
    const bodyM = new THREE.MeshStandardMaterial({ color: t.enemyBody, metalness: saber ? 0.2 : 0.7, roughness: saber ? 0.5 : 0.35, emissive: 0x000000 });
    const clothM = new THREE.MeshStandardMaterial({ color: kind === "shooter" && !saber ? 0x2f5a2a : t.enemyCloth, roughness: 0.8 });
    for (const lx of [-0.13, 0.13]) {
      const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.08, 0.6, 4, 8), saber ? bodyM : clothM);
      leg.position.set(lx, 0.42, 0);
      g.add(leg);
    }
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.24, 0.45, 4, 12), bodyM);
    torso.position.y = 1.15;
    const tabard = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.55, 0.05), clothM);
    tabard.position.set(0, 1.1, 0.24);
    const head = new THREE.Mesh(saber ? new THREE.SphereGeometry(0.17, 16, 12) : new THREE.CylinderGeometry(0.15, 0.17, 0.32, 12), bodyM);
    head.position.y = 1.68;
    const eyeM = new THREE.MeshBasicMaterial({ color: t.enemyEye });
    const visor = new THREE.Mesh(new THREE.BoxGeometry(saber ? 0.22 : 0.2, 0.04, 0.02), eyeM);
    visor.position.set(0, 1.7, saber ? 0.16 : 0.165);
    g.add(torso, tabard, head, visor);
    if (!saber && kind !== "shooter") {
      const plume = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.25, 8), clothM);
      plume.position.y = 1.95;
      g.add(plume);
    }
    // Weapon arm (right side, facing you).
    const arm = new THREE.Group();
    arm.position.set(-0.3, 1.4, 0);
    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.45, 4, 8), bodyM);
    upper.position.y = -0.25;
    arm.add(upper);
    let weapon: THREE.Mesh;
    if (kind === "shooter") {
      weapon = saber
        ? new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.1, 0.45), new THREE.MeshStandardMaterial({ color: 0x222222 }))
        : new THREE.Mesh(new THREE.TorusGeometry(0.35, 0.015, 6, 16, Math.PI), new THREE.MeshStandardMaterial({ color: 0x6b4a2b }));
      weapon.position.set(0, -0.5, 0.2);
      if (!saber) weapon.rotation.set(0, Math.PI / 2, Math.PI / 2);
    } else if (saber) {
      weapon = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.9, 8), new THREE.MeshBasicMaterial({ color: 0xff2020 }));
      weapon.position.set(0, -0.6, 0.45);
      weapon.rotation.x = Math.PI / 2;
    } else {
      weapon = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, kind === "heavy" ? 1.1 : 0.8), new THREE.MeshStandardMaterial({ color: 0xbfc5cc, metalness: 0.9, roughness: 0.3 }));
      weapon.position.set(0, -0.5, 0.4);
    }
    arm.add(weapon);
    g.add(arm);
    // The arrow over its head: which way to cut.
    const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tagTexture(needs[0]), depthTest: false, fog: false }));
    tag.scale.set(0.55, 0.55, 1);
    tag.position.y = 2.35 * big;
    tag.renderOrder = 10;
    g.add(tag);
    g.scale.setScalar(big);
    g.position.set(x, 0, -s);
    this.world.add(g);
    return { kind, s, x, needs, state: "walk", stateAt: this.now, nextShot: 0, deathDir: "left", group: g, arm, tag, glow: bodyM };
  }

  private setTag(e: Enemy) {
    (e.tag.material as THREE.SpriteMaterial).map = this.tagTexture(e.needs[0]);
  }

  private tagTexture(n: Need) {
    let tex = this.tagTex.get(n);
    if (tex) return tex;
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const g = c.getContext("2d")!;
    g.fillStyle = "rgba(0,0,0,0.55)";
    g.beginPath();
    g.arc(64, 64, 58, 0, Math.PI * 2);
    g.fill();
    g.lineWidth = 8;
    g.strokeStyle = ARROW_COLOR[n];
    g.stroke();
    g.fillStyle = ARROW_COLOR[n];
    g.font = "bold 78px system-ui, sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(ARROW[n], 64, 70);
    tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.tagTex.set(n, tex);
    return tex;
  }

  // ------------------------------------------------------------ drawing

  private render(dt: number) {
    const now = this.now;
    // Camera: runs along -z with a little bob.
    const bob = Math.sin(this.d * 1.9) * 0.04 * Math.min(1, this.speed / 5);
    this.camera.position.set(Math.sin(this.d * 0.95) * 0.03, 1.65 + bob, -this.d);
    this.ground.position.z = -this.d - 100;
    this.groundTex.offset.y = (this.d / 8) % 1;
    for (const w of this.scene.children) if (w.name === "wall") w.position.z = -this.d - 100;
    // Props: move the ones behind you to the front.
    const span = this.props.length / 2 * (this.theme === "saber" ? 10 : 8);
    for (const p of this.props) {
      while (p.s < this.d - 4) p.s += span;
      p.obj.position.z = -p.s;
    }

    for (const e of this.enemies) {
      const g = e.group;
      const since = now - e.stateAt;
      g.position.set(e.x, 0, -e.s);
      g.rotation.set(0, Math.atan2(-e.x, 3) * 0.6, 0);
      e.glow.emissive.setHex(0x000000);
      if (e.state === "walk") {
        g.position.y = Math.abs(Math.sin(now * 7 + e.s)) * 0.05;
        e.arm.rotation.x = e.kind === "shooter" ? -1.2 : -0.2 + Math.sin(now * 7 + e.s) * 0.15;
      } else if (e.state === "windup") {
        // Weapon goes up, body glows red: block or cut now!
        e.arm.rotation.x = -0.2 - Math.min(1, since / 0.5) * 2.4;
        e.glow.emissive.setHex(Math.floor(now * 8) % 2 ? 0x661111 : 0x330000);
        e.tag.scale.setScalar(0.55 + 0.1 * Math.sin(now * 20));
      } else if (e.state === "recover") {
        e.arm.rotation.x = 0.6;
        g.position.y = 0;
      } else if (e.state === "dead") {
        const k = Math.min(1, since / 0.7);
        const side = e.deathDir === "left" ? -1 : e.deathDir === "right" ? 1 : 0;
        g.rotation.z = side * k * 1.4;
        g.rotation.x = e.deathDir === "down" ? -k * 1.4 : -k * 0.4;
        g.position.y = -k * 0.3;
        e.tag.visible = false;
        g.traverse((o) => {
          const m = (o as THREE.Mesh).material as THREE.Material | undefined;
          if (m && "opacity" in m) {
            m.transparent = true;
            m.opacity = 1 - Math.max(0, (since - 0.6) / 0.6);
          }
        });
      }
    }
    for (const sh of this.shots) {
      sh.mesh.position.set(sh.x, sh.y, -sh.s);
      if (sh.back) sh.mesh.rotation.y += dt * 12;
    }

    this.poseBlade(now);
    this.renderer.render(this.scene, this.camera);
    this.drawHud();
  }

  private poseBlade(now: number) {
    const DEG = Math.PI / 180;
    let right = this.aim.right, elev = this.aim.elev;
    let pos = new THREE.Vector3(0.32, -0.42, -0.75);
    const s = this.bladeSlash;
    const k = s ? (now - s.at) / 0.22 : 2;
    if (s && k < 1) {
      // Sweep through the slash.
      const e = 1 - (1 - k) ** 2;
      if (s.dir === "left") { right = 70 - 140 * e; elev = 15; }
      else if (s.dir === "right") { right = -70 + 140 * e; elev = 15; }
      else { right = 0; elev = 75 - 120 * e; }
      pos = new THREE.Vector3(0.15, -0.38, -0.7);
    } else if (this.guard) {
      // Block: blade across in front of you.
      right = 85;
      elev = 8;
      pos = new THREE.Vector3(-0.25, -0.12, -0.65);
    }
    right = Math.max(-80, Math.min(85, right));
    elev = Math.max(-60, Math.min(85, elev));
    const dir = new THREE.Vector3(Math.sin(right * DEG) * Math.cos(elev * DEG), Math.sin(elev * DEG) + 0.55, -Math.cos(right * DEG) * Math.cos(elev * DEG)).normalize();
    this.blade.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    this.blade.position.lerp(pos, 0.35);
    if (this.bladeGlow) (this.bladeGlow.material as THREE.MeshBasicMaterial).opacity = 0.45 + 0.15 * Math.sin(now * 30);
  }

  private drawHud() {
    const c = this.hud;
    const W = c.canvas.width, H = c.canvas.height;
    c.clearRect(0, 0, W, H);
    const now = this.now;
    // Hurt flash
    const hurt = 1 - (now - this.hurtAt) / 0.5;
    if (hurt > 0) {
      const g = c.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, H * 0.8);
      g.addColorStop(0, "rgba(255,0,0,0)");
      g.addColorStop(1, `rgba(255,0,0,${0.55 * hurt})`);
      c.fillStyle = g;
      c.fillRect(0, 0, W, H);
    }
    // Slash trails
    this.swooshes = this.swooshes.filter((s) => now - s.at < 0.3);
    for (const s of this.swooshes) {
      const a = 1 - (now - s.at) / 0.3;
      c.strokeStyle = this.theme === "saber" ? `rgba(120,190,255,${a})` : `rgba(255,255,255,${0.8 * a})`;
      c.lineWidth = 14 * a + 2;
      c.lineCap = "round";
      c.beginPath();
      if (s.dir === "down") c.arc(W / 2 - 250, H * 0.45, 330, -0.75, 0.75);
      else c.arc(W / 2, H * 1.25, H * 0.95, s.dir === "left" ? -2.3 : -2.3, -0.85);
      c.stroke();
    }
    if (this.state === "menu") return;

    // Top bar: hearts, score, distance, combo
    c.fillStyle = "rgba(0,0,0,0.45)";
    c.fillRect(14, 14, 420, 54);
    c.font = "28px system-ui, sans-serif";
    c.textBaseline = "middle";
    c.textAlign = "left";
    c.fillText("❤️".repeat(Math.max(0, this.hearts)) + "🖤".repeat(Math.max(0, SWORD.hearts - this.hearts)), 24, 42);
    c.font = "bold 22px system-ui, sans-serif";
    c.fillStyle = "#fff";
    c.fillText(`${Math.round(this.score)}`, 160, 42);
    c.font = "16px system-ui, sans-serif";
    c.fillStyle = "#ddd";
    c.fillText(`${Math.round(this.d)} m · ⚔️ ${this.kills}${this.combo >= 3 ? ` · combo ${this.combo}` : ""}`, 250, 42);
    if (this.guard) {
      c.font = "bold 22px system-ui, sans-serif";
      c.fillStyle = "#74c0fc";
      c.textAlign = "right";
      c.fillText("🛡️ ΑΜΥΝΑ", W - 24, 42);
    }

    // Warn about the closest attack.
    const danger = this.enemies.find((e) => e.state === "windup");
    const shotComing = this.shots.some((s) => !s.back && s.s - this.d < 9);
    if ((danger || shotComing) && !this.guard) {
      c.textAlign = "center";
      c.font = "bold 22px system-ui, sans-serif";
      c.fillStyle = Math.floor(now * 6) % 2 ? "#ff6b6b" : "#fff";
      c.fillText(shotComing ? "⚠ Έρχεται βολή! Σήκωσε το σπαθί ψηλά για άμυνα" : "⚠ Επιτίθεται! Κόψε ή άμυνα", W / 2, H - 34);
    }

    // Popups
    this.popups = this.popups.filter((p) => p.until > now);
    let y = H * 0.3;
    c.textAlign = "center";
    for (const p of this.popups) {
      c.globalAlpha = Math.min(1, (p.until - now) / 0.3);
      c.font = "bold 40px system-ui, sans-serif";
      c.lineWidth = 6;
      c.strokeStyle = "rgba(0,0,0,0.6)";
      c.strokeText(p.text, W / 2, y);
      c.fillStyle = p.color;
      c.fillText(p.text, W / 2, y);
      if (p.sub) {
        c.font = "20px system-ui, sans-serif";
        c.lineWidth = 4;
        c.strokeText(p.sub, W / 2, y + 34);
        c.fillStyle = "#fff";
        c.fillText(p.sub, W / 2, y + 34);
      }
      y += p.sub ? 80 : 54;
      c.globalAlpha = 1;
    }
  }
}

// ------------------------------------------------------------ props + textures

function canvasTexture(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  draw(cv.getContext("2d")!);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function skyTexture(stops: readonly string[]) {
  return canvasTexture(4, 256, (c) => {
    const g = c.createLinearGradient(0, 256, 0, 0);
    stops.forEach((s, i) => g.addColorStop(i / (stops.length - 1), s));
    c.fillStyle = g;
    c.fillRect(0, 0, 4, 256);
  });
}

function dirtTexture() {
  return canvasTexture(256, 64, (c) => {
    c.fillStyle = "#3f6b2a";
    c.fillRect(0, 0, 256, 64);
    c.fillStyle = "#8a6a45";
    c.fillRect(90, 0, 76, 64);
    for (let i = 0; i < 500; i++) {
      const x = Math.random() * 256, y = Math.random() * 64;
      const road = x > 90 && x < 166;
      c.fillStyle = road ? (Math.random() < 0.5 ? "#7a5c3a" : "#9c7b55") : Math.random() < 0.5 ? "#355d22" : "#4d7d33";
      c.fillRect(x, y, 2 + Math.random() * 3, 2 + Math.random() * 3);
    }
  });
}

function metalTexture() {
  return canvasTexture(128, 128, (c) => {
    c.fillStyle = "#23283a";
    c.fillRect(0, 0, 128, 128);
    c.strokeStyle = "#11141f";
    c.lineWidth = 3;
    for (let i = 0; i <= 128; i += 64) {
      c.beginPath(); c.moveTo(i, 0); c.lineTo(i, 128); c.stroke();
      c.beginPath(); c.moveTo(0, i); c.lineTo(128, i); c.stroke();
    }
    c.fillStyle = "#2ee6ff";
    c.fillRect(6, 0, 3, 128);
    c.fillRect(119, 0, 3, 128);
  });
}

function tree() {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.22, 1.6, 8), new THREE.MeshStandardMaterial({ color: 0x5a3b22 }));
  trunk.position.y = 0.8;
  const h = 3 + Math.random() * 2.5;
  const leaves = new THREE.Mesh(new THREE.ConeGeometry(1.2 + Math.random() * 0.6, h, 9), new THREE.MeshStandardMaterial({ color: [0x234d20, 0x2f5f26, 0x1d3f1a][Math.floor(Math.random() * 3)], roughness: 0.9 }));
  leaves.position.y = 1.4 + h / 2;
  g.add(trunk, leaves);
  return g;
}

function torch() {
  const g = new THREE.Group();
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 2.2, 6), new THREE.MeshStandardMaterial({ color: 0x3b2614 }));
  post.position.y = 1.1;
  const fire = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffa531 }));
  fire.position.y = 2.3;
  const light = new THREE.PointLight(0xff9a3c, 2.5, 7);
  light.position.y = 2.3;
  g.add(post, fire, light);
  return g;
}

function pillar(color: number) {
  const g = new THREE.Group();
  const p = new THREE.Mesh(new THREE.BoxGeometry(0.5, 6, 0.6), new THREE.MeshStandardMaterial({ color: 0x4a5272, metalness: 0.3, roughness: 0.4 }));
  p.position.y = 3;
  const strip = new THREE.Mesh(new THREE.BoxGeometry(0.06, 5, 0.1), new THREE.MeshBasicMaterial({ color }));
  strip.position.set(-0.26, 3, 0);
  const beam = new THREE.Mesh(new THREE.BoxGeometry(4.3, 0.25, 0.5), new THREE.MeshStandardMaterial({ color: 0x1d2131, metalness: 0.7 }));
  beam.position.set(-2.1, 5.9, 0);
  g.add(p, strip, beam);
  return g;
}
