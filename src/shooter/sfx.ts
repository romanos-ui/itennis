import { Sfx } from "../game/audio";

/** Sounds for the shooter, made on the fly like the other games. */
export class ShooterSfx extends Sfx {
  /** Your pistol. */
  shot() {
    this.burst(0.18, 0.9, "lowpass", 2200, 0.8);
    this.burst(0.05, 0.5, "highpass", 3500);
    this.tone(140, 0.16, 0.45, "square", 0, 45);
  }

  /** Trigger pulled with an empty clip. */
  empty() {
    this.tone(2400, 0.03, 0.15, "square");
  }

  /** Clip out, clip in. */
  reload() {
    this.tone(900, 0.04, 0.18, "square");
    this.burst(0.05, 0.3, "bandpass", 1800, 3, 0.05);
    this.tone(1300, 0.05, 0.2, "square", 0.32);
    this.burst(0.06, 0.35, "bandpass", 2600, 3, 0.34);
  }

  /** Bullet hits metal. */
  ping() {
    this.tone(1800 + Math.random() * 900, 0.12, 0.08, "triangle");
  }

  /** A robot falls apart. */
  breakApart(big = false) {
    this.burst(big ? 0.5 : 0.3, big ? 0.8 : 0.55, "lowpass", big ? 900 : 1400);
    this.tone(big ? 110 : 180, 0.3, 0.3, "sawtooth", 0, 40);
    [0.06, 0.13, 0.21].forEach((t) => this.tone(900 + Math.random() * 1500, 0.08, 0.06, "square", t));
  }

  /** A big explosion (the boss). */
  boom() {
    this.burst(1.6, 1, "lowpass", 600);
    this.tone(80, 1.2, 0.5, "sine", 0, 30);
  }

  /** An enemy starts to aim at you. */
  lockOn() {
    this.tone(1200, 0.08, 0.05, "square");
    this.tone(1600, 0.08, 0.05, "square", 0.1);
  }

  /** An enemy laser shot. */
  zap() {
    this.tone(1100, 0.22, 0.18, "sawtooth", 0, 180);
  }

  hurt() {
    this.tone(180, 0.35, 0.45, "square", 0, 70);
    this.burst(0.25, 0.5, "lowpass", 500);
  }

  /** A hostage got away safely. */
  saved() {
    [784, 988, 1175].forEach((f, i) => this.tone(f, 0.18, 0.1, "triangle", i * 0.08));
  }

  /** You hit a hostage. */
  oops() {
    this.tone(330, 0.5, 0.2, "sawtooth", 0, 160);
  }

  /** Radio crackle before a message. */
  radio() {
    this.burst(0.15, 0.25, "bandpass", 1800, 2);
    this.tone(1000, 0.06, 0.05, "sine", 0.12);
  }

  /** The boss fires an energy orb. */
  orb() {
    this.tone(300, 0.5, 0.15, "sine", 0, 900);
  }

  alarm() {
    [0, 0.35, 0.7].forEach((t) => this.tone(660, 0.25, 0.12, "square", t, 440));
  }
}
