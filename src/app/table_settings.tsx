import { useLayoutEffect } from "preact/hooks";
import { AppearanceSettings } from "./appearance_settings";
import { DiagnosticSettings } from "./diagnostic_settings";
import type { TablePreferences } from "../audio/table_audio";

export function TableSettings({ prefs, change, activate }: { prefs: TablePreferences;
  change: (prefs: TablePreferences) => void; activate: () => void }) {
  useLayoutEffect(() => {
    if (!prefs.sound) return;
    window.addEventListener("pointerdown", activate, true);
    window.addEventListener("keydown", activate, true);
    window.addEventListener("click", activate, true);
    return () => {
      window.removeEventListener("pointerdown", activate, true);
      window.removeEventListener("keydown", activate, true);
      window.removeEventListener("click", activate, true);
    };
  }, [prefs.sound, activate]);
  return <>
    <button type="button" class="text-button sound-toggle" aria-pressed={prefs.sound}
      onClick={() => { if (!prefs.sound) activate(); change({ ...prefs, sound: !prefs.sound }); }}>
      {prefs.sound ? "音效开" : "已静音"}
    </button>
    <details class="settings"><summary>牌桌设置</summary><div class="panel">
      <label><input type="checkbox" checked={prefs.sound} onChange={e => change({ ...prefs, sound: e.currentTarget.checked })}/>操作音效</label>
      <label>音量 {prefs.volume}%<input type="range" aria-label="音量" min={0} max={100} value={prefs.volume}
        onInput={e => change({ ...prefs, volume: e.currentTarget.valueAsNumber })}/></label>
      <label><input type="checkbox" checked={prefs.motion} onChange={e => change({ ...prefs, motion: e.currentTarget.checked })}/>动作动画</label>
      <AppearanceSettings/>
      <DiagnosticSettings/>
    </div></details>
  </>;
}
