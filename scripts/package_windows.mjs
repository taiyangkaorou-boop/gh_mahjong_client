import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, unlinkSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const cli = join(root, "node_modules", "@tauri-apps", "cli", "tauri.js");
const args = [cli, "build", "--bundles", "nsis"];
const options = { cwd: root, encoding: "utf8" };
const host = execFileSync("rustc", ["-vV"], options).match(/^host: (.+)$/m)?.[1].trim();
if (process.platform !== "win32" || !host?.includes("windows")) throw new Error("请在 Windows 上构建安装包");

let config;
try {
  // The GNU WebView2 bindings import the Microsoft loader DLL; MSVC links it
  // statically. Package the architecture-matched loader from the locked crate.
  if (host.includes("windows-gnu")) {
    const arch = { x86_64: "x64", aarch64: "arm64", i686: "x86" }[host.split("-")[0]];
    if (!arch) throw new Error("不支持的 Windows 架构 " + host);
    const metadata = JSON.parse(execFileSync("cargo", ["metadata", "--locked", "--format-version", "1",
      "--filter-platform", host, "--manifest-path", "src-tauri/Cargo.toml"], { ...options, maxBuffer: 32 * 1024 * 1024 }));
    const bindings = metadata.packages.find(pkg => pkg.name === "webview2-com-sys");
    const loader = join(dirname(bindings.manifest_path), arch, "WebView2Loader.dll");
    config = join(mkdtempSync(join(tmpdir(), "gbmj-bundle-")), "windows.json");
    writeFileSync(config, JSON.stringify({ bundle: { resources: { [loader]: "WebView2Loader.dll" } } }));
    args.push("--config", config);
  }
  execFileSync(process.execPath, args, { cwd: root, stdio: "inherit" });
} finally {
  if (config) { unlinkSync(config); rmdirSync(dirname(config)); }
}
