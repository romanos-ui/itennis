// All tunable values live here.
/** Shown on both pages, so we can tell which build is live. */
export const VERSION = "1.6";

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
  /** How often the phone sends raw sensor frames (Hz). */
  rawSendHz: 60,
  /** How often the game measures round-trip latency (ms). */
  pingIntervalMs: 500,
  /** Seconds of rotation-rate history shown in the live graph. */
  graphSeconds: 4,
};
