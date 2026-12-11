import http from "http";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import {
  createAppointment,
  deleteAppointment,
  getStateSnapshot,
  updateAppointmentStatus
} from "./db/appointmentsStore.js";
import { createWsHub } from "./realtime/wsHub.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.resolve(__dirname, "../public");

const PORT = Number(process.env.PORT) || 3000;

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon"
};

function sendJson(res, statusCode, data) {
  const body = JSON.stringify(data);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(body);
}

function serveFile(res, filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || "application/octet-stream";

  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not Found");
      return;
    }
    res.writeHead(200, {
      "Content-Type": contentType,
      "Cache-Control": "no-cache"
    });
    res.end(content);
  });
}

function parseJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 1_000_000) {
        reject(new Error("Request payload too large."));
        req.destroy();
      }
    });
    req.on("end", () => {
      if (!raw.trim()) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error("Invalid JSON request body."));
      }
    });
    req.on("error", reject);
  });
}

let wsHub = null;

const server = http.createServer(async (req, res) => {
  try {
    const parsedUrl = new URL(req.url, `http://${req.headers.host || "localhost"}`);
    const pathname = parsedUrl.pathname;
    const method = req.method.toUpperCase();

    // ---- REST API Routes ----

    if (method === "GET" && pathname === "/api/appointments") {
      return sendJson(res, 200, getStateSnapshot());
    }

    if (method === "GET" && pathname === "/api/current") {
      const snapshot = getStateSnapshot();
      return sendJson(res, 200, {
        currentCalled: snapshot.currentCalled,
        waitingQueue: snapshot.waitingQueue,
        summary: snapshot.summary,
        updatedAt: snapshot.updatedAt
      });
    }

    if (method === "POST" && pathname === "/api/appointments") {
      const body = await parseJsonBody(req);
      const created = createAppointment(body);
      wsHub.broadcast("APPOINTMENT_CREATED", { appointment: created });
      return sendJson(res, 201, {
        appointment: created,
        state: getStateSnapshot()
      });
    }

    // POST /api/appointments/:pk/call
    const callMatch = pathname.match(/^\/api\/appointments\/(\d+)\/call$/);
    if (method === "POST" && callMatch) {
      const updated = updateAppointmentStatus(callMatch[1], "Called");
      wsHub.broadcast("APPOINTMENT_CALLED", { appointment: updated });
      return sendJson(res, 200, {
        appointment: updated,
        state: getStateSnapshot()
      });
    }

    // POST /api/appointments/:pk/complete
    const completeMatch = pathname.match(/^\/api\/appointments\/(\d+)\/complete$/);
    if (method === "POST" && completeMatch) {
      const updated = updateAppointmentStatus(completeMatch[1], "Completed");
      wsHub.broadcast("APPOINTMENT_UPDATED", { appointment: updated });
      return sendJson(res, 200, {
        appointment: updated,
        state: getStateSnapshot()
      });
    }

    // PATCH /api/appointments/:pk/status
    const statusMatch = pathname.match(/^\/api\/appointments\/(\d+)\/status$/);
    if (method === "PATCH" && statusMatch) {
      const body = await parseJsonBody(req);
      const updated = updateAppointmentStatus(statusMatch[1], body.status);
      const eventType = updated.status === "Called" ? "APPOINTMENT_CALLED" : "APPOINTMENT_UPDATED";
      wsHub.broadcast(eventType, { appointment: updated });
      return sendJson(res, 200, {
        appointment: updated,
        state: getStateSnapshot()
      });
    }

    // DELETE /api/appointments/:pk
    const deleteMatch = pathname.match(/^\/api\/appointments\/(\d+)$/);
    if (method === "DELETE" && deleteMatch) {
      deleteAppointment(deleteMatch[1]);
      wsHub.broadcast("APPOINTMENT_UPDATED");
      return sendJson(res, 200, {
        deleted: true,
        state: getStateSnapshot()
      });
    }

    // ---- HTML Page Routes ----

    if (method === "GET" && pathname === "/") {
      return serveFile(res, path.join(PUBLIC_DIR, "index.html"));
    }

    if (method === "GET" && (pathname === "/doctor" || pathname === "/register")) {
      return serveFile(res, path.join(PUBLIC_DIR, "doctor.html"));
    }

    if (method === "GET" && pathname === "/display") {
      return serveFile(res, path.join(PUBLIC_DIR, "display.html"));
    }

    // ---- Static Assets (/css/*, /js/*) ----

    if (method === "GET") {
      const safeRelative = path.normalize(pathname).replace(/^(\.\.(\/|\\|$))+/, "");
      const candidatePath = path.join(PUBLIC_DIR, safeRelative);
      if (candidatePath.startsWith(PUBLIC_DIR) && fs.existsSync(candidatePath) && fs.statSync(candidatePath).isFile()) {
        return serveFile(res, candidatePath);
      }
    }

    return sendJson(res, 404, { error: "Route not found." });
  } catch (err) {
    const statusCode = err.statusCode || 400;
    return sendJson(res, statusCode, { error: err.message || "Unexpected server error." });
  }
});

wsHub = createWsHub(server, getStateSnapshot);

server.listen(PORT, () => {
  console.log(`\nKeshavSoft Appointment System running at http://localhost:${PORT}`);
  console.log(`  • Launcher:        http://localhost:${PORT}/`);
  console.log(`  • Doctor Console:  http://localhost:${PORT}/doctor (also /register)`);
  console.log(`  • Public Display:  http://localhost:${PORT}/display`);
  console.log(`  • WebSocket Hub:   ws://localhost:${PORT}/ws\n`);
});
