import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { kschema } from "@keshavsoft/kschema";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "../..");

const DATA_DIR = path.join(ROOT_DIR, "data");
const SCHEMA_DIR = path.join(ROOT_DIR, "schemas");

// Ensure the JSON data directory exists before kschema reads/writes files
fs.mkdirSync(DATA_DIR, { recursive: true });

// Configure @keshavsoft/kschema with our local JSON storage and schema paths
kschema.loadConfig({
  DataPath: DATA_DIR,
  SchemaPath: SCHEMA_DIR
});

const appointmentsTable = kschema.table("appointments");

const VALID_STATUSES = new Set(["Waiting", "Called", "Completed"]);

/**
 * Generate the next sequential appointment number (APT-001, APT-002, ...).
 * Scans existing records so numbers remain monotonic even after deletions.
 */
function generateNextAppointmentNumber(existingRecords) {
  let maxSeq = 0;

  for (const row of existingRecords) {
    const match = typeof row.appointmentNumber === "string"
      ? row.appointmentNumber.match(/^APT-(\d+)$/)
      : null;

    if (match) {
      const num = Number(match[1]);
      if (num > maxSeq) maxSeq = num;
    } else if (Number(row.pk) > maxSeq) {
      maxSeq = Number(row.pk);
    }
  }

  return `APT-${String(maxSeq + 1).padStart(3, "0")}`;
}

/**
 * Retrieve all appointment records from data/appointments.json via @keshavsoft/kschema.
 */
export function getAllAppointments() {
  const rows = appointmentsTable.query.findAll();
  return Array.isArray(rows) ? rows : [];
}

/**
 * Retrieve a single appointment by its numeric primary key.
 */
export function getAppointmentByPk(pk) {
  const numericPk = Number(pk);
  if (!Number.isInteger(numericPk) || numericPk <= 0) {
    return null;
  }
  return appointmentsTable.query.findByPk(numericPk) || null;
}

/**
 * Return the most recently called active appointment (status === "Called").
 * Used both for real-time updates and page-refresh recovery on /display.
 */
export function getCurrentCalledAppointment() {
  const calledRows = appointmentsTable.query.filterByColumns({ status: "Called" });
  if (!Array.isArray(calledRows) || calledRows.length === 0) {
    return null;
  }

  return [...calledRows].sort((a, b) => {
    const timeA = a.calledAt ? Date.parse(a.calledAt) : 0;
    const timeB = b.calledAt ? Date.parse(b.calledAt) : 0;
    if (timeB !== timeA) return timeB - timeA;
    return Number(b.pk) - Number(a.pk);
  })[0];
}

/**
 * Build a complete snapshot of current queue state for HTTP & WebSocket sync.
 */
export function getStateSnapshot() {
  const appointments = getAllAppointments();
  const currentCalled = getCurrentCalledAppointment();
  const waitingQueue = appointments
    .filter((a) => a.status === "Waiting")
    .sort((a, b) => Number(a.pk) - Number(b.pk));

  const summary = {
    total: appointments.length,
    waiting: waitingQueue.length,
    called: appointments.filter((a) => a.status === "Called").length,
    completed: appointments.filter((a) => a.status === "Completed").length
  };

  return {
    appointments,
    currentCalled,
    waitingQueue,
    summary,
    updatedAt: new Date().toISOString()
  };
}

/**
 * Register a new patient appointment and persist it via @keshavsoft/kschema.
 */
export function createAppointment({ patientName, mobileNumber }) {
  const cleanName = typeof patientName === "string" ? patientName.trim() : "";
  const cleanMobile = typeof mobileNumber === "string"
    ? mobileNumber.replace(/[\s\-+()]/g, "").trim()
    : "";

  if (cleanName.length < 2) {
    throw new Error("Patient name must be at least 2 characters.");
  }

  if (!/^[0-9]{10,15}$/.test(cleanMobile)) {
    throw new Error("Mobile number must contain 10 to 15 digits.");
  }

  const existing = getAllAppointments();
  const appointmentNumber = generateNextAppointmentNumber(existing);

  const newRecord = {
    appointmentNumber,
    patientName: cleanName,
    mobileNumber: cleanMobile,
    status: "Waiting",
    createdAt: new Date().toISOString(),
    calledAt: "",
    completedAt: ""
  };

  // insertWithChecks auto-generates `pk` and validates against schemas/appointments.json
  return appointmentsTable.mutate.insertWithChecks(newRecord);
}

/**
 * Update an appointment's status ("Waiting" | "Called" | "Completed").
 */
export function updateAppointmentStatus(pk, status) {
  const numericPk = Number(pk);
  if (!Number.isInteger(numericPk) || numericPk <= 0) {
    throw new Error("Invalid appointment ID.");
  }

  if (!VALID_STATUSES.has(status)) {
    throw new Error("Status must be Waiting, Called, or Completed.");
  }

  const existing = getAppointmentByPk(numericPk);
  if (!existing) {
    const err = new Error(`Appointment #${numericPk} not found.`);
    err.statusCode = 404;
    throw err;
  }

  const now = new Date().toISOString();
  const updatedPayload = {
    appointmentNumber: existing.appointmentNumber,
    patientName: existing.patientName,
    mobileNumber: existing.mobileNumber,
    status,
    createdAt: existing.createdAt || now,
    calledAt: status === "Called" ? now : (existing.calledAt || ""),
    completedAt: status === "Completed" ? now : (existing.completedAt || "")
  };

  return appointmentsTable.mutate.updateWithChecks(numericPk, updatedPayload);
}

/**
 * Delete an appointment by primary key.
 */
export function deleteAppointment(pk) {
  const numericPk = Number(pk);
  const existing = getAppointmentByPk(numericPk);
  if (!existing) {
    const err = new Error(`Appointment #${numericPk} not found.`);
    err.statusCode = 404;
    throw err;
  }
  return appointmentsTable.mutate.deleteWithChecks(numericPk);
}
