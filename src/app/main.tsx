import { render } from "preact";
import { Session } from "../network/session";
import { TableState } from "../state/table_state";
import { ClientApp } from "./client_app";
import { AnimationQueue } from "../animation/animation_queue";
import { readPreferences, savePreferences, TableAudio } from "../audio/table_audio";
import type { TablePreferences } from "../audio/table_audio";
import { TableSettings } from "./table_settings";
import { applyAppearance, readAppearance } from "./table_theme";
import "./table.css";
import { logEvent } from "../diagnostics/client_log";

const root = document.querySelector<HTMLElement>("#app")!;
const TOKEN_KEY = "gbmj.session";
let prefs = readPreferences();
const audio = new TableAudio();
const queue: AnimationQueue = new AnimationQueue(refresh, event => audio.play(event, prefs), () => audio.silence(), () => model.seat);
const activateAudio = () => audio.unlock();
function updatePreferences(next: TablePreferences) {
  const turnedOn = !prefs.sound && next.sound && next.volume > 0;
  prefs = next;
  savePreferences(prefs);
  if (turnedOn) audio.preview(prefs);
  else if (prefs.sound && prefs.volume) audio.unlock();
  else audio.silence();
  refresh();
}
const network = new Session((status, reason) => {
  if (status === "expired") sessionStorage.removeItem(TOKEN_KEY);
  if (status === "expired") audio.dispose();
  else if (status === "idle") audio.silence();
  model.connectionChanged(status, reason);
}, frame => model.receive(frame));
const model: TableState = new TableState(network, refresh, () => performance.now(), queue);

function refresh() {
  render(<ClientApp model={model} token={sessionStorage.getItem(TOKEN_KEY) ?? ""}
    settings={<TableSettings prefs={prefs} change={updatePreferences} activate={activateAudio}/>}
    effects={{ cue: queue.current, motion: prefs.motion, clear: () => queue.reset() }} login={token => {
    sessionStorage.setItem(TOKEN_KEY, token);
    network.start(token);
  }} logout={() => {
    sessionStorage.removeItem(TOKEN_KEY);
    audio.dispose();
    network.stop();
  }} retry={restore}/>, root);
}
function restore() {
  const token = sessionStorage.getItem(TOKEN_KEY);
  if (token) network.start(token);
  else refresh();
}
function dispose() {
  network.stop();
  audio.dispose();
  render(null, root);
}
window.addEventListener("pagehide", dispose);
function resume(event: PageTransitionEvent) { if (event.persisted) restore(); }
window.addEventListener("pageshow", resume);
function foreground() {
  if (document.visibilityState !== "visible") return;
  logEvent("info","app.resume");
  if (network.status === "failed" && sessionStorage.getItem(TOKEN_KEY)) restore();
  else model.resume();
}
const runtimeError = (e: ErrorEvent) => logEvent("fatal","app.unhandled_error",{ line: e.lineno, column: e.colno });
const rejected = () => logEvent("error","app.unhandled_rejection");
window.addEventListener("error", runtimeError);
window.addEventListener("unhandledrejection", rejected);
document.addEventListener("visibilitychange", foreground);
if (import.meta.hot) import.meta.hot.dispose(() => {
  window.removeEventListener("pagehide", dispose);
  window.removeEventListener("pageshow", resume);
  window.removeEventListener("error", runtimeError);
  window.removeEventListener("unhandledrejection", rejected);
  document.removeEventListener("visibilitychange", foreground);
  dispose();
});
logEvent("info","app.start");
applyAppearance(readAppearance());
restore();
