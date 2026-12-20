// @vitest-environment jsdom
import { render } from "preact";
import { act } from "preact/test-utils";
import { afterEach, expect, it, vi } from "vitest";
import { APPEARANCE_KEY, applyAppearance, readAppearance, saveAppearance } from "../src/app/table_theme";
import { AppearanceSettings } from "../src/app/appearance_settings";

afterEach(() => {
  render(null, document.body);
  localStorage.clear();
  delete document.documentElement.dataset.theme;
  delete document.documentElement.dataset.tileStyle;
  vi.restoreAllMocks();
});

it("reads defaults, persists appearance and recovers from malformed JSON", () => {
  expect(readAppearance()).toEqual({ theme: "auto", tileStyle: "red", voice: "female" });
  saveAppearance({ theme: "dark", tileStyle: "blue", voice: "male" });
  expect(readAppearance()).toEqual({ theme: "dark", tileStyle: "blue", voice: "male" });
  localStorage.setItem(APPEARANCE_KEY, '{"theme":"neon","tileStyle":"gold","voice":"robot"}');
  expect(readAppearance()).toEqual({ theme: "auto", tileStyle: "gold", voice: "female" });
  vi.spyOn(console, "warn").mockImplementation(() => {});
  localStorage.setItem(APPEARANCE_KEY, "{broken");
  expect(readAppearance()).toEqual({ theme: "auto", tileStyle: "red", voice: "female" });
});

it("applies theme and tile back style datasets onto documentElement", () => {
  applyAppearance({ theme: "dark", tileStyle: "gold", voice: "off" });
  expect(document.documentElement.dataset.theme).toBe("dark");
  expect(document.documentElement.dataset.tileStyle).toBe("gold");
});

it("switches theme, voice and tile back style in AppearanceSettings and persists them", () => {
  act(() => render(<AppearanceSettings />, document.body));
  const select = document.querySelector<HTMLSelectElement>('select[aria-label="界面主题"]')!;
  act(() => {
    select.value = "dark";
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(document.documentElement.dataset.theme).toBe("dark");
  expect(readAppearance().theme).toBe("dark");

  const voice = document.querySelector<HTMLSelectElement>('select[aria-label="喊牌语音"]')!;
  act(() => {
    voice.value = "male";
    voice.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(readAppearance().voice).toBe("male");

  const blue = document.querySelector<HTMLButtonElement>('button[data-style="blue"]')!;
  act(() => blue.click());
  expect(document.documentElement.dataset.tileStyle).toBe("blue");
  expect(blue.getAttribute("aria-pressed")).toBe("true");
  expect(readAppearance().tileStyle).toBe("blue");

  const gold = document.querySelector<HTMLButtonElement>('button[data-style="gold"]')!;
  act(() => gold.click());
  expect(document.documentElement.dataset.tileStyle).toBe("gold");
  expect(blue.getAttribute("aria-pressed")).toBe("false");
  expect(gold.getAttribute("aria-pressed")).toBe("true");
  expect(readAppearance()).toEqual({ theme: "dark", tileStyle: "gold", voice: "male" });
});
