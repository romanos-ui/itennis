import { CONFIG } from "../config";

export function makeRoomCode(): string {
  const a = CONFIG.roomAlphabet;
  const bytes = crypto.getRandomValues(new Uint8Array(CONFIG.roomCodeLength));
  return Array.from(bytes, (b) => a[b % a.length]).join("");
}

export function normalizeRoom(code: string): string {
  return code.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function peerIdForRoom(room: string): string {
  return CONFIG.peerPrefix + room;
}

/** PeerJS options shared by the game and the controller. */
export function peerOptions() {
  const base = {
    debug: 1 as const,
    config: {
      // STUN finds the public address; TURN relays traffic when the two devices are on
      // different networks (e.g. phone on mobile data) and can't reach each other directly.
      iceServers: [
        { urls: "stun:stun.l.google.com:19302" },
        { urls: "stun:stun.cloudflare.com:3478" },
        { urls: ["turn:eu-0.turn.peerjs.com:3478", "turn:us-0.turn.peerjs.com:3478"], username: "peerjs", credential: "peerjsp" },
        {
          urls: [
            "turn:openrelay.metered.ca:80",
            "turn:openrelay.metered.ca:443",
            "turn:openrelay.metered.ca:443?transport=tcp",
          ],
          username: "openrelayproject",
          credential: "openrelayproject",
        },
      ],
    },
  };
  if (!CONFIG.peerHost) return base;
  return { ...base, host: CONFIG.peerHost, port: CONFIG.peerPort, path: "/", secure: CONFIG.peerPort === 443 };
}
