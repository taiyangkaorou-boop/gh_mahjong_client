import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { Browser, Page, WebSocketRoute } from "@playwright/test";

async function enterLobby(browser: Browser, mobile = false) {
  const page = await browser.newPage({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 } });
  await page.goto("/");
  await page.getByRole("button", { name: "创建新账号" }).click();
  await page.getByLabel("账号", { exact: true }).fill("m" + randomUUID().replaceAll("-", "").slice(0, 14));
  await page.getByLabel("密码", { exact: true }).fill("Mahjong_test1");
  await page.getByRole("button", { name: "注册并登录" }).click();
  await expect(page.getByRole("heading", { name: "牌室大厅" })).toBeVisible();
  return page;
}
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

test("one-click practice deals to three bots, permits manual takeover and settles automatically", async ({ browser }) => {
  const page = await enterLobby(browser);
  try {
    await button(page, "自动人机测试").click();
    await expect(page.locator(".board .player strong").filter({ hasText: "电脑" })).toHaveCount(3);
    await button(page, "手动接管").click();
    await expect(button(page, "恢复自动")).toBeVisible();
    await page.reload();
    await expect(button(page, "手动接管")).toBeVisible();
    await expect(page.locator(".settlement .score")).toHaveCount(4, { timeout: 100000 });
    await button(page, "退出房间").click();
    await expect(button(page, "自动人机测试")).toBeEnabled();
  } finally {
    await page.close();
  }
});
const handValues = (page: Page) => page.locator(".hand [data-tile]").evaluateAll(tiles =>
  tiles.map(tile => tile.getAttribute("data-tile")));

test("manual room, seating, ready, four-player actions, reconnect and settlement", async ({ browser }) => {
  const pages = await Promise.all([0, 1, 2, 3].map(i => enterLobby(browser, i === 3)));
  try {
    const [owner, ...guests] = pages;
    await button(owner, "创建房间").click();
    const heading = owner.getByRole("heading", { name: /^房间 \d{6}$/ });
    const id = (await heading.innerText()).slice(-6);
    await Promise.all(guests.map(async p => {
      await p.getByLabel("房间号").fill(id);
      await button(p, "加入房间").click();
    }));
    await Promise.all(pages.map(async (p, i) => {
      await button(p, "坐" + "东南西北"[i] + "位").click();
      await button(p, "准备").click();
    }));
    await button(owner, "开局").click();
    await Promise.all(pages.map(p => expect(p.locator(".hand .tile").first()).toBeVisible()));
    const openingHands = await Promise.all(pages.map(handValues));
    const north = pages[3];
    const hand = await handValues(north);
    expect(hand).toHaveLength(13);
    await expect.poll(() => north.locator(".hand img").evaluateAll(faces =>
      faces.length > 0 && faces.every(face => (face as HTMLImageElement).naturalWidth > 0))).toBe(true);
    for (const p of [owner, north]) {
      expect(await p.locator(".board").evaluate(board => {
        const bounds = board.getBoundingClientRect();
        const nameplate = board.querySelector(".main .player")!.getBoundingClientRect();
        return [...board.querySelectorAll(".hand .tile")].every(tile => {
          const face = tile.getBoundingClientRect();
          return face.width > 0 && face.top >= nameplate.bottom && face.bottom <= bounds.bottom
            && face.left >= bounds.left && face.right <= bounds.right;
        });
      })).toBe(true);
    }
    const connections: { client: WebSocketRoute; upstream: WebSocketRoute }[] = [];
    await north.routeWebSocket(url => url.pathname === "/ws", client => {
      const upstream = client.connectToServer();
      connections.push({ client, upstream });
    });
    await north.reload();
    await expect.poll(() => handValues(north)).toEqual(hand);
    // Close both ends of the proxy so the browser and the real server observe a disconnect.
    await Promise.all([connections[0].upstream.close(), connections[0].client.close()]);
    await expect.poll(() => connections.length).toBe(2);
    await expect.poll(() => handValues(north)).toEqual(hand);
    expect(await north.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await owner.locator(".hand button").first().click();
    await Promise.all(guests.map(p => button(p, "过").click()));
    // Play through the real wall. Each seat can click only the actions currently shown by its client.
    await expect.poll(async () => {
      await Promise.all(pages.map(p => p.evaluate(() => {
        const actions = [...document.querySelectorAll<HTMLButtonElement>(".rack .actions button")];
        const action = actions.find(b => b.textContent === "胡") ?? actions.find(b => b.textContent !== "过")
          ?? actions.find(b => b.textContent === "过")
          ?? document.querySelector<HTMLButtonElement>(".hand button");
        action?.click();
      })));
      return owner.locator(".settlement").count();
    }, { intervals: [20, 35, 60], timeout: 85000 }).toBe(1);
    await Promise.all(pages.map(async p => {
      await expect(p.locator(".settlement .score")).toHaveCount(4);
      await expect(p.locator(".notice")).toHaveCount(0);
      await expect(button(p, "准备")).toBeEnabled();
    }));
    const finalScoresAndHands = await owner.locator(".settlement .score").allTextContents();
    await button(owner, "回放本局").click();
    await expect(owner.locator(".playback")).toBeVisible();
    await expect(owner.locator(".hand button")).toHaveCount(0);
    for (const seat of [1, 2, 3, 0]) {
      await owner.getByLabel("回放视角").selectOption(String(seat));
      await expect.poll(() => handValues(owner)).toEqual(openingHands[seat]);
      await expect(owner.getByLabel("回放进度")).toHaveValue("0");
    }
    await button(owner, "下一帧").click();
    await button(owner, "上一帧").click();
    await owner.getByLabel("播放速度").selectOption("4");
    await button(owner, "播放").click();
    await button(owner, "暂停").click();
    await button(owner, "跳至结算").click();
    await expect(owner.locator(".settlement .score")).toHaveText(finalScoresAndHands);
    await button(owner, "返回房间").click();
    await expect(button(owner, "准备")).toBeVisible();
    await button(north, "退出房间").click();
    await expect(north.getByRole("heading", { name: "牌室大厅" })).toBeVisible();
    await button(north, "历史战绩").click();
    await button(north, "查看回放").click();
    await expect.poll(() => handValues(north)).toEqual(hand);
    await north.getByLabel("回放进度").focus();
    await north.keyboard.press("End");
    await expect(north.locator(".settlement .score")).toHaveText(finalScoresAndHands);
    expect(await north.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await button(north, "返回战绩").click();
    await button(north, "返回大厅").click();
  } finally { await Promise.all(pages.map(p => p.close())); }
});

test("local sound, volume and animation settings survive reload", async ({ page }) => {
  await page.goto("/");
  await page.getByText("牌桌设置", { exact: true }).click();
  await page.getByLabel("操作音效").check();
  await page.getByLabel("动作动画").uncheck();
  await page.getByRole("slider", { name: "音量" }).focus();
  await page.keyboard.press("Home");
  await page.reload();
  await page.getByText("牌桌设置", { exact: true }).click();
  await expect(page.getByLabel("操作音效")).toBeChecked();
  await expect(page.getByLabel("动作动画")).not.toBeChecked();
  await expect(page.getByRole("slider", { name: "音量" })).toHaveValue("0");
});

test("queue cancellation and automatic deal when four users match", async ({ browser }) => {
  const pages = await Promise.all([0, 1, 2, 3].map(() => enterLobby(browser)));
  try {
    await button(pages[0], "开始匹配").click();
    await button(pages[0], "取消匹配").click();
    await expect(button(pages[0], "创建房间")).toBeEnabled();
    await Promise.all(pages.map(p => button(p, "开始匹配").click()));
    await Promise.all(pages.map(p => expect(p.locator(".hand .tile").first()).toBeVisible()));
    const rooms = await Promise.all(pages.map(p => p.getByRole("heading", { name: /^房间 \d{6}$/ }).innerText()));
    expect(new Set(rooms).size).toBe(1);
  } finally { await Promise.all(pages.map(p => p.close())); }
});
