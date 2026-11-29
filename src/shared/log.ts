// Small on-screen event log, so a phone screenshot shows where a connection gets stuck.
const lines: string[] = [];
const t0 = performance.now();

export function log(msg: string) {
  const s = ((performance.now() - t0) / 1000).toFixed(1).padStart(5);
  lines.push(`${s}s  ${msg}`);
  if (lines.length > 12) lines.shift();
  console.log("[itennis]", msg);
  const el = document.getElementById("log");
  if (el) el.textContent = lines.join("\n");
}

/** Log WebRTC connection progress (ICE) for a PeerJS connection. */
export function watchIce(pc: RTCPeerConnection | undefined) {
  if (!pc) return;
  const seen = new Set<string>();
  pc.addEventListener("icecandidate", (e) => {
    // host = local network, srflx = via router (STUN), relay = via TURN server
    const type = e.candidate?.type;
    if (type && !seen.has(type)) {
      seen.add(type);
      log(`δικός μου δρόμος: ${type}`);
    }
  });
  pc.addEventListener("iceconnectionstatechange", async () => {
    log(`WebRTC: ${pc.iceConnectionState}`);
    if (pc.iceConnectionState !== "failed" && pc.iceConnectionState !== "disconnected") return;
    const stats = await pc.getStats();
    const remote = new Set<string>();
    stats.forEach((s: any) => s.type === "remote-candidate" && remote.add(s.candidateType));
    log(`δρόμοι της άλλης συσκευής: ${[...remote].join(", ") || "κανένας"}`);
  });
}
