// Messages exchanged between the phone (controller) and the screen (game).

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** Raw sensor frame, sent at CONFIG.rawSendHz. */
export interface RawMsg {
  type: "raw";
  /** performance.now() on the phone when the frame was sent. */
  t: number;
  /** deg/s, from devicemotion.rotationRate (alpha = around z, beta = around x, gamma = around y). */
  rotationRate: { alpha: number; beta: number; gamma: number };
  /** m/s², without gravity (null on some devices). */
  acceleration: Vec3 | null;
  /** m/s², including gravity. */
  accelerationIncludingGravity: Vec3 | null;
  /** degrees, from deviceorientation. */
  orientation: { alpha: number; beta: number; gamma: number };
  /** Where the racket is, as the phone sees it (left / center / right / high). */
  zone?: { zone: "left" | "center" | "right" | "high"; right: number; elev: number };
  /** ms between devicemotion events, as reported by the browser. */
  motionInterval: number;
  /** Measured devicemotion events per second on the phone. */
  motionHz: number;
}

export type Angles = { alpha: number; beta: number; gamma: number };

/** A detected swing. Times are the phone's performance.now(). */
export interface SwingMsg {
  type: "swing";
  /** 0–1, from the peak rotation speed. */
  power: number;
  /** "overhead" = from above the head: a serve, or a smash during a rally. */
  side: "forehand" | "backhand" | "overhead";
  /** Racket face roll at the peak, relative to calibration (deg). + = open face. */
  faceAngle: number;
  /** Swing direction up/down at the peak (deg). + = low-to-high (lob), − = high-to-low. */
  verticalAngle: number;
  /** When the swing was fastest (phone clock). */
  peakTimestamp: number;
  /** Peak |rotationRate| (deg/s), for tuning. */
  peakRate: number;
  durationMs: number;
  /** Lowest the racket pointed (deg below the horizon is negative) just before the peak. */
  lowestElev?: number;
}


export interface HelloMsg {
  type: "hello";
  userAgent: string;
  /** Sent by a friend's game screen (online match) instead of a phone. */
  screen?: boolean;
}

export interface CalibrateMsg {
  type: "calibrate";
  orientation: { alpha: number; beta: number; gamma: number };
}

export interface PingMsg {
  type: "ping";
  t: number;
}

export interface PongMsg {
  type: "pong";
  /** The game's timestamp from the ping, echoed back. */
  t: number;
  /** performance.now() on the phone when it answered (used to line up the two clocks). */
  phoneT: number;
}

/** The player tapped "toss" on the phone: the next swing is a serve. */
export interface TossMsg {
  type: "toss";
  t: number;
}

/** Thumb strip on the phone: run left/right. x from -1 (full left) to 1 (full right), 0 = stand. */
export interface MoveMsg {
  type: "move";
  x: number;
  /** Small movements of the phone: forward (towards the net) / back, -1…1. */
  y?: number;
}

/** Shooter: the trigger on the phone. right / elev = where the phone pointed (deg), like RawMsg.zone. */
export interface FireMsg {
  type: "fire";
  t: number;
  right: number;
  elev: number;
}

/** Shooter: reload (flick of the phone or the button). */
export interface ReloadMsg {
  type: "reload";
}

export type GameKind = "tennis" | "sword" | "shooter";

export type ControllerToGame = HelloMsg | RawMsg | CalibrateMsg | PongMsg | SwingMsg | TossMsg | MoveMsg | FireMsg | ReloadMsg;
export type GameToController =
  | PingMsg
  /** game: which game the screen runs, so the phone shows the right buttons. */
  | { type: "welcome"; room: string; game?: GameKind }
  /** Online match: the host's game state, for the friend's screen (see Snapshot in game/tennis.ts). */
  | { type: "state"; s: unknown }
  /** Ask the phone to vibrate, e.g. when the ball is actually hit (Android only). */
  | { type: "vibrate"; ms: number };
