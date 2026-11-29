import { CONFIG } from "../config";
import type { Angles, ServeMsg, SwingMsg } from "../shared/protocol";
import { angleDiff, clamp } from "../shared/angles";

export interface MotionSample {
  /** performance.now() time of the sample. */
  t: number;
  /** deg/s */
  rate: Angles;
  /** deg, from deviceorientation */
  orientation: Angles;
}

/**
 * Detects swings and serves from gyroscope samples.
 *
 * Swing: |rotationRate| rises above startThreshold, we track the peak, and when it falls
 * below endThreshold the swing is reported with the values at the peak.
 *
 * Serve: the phone is first raised (tilted up past the calibrated position by
 * serve.raiseDegrees), then within serve.raiseWindowMs comes a swing whose rotation is
 * mainly around the short axis (an overhead, top-down motion).
 */
export class SwingDetector {
  private calibration: Angles = { alpha: 0, beta: 0, gamma: 0 };
  private active = false;
  private start = 0;
  private peak: MotionSample | null = null;
  private peakMag = 0;
  private cooldownUntil = 0;
  private lastRaise = -Infinity;

  /** Current |rotationRate| (deg/s), for display. */
  magnitude = 0;

  setCalibration(o: Angles) {
    this.calibration = { ...o };
  }

  update(s: MotionSample): SwingMsg | ServeMsg | null {
    const sw = CONFIG.swing;
    const mag = Math.hypot(s.rate.alpha, s.rate.beta, s.rate.gamma);
    this.magnitude = mag;

    // Track "phone raised" for serve detection (tilted up relative to calibration).
    if (angleDiff(s.orientation.beta, this.calibration.beta) > CONFIG.serve.raiseDegrees) this.lastRaise = s.t;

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

    // Swing finished.
    this.active = false;
    this.cooldownUntil = s.t + sw.cooldownMs;
    if (duration < sw.minDurationMs || !this.peak) return null;
    return this.classify(this.peak, this.peakMag, duration);
  }

  private classify(p: MotionSample, peakMag: number, duration: number): SwingMsg | ServeMsg {
    const sw = CONFIG.swing;
    const power = clamp((peakMag - sw.startThreshold) / (sw.fullPowerRate - sw.startThreshold), 0, 1);
    const r = p.rate;

    const overhead = Math.abs(r.beta) > CONFIG.serve.dominance * Math.max(Math.abs(r.gamma), Math.abs(r.alpha));
    const downward = Math.sign(r.beta) === CONFIG.serve.downSign;
    const raisedRecently = this.start - this.lastRaise < CONFIG.serve.raiseWindowMs;
    if (overhead && downward && raisedRecently) {
      this.lastRaise = -Infinity;
      return { type: "serve", power, peakTimestamp: p.t, peakRate: Math.round(peakMag) };
    }

    // Horizontal swing direction = rotation around the phone's long axis (gamma) when held like a racket.
    const side = Math.sign(r.gamma || 1) === sw.forehandSign ? "forehand" : "backhand";
    const verticalAngle = sw.verticalSign * (Math.atan2(r.beta, Math.abs(r.gamma) + 1e-6) * 180) / Math.PI;
    const faceAngle = angleDiff(p.orientation.gamma, this.calibration.gamma);
    return {
      type: "swing",
      power,
      side,
      faceAngle: Math.round(faceAngle),
      verticalAngle: Math.round(verticalAngle),
      peakTimestamp: p.t,
      peakRate: Math.round(peakMag),
      durationMs: Math.round(duration),
    };
  }
}
