// @vitest-environment jsdom
import { render } from "preact";
import { act } from "preact/test-utils";
import { afterEach, expect, it, vi } from "vitest";
import { create } from "@bufbuild/protobuf";
import { S2CDealSchema, S2CSettleSchema } from "../src/network/generated/gbmj_pb";
import { loadHistory, loadReplay } from "../src/replay/match_history";
import { ReplayArchive } from "../src/replay/replay_archive";

vi.mock("../src/replay/match_history", () => ({ loadHistory: vi.fn(), loadReplay: vi.fn() }));
afterEach(() => { render(null, document.body); vi.resetAllMocks(); });
const row = { match_id: "m", room_id: "000001", seat: 0, hu_kind: 0, score: 0, fan: 0 };
const button = (name: string) => [...document.querySelectorAll("button")].find(b => b.textContent === name)!;
it("opens history in server order and steps to settlement without live action buttons", async () => {
  vi.mocked(loadHistory).mockResolvedValue([row]);
  vi.mocked(loadReplay).mockResolvedValue([
    { atMs: 0, body: create(S2CDealSchema, { hand: Uint8Array.of(17), wind: 65 }) },
    { atMs: 4000, body: create(S2CSettleSchema, { scores: [0,0,0,0], hands: Uint8Array.of(17,255,255,255,255) }) },
  ]);
  await act(async () => { render(<ReplayArchive back="返回大厅" token="t" close={vi.fn()}/>, document.body); });
  await vi.waitFor(() => expect(button("查看回放")).toBeDefined());
  await act(async () => { button("查看回放").click(); });
  await vi.waitFor(() => expect(button("下一帧")).toBeDefined());
  expect(document.querySelector(".hand button")).toBeNull();
  await act(async () => { button("下一帧").click(); });
  expect(document.querySelectorAll(".score")).toHaveLength(4);
  await act(async () => { button("上一帧").click(); });
  expect(document.querySelector(".settlement")).toBeNull();
  await act(async () => { button("返回战绩").click(); });
  await vi.waitFor(() => expect(button("查看回放")).toBeDefined());
});
it("offers retry on delayed persistence and aborts an in-flight request on exit", async () => {
  vi.mocked(loadReplay).mockRejectedValueOnce(new Error("尚未就绪")).mockReturnValue(new Promise(() => {}));
  await act(async () => { render(<ReplayArchive initial={row} back="返回房间" token="t" close={vi.fn()}/>, document.body); });
  await vi.waitFor(() => expect(document.querySelector("[role=alert]")?.textContent).toBe("尚未就绪"));
  await act(async () => { button("重试").click(); });
  const signal = vi.mocked(loadReplay).mock.calls[1][2];
  render(null, document.body);
  expect(signal.aborted).toBe(true);
});
