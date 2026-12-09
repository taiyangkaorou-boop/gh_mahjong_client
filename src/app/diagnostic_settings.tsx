import { useState } from "preact/hooks";
import { exportLog, LEVELS, logLevel, setLogLevel } from "../diagnostics/client_log";
import type { LogLevel } from "../diagnostics/client_log";

export function DiagnosticSettings() {
  const [level, update] = useState(logLevel);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  return <><label>日志等级<select value={level} onChange={e => {
    const next = e.currentTarget.value as LogLevel;
    try { setLogLevel(next); update(next); } catch { setMessage("无法保存日志等级"); }
  }}>{LEVELS.map(value => <option key={value} value={value}>{value}</option>)}</select></label>
    <button disabled={busy} onClick={async () => {
      setBusy(true); setMessage("");
      try { if (await exportLog()) setMessage("日志已导出"); }
      catch { setMessage("导出失败，请检查保存位置后重试"); }
      finally { setBusy(false); }
    }}>导出诊断日志</button>{message && <small role="status">{message}</small>}</>;
}
