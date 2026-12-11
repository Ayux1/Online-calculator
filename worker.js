
const ROOM_TTL = 2 * 60 * 60 * 1000;

function reply(data, status = 200) {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store" }
  });
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);

    if (url.pathname === "/api/room") {
      if (req.method !== "POST") {
        return reply({ error: "Method not allowed" }, 405);
      }

      if (req.headers.get("Origin") !== url.origin) {
        return reply({ error: "Forbidden" }, 403);
      }

      
      const ip = req.headers.get("CF-Connecting-IP") || "unknown";

const { success } = await env.CREATE_LIMITER.limit({
  key: ip
});

if (!success) {
  return reply({
    error: "Too many rooms created. Try again later."
  }, 429);
}
      const code = crypto.randomUUID().replaceAll("-", "");
      const room = env.ROOMS.get(env.ROOMS.idFromName(code));

      const created = await room.fetch(
        "https://internal/create",
        { method: "POST" }
      );

      if (!created.ok) {
        return reply({ error: "Room creation failed" }, 503);
      }

      return reply({ code });
    }

    const match = url.pathname.match(
      /^\/api\/room\/([a-f0-9]{32})$/
    );

    if (match) {
      if (
        req.headers.get("Origin") !== url.origin ||
        req.headers.get("Upgrade")?.toLowerCase() !== "websocket"
      ) {
        return new Response("Forbidden", { status: 403 });
      }
const ip = req.headers.get("CF-Connecting-IP") || "unknown";

const { success } = await env.JOIN_LIMITER.limit({
  key: ip
});

if (!success) {
  return reply({
    error: "Too many joining attempts. Try again later."
  }, 429);
}
      const room = env.ROOMS.get(
        env.ROOMS.idFromName(match[1])
      );

      return room.fetch(req);
    }

    if (url.pathname.startsWith("/api/")) {
      return reply({ error: "Not found" }, 404);
    }

    return env.ASSETS.fetch(req);
  }
};

export class Room {
  constructor(ctx) {
    this.ctx = ctx;
  }

  async fetch(req) {
    const url = new URL(req.url);

    if (
      url.hostname === "internal" &&
      url.pathname === "/create" &&
      req.method === "POST"
    ) {
      const expires = Date.now() + ROOM_TTL;

      await this.ctx.storage.put("expires", expires);
      await this.ctx.storage.setAlarm(expires);

      return reply({ created: true });
    }

    const expires = await this.ctx.storage.get("expires");

    if (!expires || Date.now() >= expires) {
      return new Response("Room not found or expired", {
        status: 404
      });
    }

    if (
      req.headers.get("Upgrade")?.toLowerCase() !== "websocket"
    ) {
      return new Response("WebSocket required", {
        status: 426
      });
    }

    if (this.ctx.getWebSockets().length >= 2) {
      return new Response("Room full", { status: 409 });
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    this.ctx.acceptWebSocket(server);

    server.serializeAttachment({
      id: crypto.randomUUID(),
      last: 0,
      data: null
    });

    server.send(JSON.stringify({
      type: "ready"
    }));

    this.broadcast({
      type: "count",
      count: this.ctx.getWebSockets().length
    });

    for (const socket of this.ctx.getWebSockets()) {
      if (socket !== server) {
        const attachment = socket.deserializeAttachment();

        if (attachment?.data) {
          server.send(JSON.stringify({
            type: "state",
            data: attachment.data
          }));
        }
      }
    }

    return new Response(null, {
      status: 101,
      webSocket: client
    });
  }

  broadcast(data, except) {
    const message = JSON.stringify(data);

    for (const socket of this.ctx.getWebSockets()) {
      if (socket === except) continue;

      try {
        socket.send(message);
      } catch {}
    }
  }

  webSocketMessage(ws, message) {
    if (
      typeof message !== "string" ||
      message.length > 2048
    ) return;

    let data;

    try {
      data = JSON.parse(message);
    } catch {
      return;
    }

    if (
      !data ||
      data.type !== "state" ||
      typeof data.expression !== "string" ||
      typeof data.result !== "string" ||
      data.expression.length > 500 ||
      data.result.length > 100
    ) return;

    const attachment = ws.deserializeAttachment();

    if (!attachment) return;

    if (Date.now() - attachment.last < 50) return;

    attachment.last = Date.now();

    attachment.data = {
      expression: data.expression,
      result: data.result
    };

    ws.serializeAttachment(attachment);

    this.broadcast({
      type: "state",
      data: attachment.data
    }, ws);
  }

  webSocketClose(ws) {
    try {
      ws.close(1000, "Closed");
    } catch {}

    this.broadcast({
      type: "count",
      count: this.ctx.getWebSockets()
        .filter(socket => socket !== ws).length
    }, ws);
  }

  webSocketError(ws) {
    try {
      ws.close(1011, "Connection error");
    } catch {}

    this.broadcast({
      type: "count",
      count: this.ctx.getWebSockets()
        .filter(socket => socket !== ws).length
    }, ws);
  }

  async alarm() {
    for (const socket of this.ctx.getWebSockets()) {
      try {
        socket.close(4000, "Room expired");
      } catch {}
    }

    await this.ctx.storage.deleteAll();
  }
}
