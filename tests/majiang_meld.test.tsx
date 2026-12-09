// @vitest-environment jsdom
import { create } from "@bufbuild/protobuf";
import { render } from "preact";
import { afterEach, expect, it } from "vitest";
import { ActionType as A, MeldViewSchema } from "../src/network/generated/gbmj_pb";
import { Meld } from "../src/table/majiang_meld";
import { faceImage, Tile } from "../src/table/mahjong_tile";

function show(type: A, offer: number, ...tiles: number[]) {
  render(<Meld meld={create(MeldViewSchema, { type, offer, tiles: Uint8Array.from(tiles) })}/>, document.body);
  return document.querySelector(".mianzi")!;
}
afterEach(() => render(null, document.body));
it("maps the three GBMJ suits and all seven honors, and labels flowers and unknown values", () => {
  expect([17,41,49,65,66,67,68,81,82,83,97,255].map(faceImage))
    .toEqual(["Man1","Sou9","Pin1","Ton","Nan","Shaa","Pei","Chun","Hatsu",undefined,undefined,undefined]);
  render(<><Tile value={83}/><Tile value={97}/><Tile value={255}/></>, document.body);
  expect(document.querySelectorAll("[role=img]")).toHaveLength(3);
  expect(document.querySelector("[aria-label=白] .white-dragon")).toBeTruthy();
  expect(document.querySelector("[aria-label=梅]")?.textContent).toBe("梅");
  expect(document.querySelector("[aria-label=未知牌]")).toBeTruthy();
});
it("moves the offered chi tile to the left while retaining the remaining sequence", () => {
  const group = show(A.ACT_CHI, 2, 17,18,19);
  expect(group.querySelector(".rotate .tile")?.getAttribute("data-tile")).toBe("18");
  expect([...group.querySelectorAll(".tile")].map(t => t.getAttribute("data-tile"))).toEqual(["18","17","19"]);
});
it("rotates the discard towards its source and stacks an added kong on that tile", () => {
  for (const [type, offer, index] of [[A.ACT_PENG,1,0],[A.ACT_PENG,2,1],[A.ACT_PENG,3,2],
    [A.ACT_GANG_MING,3,3],[A.ACT_GANG_JIA,6,1]] as const) {
    const group = show(type, offer, ...Array(type === A.ACT_PENG ? 3 : 4).fill(17));
    expect(group.children[index].classList.contains("rotate")).toBe(true);
    expect(group.querySelectorAll(".rotate .tile")).toHaveLength(type === A.ACT_GANG_JIA ? 2 : 1);
  }
});
it("reveals only the supplied concealed kong faces and handles missing source information", () => {
  const hidden = show(A.ACT_GANG_AN, 0);
  expect(hidden.querySelectorAll("img")).toHaveLength(0);
  expect(hidden.querySelectorAll(".tile-back")).toHaveLength(4);
  const own = show(A.ACT_GANG_AN, 0,17,17,17,17);
  expect(own.querySelectorAll(".tile")).toHaveLength(2);
  expect(show(A.ACT_PENG,0,17,17,17).querySelector(".rotate")).toBeNull();
});
