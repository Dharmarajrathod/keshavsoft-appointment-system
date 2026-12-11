import { WebSocketServer, WebSocket } from "ws";

/**
 * WebSocket broadcast hub supporting multiple simultaneous Display and Doctor clients.
 * Pushes the latest state immediately upon connection so page refreshes recover instantly.
 */
export function createWsHub(httpServer, getSnapshot) {
  const wss = new WebSocketServer({ server: httpServer, path: "/ws" });

  function getConnectedCount() {
    let count = 0;
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) count += 1;
    }
    return count;
  }

  function sendJson(client, message) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(JSON.stringify(message));
    }
  }

  function broadcast(type, extra = {}) {
    const payload = {
      type,
      state: getSnapshot(),
      connectedClients: getConnectedCount(),
      timestamp: new Date().toISOString(),
      ...extra
    };

    const serialized = JSON.stringify(payload);
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(serialized);
      }
    }
  }

  wss.on("connection", (ws) => {
    // Immediately synchronize full state to the newly connected client (refresh recovery)
    sendJson(ws, {
      type: "STATE_SYNC",
      state: getSnapshot(),
      connectedClients: getConnectedCount(),
      timestamp: new Date().toISOString()
    });

    // Notify other clients of updated active screen count
    broadcast("CLIENTS_UPDATED");

    ws.on("message", (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        if (msg.type === "PING") {
          sendJson(ws, { type: "PONG", timestamp: new Date().toISOString() });
        }
      } catch {
        // Ignore malformed client messages
      }
    });

    ws.on("close", () => {
      broadcast("CLIENTS_UPDATED");
    });
  });

  return {
    wss,
    broadcast,
    getConnectedCount
  };
}
