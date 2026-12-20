import { useState } from "preact/hooks";
import { applyAppearance, readAppearance, saveAppearance, TILE_STYLES } from "./table_theme";
import type { TableAppearance, ThemeMode, VoiceMode } from "./table_theme";

export function AppearanceSettings() {
  const [appearance, setAppearance] = useState<TableAppearance>(() => readAppearance());
  function update(next: TableAppearance) {
    setAppearance(next);
    saveAppearance(next);
    applyAppearance(next);
  }
  return <div class="appearance-settings">
    <label>界面主题<select aria-label="界面主题" value={appearance.theme}
      onChange={e => update({ ...appearance, theme: e.currentTarget.value as ThemeMode })}>
      <option value="auto">跟随系统</option>
      <option value="light">浅色</option>
      <option value="dark">深色</option>
    </select></label>
    <label>喊牌语音<select aria-label="喊牌语音" value={appearance.voice}
      onChange={e => update({ ...appearance, voice: e.currentTarget.value as VoiceMode })}>
      <option value="female">女声</option>
      <option value="male">男声</option>
      <option value="off">关闭</option>
    </select></label>
    <div class="style-picker" role="group" aria-label="牌背风格">
      <span>牌背风格</span>
      <div class="style-swatches">
        {TILE_STYLES.map(style => <button type="button" key={style.id} class="style-swatch"
          data-style={style.id} aria-pressed={appearance.tileStyle === style.id}
          onClick={() => update({ ...appearance, tileStyle: style.id })}>
          <i class={`swatch-tile swatch-${style.id}`} aria-hidden="true"/>
          <span>{style.label}</span>
        </button>)}
      </div>
    </div>
  </div>;
}
