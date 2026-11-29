// iTennis relay: forwards messages between the phone (controller) and the screen (game)
// when they can't talk to each other directly.
//
//   wss://<worker>/room/<ROOM>?role=game|phone
//
// Each room is one Durable Object. Anything the phone sends goes to the game sockets
// in the same room, and vice versa. Messages are passed through untouched.

import { DurableObject } from "cloudflare:workers";

interface Env {
  ROOMS: DurableObjectNamespace<Room>;
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const m = url.pathname.match(/^\/room\/([A-Z0-9]{3,12})$/);
    if (!m) return new Response("iTennis relay OK", { headers: { "access-control-allow-origin": "*" } });
    if (req.headers.get("Upgrade") !== "websocket") return new Response("Expected WebSocket", { status: 426 });
    const role = url.searchParams.get("role");
    if (role !== "game" && role !== "phone") return new Response("Bad role", { status: 400 });
    const stub = env.ROOMS.get(env.ROOMS.idFromName(m[1]));
    return stub.fetch(req);
  },
};

export class Room extends DurableObject<Env> {
  async fetch(req: Request): Promise<Response> {
    const role = new URL(req.url).searchParams.get("role")!;
    const pair = new WebSocketPair();
    // Hibernation API: the object can sleep between messages, which keeps it inside the free tier.
    this.ctx.acceptWebSocket(pair[1], [role]);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  async webSocketMessage(ws: WebSocket, msg: string | ArrayBuffer) {
    const [role] = this.ctx.getTags(ws);
    const target = role === "game" ? "phone" : "game";
    for (const other of this.ctx.getWebSockets(target)) {
      try {
        other.send(msg);
      } catch {
        /* socket closing */
      }
    }
  }

  async webSocketClose(ws: WebSocket, code: number) {
    try {
      ws.close(code === 1005 ? 1000 : code, "closed");
    } catch {
      /* already closed */
    }
  }
}
