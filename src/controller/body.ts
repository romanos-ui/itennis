import type { Angles, Vec3 } from "../shared/protocol";

const DEG = Math.PI / 180;

/** Tunables for moving the player with small movements of the phone. */
export const BODY = {
  /** Leaky velocity estimate: how fast it forgets (s). */
  tau: 0.3,
  /** A push faster than this (m/s) sideways / forwards starts a run. */
  trigger: 0.28,
  /** ...and this fast (m/s) is a full-speed run. */
  full: 0.6,
  /** How long one push keeps the player running (ms). */
  holdMs: 450,
  /** After a push, ignore the opposite direction this long (the phone braking) (ms). */
  brakeMs: 450,
  /** Racket rotating faster than this (deg/s) = swinging, not walking. */
  swingRate: 120,
  /** Stay still this long after a swing (ms). */
  afterSwingMs: 400,
  /** Ignore tiny accelerations (m/s²): sensor noise. */
  noise: 0.35,
};

interface Axis {
  v: number;
  dir: number;
  strength: number;
  until: number;
  brakeSign: number;
  brakeUntil: number;
}

/**
 * Turns small movements of the phone (a step left, a lean forward) into "run" commands.
 *
 * The phone's own acceleration (gravity already removed by the browser) is turned into room axes
 * with the orientation, then split into "right" and "forward" as set at Calibrate (forward = where
 * the racket pointed, towards the screen). A leaky integral of it is the hand's speed. A quick push
 * starts a run in that direction for a moment; the braking that follows is ignored. While the racket
 * spins (a swing) nothing counts, so swings don't move the player.
 */
export class BodyMove {
  private fwd: [number, number] | null = null;
  private lastT = 0;
  private quietUntil = 0;
  private ax: Axis = { v: 0, dir: 0, strength: 0, until: 0, brakeSign: 0, brakeUntil: 0 };
  private ay: Axis = { v: 0, dir: 0, strength: 0, until: 0, brakeSign: 0, brakeUntil: 0 };
  /** Last output, for display: x = right, y = forward, -1…1. */
  x = 0;
  y = 0;

  /** Forward = the direction the racket points now (horizontal part). */
  calibrate(o: Angles) {
    const a = o.alpha * DEG, b = o.beta * DEG;
    const fx = -Math.cos(b) * Math.sin(a), fy = Math.cos(a) * Math.cos(b);
    const n = Math.hypot(fx, fy);
    this.fwd = n > 0.2 ? [fx / n, fy / n] : this.fwd;
  }

  update(t: number, acc: Vec3 | null, o: Angles, rotMag: number, sign: number): { x: number; y: number } {
    const dt = this.lastT ? Math.min(0.1, (t - this.lastT) / 1000) : 0;
    this.lastT = t;
    if (!this.fwd) this.calibrate(o);
    if (!acc || !this.fwd || !dt) return this.out(t);

    if (rotMag > BODY.swingRate) this.quietUntil = t + BODY.afterSwingMs;
    if (t < this.quietUntil) {
      this.ax.v = this.ay.v = 0;
      return this.out(t);
    }

    // Phone acceleration → room axes (W3C: x east, y north, z up), R = Rz(α)·Rx(β)·Ry(γ).
    const A = o.alpha * DEG, B = o.beta * DEG, G = o.gamma * DEG;
    const cA = Math.cos(A), sA = Math.sin(A), cB = Math.cos(B), sB = Math.sin(B), cG = Math.cos(G), sG = Math.sin(G);
    const x = sign * acc.x, y = sign * acc.y, z = sign * acc.z;
    const east = (cA * cG - sA * sB * sG) * x - cB * sA * y + (cA * sG + cG * sA * sB) * z;
    const north = (cG * sA + cA * sB * sG) * x + cA * cB * y + (sA * sG - cA * cG * sB) * z;
    const [fx, fy] = this.fwd;
    // Right of forward is forward turned clockwise (seen from above).
    let aRight = east * fy - north * fx;
    let aFwd = east * fx + north * fy;
    if (Math.abs(aRight) < BODY.noise) aRight = 0;
    if (Math.abs(aFwd) < BODY.noise) aFwd = 0;

    const k = Math.exp(-dt / BODY.tau);
    this.axis(this.ax, aRight, dt, k, t);
    this.axis(this.ay, aFwd, dt, k, t);
    return this.out(t);
  }

  private axis(s: Axis, a: number, dt: number, k: number, t: number) {
    s.v = (s.v + a * dt) * k;
    const sg = Math.sign(s.v);
    if (Math.abs(s.v) < BODY.trigger || (sg === s.brakeSign && t < s.brakeUntil)) return;
    // A push: run that way for a moment (a longer push keeps it going).
    const strength = Math.min(1, 0.5 + (0.5 * (Math.abs(s.v) - BODY.trigger)) / (BODY.full - BODY.trigger));
    if (s.dir !== sg || t > s.until) s.strength = strength;
    else s.strength = Math.max(s.strength, strength);
    s.dir = sg;
    s.until = t + BODY.holdMs;
    s.brakeSign = -sg;
    s.brakeUntil = t + BODY.brakeMs;
  }

  private out(t: number) {
    this.x = t < this.ax.until ? this.ax.dir * this.ax.strength : 0;
    this.y = t < this.ay.until ? this.ay.dir * this.ay.strength : 0;
    return { x: this.x, y: this.y };
  }
}
