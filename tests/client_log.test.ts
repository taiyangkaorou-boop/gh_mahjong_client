// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { LEVELS, logEvent, logLevel, logContents, setLogLevel } from "../src/diagnostics/client_log";

afterEach(() => { localStorage.clear(); vi.unstubAllGlobals(); });
it("filters all five severity levels, defaults to info, and persists the threshold", async () => {
  expect(logLevel()).toBe("info");
  for(const level of LEVELS) logEvent(level, "connection.state");
  const levels = (await logContents()).trim().split("\n").map(line => JSON.parse(line).level);
  expect(levels).toEqual(["info","warning","error","fatal"]);
  setLogLevel("trace"); logEvent("trace","protocol.frame",{seq:4,cmd:81});
  expect(await logContents()).toContain('"seq":4');
  localStorage.setItem("gbmj.log.level","bad"); expect(logLevel()).toBe("info");
});
it("records only allowed fields, bounds retention, and tolerates invalid stored records", async () => {
  localStorage.setItem("gbmj.log.records","bad");
  for(let seq=0;seq<501;seq++)logEvent("info","connection.state",{seq});
  logEvent("fatal","app.unhandled_error",{room_id:"123456", status:"PRIVATE", token:"SECRET", hand:[17], password:"SECRET"} as never);
  const data=await logContents();
  expect(data.trim().split("\n")).toHaveLength(500);
  expect(data).toContain("123456");expect(data).not.toMatch(/PRIVATE|SECRET|password|hand":/);
});
