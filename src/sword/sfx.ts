import { Sfx } from "../game/audio";

/** Sounds for the sword game, made on the fly like the tennis ones. saber = lightsaber world. */
export class SwordSfx extends Sfx {
  private hum: { osc: OscillatorNode; osc2: OscillatorNode; gain: GainNode } | null = null;

  /** Blade through the air. */
  swoosh(power: number, saber: boolean) {
    if (saber) {
      this.tone(120 + 80 * power, 0.28, 0.25, "sawtooth", 0, 60 + 40 * power);
      this.tone(240 + 160 * power, 0.22, 0.08, "sawtooth", 0, 520);
    } else {
      this.burst(0.22, 0.5 + 0.4 * power, "bandpass", 900 + 1500 * power, 1.5);
    }
  }

  /** Blade hits a shield / armour. */
  clang(saber: boolean) {
    if (saber) {
      this.tone(900, 0.25, 0.25, "square", 0, 300);
      this.burst(0.15, 0.4, "highpass", 3000);
    } else {
      [1250, 1870, 2630].forEach((f) => this.tone(f, 0.45, 0.12, "triangle"));
      this.burst(0.06, 0.5, "highpass", 4000);
    }
  }

  /** An enemy goes down. */
  kill(saber: boolean) {
    if (saber) {
      this.tone(200, 0.35, 0.3, "sawtooth", 0, 40);
      this.burst(0.3, 0.35, "lowpass", 1200);
    } else {
      this.burst(0.12, 0.7, "lowpass", 700);
      this.tone(160, 0.25, 0.4, "sine", 0, 60);
    }
  }

  /** You got hit. */
  hurt() {
    this.tone(180, 0.35, 0.45, "square", 0, 70);
    this.burst(0.2, 0.4, "lowpass", 500);
  }

  /** An arrow / blaster shot is fired at you. */
  shoot(saber: boolean) {
    if (saber) this.tone(1400, 0.2, 0.15, "square", 0, 300);
    else this.burst(0.1, 0.3, "bandpass", 2500, 4);
  }

  deflect(saber: boolean) {
    if (saber) this.tone(700, 0.2, 0.25, "sawtooth", 0, 1600);
    else this.clang(false);
  }

  /** The lightsaber's hum while you play in the space world. */
  humOn() {
    const c = this.ctx;
    if (!c || !this.master || c.state !== "running" || this.hum) return;
    const osc = c.createOscillator();
    const osc2 = c.createOscillator();
    const gain = c.createGain();
    const f = c.createBiquadFilter();
    osc.type = "sawtooth";
    osc.frequency.value = 88;
    osc2.type = "sawtooth";
    osc2.frequency.value = 91;
    f.type = "lowpass";
    f.frequency.value = 420;
    gain.gain.value = 0.05;
    osc.connect(f);
    osc2.connect(f);
    f.connect(gain).connect(this.master);
    osc.start();
    osc2.start();
    this.hum = { osc, osc2, gain };
  }

  humOff() {
    if (!this.hum) return;
    this.hum.osc.stop();
    this.hum.osc2.stop();
    this.hum = null;
  }
}
