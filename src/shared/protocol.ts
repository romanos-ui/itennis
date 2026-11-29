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
  /** ms between devicemotion events, as reported by the browser. */
  motionInterval: number;
  /** Measured devicemotion events per second on the phone. */
  motionHz: number;
}

export interface HelloMsg {
  type: "hello";
  userAgent: string;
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

export type ControllerToGame = HelloMsg | RawMsg | CalibrateMsg | PongMsg;
export type GameToController = PingMsg | { type: "welcome"; room: string };
