/**
 * All game sounds, made on the fly with the Web Audio API (no sound files to download),
 * plus the umpire's voice through the browser's speech synthesis.
 *
 * Browsers only allow sound after the user clicks or presses a key on the page, so call
 * unlock() from such an event (the "Ξεκίνα" button, a click on the court, any key).
 */
export class Sfx {
  protected ctx: AudioContext | null = null;
  protected master: GainNode | null = null;
  protected noise: AudioBuffer | null = null;
  private musicTimer = 0;
  private musicStep = 0;
  muted = localStorage.getItem("itennis-muted") === "1";
  /** Plays the menu tune when the audio becomes available. */
  private wantMusic = false;

  get ready() {
    return this.ctx?.state === "running";
  }

  unlock() {
    if (!this.ctx) {
      try {
        this.ctx = new AudioContext();
      } catch {
        return;
      }
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.9;
      this.master.connect(this.ctx.destination);
      // One second of white noise, reused for every "noisy" sound.
      const n = this.ctx.createBuffer(1, this.ctx.sampleRate, this.ctx.sampleRate);
      const d = n.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      this.noise = n;
    }
    if (this.ctx.state === "suspended") void this.ctx.resume().then(() => this.wantMusic && this.startMusic());
    else if (this.wantMusic) this.startMusic();
  }

  toggleMute() {
    this.muted = !this.muted;
    localStorage.setItem("itennis-muted", this.muted ? "1" : "0");
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.9;
    if (this.muted) speechSynthesis?.cancel();
    return this.muted;
  }

  // ------------------------------------------------------------ building blocks

  protected tone(freq: number, dur: number, gain: number, type: OscillatorType = "sine", at = 0, slideTo?: number) {
    const c = this.ctx;
    if (!c || !this.master || c.state !== "running") return;
    const t = c.currentTime + at;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  protected burst(dur: number, gain: number, filter: BiquadFilterType, freq: number, q = 1, at = 0) {
    const c = this.ctx;
    if (!c || !this.master || !this.noise || c.state !== "running") return;
    const t = c.currentTime + at;
    const s = c.createBufferSource();
    s.buffer = this.noise;
    const f = c.createBiquadFilter();
    f.type = filter;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(this.master);
    s.start(t, Math.random() * 0.5);
    s.stop(t + dur + 0.02);
  }

  // ------------------------------------------------------------ game sounds

  /** Racket hits the ball: a "thwock" that gets louder and sharper with power. */
  hit(power: number, far = false) {
    const v = (far ? 0.35 : 1) * (0.45 + 0.55 * power);
    this.burst(0.06, 0.9 * v, "bandpass", 1400 + 900 * power, 1.2);
    this.tone(260 + 120 * power, 0.09, 0.6 * v, "triangle", 0, 140);
  }

  bounce(far = false) {
    const v = far ? 0.25 : 0.6;
    this.tone(150, 0.07, v, "sine", 0, 90);
    this.burst(0.04, 0.25 * v, "lowpass", 900);
  }

  net() {
    this.tone(110, 0.18, 0.6, "sine", 0, 70);
    this.burst(0.25, 0.25, "bandpass", 600, 3);
  }

  /** Crowd claps; strength 0–1. */
  applause(strength = 1) {
    const claps = Math.round(25 + 60 * strength);
    const len = 1.2 + 1.3 * strength;
    for (let i = 0; i < claps; i++) {
      const at = Math.random() * len * Math.random() ** 0.3;
      this.burst(0.03 + Math.random() * 0.03, 0.12 + Math.random() * 0.12 * strength, "bandpass", 1200 + Math.random() * 1800, 0.8, at);
    }
  }

  /** Disappointed crowd ("ωωω"). */
  groan() {
    const c = this.ctx;
    if (!c || !this.master || !this.noise || c.state !== "running") return;
    const t = c.currentTime;
    const s = c.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    const f = c.createBiquadFilter();
    f.type = "bandpass";
    f.Q.value = 4;
    f.frequency.setValueAtTime(700, t);
    f.frequency.exponentialRampToValueAtTime(350, t + 1);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.25, t + 0.15);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.1);
    s.connect(f).connect(g).connect(this.master);
    s.start(t);
    s.stop(t + 1.2);
  }

  /** Short rising jingle for "Τέλειο!". */
  perfect() {
    [784, 988, 1319].forEach((f, i) => this.tone(f, 0.18, 0.12, "triangle", i * 0.06));
  }

  /** A power-up appears: a soft magical shimmer. */
  orb() {
    [1047, 1319, 1568, 2093].forEach((f, i) => this.tone(f, 0.25, 0.05, "sine", i * 0.05));
  }

  /** Someone picked up a power: a fast rising "whoosh" + chord. */
  powerup() {
    this.tone(300, 0.35, 0.12, "sawtooth", 0, 1200);
    [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.3, 0.1, "square", 0.08 + i * 0.05));
  }

  fanfare(win: boolean) {
    const notes = win ? [523, 659, 784, 1047, 784, 1047] : [392, 349, 330, 262];
    notes.forEach((f, i) => this.tone(f, 0.35, 0.18, "square", i * 0.16));
  }

  // ------------------------------------------------------------ umpire voice

  /** The umpire calls out text (Greek voice if the computer has one). */
  say(text: string) {
    if (this.muted || !("speechSynthesis" in window) || !text) return;
    const u = new SpeechSynthesisUtterance(text);
    const voices = speechSynthesis.getVoices();
    const el = voices.find((v) => v.lang.toLowerCase().startsWith("el"));
    if (el) u.voice = el;
    u.lang = "el-GR";
    u.rate = 1.05;
    u.volume = 0.9;
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  }

  // ------------------------------------------------------------ menu music

  /** A gentle looping tune for the menu (C – Am – F – G). */
  startMusic() {
    this.wantMusic = true;
    if (!this.ready || this.musicTimer) return;
    const chords = [
      [262, 330, 392],
      [220, 262, 330],
      [175, 220, 262],
      [196, 247, 294],
    ];
    const stepMs = 250;
    this.musicTimer = window.setInterval(() => {
      const bar = Math.floor(this.musicStep / 8) % 4;
      const i = this.musicStep % 8;
      const ch = chords[bar];
      if (i === 0) this.tone(ch[0] / 2, 1.8, 0.09, "sine");
      const pattern = [0, 1, 2, 1, 2, 1, 0, 2];
      this.tone(ch[pattern[i]] * 2, 0.22, 0.05, "triangle");
      this.musicStep++;
    }, stepMs);
  }

  stopMusic() {
    this.wantMusic = false;
    clearInterval(this.musicTimer);
    this.musicTimer = 0;
  }
}
