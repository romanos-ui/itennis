import * as THREE from "three";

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
  players: { x: number; y: number; swingAge: number; swingSide: "forehand" | "backhand" | "overhead"; scale?: number; frozen?: boolean }[];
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
  private players: PlayerModel[];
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

    this.players = [new PlayerModel(0x2f7fd8, 0xf2f2f2), new PlayerModel(0xe0483f, 0x222831)];
    for (const p of this.players) s.add(p.group);
  }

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

/** A simple low-poly tennis player with an animated racket arm. */
class PlayerModel {
  group = new THREE.Group();
  private arm = new THREE.Group();
  private body = new THREE.Group();

  constructor(shirt: number, shorts: number) {
    const skin = new THREE.MeshStandardMaterial({ color: 0xe0b48a, roughness: 0.8 });
    const shirtM = new THREE.MeshStandardMaterial({ color: shirt, roughness: 0.7 });
    const shortsM = new THREE.MeshStandardMaterial({ color: shorts, roughness: 0.8 });
    const shoeM = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 });

    for (const x of [-0.12, 0.12]) {
      const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.7, 4, 8), skin);
      leg.position.set(x, 0.45, 0);
      const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.08, 0.26), shoeM);
      shoe.position.set(x, 0.04, -0.04);
      this.body.add(leg, shoe);
    }
    const shortsMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.22, 0.28, 12), shortsM);
    shortsMesh.position.y = 0.92;
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.42, 4, 12), shirtM);
    torso.position.y = 1.3;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 12), skin);
    head.position.y = 1.72;
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.125, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), shirtM);
    cap.position.y = 1.74;
    const otherArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.5, 4, 8), skin);
    otherArm.position.set(-0.27, 1.25, 0);
    otherArm.rotation.z = -0.25;
    this.body.add(shortsMesh, torso, head, cap, otherArm);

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
    this.arm.position.set(0.27, 1.5, 0);
    this.body.add(this.arm);

    this.group.add(this.body);
    this.group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.castShadow = true;
    });
  }

  /** facing: 0 = looks towards the far side (Player 1), π = towards Player 1 (Player 2). */
  private frozen = false;

  update(p: { x: number; y: number; swingAge: number; swingSide: string; scale?: number; frozen?: boolean }, facing: number) {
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
