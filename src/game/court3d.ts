import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { PRESETS, type Look } from "./characters";
import { modelUrl } from "./models";

/**
 * Step 5: the match drawn in 3D with Three.js. The game logic (tennis.ts) is unchanged; every
 * frame it hands this class the positions to show.
 *
 * Game units are metres: x = left/right, y = depth (0 = Player 1's baseline), z = height.
 * Three.js is "y up", so a game point (x, y, z) becomes (x, z, -y).
 */

const L = 23.77;
const NET_Y = L / 2;
const HALF_W = 8.23 / 2;
const HALF_W_D = 10.97 / 2;
const SERVICE = 6.4;

export interface View3D {
  ball: { x: number; y: number; z: number; visible: boolean };
  trail: { x: number; y: number; z: number }[];
  players: { x: number; y: number; swingAge: number; swingSide: "forehand" | "backhand" | "overhead"; scale?: number; frozen?: boolean; aim?: Aim }[];
  /** Whose side the camera is on. */
  view: 0 | 1;
  now: number;
  /** Super powers: a fire ball, or a "ghost" ball that is hidden right now. */
  look?: "normal" | "fire" | "ghost";
  /** A power-up floating over the court (its emoji is drawn on the 2D overlay). */
  orb?: { x: number; y: number; z: number } | null;
}

const toThree = (x: number, y: number, z: number) => new THREE.Vector3(x, z, -y);

export class Court3D {
  readonly renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private ball: THREE.Mesh;
  private ballMat!: THREE.MeshStandardMaterial;
  private trailMat!: THREE.MeshBasicMaterial;
  private orb!: THREE.Mesh;
  private trail: THREE.Mesh[] = [];
  private players: Player3D[];
  private camX = 0;
  private sun!: THREE.DirectionalLight;
  private frames = 0;
  private fpsSince = 0;
  private quality = 2;

  private baseW: number;
  private baseH: number;

  constructor(private canvas: HTMLCanvasElement) {
    this.baseW = canvas.width;
    this.baseH = canvas.height;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.setSize(canvas.width, canvas.height, false);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.camera = new THREE.PerspectiveCamera(42, canvas.width / canvas.height, 0.1, 400);

    const s = this.scene;
    s.background = skyTexture();
    s.fog = new THREE.Fog(0x9fc4e0, 70, 160);

    // Light: soft sky + a late-afternoon sun that casts shadows over the court.
    s.add(new THREE.HemisphereLight(0xcfe8ff, 0x3a5a2a, 0.9));
    const sun = new THREE.DirectionalLight(0xfff1d6, 2.4);
    sun.position.set(-18, 30, -6);
    sun.target.position.set(0, 0, -NET_Y);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera;
    sc.left = -22;
    sc.right = 22;
    sc.top = 26;
    sc.bottom = -26;
    sc.near = 5;
    sc.far = 90;
    sun.shadow.bias = -0.0005;
    s.add(sun, sun.target);
    this.sun = sun;

    this.buildCourt();
    this.buildStadium();
    this.buildNet();

    // Ball
    this.ballMat = new THREE.MeshStandardMaterial({ color: 0xd8f53c, emissive: 0x3a4a00, roughness: 0.6, transparent: true });
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(0.11, 24, 16), this.ballMat);
    this.ball.castShadow = true;
    s.add(this.ball);
    const trailMat = new THREE.MeshBasicMaterial({ color: 0xe6ff50, transparent: true, opacity: 0.25, depthWrite: false });
    this.trailMat = trailMat;
    this.orb = new THREE.Mesh(
      new THREE.SphereGeometry(0.42, 24, 16),
      new THREE.MeshBasicMaterial({ color: 0xd98cf0, transparent: true, opacity: 0.45, depthWrite: false }),
    );
    this.orb.visible = false;
    s.add(this.orb);
    for (let i = 0; i < 12; i++) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), trailMat);
      this.trail.push(m);
      s.add(m);
    }

    this.players = [makePlayer(PRESETS[0]), makePlayer(PRESETS[1])];
    for (const p of this.players) s.add(p.group);
  }

  /** Dress the two players as these characters. */
  setLooks(looks: [Look, Look]) {
    if (looks === this.lastLooks) return;
    this.lastLooks = looks;
    const key = JSON.stringify(looks);
    if (key === this.looksKey) return;
    this.looksKey = key;
    this.players.forEach((p, i) => {
      this.scene.remove(p.group);
      p.dispose();
      this.players[i] = makePlayer(looks[i]);
      this.scene.add(this.players[i].group);
    });
  }
  private looksKey = "";
  private lastLooks: [Look, Look] | null = null;

  resize(w: number, h: number) {
    this.baseW = w;
    this.baseH = h;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Render at more pixels (e.g. full screen on a TV). Ignored once the quality had to drop. */
  setSharpness(ratio: number) {
    if (this.quality < 2) return;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(this.baseW, this.baseH, false);
  }

  /** Slow computer? Step down: sharper → normal → no shadows. */
  private adaptQuality() {
    const now = performance.now();
    if (!this.fpsSince) this.fpsSince = now;
    this.frames++;
    if (now - this.fpsSince < 2500) return;
    const fps = (this.frames * 1000) / (now - this.fpsSince);
    this.frames = 0;
    this.fpsSince = now;
    if (fps >= 40 || this.quality === 0) return;
    this.quality--;
    if (this.quality === 1) {
      this.renderer.setPixelRatio(1);
      this.sun.shadow.mapSize.set(1024, 1024);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    } else {
      this.renderer.shadowMap.enabled = false;
      this.sun.castShadow = false;
    }
    this.renderer.setSize(this.baseW, this.baseH, false);
    console.info(`3D: ${Math.round(fps)} fps, χαμηλώνω την ποιότητα σε ${this.quality}`);
  }

  render(v: View3D) {
    this.adaptQuality();
    // Ball + trail
    this.ball.visible = v.ball.visible;
    this.ball.position.copy(toThree(v.ball.x, v.ball.y, v.ball.z));
    this.ball.rotation.x += 0.3;
    const look = v.look ?? "normal";
    this.ballMat.color.setHex(look === "fire" ? 0xff5a1a : 0xd8f53c);
    this.ballMat.emissive.setHex(look === "fire" ? 0xff2200 : 0x3a4a00);
    this.ballMat.opacity = look === "ghost" ? 0.06 : 1;
    this.ball.castShadow = look !== "ghost";
    this.trailMat.color.setHex(look === "fire" ? 0xff7a1e : 0xe6ff50);
    this.trailMat.opacity = look === "fire" ? 0.5 : 0.25;
    this.trail.forEach((m, i) => {
      const t = v.trail[v.trail.length - 1 - (this.trail.length - i)];
      m.visible = v.ball.visible && !!t && look !== "ghost";
      if (t) m.position.copy(toThree(t.x, t.y, t.z));
    });
    this.orb.visible = !!v.orb;
    if (v.orb) {
      this.orb.position.copy(toThree(v.orb.x, v.orb.y, v.orb.z));
      this.orb.scale.setScalar(1 + 0.08 * Math.sin(v.now * 6));
    }

    v.players.forEach((p, i) => this.players[i].update(p, i === 0 ? 0 : Math.PI));

    // Camera behind the player whose screen this is, following them a little sideways.
    const me = v.players[v.view];
    const side = v.view === 0 ? 1 : -1;
    const target = (me?.x ?? 0) * 0.45;
    this.camX += (target - this.camX) * 0.08;
    const camY = v.view === 0 ? -10.5 : L + 10.5;
    this.camera.position.copy(toThree(this.camX, camY, 4.4));
    this.camera.lookAt(toThree(this.camX * 0.3, NET_Y + side * 3.5, 0));

    this.renderer.render(this.scene, this.camera);
  }

  /** Where a game point shows up on the canvas (pixels), with a size factor like the 2D view's. */
  project(x: number, y: number, z: number) {
    const p = toThree(x, y, z);
    const dist = p.distanceTo(this.camera.position);
    p.project(this.camera);
    if (p.z > 1) return null;
    const f = this.baseH / 2 / Math.tan(((this.camera.fov / 2) * Math.PI) / 180);
    return { x: ((p.x + 1) / 2) * this.baseW, y: ((1 - p.y) / 2) * this.baseH, s: f / dist };
  }

  // ------------------------------------------------------------ building the world

  private buildCourt() {
    const s = this.scene;
    // Grass all around
    const grass = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshStandardMaterial({ color: 0x3f8a4a, roughness: 1 }));
    grass.rotation.x = -Math.PI / 2;
    grass.position.y = -0.02;
    grass.receiveShadow = true;
    s.add(grass);
    // Hard court: green surround and blue playing area
    const surround = new THREE.Mesh(new THREE.PlaneGeometry(HALF_W_D * 2 + 8, L + 13), new THREE.MeshStandardMaterial({ color: 0x3b7d5c, roughness: 0.85 }));
    surround.rotation.x = -Math.PI / 2;
    surround.position.set(0, -0.01, -NET_Y);
    surround.receiveShadow = true;
    s.add(surround);
    const court = new THREE.Mesh(new THREE.PlaneGeometry(HALF_W_D * 2 + 1.6, L + 2), new THREE.MeshStandardMaterial({ color: 0x2e6bb0, roughness: 0.75 }));
    court.rotation.x = -Math.PI / 2;
    court.position.set(0, -0.005, -NET_Y);
    court.receiveShadow = true;
    s.add(court);

    // White lines (5 cm wide)
    const lineMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 });
    const line = (x1: number, y1: number, x2: number, y2: number) => {
      const len = Math.hypot(x2 - x1, y2 - y1) + 0.05;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.06, len), lineMat);
      m.rotation.x = -Math.PI / 2;
      m.rotation.z = Math.atan2(x2 - x1, y2 - y1);
      m.position.copy(toThree((x1 + x2) / 2, (y1 + y2) / 2, 0.002));
      m.receiveShadow = true;
      s.add(m);
    };
    for (const y of [0, L]) line(-HALF_W_D, y, HALF_W_D, y);
    for (const x of [-HALF_W_D, HALF_W_D, -HALF_W, HALF_W]) line(x, 0, x, L);
    for (const y of [NET_Y - SERVICE, NET_Y + SERVICE]) line(-HALF_W, y, HALF_W, y);
    line(0, NET_Y - SERVICE, 0, NET_Y + SERVICE);
    line(0, 0, 0, 0.3);
    line(0, L, 0, L - 0.3);
  }

  private buildNet() {
    const s = this.scene;
    const w = HALF_W_D * 2 + 1.8;
    const netTex = netTexture();
    netTex.repeat.set(w * 4, 4);
    const net = new THREE.Mesh(
      new THREE.PlaneGeometry(w, 1.0),
      new THREE.MeshStandardMaterial({ map: netTex, transparent: true, side: THREE.DoubleSide, alphaTest: 0.2 }),
    );
    net.position.copy(toThree(0, NET_Y, 0.5));
    net.castShadow = true;
    s.add(net);
    const tape = new THREE.Mesh(new THREE.BoxGeometry(w, 0.07, 0.03), new THREE.MeshStandardMaterial({ color: 0xffffff }));
    tape.position.copy(toThree(0, NET_Y, 0.99));
    tape.castShadow = true;
    s.add(tape);
    const postMat = new THREE.MeshStandardMaterial({ color: 0x1d3b2a, metalness: 0.4, roughness: 0.5 });
    for (const x of [-w / 2, w / 2]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.07, 12), postMat);
      post.position.copy(toThree(x, NET_Y, 0.535));
      post.castShadow = true;
      s.add(post);
    }
  }

  private buildStadium() {
    const s = this.scene;
    const crowd = crowdTexture();
    const standMat = new THREE.MeshStandardMaterial({ map: crowd, roughness: 1 });
    const concrete = new THREE.MeshStandardMaterial({ color: 0x5a6570, roughness: 1 });
    // Stands on all four sides: a sloped block of seats with people on it.
    const stand = (cx: number, cy: number, len: number, rotY: number) => {
      const g = new THREE.Group();
      const seats = new THREE.Mesh(new THREE.PlaneGeometry(len, 14), standMat.clone());
      (seats.material as THREE.MeshStandardMaterial).map = crowd.clone();
      (seats.material as THREE.MeshStandardMaterial).map!.repeat.set(len / 12, 1);
      (seats.material as THREE.MeshStandardMaterial).map!.needsUpdate = true;
      seats.rotation.x = -Math.PI / 2 + 0.6;
      seats.position.set(0, 5.6, -5.6);
      g.add(seats);
      const wall = new THREE.Mesh(new THREE.BoxGeometry(len, 1.2, 0.3), concrete);
      wall.position.set(0, 0.6, 0);
      g.add(wall);
      g.position.set(cx, 0, cy);
      g.rotation.y = rotY;
      s.add(g);
    };
    const backZ = 9.5, sideX = HALF_W_D + 6.5;
    stand(0, backZ + 0.1, 40, Math.PI); // behind Player 1 (only seen from Player 2's side)
    stand(0, -L - backZ, 40, 0); // behind Player 2
    stand(-sideX, -NET_Y, L + 19, Math.PI / 2);
    stand(sideX, -NET_Y, L + 19, -Math.PI / 2);

    // Advertising boards behind the baselines
    const board = boardTexture();
    for (const [z, rot] of [[-L - 5, 0], [5, Math.PI]] as const) {
      const b = new THREE.Mesh(new THREE.PlaneGeometry(22, 1), new THREE.MeshStandardMaterial({ map: board }));
      b.position.set(0, 0.5, z);
      b.rotation.y = rot;
      s.add(b);
    }
    // Umpire chair
    const chair = new THREE.Group();
    const legMat = new THREE.MeshStandardMaterial({ color: 0x1d3b2a });
    const tall = new THREE.Mesh(new THREE.BoxGeometry(0.35, 2.2, 0.35), legMat);
    tall.position.y = 1.1;
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.6, 0.6), new THREE.MeshStandardMaterial({ color: 0x2a5d3c }));
    seat.position.y = 2.6;
    chair.add(tall, seat);
    chair.position.set(HALF_W_D + 1.6, 0, -NET_Y);
    chair.traverse((o) => (o.castShadow = true));
    s.add(chair);
  }
}

/** A simple low-poly tennis player with an animated racket arm, dressed as a character (characters.ts). */
export interface Player3D {
  group: THREE.Group;
  /** How tall it is, as a factor of a normal player (for the camera of the preview). */
  readonly height: number;
  update(p: PlayerPose, facing: number): void;
  dispose(): void;
}

/** Live racket direction from the phone: degrees to the player's right of straight ahead, and up. */
export interface Aim { right: number; elev: number }

export interface PlayerPose { x: number; y: number; swingAge: number; swingSide: string; scale?: number; frozen?: boolean; aim?: Aim }

/** A procedural player, or a loaded 3D model (GLB) when the character has one. */
export function makePlayer(look: Look): Player3D {
  return look.model ? new GltfPlayer(look) : new PlayerModel(look);
}

export class PlayerModel implements Player3D {
  group = new THREE.Group();
  readonly height: number;
  private arm = new THREE.Group();
  private body = new THREE.Group();

  constructor(look: Look) {
    this.height = look.height;
    const mat = (color: string, roughness = 0.8) => new THREE.MeshStandardMaterial({ color: new THREE.Color(color), roughness });
    const skin = mat(look.skin);
    const shirtM = look.pattern && look.pattern !== "none"
      ? new THREE.MeshStandardMaterial({ map: shirtTexture(look), roughness: 0.75 })
      : mat(look.shirt, 0.7);
    const shortsM = mat(look.shorts);
    const shoeM = mat(look.shoes, 0.6);
    const hairM = mat(look.hairColor, 0.95);
    const b = look.build;

    for (const x of [-0.12, 0.12]) {
      const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.075 * Math.sqrt(b), 0.7, 4, 8), skin);
      leg.position.set(x * Math.sqrt(b), 0.45, 0);
      const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.08, 0.26), shoeM);
      shoe.position.set(x * Math.sqrt(b), 0.04, -0.04);
      this.body.add(leg, shoe);
    }
    const shortsMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.22, 0.28, 12), shortsM);
    shortsMesh.position.y = 0.92;
    shortsMesh.scale.set(b, 1, Math.sqrt(b));
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.42, 4, 12), shirtM);
    torso.position.y = 1.26;
    torso.scale.set(b, 0.88, Math.sqrt(b));
    // Short sleeves in the shirt colour
    for (const x of [-1, 1]) {
      const sleeve = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), shirtM);
      sleeve.position.set(x * 0.24 * b, 1.46, 0);
      this.body.add(sleeve);
    }
    const otherArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.5, 4, 8), skin);
    otherArm.position.set(-0.27 * b, 1.25, 0);
    otherArm.rotation.z = -0.25;
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.1, 8), skin);
    neck.position.y = 1.6;
    this.body.add(shortsMesh, torso, otherArm, neck);
    if (look.necklace) {
      const beads = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.009, 6, 24), new THREE.MeshStandardMaterial({ color: 0xfffdf5, roughness: 0.3 }));
      beads.rotation.x = Math.PI / 2 - 0.35;
      beads.position.set(0, 1.56, -0.02);
      this.body.add(beads);
    }

    // Head (front = -z) with face, hair, beard, glasses, hat
    const head = new THREE.Group();
    head.position.y = 1.72;
    const R = 0.12;
    const skull = new THREE.Mesh(new THREE.SphereGeometry(R, 20, 16), skin);
    skull.scale.set(1, 1.1, 1);
    head.add(skull);
    if (look.species === "cat") addCatFace(head, look, skin, R, skull);
    else {
      const eyeM = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.3 });
      for (const x of [-0.042, 0.042]) {
        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 6), eyeM);
        eye.position.set(x, 0.015, -R * 0.93);
        head.add(eye);
      }
      const nose = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.045, 6), skin);
      nose.rotation.x = -Math.PI / 2;
      nose.position.set(0, -0.015, -R * 1.02);
      for (const x of [-1, 1]) {
        const ear = new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 6), skin);
        ear.scale.set(0.6, 1, 1);
        ear.position.set(x * R * 0.98, 0, 0);
        head.add(ear);
      }
      head.add(nose);
    }
    addHair(head, look, hairM, R);
    addBeard(head, look, mat(look.beardColor, 0.95), R);
    if (look.glasses || look.sunglasses) {
      const gm = new THREE.MeshStandardMaterial({ color: new THREE.Color(look.frameColor ?? (look.sunglasses ? "#d8dcdf" : "#111111")), roughness: 0.4, metalness: 0.3 });
      if (look.sunglasses) {
        const lensM = new THREE.MeshStandardMaterial({ color: new THREE.Color(look.lensColor ?? "#1a1a22"), roughness: 0.25, side: THREE.DoubleSide, transparent: !!look.lensColor, opacity: look.lensColor ? 0.8 : 1 });
        for (const x of [-0.045, 0.045]) {
          const lens = new THREE.Mesh(new THREE.CircleGeometry(0.03, 16), lensM);
          lens.position.set(x, 0.015, -R * 1.07);
          lens.rotation.y = Math.PI;
          head.add(lens);
        }
      }
      for (const x of [-0.045, 0.045]) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.006, 6, 16), gm);
        ring.position.set(x, 0.015, -R * 1.07);
        head.add(ring);
      }
      const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.006, 0.006), gm);
      bridge.position.set(0, 0.02, -R * 1.07);
      head.add(bridge);
    }
    if (look.headwear === "cap") {
      const hm = mat(look.headwearColor, 0.7);
      const cap = new THREE.Mesh(new THREE.SphereGeometry(R * 1.08, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), hm);
      cap.position.y = 0.025;
      cap.scale.set(1, 1.05, 1);
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.012, 16, 1, false, Math.PI / 2, Math.PI), hm);
      brim.position.set(0, 0.03, -R * 0.85);
      brim.scale.set(1.1, 1, 0.9);
      head.add(cap, brim);
    } else if (look.headwear === "headband") {
      const band = new THREE.Mesh(new THREE.TorusGeometry(R * 1.02, 0.018, 8, 24), mat(look.headwearColor));
      band.rotation.x = Math.PI / 2;
      band.position.y = 0.045;
      head.add(band);
    }
    this.body.add(head);
    if (look.species === "cat") {
      head.scale.setScalar(1.35); // big cartoon cat head
      head.position.y = 1.76;
      // Tail: a curve of fur behind, in the stripe colour at the tip.
      const pts = [new THREE.Vector3(0, 0.95, 0.12), new THREE.Vector3(0, 0.75, 0.35), new THREE.Vector3(0, 0.95, 0.55), new THREE.Vector3(0.05, 1.25, 0.6)];
      const tail = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, 0.04, 8), skin);
      const tip = new THREE.Mesh(new THREE.SphereGeometry(0.042, 8, 6), mat(look.patternColor));
      tip.position.copy(pts[3]);
      this.body.add(tail, tip);
    }

    // Racket arm, pivoting at the right shoulder
    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.5, 4, 8), skin);
    upper.position.set(0, -0.3, 0);
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.3, 8), new THREE.MeshStandardMaterial({ color: 0x222222 }));
    handle.position.set(0, -0.68, -0.1);
    handle.rotation.x = Math.PI / 2.4;
    const frame = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.015, 8, 24), new THREE.MeshStandardMaterial({ color: 0xd7f34a, metalness: 0.3, roughness: 0.4 }));
    frame.scale.set(1, 1.3, 1);
    frame.position.set(0, -0.8, -0.38);
    frame.rotation.x = Math.PI / 2.4;
    const strings = new THREE.Mesh(
      new THREE.CircleGeometry(0.145, 20),
      new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, side: THREE.DoubleSide }),
    );
    strings.scale.set(1, 1.3, 1);
    strings.position.copy(frame.position);
    strings.rotation.copy(frame.rotation);
    this.arm.add(upper, handle, frame, strings);
    this.arm.position.set(0.27 * b, 1.5, 0);
    this.body.add(this.arm);
    this.body.scale.setScalar(look.height);

    this.group.add(this.body);
    this.group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.castShadow = true;
    });
  }

  dispose() {
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    });
  }

  /** facing: 0 = looks towards the far side (Player 1), π = towards Player 1 (Player 2). */
  private frozen = false;

  update(p: PlayerPose, facing: number) {
    this.group.position.copy(toThree(p.x, p.y, 0));
    this.group.rotation.y = facing;
    this.group.scale.setScalar(p.scale ?? 1);
    if (!!p.frozen !== this.frozen) {
      // Frozen: everything turns icy blue.
      this.frozen = !!p.frozen;
      this.group.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
        if (m?.emissive) m.emissive.setHex(this.frozen ? 0x3a7bd5 : 0x000000);
      });
    }
    const t = p.swingAge;
    const k = Math.min(1, Math.max(0, t / 0.3));
    const ease = 1 - (1 - k) ** 3;
    // Ready position: racket in front, a little to the right.
    let ry = -0.4, rx = -0.5, rz = 0.2, twist = 0;
    if (t < 0.45) {
      if (p.swingSide === "forehand") {
        ry = 1.6 - ease * 3.2; // from back-right round to the left
        rx = -1.2;
        twist = 0.5 - ease;
      } else if (p.swingSide === "backhand") {
        ry = -2.2 + ease * 3.0; // from across the body out to the right
        rx = -1.2;
        twist = -0.6 + ease;
      } else {
        rx = -3.0 + ease * 2.6; // overhead: from behind the head down in front
        ry = 0;
        rz = 0.1;
      }
    }
    this.arm.rotation.set(rx, ry, rz, "YXZ");
    this.body.rotation.y = twist * 0.6;
  }
}

/** Racket angles for a swing, shared by both kinds of player. */
function swingPose(p: PlayerPose) {
  const t = p.swingAge;
  const k = Math.min(1, Math.max(0, t / 0.3));
  const ease = 1 - (1 - k) ** 3;
  let ry = -0.4, rx = -0.5, rz = 0.2, twist = 0;
  if (t < 0.45) {
    if (p.swingSide === "forehand") {
      ry = 1.6 - ease * 3.2;
      rx = -1.2;
      twist = 0.5 - ease;
    } else if (p.swingSide === "backhand") {
      ry = -2.2 + ease * 3.0;
      rx = -1.2;
      twist = -0.6 + ease;
    } else {
      rx = -3.0 + ease * 2.6;
      ry = 0;
      rz = 0.1;
    }
  }
  return { rx, ry, rz, twist };
}

function racketMesh() {
  const g = new THREE.Group();
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.3, 8), new THREE.MeshStandardMaterial({ color: 0x222222 }));
  handle.position.set(0, -0.08, -0.1);
  handle.rotation.x = Math.PI / 2.4;
  const frame = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.015, 8, 24), new THREE.MeshStandardMaterial({ color: 0xd7f34a, metalness: 0.3, roughness: 0.4 }));
  frame.scale.set(1, 1.3, 1);
  frame.position.set(0, -0.2, -0.38);
  frame.rotation.x = Math.PI / 2.4;
  const strings = new THREE.Mesh(
    new THREE.CircleGeometry(0.145, 20),
    new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, side: THREE.DoubleSide }),
  );
  strings.scale.set(1, 1.3, 1);
  strings.position.copy(frame.position);
  strings.rotation.copy(frame.rotation);
  g.add(handle, frame, strings);
  return g;
}

const gltfLoader = new GLTFLoader();

/** Which way the racket mesh points from the grip (handle → head). */
const RACKET_AXIS = new THREE.Vector3(0, -0.2, -0.38).normalize();

/** a − b in degrees, wrapped to -180…180. */
const angleDelta = (a: number, b: number) => ((((a - b) % 360) + 540) % 360) - 180;

/** Turn a bone so that the direction to its child bone points along dir (world space). */
function aimBone(bone: THREE.Object3D, child: THREE.Object3D, dir: THREE.Vector3) {
  bone.updateWorldMatrix(true, false);
  const q = bone.getWorldQuaternion(new THREE.Quaternion());
  const axis = child.position.clone().normalize().applyQuaternion(q);
  const turned = new THREE.Quaternion().setFromUnitVectors(axis, dir.clone().normalize()).multiply(q);
  const parentQ = bone.parent ? bone.parent.getWorldQuaternion(new THREE.Quaternion()) : new THREE.Quaternion();
  bone.quaternion.copy(parentQ.invert().multiply(turned));
  bone.updateWorldMatrix(false, true);
}

/**
 * A player from a GLB file (e.g. made with Tripo: image → 3D → rig → animations idle / run / slash).
 * Until the file has loaded (or if it fails) the procedural player stands in.
 * Clips are picked by name: idle, run (or walk), and slash / attack / swing for the racket stroke.
 */
export class GltfPlayer implements Player3D {
  group = new THREE.Group();
  readonly height: number;
  private stand: PlayerModel;
  private inner = new THREE.Group();
  private mixer: THREE.AnimationMixer | null = null;
  private clips: { idle?: THREE.AnimationAction; run?: THREE.AnimationAction; swing?: THREE.AnimationAction } = {};
  private current: THREE.AnimationAction | undefined;
  private hand: THREE.Object3D | null = null;
  private root: THREE.Object3D | null = null;
  /** Arm bones (upper arm, forearm, hand) posed by the game for tennis; null if the rig has none. */
  private arms: { r: THREE.Object3D[]; l: THREE.Object3D[] } | null = null;
  /** Smoothed live aim from the phone. */
  private aimS: Aim | null = null;
  private racket = racketMesh();
  private last = performance.now();
  private lastPos = new THREE.Vector3();
  private speed = 0;
  private lastSwingAge = 9;
  private frozen = false;
  private disposed = false;
  private loaded = false;

  constructor(private look: Look) {
    this.height = look.height;
    this.stand = new PlayerModel(look);
    this.group.add(this.stand.group);
    this.load();
  }

  private async load() {
    const url = await modelUrl(this.look.model!);
    if (!url || this.disposed) return;
    let gltf;
    try {
      gltf = await gltfLoader.loadAsync(url);
    } catch (e) {
      console.warn("3D model failed to load", this.look.model, e);
      return;
    }
    if (this.disposed) return;
    const root = gltf.scene;
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.castShadow = true;
        m.frustumCulled = false; // skinned meshes move outside their bind-pose box
      }
    });
    // Feet on the ground, centred, about 1.8 m tall (times the character's height).
    root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root);
    const size = box.getSize(new THREE.Vector3());
    const k = (1.8 * this.look.height) / Math.max(0.01, size.y);
    root.scale.multiplyScalar(k);
    root.position.set(-((box.min.x + box.max.x) / 2) * k, -box.min.y * k, -((box.min.z + box.max.z) / 2) * k);
    // glTF models look towards +z; our players look towards -z.
    this.inner.rotation.y = Math.PI + ((this.look.modelTurn ?? 0) * Math.PI) / 180;
    this.inner.add(root);

    if (gltf.animations.length) {
      this.mixer = new THREE.AnimationMixer(root);
      const find = (re: RegExp) => gltf.animations.find((c) => re.test(c.name));
      const idle = find(/idle|stand|breath/i);
      const run = find(/run|jog|sprint/i) ?? find(/walk/i);
      const swing = find(/slash|attack|swing|hit|strike|punch|shoot/i);
      if (idle) this.clips.idle = this.mixer.clipAction(idle);
      if (run) this.clips.run = this.mixer.clipAction(run);
      if (swing) {
        const a = this.mixer.clipAction(swing);
        a.setLoop(THREE.LoopOnce, 1);
        a.clampWhenFinished = true;
        this.clips.swing = a;
      }
      // The arms are posed by the game (tennis ready position + strokes), so a "slash" clip
      // is only used for rigs without recognisable arm bones.
      this.clips.idle ??= this.mixer.clipAction(gltf.animations[0]);
    }
    // Right hand bone, to hold the racket.
    const names: THREE.Object3D[] = [];
    root.traverse((o) => names.push(o));
    this.hand =
      names.find((o) => /right_?hand$|hand_?r$|r_?hand$|righthand$/i.test(o.name)) ??
      names.find((o) => /right.*hand|hand.*right|hand_r|r_hand/i.test(o.name)) ??
      null;
    if (this.hand) this.inner.add(this.racket);
    const bone = (end: string) => names.find((o) => o.name.toLowerCase().endsWith(end.toLowerCase()));
    const r = [bone("RightArm"), bone("RightForeArm"), bone("RightHand")];
    const l = [bone("LeftArm"), bone("LeftForeArm"), bone("LeftHand")];
    if (r.every(Boolean) && l.every(Boolean)) {
      this.arms = { r: r as THREE.Object3D[], l: l as THREE.Object3D[] };
      this.hand = r[2]!;
      this.clips.swing = undefined;
    }
    this.root = root;

    this.group.remove(this.stand.group);
    this.stand.dispose();
    this.group.add(this.inner);
    this.loaded = true;
    this.frozen = false;
    this.play(this.clips.idle);
  }

  private play(a: THREE.AnimationAction | undefined, fade = 0.2) {
    if (!a || a === this.current) return;
    a.reset().fadeIn(fade).play();
    this.current?.fadeOut(fade);
    this.current = a;
  }

  update(p: PlayerPose, facing: number) {
    if (!this.loaded) {
      this.stand.update(p, facing);
      return;
    }
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    this.group.position.copy(toThree(p.x, p.y, 0));
    this.group.rotation.y = facing;
    this.group.scale.setScalar(p.scale ?? 1);
    const moved = this.group.position.distanceTo(this.lastPos);
    this.lastPos.copy(this.group.position);
    if (dt > 0) this.speed = this.speed * 0.8 + (moved / dt) * 0.2;

    if (!!p.frozen !== this.frozen) {
      this.frozen = !!p.frozen;
      this.inner.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
        if (m?.emissive) m.emissive.setHex(this.frozen ? 0x3a7bd5 : 0x000000);
      });
    }

    // Which clip: a new swing restarts the stroke; otherwise run while moving, else idle.
    const swinging = p.swingAge < 0.5;
    if (swinging && this.clips.swing && p.swingAge < this.lastSwingAge) {
      this.current?.fadeOut(0.05);
      this.clips.swing.reset().setEffectiveTimeScale(1).fadeIn(0.05).play();
      this.current = this.clips.swing;
    } else if (!swinging || !this.clips.swing) {
      this.play(this.speed > 0.6 ? this.clips.run ?? this.clips.idle : this.clips.idle);
    }
    this.lastSwingAge = p.swingAge;
    if (!this.frozen) this.mixer?.update(dt);

    if (this.arms && this.root) {
      this.poseArms(p);
      return;
    }
    // The racket follows the right hand and turns with the stroke.
    if (this.hand) {
      this.inner.updateMatrixWorld(true);
      const w = this.hand.getWorldPosition(new THREE.Vector3());
      this.racket.position.copy(this.inner.worldToLocal(w));
      const { rx, ry, rz, twist } = swingPose(p);
      const yaw = Math.PI + ((this.look.modelTurn ?? 0) * Math.PI) / 180;
      if (!this.clips.swing) this.inner.rotation.y = yaw + twist * 0.6;
      // Same angles as the built-in player's arm, but in the turned model's space.
      this.racket.rotation.set(rx, ry - this.inner.rotation.y, rz, "YXZ");
    }
  }

  /**
   * Tennis arms on top of the idle / run clip: right arm holds the racket in front (ready position)
   * and swings it for forehand, backhand and overhead; left arm in front for balance.
   * Directions are in the model's own space: forward = +z, character's right = -x, up = +y.
   */
  private poseArms(p: PlayerPose) {
    const arms = this.arms!;
    const t = p.swingAge;
    const k = Math.min(1, Math.max(0, t / 0.32));
    const e = 1 - (1 - k) ** 3;
    const D = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).normalize();
    const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    // Horizontal direction at angle a from forward towards the character's right.
    const h = (a: number) => new THREE.Vector3(-Math.sin(a), 0, Math.cos(a));
    const deg = Math.PI / 180;
    let upper: THREE.Vector3, fore: THREE.Vector3, twist = 0;
    if (p.aim) {
      // Live from the phone: the racket points where the phone points (smoothed a little).
      const s = (this.aimS ??= { ...p.aim });
      s.right += angleDelta(p.aim.right, s.right) * 0.45;
      s.elev += (p.aim.elev - s.elev) * 0.45;
      const r = Math.max(-160, Math.min(160, s.right)) * deg;
      const el = Math.max(-80, Math.min(88, s.elev)) * deg;
      fore = h(r).multiplyScalar(Math.cos(el)).add(V(0, Math.sin(el), 0)).normalize();
      // Elbow: between hanging down and the racket direction, a little out to the right.
      upper = fore.clone().multiplyScalar(0.55).add(V(0, -0.75 + Math.max(0, Math.sin(el)) * 0.9, 0)).add(h(90 * deg).multiplyScalar(0.18)).normalize();
      twist = Math.max(-1, Math.min(1, s.right / 100)) * 0.55;
    } else if (t < 0.45 && p.swingSide === "overhead") {
      this.aimS = null;
      const a = (-40 + e * 150) * deg; // from up-and-back over the head to forward-down
      upper = D(-0.25, Math.cos(a), Math.sin(a));
      fore = D(-0.1, Math.cos(a + 0.5), Math.sin(a + 0.5));
    } else if (t < 0.45) {
      this.aimS = null;
      const fh = p.swingSide !== "backhand";
      const a = (fh ? 115 - e * 175 : -125 + e * 185) * deg; // round the body to the other side
      upper = h(a).multiplyScalar(0.9).add(V(0, -0.45, 0)).normalize();
      fore = h(a + (fh ? -25 : 25) * deg).add(V(0, -0.05, 0)).normalize();
      twist = fh ? 0.5 - e : -0.6 + e;
    } else {
      this.aimS = null;
      // Ready: racket in front at waist height, a little to the right.
      upper = h(30 * deg).multiplyScalar(0.45).add(V(0, -0.9, 0)).normalize();
      fore = h(10 * deg).add(V(0, 0.05, 0)).normalize();
    }
    const yaw = Math.PI + ((this.look.modelTurn ?? 0) * Math.PI) / 180;
    this.inner.rotation.y = yaw + twist * 0.6;
    this.inner.updateMatrixWorld(true);
    const rootQ = this.root!.getWorldQuaternion(new THREE.Quaternion());
    const toWorld = (v: THREE.Vector3) => v.clone().applyQuaternion(rootQ);
    aimBone(arms.r[0], arms.r[1], toWorld(upper));
    aimBone(arms.r[1], arms.r[2], toWorld(fore));
    // Left arm: forward and across, as if steadying the racket.
    aimBone(arms.l[0], arms.l[1], toWorld(D(0.15, -0.8, 0.5)));
    aimBone(arms.l[1], arms.l[2], toWorld(D(-0.45, -0.15, 1)));

    // Racket in the right hand, pointing on along the forearm.
    const w = arms.r[2].getWorldPosition(new THREE.Vector3());
    this.racket.position.copy(this.inner.worldToLocal(w));
    const innerQ = this.inner.getWorldQuaternion(new THREE.Quaternion());
    const dir = toWorld(fore).applyQuaternion(innerQ.invert());
    this.racket.quaternion.setFromUnitVectors(RACKET_AXIS, dir);
  }

  dispose() {
    this.disposed = true;
    this.stand.dispose();
    this.inner.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.geometry.dispose();
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      for (const mat of mats) {
        for (const v of Object.values(mat)) if (v instanceof THREE.Texture) v.dispose();
        mat.dispose();
      }
    });
  }
}

// ------------------------------------------------------------ hair and beards

/** A piece of the head's sphere: theta from the top (0) down, phi round (π…2π = the face side). */
function shell(r: number, m: THREE.Material, theta0: number, theta1: number, phi0 = 0, phi1 = Math.PI * 2) {
  const g = new THREE.SphereGeometry(r, 20, 12, phi0, phi1 - phi0, theta0, theta1 - theta0);
  const mesh = new THREE.Mesh(g, m);
  mesh.scale.set(1, 1.1, 1);
  return mesh;
}

function addCatFace(head: THREE.Group, look: Look, fur: THREE.Material, R: number, skull: THREE.Mesh) {
  skull.scale.set(1.18, 1.0, 1.05);
  const stripe = new THREE.MeshStandardMaterial({ color: new THREE.Color(look.patternColor), roughness: 0.9 });
  for (const x of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.1, 4), fur);
    ear.position.set(x * 0.08, R * 0.95, 0);
    ear.rotation.z = -x * 0.35;
    const inner = new THREE.Mesh(new THREE.ConeGeometry(0.028, 0.06, 4), new THREE.MeshStandardMaterial({ color: 0xf2a0b0 }));
    inner.position.set(x * 0.078, R * 0.92, -0.022);
    inner.rotation.z = -x * 0.35;
    head.add(ear, inner);
    // Stripes on the forehead
    const st = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.05, 0.01), stripe);
    st.position.set(x * 0.03, R * 0.62, -R * 0.82);
    st.rotation.x = 0.5;
    head.add(st);
  }
  const mid = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.06, 0.01), stripe);
  mid.position.set(0, R * 0.68, -R * 0.78);
  mid.rotation.x = 0.55;
  head.add(mid);
  const eyeM = new THREE.MeshStandardMaterial({ color: new THREE.Color(look.lensColor ?? "#e8c13a"), roughness: 0.2, emissive: 0x221a00 });
  const pupilM = new THREE.MeshStandardMaterial({ color: 0x111111 });
  for (const x of [-0.048, 0.048]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.024, 12, 8), eyeM);
    eye.scale.set(1, look.sleepy ? 0.45 : 1, 0.6);
    eye.position.set(x, 0.02, -R * 0.93);
    const pupil = new THREE.Mesh(new THREE.BoxGeometry(0.008, look.sleepy ? 0.01 : 0.03, 0.006), pupilM);
    pupil.position.set(x, 0.02, -R * 0.93 - 0.014);
    head.add(eye, pupil);
  }
  const muzzle = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 8), new THREE.MeshStandardMaterial({ color: 0xf3ead8, roughness: 0.9 }));
  muzzle.scale.set(1.2, 0.75, 0.7);
  muzzle.position.set(0, -0.04, -R * 0.92);
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 6), new THREE.MeshStandardMaterial({ color: 0xe27a8c }));
  nose.scale.set(1.3, 0.8, 0.8);
  nose.position.set(0, -0.022, -R * 1.2);
  head.add(muzzle, nose);
  const wm = new THREE.MeshBasicMaterial({ color: 0xffffff });
  for (const x of [-1, 1])
    for (const a of [-0.15, 0.1]) {
      const w = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.003, 0.003), wm);
      w.position.set(x * 0.09, -0.04 + a * 0.1, -R * 1.05);
      w.rotation.z = x * a;
      head.add(w);
    }
}

function addHair(head: THREE.Group, look: Look, m: THREE.Material, R: number) {
  const add = (o: THREE.Object3D, x = 0, y = 0, z = 0) => {
    o.position.set(x, y, z);
    head.add(o);
    return o;
  };
  // Hair over the top and back, leaving the forehead and face free.
  const cap = (r: number, front = 0.32) => {
    add(shell(r, m, 0, Math.PI * front, 0, Math.PI * 2)); // crown
    add(shell(r, m, Math.PI * front, Math.PI * 0.62, -Math.PI * 0.05, Math.PI * 1.05)); // back and sides
  };
  switch (look.hair) {
    case "none":
      break;
    case "buzz":
      add(shell(R * 1.02, m, 0, Math.PI * 0.4));
      add(shell(R * 1.02, m, Math.PI * 0.4, Math.PI * 0.58, -Math.PI * 0.05, Math.PI * 1.05));
      break;
    case "short":
      cap(R * 1.07);
      break;
    case "side": {
      cap(R * 1.07);
      const sweep = add(new THREE.Mesh(new THREE.CapsuleGeometry(0.03, 0.12, 4, 8), m), 0.02, 0.085, -R * 0.75);
      sweep.rotation.z = Math.PI / 2 - 0.25;
      break;
    }
    case "spiky":
      cap(R * 1.06);
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2;
        const spike = add(new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.09, 5), m), Math.cos(a) * 0.06, R * 1.05, Math.sin(a) * 0.06);
        spike.rotation.set(Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5);
      }
      add(new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.1, 5), m), 0, R * 1.2, 0);
      break;
    case "curly":
      for (let i = 0; i < 26; i++) {
        const th = 0.15 + (i % 3) * 0.38 + Math.random() * 0.1;
        const ph = (i / 26) * Math.PI * 2;
        const z = Math.sin(ph) * Math.sin(th);
        if (z < -0.35 && th > 0.6) continue; // keep the forehead free
        add(new THREE.Mesh(new THREE.SphereGeometry(0.038, 8, 6), m), -Math.cos(ph) * Math.sin(th) * R * 1.05, Math.cos(th) * R * 1.12, z * R * 1.05);
      }
      cap(R * 1.04);
      break;
    case "afro": {
      const ball = add(new THREE.Mesh(new THREE.SphereGeometry(R * 1.65, 18, 14), m), 0, R * 0.55, R * 0.25);
      ball.scale.set(1, 0.9, 1);
      break;
    }
    case "long": {
      cap(R * 1.08);
      const back = add(new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.18, 4, 10), m), 0, -0.1, R * 0.55);
      back.scale.set(1.15, 1, 0.55);
      for (const x of [-1, 1]) {
        const side = add(new THREE.Mesh(new THREE.CapsuleGeometry(0.035, 0.16, 4, 8), m), x * R * 0.95, -0.07, -0.01);
        side.scale.set(1, 1, 1.4);
      }
      break;
    }
    case "bob": {
      // Shoulder-length hair with the face left open; curtain bangs end just above the eyes.
      add(shell(R * 1.1, m, 0, Math.PI * 0.4));
      add(shell(R * 1.1, m, Math.PI * 0.4, Math.PI * 0.8, Math.PI * 1.8, Math.PI * 3.2));
      const back = add(new THREE.Mesh(new THREE.CylinderGeometry(R * 1.05, R * 1.2, 0.12, 16, 1, true, -Math.PI * 0.62, Math.PI * 1.24), m), 0, -0.1, 0.01);
      (back as THREE.Mesh).material = m;
      (m as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
      break;
    }
    case "ponytail": {
      cap(R * 1.07);
      const tail = add(new THREE.Mesh(new THREE.CapsuleGeometry(0.035, 0.18, 4, 8), m), 0, -0.04, R * 1.25);
      tail.rotation.x = 0.35;
      break;
    }
    case "bun":
      cap(R * 1.07);
      add(new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 10), m), 0, R * 1.05, R * 0.55);
      break;
    case "mohawk": {
      const crest = add(new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.08, R * 2.1), m), 0, R * 1.05, R * 0.05);
      crest.rotation.x = 0.05;
      add(shell(R * 1.01, m, Math.PI * 0.35, Math.PI * 0.6, -Math.PI * 0.05, Math.PI * 1.05));
      break;
    }
  }
}

function addBeard(head: THREE.Group, look: Look, m: THREE.MeshStandardMaterial, R: number) {
  const front = (r: number, t0: number, t1: number) => shell(r, m, t0, t1, Math.PI * 1.08, Math.PI * 1.92);
  const moustache = () => {
    const mo = new THREE.Mesh(new THREE.CapsuleGeometry(0.012, 0.05, 4, 6), m);
    mo.rotation.z = Math.PI / 2;
    mo.position.set(0, -0.045, -R * 0.99);
    head.add(mo);
  };
  switch (look.beard) {
    case "none":
      break;
    case "stubble": {
      m.transparent = true;
      m.opacity = 0.55;
      head.add(front(R * 1.008, Math.PI * 0.56, Math.PI * 0.92));
      break;
    }
    case "full": {
      head.add(front(R * 1.03, Math.PI * 0.62, Math.PI * 0.95));
      const chin = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), m);
      chin.position.set(0, -R * 0.95, -R * 0.45);
      chin.scale.set(1.1, 0.8, 0.9);
      head.add(chin);
      moustache();
      break;
    }
    case "goatee": {
      const g = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 8), m);
      g.position.set(0, -R * 0.98, -R * 0.62);
      g.scale.set(1, 1.2, 0.8);
      head.add(g);
      moustache();
      break;
    }
    case "moustache":
      moustache();
      break;
  }
}

/** A small turning 3D view of one character, for the character editor. */
export class CharacterPreview {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(30, 1, 0.1, 20);
  private model: Player3D | null = null;
  private t0 = performance.now();
  private raf = 0;
  private angle = 0;
  private closeUp = false;
  private swing = true;

  constructor(private canvas: HTMLCanvasElement, opts: { closeUp?: boolean; clickToZoom?: boolean; swing?: boolean } = {}) {
    this.closeUp = !!opts.closeUp;
    this.swing = opts.swing !== false;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.setSize(canvas.width, canvas.height, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.camera.aspect = canvas.width / canvas.height;
    this.camera.updateProjectionMatrix();
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x445544, 1.4));
    const sun = new THREE.DirectionalLight(0xffffff, 2);
    sun.position.set(2, 4, -3);
    this.scene.add(sun);
    const front = new THREE.DirectionalLight(0xfff4e6, 1.2);
    front.position.set(-1, 2.5, 4);
    this.scene.add(front);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(0.7, 32), new THREE.MeshStandardMaterial({ color: 0x3a6ea5 }));
    floor.rotation.x = -Math.PI / 2;
    this.scene.add(floor);
    if (opts.clickToZoom !== false) canvas.addEventListener("click", () => (this.closeUp = !this.closeUp));
  }

  /** Free the GPU context (each preview holds its own). */
  dispose() {
    this.stop();
    if (this.model) {
      this.scene.remove(this.model.group);
      this.model.dispose();
      this.model = null;
    }
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }

  show(look: Look) {
    if (this.model) {
      this.scene.remove(this.model.group);
      this.model.dispose();
    }
    this.model = makePlayer(look);
    this.scene.add(this.model.group);
    if (!this.raf) this.loop();
  }

  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    if (!this.model) return;
    this.angle += 0.012;
    // A forehand every 3 seconds, to show the racket and the swing.
    const t = ((performance.now() - this.t0) / 1000) % 3;
    this.model.update({ x: 0, y: 0, swingAge: this.swing ? t : 9, swingSide: "forehand" }, 0);
    this.model.group.rotation.y = Math.PI + Math.sin(this.angle) * 0.9;
    const h = this.model.height;
    if (this.closeUp) {
      this.camera.position.set(0, 1.74 * h, 1.5);
      this.camera.lookAt(0, 1.66 * h, 0);
    } else {
      this.camera.position.set(0, 1.3, 4.6);
      this.camera.lookAt(0, 0.95, 0);
    }
    this.renderer.render(this.scene, this.camera);
  };

  stop() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }
}

// ------------------------------------------------------------ textures drawn in code

function canvasTexture(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  draw(cv.getContext("2d")!);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function shirtTexture(l: Look) {
  return canvasTexture(256, 128, (c) => {
    c.fillStyle = l.shirt;
    c.fillRect(0, 0, 256, 128);
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    if (l.pattern === "stripes") {
      c.fillStyle = l.patternColor;
      for (let y = 4; y < 128; y += 16) c.fillRect(0, y, 256, 6);
    } else if (l.pattern === "dots") {
      c.fillStyle = l.patternColor;
      for (let i = 0; i < 70; i++) {
        c.beginPath();
        c.arc(rnd() * 256, rnd() * 128, 3.5, 0, Math.PI * 2);
        c.fill();
      }
    } else if (l.pattern === "floral") {
      for (let i = 0; i < 46; i++) {
        const x = rnd() * 256, y = rnd() * 128, r = 3 + rnd() * 4;
        c.fillStyle = "#4f8a3a";
        c.beginPath();
        c.ellipse(x + r * 1.2, y + r * 0.6, r * 0.9, r * 0.4, 0.5, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = l.patternColor;
        c.beginPath();
        c.arc(x, y, r, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = "rgba(0,0,0,0.12)";
        c.beginPath();
        c.arc(x, y, r * 0.45, 0, Math.PI * 2);
        c.fill();
      }
    }
  });
}

function skyTexture() {
  return canvasTexture(4, 256, (c) => {
    const g = c.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, "#3d78b8");
    g.addColorStop(0.55, "#8fbde3");
    g.addColorStop(1, "#d9ecf7");
    c.fillStyle = g;
    c.fillRect(0, 0, 4, 256);
  });
}

function crowdTexture() {
  const t = canvasTexture(512, 512, (c) => {
    c.fillStyle = "#39414d";
    c.fillRect(0, 0, 512, 512);
    const colors = ["#e9ecef", "#ff6b6b", "#4dabf7", "#ffd43b", "#69db7c", "#f783ac", "#ffa94d", "#868e96", "#212529"];
    for (let row = 0; row < 24; row++) {
      c.fillStyle = "#2b313a";
      c.fillRect(0, row * 21.3 + 15, 512, 6);
      for (let i = 0; i < 40; i++) {
        if (Math.random() < 0.12) continue; // empty seat
        const x = i * 12.8 + 6 + (Math.random() - 0.5) * 3;
        const y = row * 21.3 + 9;
        c.fillStyle = colors[Math.floor(Math.random() * colors.length)];
        c.fillRect(x - 4, y, 8, 8);
        c.fillStyle = ["#f1c27d", "#e0ac69", "#8d5524", "#c68642"][Math.floor(Math.random() * 4)];
        c.beginPath();
        c.arc(x, y - 2, 3.2, 0, Math.PI * 2);
        c.fill();
      }
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function netTexture() {
  const t = canvasTexture(32, 32, (c) => {
    c.clearRect(0, 0, 32, 32);
    c.strokeStyle = "rgba(20,20,20,0.9)";
    c.lineWidth = 3;
    c.strokeRect(0, 0, 32, 32);
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function boardTexture() {
  return canvasTexture(1024, 48, (c) => {
    const g = c.createLinearGradient(0, 0, 1024, 0);
    g.addColorStop(0, "#1b4d8c");
    g.addColorStop(1, "#0f2f57");
    c.fillStyle = g;
    c.fillRect(0, 0, 1024, 48);
    c.fillStyle = "#d7f34a";
    c.font = "bold 30px system-ui, sans-serif";
    c.textBaseline = "middle";
    for (let x = 30; x < 1024; x += 256) c.fillText("iTennis 🎾", x, 25);
  });
}
