// @vitest-environment jsdom
import { render } from "preact";
import { afterEach, expect, it, vi } from "vitest";
import { TableSettings } from "../src/app/table_settings";
afterEach(() => render(null, document.body));
it("changes audio and motion separately and releases audio activation listeners on unmount", () => {
  const prefs = { sound: false, motion: true, volume: 45 };
  const change = vi.fn(), activate = vi.fn();
  render(<TableSettings prefs={prefs} change={change} activate={activate}/>, document.body);
  const [sound, motion] = document.querySelectorAll<HTMLInputElement>("input[type=checkbox]");
  sound.click();
  expect(change).toHaveBeenCalledWith({ ...prefs, sound: true });
  motion.click();
  expect(change).toHaveBeenCalledWith({ ...prefs, motion: false });
  window.dispatchEvent(new Event("keydown"));
  expect(activate).not.toHaveBeenCalled();
  const toggle = document.querySelector<HTMLButtonElement>(".sound-toggle")!;
  expect(toggle.textContent).toBe("已静音");
  toggle.click();
  expect(activate).toHaveBeenCalledTimes(1);
  expect(change).toHaveBeenCalledWith({ ...prefs, sound: true });
  render(<TableSettings prefs={{ ...prefs, sound: true }} change={change} activate={activate}/>, document.body);
  window.dispatchEvent(new Event("keydown"));
  render(null, document.body);
  window.dispatchEvent(new Event("keydown"));
  expect(activate).toHaveBeenCalledTimes(2);
});
