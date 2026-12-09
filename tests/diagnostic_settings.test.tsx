// @vitest-environment jsdom
import { render } from "preact";
import { afterEach, expect, it, vi } from "vitest";
import { DiagnosticSettings } from "../src/app/diagnostic_settings";
import { ServerField } from "../src/app/server_field";
import { LEVELS, exportLog, logLevel } from "../src/diagnostics/client_log";
import { SERVER_KEY } from "../src/network/client_transport";

vi.mock("../src/diagnostics/client_log", async original => ({
  ...await original<typeof import("../src/diagnostics/client_log")>(), exportLog: vi.fn()
}));
afterEach(() => { render(null,document.body); localStorage.clear(); vi.clearAllMocks(); });

it("offers all log thresholds and reports save, cancellation and export failure", async () => {
  render(<DiagnosticSettings/>,document.body);
  const select = document.querySelector("select")!;
  expect([...select.options].map(o => o.value)).toEqual(LEVELS);
  select.value = "warning"; select.dispatchEvent(new Event("change",{ bubbles:true }));
  expect(logLevel()).toBe("warning");
  const button = document.querySelector("button")!;
  vi.mocked(exportLog).mockResolvedValueOnce(true).mockResolvedValueOnce(false).mockRejectedValueOnce(new Error());
  button.click(); await vi.waitFor(() => expect(document.body.textContent).toContain("日志已导出"));
  button.click(); await vi.waitFor(() => expect(document.body.textContent).not.toContain("日志已导出"));
  button.click(); await vi.waitFor(() => expect(document.body.textContent).toContain("导出失败"));
});

it("restores the selected server and falls back after an invalid saved address", () => {
  localStorage.setItem(SERVER_KEY,"https://game.example.org");
  render(<ServerField/>,document.body);
  expect(document.querySelector("input")?.value).toBe("https://game.example.org");
  render(null,document.body);
  localStorage.setItem(SERVER_KEY,"invalid");
  render(<ServerField/>,document.body);
  expect(document.querySelector("input")?.value).toBe("http://127.0.0.1:8083");
});
