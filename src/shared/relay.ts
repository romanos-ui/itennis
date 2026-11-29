import type { MqttClient } from "mqtt";
import { CONFIG } from "../config";
import { log } from "./log";

/**
 * Fallback transport: a public MQTT broker over secure WebSockets.
 * Used when a direct WebRTC connection can't be made (e.g. phone on mobile data,
 * or a network that blocks device-to-device traffic). Slower than direct, but works anywhere.
 */
export interface RelayLike {
  open: boolean;
  start(): void;
  send(msg: unknown): void;
}

/** Our own relay (Cloudflare Worker) if configured, otherwise public MQTT brokers. */
export function makeRelay(room: string, role: "game" | "phone", onMessage: (msg: unknown) => void): RelayLike {
  return CONFIG.relayWsUrl ? new WsRelay(room, role, onMessage) : new MqttRelay(room, role, onMessage);
}

/** Fast path: WebSocket to our Cloudflare Worker, which forwards to the other side of the room. */
export class WsRelay implements RelayLike {
  private ws: WebSocket | null = null;
  open = false;
  private backoff = 500;

  constructor(
    private room: string,
    private role: "game" | "phone",
    private onMessage: (msg: unknown) => void,
  ) {}

  start() {
    const url = `${CONFIG.relayWsUrl.replace(/\/$/, "")}/room/${this.room}?role=${this.role}`;
    log("relay: σύνδεση στο Cloudflare…");
    const ws = new WebSocket(url);
    this.ws = ws;
    ws.onopen = () => {
      this.open = true;
      this.backoff = 500;
      log("relay Cloudflare OK");
    };
    ws.onmessage = (e) => {
      try {
        this.onMessage(JSON.parse(e.data as string));
      } catch {
        /* ignore malformed */
      }
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      if (this.open) log("relay: η σύνδεση έκλεισε, ξανασυνδέομαι");
      this.open = false;
      this.ws = null;
      setTimeout(() => this.start(), this.backoff);
      this.backoff = Math.min(this.backoff * 2, 5000);
    };
  }

  send(msg: unknown) {
    if (this.open && this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }
}

/** Slow fallback: public MQTT brokers (rate-limited, ~10 msg/s). */
export class MqttRelay implements RelayLike {
  private client: MqttClient | null = null;
  private urlIndex = 0;
  open = false;

  constructor(
    private room: string,
    private role: "game" | "phone",
    private onMessage: (msg: unknown) => void,
  ) {}

  private get inTopic() {
    return `${CONFIG.relayTopicPrefix}/${this.room}/${this.role === "game" ? "to-game" : "to-phone"}`;
  }
  private get outTopic() {
    return `${CONFIG.relayTopicPrefix}/${this.room}/${this.role === "game" ? "to-phone" : "to-game"}`;
  }

  async start() {
    const { default: mqtt } = await import("mqtt");
    const url = CONFIG.relayUrls[this.urlIndex % CONFIG.relayUrls.length];
    const host = new URL(url).hostname;
    log(`relay: σύνδεση στο ${host}…`);
    const client = mqtt.connect(url, {
      clientId: `itennis-${this.role}-${Math.random().toString(36).slice(2, 10)}`,
      connectTimeout: 6000,
      reconnectPeriod: 0, // we handle failover ourselves
      keepalive: 30,
      clean: true,
    });
    this.client = client;
    client.on("connect", () => {
      this.open = true;
      log(`relay OK (${host})`);
      client.subscribe(this.inTopic, { qos: 0 });
    });
    client.on("message", (_topic, payload) => {
      try {
        this.onMessage(JSON.parse(payload.toString()));
      } catch {
        /* ignore malformed */
      }
    });
    const fail = (why: string) => {
      if (this.client !== client) return;
      this.open = false;
      log(`relay: ${host} ${why}`);
      client.end(true);
      this.client = null;
      this.urlIndex++;
      setTimeout(() => this.start(), 1000);
    };
    client.on("error", (e) => fail(`σφάλμα (${e.message})`));
    client.on("close", () => fail("έκλεισε"));
  }

  send(msg: unknown) {
    if (this.open && this.client) this.client.publish(this.outTopic, JSON.stringify(msg), { qos: 0 });
  }
}
