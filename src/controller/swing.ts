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

/**
 * Detects swings from gyroscope samples.
 *
 * A swing starts when |rotationRate| rises above startThreshold; we track the peak and report
 * the swing once the speed has clearly dropped. After a swing there is a cooldown, so the arm
 * coming back (follow-through) isn't counted as a second swing.
 *
 * Overhead (serve / smash): the phone top was pointing up shortly before, and at the peak the
 * racket head is moving down.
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

  /** Current |rotationRate| (deg/s), for display. */
  magnitude = 0;

  /** The player tapped "toss": the next swing is a serve, whatever it looks like. */
  toss(t: number) {
    this.tossAt = t;
  }

  /** True while a serve/smash would be recognised (phone raised or ball tossed). */
  overheadReady(t: number) {
    return t - this.lastRaised < CONFIG.overhead.raisedWindowMs || t - this.tossAt < CONFIG.overhead.tossWindowMs;
  }

  setCalibration(o: Angles) {
    this.calibration = { ...o };
  }

  update(s: MotionSample): SwingMsg | null {
    const sw = CONFIG.swing;
    const mag = Math.hypot(s.rate.alpha, s.rate.beta, s.rate.gamma);
    this.magnitude = mag;

    const ov = CONFIG.overhead;
    const up = s.up ?? upFromOrientation(s.orientation);
    // Only count "raised" while the phone is fairly still, so a fast groundstroke whose
    // follow-through ends high doesn't arm the serve.
    if (up[1] > Math.sin(ov.raisedDeg * DEG) && mag < CONFIG.swing.startThreshold) this.lastRaised = s.t;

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
    this.cooldownUntil = s.t + sw.cooldownMs;
    if (duration < sw.minDurationMs || !this.peak) return null;
    const power = clamp((this.peakMag - sw.startThreshold) / (sw.fullPowerRate - sw.startThreshold), 0, 1);
    if (power < sw.minPower) return null;
    return this.classify(this.peak, this.peakMag, duration, power);
  }

  private classify(p: MotionSample, peakMag: number, duration: number, power: number): SwingMsg {
    const a = analyse(p.rate, p.orientation, p.up);
    const raisedRecently = this.start - this.lastRaised < CONFIG.overhead.raisedWindowMs;
    const tossed = this.start - this.tossAt < CONFIG.overhead.tossWindowMs;
    let side: SwingMsg["side"];
    // Overhead if the ball was tossed, or the phone was held up high and then swung downward.
    if (tossed || (raisedRecently && a.verticalAngle < -CONFIG.overhead.minDownAngle)) {
      side = "overhead";
      this.lastRaised = -Infinity;
      this.tossAt = -Infinity;
    } else {
      side = Math.sign(a.spinUp || 1) === CONFIG.swing.forehandSign ? "forehand" : "backhand";
    }
    return {
      type: "swing",
      power,
      side,
      faceAngle: Math.round(angleDiff(p.orientation.gamma, this.calibration.gamma)),
      verticalAngle: Math.round(a.verticalAngle),
      peakTimestamp: p.t,
      peakRate: Math.round(peakMag),
      durationMs: Math.round(duration),
    };
  }
}
