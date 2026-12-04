import { angleDiff } from "../shared/angles";

/**
 * One Euro filter (Casiez et al. 2012): smooths a noisy signal a lot while it is still and very
 * little while it moves fast, so the crosshair stays steady without lagging behind quick aims.
 */
class OneEuro {
  private x: number | null = null;
  private dx = 0;
  private t = 0;
  constructor(private minCutoff: number, private beta: number, private dCutoff = 1) {}
  private static alpha(cutoff: number, dt: number) {
    const tau = 1 / (2 * Math.PI * cutoff);
    return 1 / (1 + tau / dt);
  }
  filter(v: number, tMs: number) {
    if (this.x == null) {
      this.x = v;
      this.t = tMs;
      return v;
    }
    const dt = Math.max(0.001, (tMs - this.t) / 1000);
    this.t = tMs;
    const d = (v - this.x) / dt;
    this.dx += OneEuro.alpha(this.dCutoff, dt) * (d - this.dx);
    const cutoff = this.minCutoff + this.beta * Math.abs(this.dx);
    this.x += OneEuro.alpha(cutoff, dt) * (v - this.x);
    return this.x;
  }
  reset() {
    this.x = null;
  }
}

const DEG = Math.PI / 180;

/**
 * Where the phone points, for the gun: the direction of the phone's top edge.
 *
 * From the W3C orientation (R = Rz(α)·Rx(β)·Ry(γ)) the top edge points along
 * (−sinα·cosβ, cosα·cosβ, sinβ): it does not depend on γ at all, so no gimbal jumps while the
 * phone is held flat like a remote. Elevation = β (folded into ±90°), heading from α and β.
 * The accelerometer is not used: it shakes with every tap of the thumb.
 */
export class GunAim {
  private heading = 0;
  private lastPhi: number | null = null;
  private zero = 0;
  private fx = new OneEuro(0.8, 0.012);
  private fy = new OneEuro(0.8, 0.012);
  private history: { t: number; right: number; elev: number }[] = [];
  right = 0;
  elev = 0;

  update(alpha: number, beta: number, t: number) {
    const a = alpha * DEG, b = beta * DEG;
    const dx = -Math.cos(b) * Math.sin(a), dy = Math.cos(a) * Math.cos(b);
    if (Math.hypot(dx, dy) > 0.25) {
      const phi = (Math.atan2(dy, dx) * 180) / Math.PI;
      if (this.lastPhi != null) this.heading += angleDiff(phi, this.lastPhi);
      this.lastPhi = phi;
    }
    const rawRight = -(this.heading - this.zero);
    const rawElev = Math.asin(Math.sin(b)) / DEG;
    this.right = this.fx.filter(rawRight, t);
    this.elev = this.fy.filter(rawElev, t);
    this.history.push({ t, right: this.right, elev: this.elev });
    while (this.history.length && this.history[0].t < t - 400) this.history.shift();
  }

  /** The straight-ahead direction is where the phone points now. */
  center() {
    this.zero = this.heading;
    this.fx.reset();
    this.fy.reset();
    this.history = [];
  }

  /** Aim a moment ago: a tap on the screen jolts the phone, so the shot uses the aim from just before. */
  before(t: number, ms: number) {
    for (let i = this.history.length - 1; i >= 0; i--) if (this.history[i].t <= t - ms) return this.history[i];
    return this.history[0] ?? { right: this.right, elev: this.elev };
  }
}
