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
  // Same connection settings as v1.0 (PeerJS defaults: Google STUN + PeerJS TURN).
  const base = { debug: 1 as const };
  if (!CONFIG.peerHost) return base;
  return { ...base, host: CONFIG.peerHost, port: CONFIG.peerPort, path: "/", secure: CONFIG.peerPort === 443 };
}
