import { CONFIG } from "../config";
import type { Angles, SwingMsg } from "../shared/protocol";
import { angleDiff, clamp } from "../shared/angles";

export interface MotionSample {
  /** performance.now() time of the sample. */
  t: number;
  /** deg/s, from devicemotion.rotationRate */
  rate: Angles;
  /** deg, from deviceorientation */
  orientation: Angles;
  /**
   * Which way is up, as a unit vector in the phone's own axes, measured from gravity
   * (accelerometer). Much steadier than the orientation angles, which jump around when the
   * phone is held sideways like a racket (gamma near ±90°).
   */
  up?: [number, number, number];
}

const DEG = Math.PI / 180;

/**
 * Works out the swing in "room" terms, so it doesn't matter how the phone is held.
 *
 * From the orientation (beta, gamma) we know which way is UP in the phone's own axes:
 *   up = (-cosβ·sinγ, sinβ, cosβ·cosγ)
 * The gyroscope gives the spin vector ω = (rate.beta, rate.gamma, rate.alpha) in phone axes.
 *  - ω·up  = spin around the vertical: + is counter-clockwise seen from above
 *            (a right-hander's forehand), − is clockwise (backhand).
 *  - The racket head is the top of the phone (y axis), so its velocity is ω × (0,1,0) = (−ωz, 0, ωx).
 *    Its up/down share gives the swing's vertical angle (+ = low-to-high, − = chopping down).
 *  - The phone top points up when up.y = sinβ is large: that's the "raised" position before
 *    a serve or smash.
 */
export function upFromOrientation(o: Angles): [number, number, number] {
  const cb = Math.cos(o.beta * DEG), sb = Math.sin(o.beta * DEG);
  const cg = Math.cos(o.gamma * DEG), sg = Math.sin(o.gamma * DEG);
  return [-cb * sg, sb, cb * cg];
}

export function analyse(rate: Angles, o: Angles, upVec?: [number, number, number]) {
  const up = upVec ?? upFromOrientation(o);
  const w = [rate.beta, rate.gamma, rate.alpha];
  const spinUp = w[0] * up[0] + w[1] * up[1] + w[2] * up[2];
  const head = [-w[2], 0, w[0]];
  const headSpeed = Math.hypot(head[0], head[2]) + 1e-6;
  const headUp = head[0] * up[0] + head[2] * up[2];
  return {
    spinUp,
    verticalAngle: (Math.asin(clamp(headUp / headSpeed, -1, 1)) * 180) / Math.PI,
    topUp: up[1],
  };
}

export type Zone = "left" | "center" | "right" | "high";

interface ZoneSample {
  t: number;
  /** Where the racket points, left/right of the calibrated centre (deg, + = right). */
  right: number;
  /** How far the racket points above the horizon (deg). */
  elev: number;
}

/**
 * Detects swings from gyroscope samples and names them by where the racket was:
 *
 *   after "Calibrate" the racket is in the CENTRE.
 *   swing that comes from the RIGHT  → forehand (right-handed player)
 *   swing that comes from the LEFT   → backhand
 *   racket in the centre and HIGH, then a downward swing → serve / smash
 *
 * A swing starts when |rotationRate| rises above startThreshold; we report it once the speed has
 * clearly dropped past its peak. For the zone we look back at where the racket was just before
 * the peak (the backswing). A fast takeaway (racket going back, not forward) is ignored.
 */
export class SwingDetector {
  private calibration: Angles = { alpha: 0, beta: 0, gamma: 0 };
  private active = false;
  private start = 0;
  private peak: MotionSample | null = null;
  private peakMag = 0;
  private cooldownUntil = 0;
  private lastRaised = -Infinity;
  private tossAt = -Infinity;
  /** Unwrapped heading of the racket (deg, + = counter-clockwise from above), 0 at calibration. */
  private heading = 0;
  private lastPhi: number | null = null;
  private history: ZoneSample[] = [];

  /** Current |rotationRate| (deg/s), for display. */
  magnitude = 0;
  /** Current zone of the racket, for display. */
  zone: Zone = "center";
  right = 0;
  elev = 0;

  /** The player tapped "toss": the next swing is a serve, whatever it looks like. */
  toss(t: number) {
    this.tossAt = t;
  }

  /** True while a serve/smash would be recognised (racket high in the centre, or ball tossed). */
  overheadReady(t: number) {
    return t - this.lastRaised < CONFIG.overhead.raisedWindowMs || t - this.tossAt < CONFIG.overhead.tossWindowMs;
  }

  /** The racket is now in the centre. */
  setCalibration(o: Angles) {
    this.calibration = { ...o };
    this.heading = 0;
    this.history = [];
  }

  private track(s: MotionSample, up: [number, number, number]) {
    // Direction the racket (top of the phone) points, in room axes (W3C: x east, y north, z up).
    // It depends only on alpha and beta, and stays correct when the angles "flip" near gamma ±90°.
    const a = s.orientation.alpha * DEG, b = s.orientation.beta * DEG;
    const dx = -Math.cos(b) * Math.sin(a), dy = Math.cos(a) * Math.cos(b);
    if (Math.hypot(dx, dy) > 0.3) {
      const phi = (Math.atan2(dy, dx) * 180) / Math.PI;
      if (this.lastPhi != null) this.heading += angleDiff(phi, this.lastPhi);
      this.lastPhi = phi;
    }
    const z = CONFIG.zones;
    this.right = -this.heading;
    this.elev = (Math.asin(clamp(up[1], -1, 1)) * 180) / Math.PI;
    this.zone =
      this.elev > z.highElevDeg && Math.abs(this.right) < z.centerHalfWidthDeg
        ? "high"
        : this.elev > z.straightUpDeg
          ? "high"
          : this.right > z.sideDeg
            ? "right"
            : this.right < -z.sideDeg
              ? "left"
              : "center";
    this.history.push({ t: s.t, right: this.right, elev: this.elev });
    while (this.history.length && this.history[0].t < s.t - 1000) this.history.shift();
  }

  update(s: MotionSample): SwingMsg | null {
    const sw = CONFIG.swing;
    const mag = Math.hypot(s.rate.alpha, s.rate.beta, s.rate.gamma);
    this.magnitude = mag;

    const up = s.up ?? upFromOrientation(s.orientation);
    this.track(s, up);
    if (this.zone === "high" && mag < sw.startThreshold) this.lastRaised = s.t;

    if (!this.active) {
      if (mag >= sw.startThreshold && s.t >= this.cooldownUntil) {
        this.active = true;
        this.start = s.t;
        this.peak = s;
        this.peakMag = mag;
      }
      return null;
    }

    if (mag > this.peakMag) {
      this.peak = s;
      this.peakMag = mag;
    }
    const duration = s.t - this.start;
    // Finish as soon as the peak is clearly behind us (speed fell well below it), so the
    // screen learns about the swing quickly instead of waiting for the arm to stop.
    const ended = mag < Math.max(sw.endThreshold, this.peakMag * sw.peakDropRatio);
    if (!ended && duration < sw.maxDurationMs) return null;

    this.active = false;
    if (duration < sw.minDurationMs || !this.peak) return null;
    const power = clamp((this.peakMag - sw.startThreshold) / (sw.fullPowerRate - sw.startThreshold), 0, 1);
    if (power < sw.minPower) return null;
    const ev = this.classify(this.peak, this.peakMag, duration, power);
    // A takeaway / lift that isn't a real shot doesn't start the cooldown, so the real
    // forward swing right after it is still caught.
    if (ev) this.cooldownUntil = s.t + sw.cooldownMs;
    return ev;
  }

  private classify(p: MotionSample, peakMag: number, duration: number, power: number): SwingMsg | null {
    const z = CONFIG.zones;
    const a = analyse(p.rate, p.orientation, p.up);
    const fh = CONFIG.swing.forehandSign;
    const tossed = this.start - this.tossAt < CONFIG.overhead.tossWindowMs;

    // Where was the racket in the moments before the peak (the backswing)?
    const from = p.t - z.lookbackMs;
    let mostRight = 0, mostLeft = 0, wasHigh = false, lowest = 90;
    for (const h of this.history) {
      if (h.t < from || h.t > p.t) continue;
      mostRight = Math.max(mostRight, h.right);
      mostLeft = Math.min(mostLeft, h.right);
      lowest = Math.min(lowest, h.elev);
      if ((h.elev > z.highElevDeg && Math.abs(h.right) < z.centerHalfWidthDeg) || h.elev > z.straightUpDeg) wasHigh = true;
    }
    if (p.t - this.lastRaised < CONFIG.overhead.raisedWindowMs) wasHigh = true;

    let side: SwingMsg["side"];
    if (tossed || (wasHigh && a.verticalAngle < -CONFIG.overhead.minDownAngle)) {
      side = "overhead";
    } else if (wasHigh && a.verticalAngle > 0 && Math.abs(a.spinUp) < 0.6 * peakMag) {
      return null; // just lifting the racket up
    } else {
      const fromRight = mostRight >= -mostLeft;
      const extreme = fromRight ? mostRight : -mostLeft;
      if (extreme > z.sideDeg) {
        // Forehand comes from the right (for a right-hander) and must swing towards the left.
        side = fromRight === fh > 0 ? "forehand" : "backhand";
        const expectedSpin = side === "forehand" ? fh : -fh;
        if (Math.sign(a.spinUp) !== expectedSpin) {
          // Zone and spin disagree. A gentle one is the racket being taken back: ignore it.
          // A strong one is a real shot whose zone we misread: trust the spin direction.
          if (power < CONFIG.zones.takeawayMaxPower) return null;
          side = Math.sign(a.spinUp) === fh ? "forehand" : "backhand";
        }
      } else {
        // From the centre: go by the spin direction, but only for a clear sideways swing.
        if (Math.abs(a.spinUp) < 0.3 * peakMag) {
          // A scoop from low to high straight in front: a lob (the game sees the vertical angle).
          if (a.verticalAngle < CONFIG.hit.lobAngle || lowest > CONFIG.hit.lobLowElev) return null;
          side = a.spinUp * fh < 0 ? "backhand" : "forehand";
        } else side = Math.sign(a.spinUp) === fh ? "forehand" : "backhand";
      }
    }
    this.lastRaised = -Infinity;
    this.tossAt = -Infinity;
    return {
      type: "swing",
      power,
      side,
      faceAngle: Math.round(angleDiff(p.orientation.gamma, this.calibration.gamma)),
      verticalAngle: Math.round(a.verticalAngle),
      peakTimestamp: p.t,
      peakRate: Math.round(peakMag),
      durationMs: Math.round(duration),
      lowestElev: Math.round(lowest),
    };
  }
}
