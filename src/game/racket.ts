import { angleDiff } from "../shared/angles";
import type { Angles } from "../shared/protocol";

/**
 * Draws a racket that follows the phone, seen from behind the player.
 *  - yaw (turning the phone left/right) rotates the racket in the screen plane
 *  - roll (twisting around the handle) narrows the head: you see the face edge-on
 *  - pitch (tipping forward/back) shortens the racket
 * All angles are relative to the calibrated neutral position.
 */
export function drawRacket(ctx: CanvasRenderingContext2D, o: Angles, cal: Angles, flash: number) {
  const { width: w, height: h } = ctx.canvas;
  const yaw = angleDiff(o.alpha, cal.alpha);
  const pitch = angleDiff(o.beta, cal.beta);
  const roll = angleDiff(o.gamma, cal.gamma);
  const rad = (d: number) => (d * Math.PI) / 180;

  ctx.clearRect(0, 0, w, h);

  // Court-ish backdrop.
  ctx.fillStyle = "#1d6b4a";
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = "#ffffff55";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(w * 0.1, h * 0.92);
  ctx.lineTo(w * 0.9, h * 0.92);
  ctx.stroke();

  const len = Math.min(h * 0.75, w * 0.6) * Math.max(0.35, Math.cos(rad(pitch)));
  const headW = len * 0.42 * Math.max(0.08, Math.abs(Math.cos(rad(roll))));
  const headH = len * 0.55;

  ctx.save();
  ctx.translate(w / 2, h * 0.9);
  ctx.rotate(rad(-yaw));

  // Handle.
  ctx.fillStyle = "#333";
  ctx.fillRect(-8, -len * 0.42, 16, len * 0.42);
  // Throat.
  ctx.strokeStyle = "#ddd";
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(-6, -len * 0.42);
  ctx.lineTo(-headW * 0.5, -len * 0.5);
  ctx.moveTo(6, -len * 0.42);
  ctx.lineTo(headW * 0.5, -len * 0.5);
  ctx.stroke();
  // Head.
  const cy = -len * 0.42 - headH / 2;
  ctx.beginPath();
  ctx.ellipse(0, cy, headW / 2, headH / 2, 0, 0, Math.PI * 2);
  ctx.fillStyle = flash > 0 ? `rgba(215,243,74,${0.25 + 0.5 * flash})` : "rgba(255,255,255,0.08)";
  ctx.fill();
  ctx.lineWidth = 8;
  ctx.strokeStyle = roll >= 0 ? "#e8e8e8" : "#c9a96e"; // front vs back of the face
  ctx.stroke();
  // Strings.
  ctx.save();
  ctx.clip();
  ctx.strokeStyle = "#ffffff44";
  ctx.lineWidth = 1;
  for (let x = -headW / 2; x < headW / 2; x += Math.max(4, headW / 10)) {
    ctx.beginPath();
    ctx.moveTo(x, cy - headH / 2);
    ctx.lineTo(x, cy + headH / 2);
    ctx.stroke();
  }
  for (let y = cy - headH / 2; y < cy + headH / 2; y += headH / 14) {
    ctx.beginPath();
    ctx.moveTo(-headW / 2, y);
    ctx.lineTo(headW / 2, y);
    ctx.stroke();
  }
  ctx.restore();
  ctx.restore();

  ctx.fillStyle = "#ffffffaa";
  ctx.font = "14px ui-monospace, monospace";
  ctx.fillText(`yaw ${yaw.toFixed(0)}°  pitch ${pitch.toFixed(0)}°  roll ${roll.toFixed(0)}°`, 12, 22);
}
