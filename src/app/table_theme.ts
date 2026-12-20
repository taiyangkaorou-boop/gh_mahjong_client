// 借鉴 huacnlee/mahjong (MIT) 的外观主题、三色牌背偏好（朱砂 / 宝蓝 / 琥珀）与喊牌语音设置。
export type TileStyle = "red" | "blue" | "gold";
export type ThemeMode = "auto" | "light" | "dark";
export type VoiceMode = "female" | "male" | "off";
export type TableAppearance = { theme: ThemeMode; tileStyle: TileStyle; voice: VoiceMode };

export const TILE_STYLES: readonly { id: TileStyle; label: string }[] = [
  { id: "red", label: "朱砂" },
  { id: "blue", label: "宝蓝" },
  { id: "gold", label: "琥珀" },
];

export const APPEARANCE_KEY = "gbmj.table.appearance";
const THEME_MODES: readonly ThemeMode[] = ["auto", "light", "dark"];
const VOICE_MODES: readonly VoiceMode[] = ["female", "male", "off"];
const DEFAULTS: TableAppearance = { theme: "auto", tileStyle: "red", voice: "female" };

export function readAppearance(): TableAppearance {
  try {
    const saved = JSON.parse(localStorage.getItem(APPEARANCE_KEY) ?? "{}");
    const theme = THEME_MODES.includes(saved?.theme) ? saved.theme : DEFAULTS.theme;
    const tileStyle = TILE_STYLES.some((s) => s.id === saved?.tileStyle) ? saved.tileStyle : DEFAULTS.tileStyle;
    const voice = VOICE_MODES.includes(saved?.voice) ? saved.voice : DEFAULTS.voice;
    return { theme, tileStyle, voice };
  } catch (error) {
    console.warn("gbmj.appearance.read", error);
    return { ...DEFAULTS };
  }
}

export function saveAppearance(value: TableAppearance) {
  try {
    localStorage.setItem(APPEARANCE_KEY, JSON.stringify(value));
  } catch (error) {
    console.warn("gbmj.appearance.write", error);
  }
}

export function applyAppearance(value: TableAppearance) {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.theme = value.theme;
  document.documentElement.dataset.tileStyle = value.tileStyle;
}
