// All tunable values live here.
/** Shown on both pages, so we can tell which build is live. */
export const VERSION = "2.4";

export const CONFIG = {
  /** Prefix for PeerJS ids, so our rooms don't collide with other apps on the public broker. */
  peerPrefix: "itennis-v1-",
  /** Room code length and alphabet (no 0/O/1/I to avoid confusion when typed by hand). */
  roomCodeLength: 5,
  roomAlphabet: "ABCDEFGHJKLMNPQRSTUVWXYZ23456789",
  /**
   * PeerJS signalling server. Empty = the free public PeerJS cloud (0.peerjs.com).
   * Set VITE_PEER_HOST / VITE_PEER_PORT to use a self-hosted PeerServer instead.
   */
  peerHost: (import.meta.env.VITE_PEER_HOST as string | undefined) ?? "",
  peerPort: Number(import.meta.env.VITE_PEER_PORT ?? 443),
  /** Our own relay (Cloudflare Worker), e.g. "wss://itennis-relay.name.workers.dev". Set at build time. */
  relayWsUrl: (import.meta.env.VITE_RELAY_WS as string | undefined) ?? "",
  /** Public MQTT brokers (secure WebSocket) used as a fallback relay, tried in order. */
  relayUrls: import.meta.env.VITE_RELAY_URL ? [import.meta.env.VITE_RELAY_URL as string] : [
    "wss://broker.emqx.io:8084/mqtt",
    "wss://broker.hivemq.com:8884/mqtt",
    "wss://test.mosquitto.org:8081/mqtt",
  ],
  relayTopicPrefix: "itennis-v1",
  /** Use the relay only if no direct WebRTC link within this many ms. */
  directTimeoutMs: 4000,
  /** How often the phone sends raw sensor frames (Hz). */
  rawSendHz: 60,
  /** How often the game measures round-trip latency (ms). */
  pingIntervalMs: 500,
  /** Seconds of rotation-rate history shown in the live graph. */
  graphSeconds: 4,

  // ---------- Swing detection (runs on the phone) ----------
  swing: {
    /** A swing starts when |rotationRate| goes above this (deg/s). */
    startThreshold: 450,
    /** ...and ends when it drops below this (deg/s). */
    endThreshold: 150,
    /** Report the swing once speed falls below this fraction of its peak. */
    peakDropRatio: 0.6,
    /** |rotationRate| that counts as full power (deg/s). */
    fullPowerRate: 1500,
    /** Ignore spikes shorter than this (ms). */
    minDurationMs: 40,
    /** Force-finish a swing after this long (ms). */
    maxDurationMs: 600,
    /** No new swing for this long after one ends (ms). */
    cooldownMs: 450,
    /** Swings weaker than this (0–1) are ignored. */
    minPower: 0.05,
    /**
     * Spin direction around the vertical that counts as a forehand: +1 = counter-clockwise
     * seen from above (right-handed player). Use -1 for left-handed players.
     */
    forehandSign: 1,
  },

  // ---------- Overhead: serve or smash (runs on the phone) ----------
  /** The three zones, measured from where the racket points after "Calibrate" (= centre). */
  zones: {
    /** Racket pointing more than this to the left/right of centre counts as left/right (deg). */
    sideDeg: 30,
    /** "High" (serve/smash) = racket points at least this far above the horizon (deg)... */
    highElevDeg: 50,
    /** ...while within this many degrees of the centre... */
    centerHalfWidthDeg: 45,
    /** ...or points almost straight up, wherever (deg above horizon). */
    straightUpDeg: 70,
    /** How far back before the swing's peak we look for where the racket came from (ms). */
    lookbackMs: 500,
  },
  overhead: {
    /** The phone counts as "raised" when its top points up at least this much (deg above horizontal, from gravity). */
    raisedDeg: 50,
    /** After tapping "toss" on the phone, the next swing within this long is a serve (ms). */
    tossWindowMs: 2500,
    /** The downward swing must start within this long after the phone was raised (ms). */
    raisedWindowMs: 1500,
    /** ...and the racket head must be moving down at least this steeply at the peak (deg). */
    minDownAngle: 20,
  },

  // ---------- Feedback ----------
  /** Phone vibration on a swing (ms), scaled up with power. Android only. */
  vibrateMinMs: 25,
  vibrateMaxMs: 70,
};
