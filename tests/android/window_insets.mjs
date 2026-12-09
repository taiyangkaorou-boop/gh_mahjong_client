import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import test from "node:test";

const tool = process.platform === "win32" ? "adb.exe" : "adb";
const adb = process.env.ANDROID_HOME ? join(process.env.ANDROID_HOME, "platform-tools", tool) : tool;
const shell = (...args) => execFileSync(adb, ["shell", ...args], { encoding: "utf8", timeout: 30000 });

// Run on an unlocked Android 15+ device with GBMahjong's login page visible.
test("the installed WebView stays inside the visible Android system bars", () => {
  const dump = `/data/local/tmp/gbmj-layout-${process.pid}.xml`;
  let hierarchy;
  try {
    shell("uiautomator", "dump", dump);
    hierarchy = shell("cat", dump);
  } finally {
    shell("rm", "-f", dump);
  }
  const node = hierarchy.match(/<node\b[^>]*class="android\.webkit\.WebView"[^>]*package="org\.gbmahjong\.client"[^>]*>/)?.[0];
  assert.ok(node, "Open the installed client's login page");
  const numbers = rect => rect.match(/-?\d+/g).map(Number);
  const [left, top, right, bottom] = numbers(node.match(/bounds="([^"]+)"/)[1]);
  assert.ok(right > left && bottom > top);
  const displays = shell("dumpsys", "window", "displays");
  const bars = [...displays.matchAll(/type=(statusBars|navigationBars) frame=(\[[^\]]+\]\[[^\]]+\]) visible=true/g)];
  assert.ok(bars.length, "The test requires visible system bars");
  for (const [, name, rect] of bars) {
    const [x1, y1, x2, y2] = numbers(rect);
    assert.ok(right <= x1 || left >= x2 || bottom <= y1 || top >= y2, `WebView overlaps ${name} ${rect}`);
  }
});
