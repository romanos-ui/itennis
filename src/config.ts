// All tunable values live here.
/** Shown on both pages, so we can tell which build is live. */
export const VERSION = "2.0";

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
    startThreshold: 300,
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
    cooldownMs: 250,
    /**
     * Which sign of rotation around the phone's long axis (rotationRate.gamma) is a forehand.
     * Flip to -1 for left-handed players or if forehand/backhand come out swapped.
     */
    forehandSign: 1,
    /** Flip to -1 if low-to-high swings come out as negative verticalAngle. */
    verticalSign: 1,
  },

  // ---------- Serve detection (runs on the phone) ----------
  serve: {
    /** Phone counts as "raised" when tilted up this many degrees past the calibrated position. */
    raiseDegrees: 45,
    /** A downward swing must start within this long after the raise (ms). */
    raiseWindowMs: 1500,
    /** The swing counts as overhead if rotation around the short axis (beta) dominates by this ratio. */
    dominance: 1.2,
    /** Flip to -1 if serves are not detected because the downward rotation has the other sign. */
    downSign: 1,
  },

  // ---------- Feedback ----------
  /** Phone vibration on a swing (ms), scaled up with power. Android only. */
  vibrateMinMs: 25,
  vibrateMaxMs: 70,
};
