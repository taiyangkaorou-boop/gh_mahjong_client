import { invoke } from "@tauri-apps/api/core";
import { isInstalledApp } from "../network/client_transport";

export const LEVELS = ["trace", "info", "warning", "error", "fatal"] as const;
export type LogLevel = typeof LEVELS[number];
const THRESHOLD_KEY = "gbmj.log.level";
const RECORDS_KEY = "gbmj.log.records";
const MAX_BROWSER_RECORDS = 500;
type Context = {
  user_id?: string; room_id?: string; seq?: number; cmd?: number; code?: number;
  turn_id?: number; attempt?: number; status?: string; operation?: string; line?: number; column?: number;
};
type EventName = "app.start" | "app.resume" | "app.unhandled_error" | "app.unhandled_rejection" |
  "connection.state" | "connection.retry" | "protocol.decode_failed" | "protocol.frame" |
  "protocol.rejected" | "http.failed" | "room.enter" | "round.deal" | "round.settle" | "snapshot.applied";
let pending = Promise.resolve();
let fallback: string[] = [];

export function logLevel(): LogLevel {
  try {
    const value = localStorage.getItem(THRESHOLD_KEY) as LogLevel;
    return LEVELS.includes(value) ? value : "info";
  } catch { return "info"; }
}
export function setLogLevel(level: LogLevel) {
  if (!LEVELS.includes(level)) throw new Error("日志等级无效");
  localStorage.setItem(THRESHOLD_KEY, level);
}

function browserRecords(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(RECORDS_KEY) ?? "[]");
    return Array.isArray(saved) ? saved.filter((s): s is string => typeof s === "string").slice(-MAX_BROWSER_RECORDS) : [];
  } catch { return []; }
}
function storeFallback(line: string) {
  const rows = [...browserRecords(), ...fallback, line].slice(-MAX_BROWSER_RECORDS);
  try { localStorage.setItem(RECORDS_KEY, JSON.stringify(rows)); fallback = []; }
  catch { fallback = [...fallback, line].slice(-MAX_BROWSER_RECORDS); }
}

// Deliberately construct the record from a small set of fields. Protocol bodies,
// arbitrary exceptions, URLs and request headers can contain credentials or private hands.
export function logEvent(level: LogLevel, event: EventName, context: Context = {}) {
  if (LEVELS.indexOf(level) < LEVELS.indexOf(logLevel())) return;
  const safe: Record<string, number | string> = {};
  if (context.user_id && /^\d{1,20}$/.test(context.user_id)) safe.user_id = context.user_id;
  if (context.room_id && /^\d{6}$/.test(context.room_id)) safe.room_id = context.room_id;
  for (const key of ["seq", "cmd", "code", "turn_id", "attempt", "line", "column"] as const) {
    const value = context[key];
    if (typeof value === "number" && Number.isSafeInteger(value)) safe[key] = value;
  }
  if (context.status && ["idle","online","retrying","failed","expired","connecting"].includes(context.status)) safe.status = context.status;
  if (context.operation && ["register","login","history","replay","auth_timeout","network","timeout","decode","closed","snapshot"].includes(context.operation))
    safe.operation = context.operation;
  const line = JSON.stringify({ time: new Date().toISOString(), level, event, ...safe });
  if (isInstalledApp()) {
    pending = pending.then(() => invoke<void>("append_log", { line })).catch(() => storeFallback(line));
  } else storeFallback(line);
}

export async function logContents() {
  await pending;
  const a = isInstalledApp() ? await invoke<string>("read_log") : "";
  return [a.trimEnd(), ...browserRecords(), ...fallback].filter(Boolean).join("\n") + "\n";
}

export async function exportLog() {
  const contents = await logContents();
  const name = "gb-mahjong-" + new Date().toISOString().replace(/[:.]/g, "-") + ".jsonl";
  if (isInstalledApp()) {
    const { save } = await import("@tauri-apps/plugin-dialog");
    const path = await save({ defaultPath: name, filters: [{ name: "JSON Lines", extensions: ["jsonl"] }] });
    if (!path) return false;
    const { writeTextFile } = await import("@tauri-apps/plugin-fs");
    await writeTextFile(path, contents);
  } else {
    const url = URL.createObjectURL(new Blob([contents], { type: "application/x-ndjson" }));
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = name; anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return true;
}
