import mqtt, { type MqttClient } from "mqtt";
import { CONFIG } from "../config";
import { log } from "./log";

/**
 * Fallback transport: a public MQTT broker over secure WebSockets.
 * Used when a direct WebRTC connection can't be made (e.g. phone on mobile data,
 * or a network that blocks device-to-device traffic). Slower than direct, but works anywhere.
 */
export class Relay {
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

  start() {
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
