import { useLayoutEffect } from "preact/hooks";
import { AppearanceSettings } from "./appearance_settings";
import { DiagnosticSettings } from "./diagnostic_settings";
import type { TablePreferences } from "../audio/table_audio";

export function TableSettings({ prefs, change, activate }: { prefs: TablePreferences;
  change: (prefs: TablePreferences) => void; activate: () => void }) {
  useLayoutEffect(() => {
    if (!prefs.sound) return;
    window.addEventListener("pointerdown", activate);
    window.addEventListener("keydown", activate);
    return () => {
      window.removeEventListener("pointerdown", activate);
      window.removeEventListener("keydown", activate);
    };
  }, [prefs.sound, activate]);
  return <details class="settings"><summary>牌桌设置</summary><div class="panel">
    <label><input type="checkbox" checked={prefs.sound} onChange={e => change({ ...prefs, sound: e.currentTarget.checked })}/>操作音效</label>
    <label>音量 {prefs.volume}%<input type="range" aria-label="音量" min={0} max={100} value={prefs.volume}
      onInput={e => change({ ...prefs, volume: e.currentTarget.valueAsNumber })}/></label>
    <label><input type="checkbox" checked={prefs.motion} onChange={e => change({ ...prefs, motion: e.currentTarget.checked })}/>动作动画</label>
    <AppearanceSettings/>
    <DiagnosticSettings/>
  </div></details>;
}
