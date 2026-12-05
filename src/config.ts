// All tunable values live here.
/** Shown on both pages, so we can tell which build is live. */
export const VERSION = "6.8";

export const CONFIG = {
  /** Shooter game (phone = gun). */
  shooter: {
    /** A spin faster than this (deg/s) is a "flick" = reload. */
    flickRate: 520,
    flickCooldownMs: 900,
    /** A shot uses the aim from this long before the tap (the tap itself jolts the phone). */
    fireLookbackMs: 70,
  },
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
    /** A swing against its zone weaker than this (0–1) is a takeaway and ignored; stronger ones count. */
    takeawayMaxPower: 0.3,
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
  /** Step 3: hitting the ball. Times in seconds, speeds in m/s, distances in metres. */
  hit: {
    /** Swing within this of the ideal moment = "Τέλειο!". */
    perfect: 0.07,
    /** ...within this = "Καλό". */
    good: 0.15,
    /** Further than this early/late = miss. */
    window: 0.32,
    /** Extra wait for the swing to arrive over the network before calling it a miss. */
    latencyGraceS: 0.3,
    /** How far sideways (m) an early/late shot drifts at the edge of the window. */
    aimSpread: 4.6,
    shotSpeedMin: 13,
    shotSpeedMax: 30,
    smashSpeed: 34,
    /** A ball bouncing higher than this (m) can be smashed with an overhead swing. */
    smashHeight: 2.1,
    serveSpeedMin: 20,
    serveSpeedMax: 44,
    /** Serve timing error (s, from the top of the toss) that becomes a fault. */
    serveFaultErr: 0.3,
    /** How fast your player runs to the ball by itself. */
    runSpeed: 9,
    /** How far sideways (m) from your body you can still reach the ball (when you move yourself). */
    reach: 1.6,
    /** Chance that a smash goes into the net / out when it's only "Καλό" / worse. */
    smashRiskGood: 0.3,
    smashRiskBad: 0.6,
    /** A lob: swing from low to high steeper than this (deg)... */
    lobAngle: 55,
    /** ...that started with the racket pointing at least this far down (deg). */
    lobLowElev: -25,
    lobSpeed: 9,
    /** Lob flies at least this high over the net (m). */
    lobClear: 5,
  },
  /**
   * Moving your player with the thumb strip on the phone (or the arrow keys).
   * pull = how much of the "run to the ball by itself" help is kept (1 = all, 0 = none);
   * magnetM = closer than this to the right spot, the help pulls you in fully.
   */
  move: {
    speed: 8,
    auto: { label: "Αυτόματη", pull: 1, magnetM: 99 },
    half: { label: "Μισή-μισή", pull: 0.5, magnetM: 1.2 },
    manual: { label: "Μόνο εσύ", pull: 0, magnetM: 0.5 },
  },
  /** "Σούπερ δυνάμεις" mode. Times in seconds, distances in metres. */
  powers: {
    firstAfter: 5,
    everyMin: 6,
    everyMax: 11,
    orbLife: 8,
    duration: 8,
    freeze: 3,
    /** Your player gets the power by running within this of it... */
    pickup: 1.1,
    /** ...or by bouncing your shot this close to it. */
    bouncePickup: 1.5,
    fireSpeed: 1.75,
    slowMotion: 0.55,
    /** Chance that the player facing your ghost ball misses it. */
    ghostMiss: 0.4,
    /** Giant: stands closer to the net and volleys the ball as it comes over (m from the net). */
    giantVolleyAt: 4,
  },
  /** The computer opponent per difficulty. */
  ai: {
    easy: { label: "Εύκολο", runSpeed: 4.5, reaction: 0.35, reach: 1.1, errorRate: 0.2, shotSpeedMin: 11, shotSpeedMax: 16, lobRate: 0.15, servePower: 0.25, firstServeFault: 0.25, secondServeFault: 0.08 },
    medium: { label: "Μέτριο", runSpeed: 6, reaction: 0.25, reach: 1.3, errorRate: 0.1, shotSpeedMin: 14, shotSpeedMax: 21, lobRate: 0.12, servePower: 0.5, firstServeFault: 0.18, secondServeFault: 0.05 },
    hard: { label: "Δύσκολο", runSpeed: 7.5, reaction: 0.15, reach: 1.5, errorRate: 0.05, shotSpeedMin: 18, shotSpeedMax: 27, lobRate: 0.1, servePower: 0.75, firstServeFault: 0.12, secondServeFault: 0.03 },
  },
};