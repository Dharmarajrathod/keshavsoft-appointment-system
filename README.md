# KeshavSoft Appointment Registration & Notification System

A clean, lightweight **Appointment Registration & Real-Time Notification System** built for the **KeshavSoft Practical Developer Hiring Assessment** using **Node.js**, **`@keshavsoft/kschema`** for schema-driven JSON file CRUD, **WebSockets (`ws`)** for real-time display synchronization, and **vanilla HTML, CSS, and JavaScript**.

---

## 1. Interfaces & Screenshots

### Interface A — Registration & Doctor Console (`/doctor` or `/register`)
- Register patients with **Full Name** and **Mobile Number** (client-side + server-side + `@keshavsoft/kschema` schema validation).
- Auto-generates sequential appointment tokens (`APT-001`, `APT-002`, ...).
- Persists every appointment into `data/appointments.json` via `@keshavsoft/kschema`.
- Displays summary counters, filter pills (`All`, `Waiting`, `Called`, `Completed`), a **Currently On Display** card, and **Call / Recall** + **Complete** action buttons.

![Doctor & Registration Interface](screenshots/doctor-interface.png)

### Interface B — Public Waiting Room Display (`/display`)
- High-contrast waiting-room screen showing the **Currently Called Appointment** (Token Number, Patient Name, Status, Called Time) and **Up Next (Waiting Queue)**.
- Updates automatically in real time via WebSocket whenever the doctor registers, calls, or completes an appointment.
- **Bonus features included:**
  - **Web Audio API Notification Chime:** Synthesizes a crisp two-tone clinic chime (`E5 → A5`) when a new appointment is called, with a clean `Enable Sound Chime` toggle that respects browser autoplay policies.
  - **Page Refresh Recovery:** Immediately restores the currently active (`Called`) appointment on reload via `GET /api/current` and WebSocket `STATE_SYNC`.
  - **Multiple Display Screens:** Broadcasts state changes simultaneously to any number of open `/display` screens and shows the live connected client count.

![Public Waiting Room Display Interface](screenshots/display-interface.png)

---

## 2. KeshavSoft Discovery & Dependency Breakdown

### KeshavSoft Repositories & Packages Explored
During discovery of `https://github.com/keshavsoft` and the `@keshavsoft` npm scope:

| Repository / Package | Role in KeshavSoft Ecosystem | Usage in This Project |
| :--- | :--- | :--- |
| **`@keshavsoft/kschema`** (`v1.18.1`) — [GitHub](https://github.com/keshavsoft/kschema) · [npm](https://www.npmjs.com/package/@keshavsoft/kschema) | Zero-dependency, schema-driven JSON file database for Node.js with auto primary keys, column validation (`type`, `minLength`, `maxLength`, `enum`, `pattern`, `defaultValue`), and structured `query` / `mutate` CRUD APIs. | **Primary persistence & CRUD layer** (`src/db/appointmentsStore.js` + `schemas/appointments.json`). Powers all `findAll`, `findByPk`, `filterByColumns`, `insertWithChecks`, `updateWithChecks`, and `deleteWithChecks` operations against `data/appointments.json`. |
| **`@keshavsoft/kschema-cli`** (`v1.17.2`) | CLI scaffolder for `kschema` projects (`kschema init basic/express`). | Explored during discovery to confirm `kschema` project conventions (`DataPath`, `SchemaPath`). |
| **`keshavsoft/JsonApi`**, **`keshavsoft/crudGenBD`**, **`keshavsoft/InternsBEV4`**, **`keshavsoft/ks-web-comp-table`**, **`keshavsoft/VoltUI`** | Application templates, JSON CRUD generators, and internal UI/WebSocket project repos (not published as standalone npm UI or WebSocket packages). | Reviewed as architectural reference; no competing frontend framework was introduced. |

### Every Dependency in `package.json`

| Package | Type | Why It Is Required |
| :--- | :--- | :--- |
| **`@keshavsoft/kschema`** (`^1.18.1`) | KeshavSoft Library | Schema-driven JSON file CRUD, auto primary key generation (`pk`), and record validation. |
| **`ws`** (`^8.18.0`) | Minimal External Dependency | Standard, zero-bloat WebSocket server for Node.js (Node.js does not include a built-in WebSocket *server*). Used to push instant updates from `/doctor` to multiple `/display` screens simultaneously. |

> **Zero competing frameworks:** The HTTP server uses Node.js's built-in `http`, `fs`, and `path` modules (no Express/Fastify needed), and the frontend uses pure HTML, CSS, and vanilla JavaScript with the browser's built-in `WebSocket`, `fetch`, and `AudioContext` APIs.

---

## 3. Application Architecture

```text
+---------------------------+          HTTP REST + WebSocket          +---------------------------+
|  Doctor / Registration UI |  <----------------------------------->  |    Node.js HTTP Server    |
|  (/doctor, /register)     |                                         |     (src/server.js)       |
+---------------------------+                                         +-------------+-------------+
                                                                                    |
                                                +-----------------------------------+-----------------------------------+
                                                |                                                                       |
                                                v                                                                       v
                                +-------------------------------+                                       +-------------------------------+
                                |   @keshavsoft/kschema Store   |                                       |      WebSocket Broadcast      |
                                | (src/db/appointmentsStore.js) |                                       |    (src/realtime/wsHub.js)    |
                                +---------------+---------------+                                       +---------------+---------------+
                                                |                                                                       |
                                                v                                                                       v
                                +-------------------------------+                                       +-------------------------------+
                                |   schemas/appointments.json   |                                       |  Public Display Screen(s)     |
                                |   data/appointments.json      |                                       |  (/display — 1..N screens)    |
                                +-------------------------------+                                       +-------------------------------+
```

### Project Structure

```text
keshavsoft-appointment-system/
├── package.json                    # ESM project config with only @keshavsoft/kschema & ws
├── schemas/
│   └── appointments.json           # @keshavsoft/kschema v18 column definitions & validators
├── data/
│   └── appointments.json           # Local JSON persistence file managed by @keshavsoft/kschema
├── src/
│   ├── server.js                   # Node.js built-in HTTP server, static file router & REST API
│   ├── db/
│   │   └── appointmentsStore.js    # @keshavsoft/kschema CRUD wrapper & sequential APT-001 generator
│   └── realtime/
│       └── wsHub.js                # WebSocket hub: STATE_SYNC on connect + broadcast to all screens
├── public/
│   ├── index.html                  # Launcher page linking to /doctor and /display
│   ├── doctor.html                 # Interface A: Registration form, counters & queue controls
│   ├── display.html                # Interface B: Full-screen waiting room display
│   ├── css/styles.css              # Responsive styles for Doctor Console & dark Waiting Room Display
│   └── js/
│       ├── doctor.js               # Form validation, REST calls, live table & WebSocket sync
│       └── display.js              # Real-time display updates, refresh recovery & Web Audio chime
└── screenshots/
    ├── doctor-interface.png
    └── display-interface.png
```

### How `@keshavsoft/kschema` v18 Is Used
1. `kschema.loadConfig({ DataPath, SchemaPath })` binds the engine to `./data` and `./schemas`.
2. `schemas/appointments.json` declares column types (`"number"`, `"text"`), primary key (`"primary": true`), input checks (`"isInput": true`, `"minLength"`, `"maxLength"`, `"pattern"`), status `"enum": ["Waiting", "Called", "Completed"]`, and `"defaultValue": "Waiting"`.
3. `const appointmentsTable = kschema.table("appointments")` exposes:
   - `appointmentsTable.query.findAll()` — list all registered appointments.
   - `appointmentsTable.query.findByPk(pk)` — look up a single appointment before updating.
   - `appointmentsTable.query.filterByColumns({ status: "Called" })` — retrieve active called appointments for display and refresh recovery.
   - `appointmentsTable.mutate.insertWithChecks(record)` — auto-generates `pk`, validates against schema, and writes `data/appointments.json`.
   - `appointmentsTable.mutate.updateWithChecks(pk, record)` — validates and updates status (`Called` / `Completed`) in `data/appointments.json`.
   - `appointmentsTable.mutate.deleteWithChecks(pk)` — removes a record by `pk`.

---

## 4. Installation & Running Locally

### Prerequisites
- **Node.js** v20+ (tested on Node.js v24.7.0)
- **npm** v10+

### Steps

```bash
# 1. Install dependencies (@keshavsoft/kschema and ws)
npm install

# 2. Start the server (defaults to port 3000; override with PORT=4000 npm start)
npm start
```

### Open the Interfaces
- **Launcher Page:** `http://localhost:3000/`
- **Registration / Doctor Interface:** `http://localhost:3000/doctor` (also available at `http://localhost:3000/register`)
- **Public Display Interface:** `http://localhost:3000/display` (open in a second tab or multiple screens)

### REST & WebSocket Endpoints
- `GET /api/appointments` — Returns full snapshot (`appointments`, `currentCalled`, `waitingQueue`, `summary`).
- `GET /api/current` — Returns currently called appointment & waiting queue (used for refresh recovery).
- `POST /api/appointments` — Body: `{ "patientName": "Aarav Sharma", "mobileNumber": "9876543210" }`.
- `POST /api/appointments/:pk/call` — Marks appointment `Called` and broadcasts `APPOINTMENT_CALLED` to all display screens.
- `POST /api/appointments/:pk/complete` — Marks appointment `Completed` and broadcasts `APPOINTMENT_UPDATED`.
- `PATCH /api/appointments/:pk/status` — Body: `{ "status": "Waiting" | "Called" | "Completed" }`.
- `WS /ws` — Pushes `STATE_SYNC` immediately on connect and broadcasts `APPOINTMENT_CREATED`, `APPOINTMENT_CALLED`, `APPOINTMENT_UPDATED`, and `CLIENTS_UPDATED`.
