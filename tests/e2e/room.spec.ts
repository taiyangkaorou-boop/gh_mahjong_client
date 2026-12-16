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
  await expect(page.getByRole("heading", { name: "牌室大厅" })).toBeVisible({ timeout: 15000 });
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

async function playThroughHand(pages: Page[]) {
  // Play through the real wall. Each seat can click only the actions currently shown by its client.
  await expect.poll(async () => {
    await Promise.all(pages.map(p => p.evaluate(() => {
      const actions = [...document.querySelectorAll<HTMLButtonElement>(".rack .actions button")];
      const action = actions.find(b => b.textContent === "胡") ?? actions.find(b => b.textContent !== "过")
        ?? actions.find(b => b.textContent === "过")
        ?? document.querySelector<HTMLButtonElement>(".hand button");
      action?.click();
    })));
    return pages[0].locator(".settlement").count();
  }, { intervals: [20, 35, 60], timeout: 85000 }).toBe(1);
}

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
    await playThroughHand(pages);
    await Promise.all(pages.map(async p => {
      await expect(p.locator(".settlement .score")).toHaveCount(4);
      await expect(p.locator(".notice")).toHaveCount(0);
      await expect(button(p, "准备")).toBeEnabled();
    }));
    const finalScoresAndHands = await owner.locator(".settlement .score").allTextContents();
    await button(owner, "回放本局").click();
    await expect(owner.locator(".playback")).toBeVisible();
    await expect(owner.locator(".hand button")).toHaveCount(0);
    await button(owner, "全明牌复盘").click();
    await expect(owner.locator(".hand")).toHaveCount(4);
    for (let s = 0; s < 4; s++) {
      const values = await owner.locator(".pos-" + s + " .hand [data-tile]").evaluateAll(tiles => tiles.map(tile => tile.getAttribute("data-tile")));
      expect(values).toEqual(openingHands[s]);
    }
    await button(owner, "单家视角").click();
    await button(owner, "生成分享码").click();
    const code = await owner.locator(".share-code").innerText();
    await button(owner, "收藏牌谱").click();
    await expect(button(owner, "取消收藏")).toBeVisible();
    await button(owner, "返回房间").click();
    await button(owner, "回放本局").click();
    await expect(button(owner, "取消收藏")).toBeVisible();
    await expect(button(owner, "撤销分享")).toBeVisible();
    const visitor = await enterLobby(browser);
    try {
      await button(visitor, "历史战绩").click();
      await visitor.getByLabel("分享码").fill(code);
      await button(visitor, "打开分享").click();
      await button(visitor, "全明牌复盘").click();
      await expect(visitor.locator(".hand")).toHaveCount(4);
      await expect(visitor.locator(".board")).not.toContainText("（我）");
      await button(visitor, "收藏牌谱").click();
      await expect(button(visitor, "取消收藏")).toBeVisible();
      await button(visitor, "返回战绩").click();
      await button(visitor, "我的收藏").click();
      await expect(button(visitor, "查看回放")).toBeVisible();
      await button(owner, "撤销分享").click();
      await expect(button(owner, "生成分享码")).toBeVisible();
      await button(visitor, "查看回放").click();
      await expect(visitor.getByRole("alert")).toBeVisible();
    } finally { await visitor.close(); }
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

test("friend request, invitation, isolated chat, report and room removal", async ({ browser }) => {
  const [owner, guest] = await Promise.all([enterLobby(browser), enterLobby(browser, true)]);
  try {
    await button(guest, "牌友").click();
    const account = (await guest.locator(".community > small").innerText()).match(/\d+/)![0];
    await button(owner, "牌友").click();
    const ownerName = await owner.locator(".account > b").innerText();
    await owner.getByLabel("好友 UID").fill(account);
    await button(owner, "添加好友").click();
    await button(guest, "接受").click();
    await expect(guest.locator(".social-row")).toContainText("在线");
    await button(guest, "关闭").click();
    await button(owner, "关闭").click();
    await owner.getByLabel("房间模式").selectOption("16");
    await button(owner, "创建房间").click();
    await button(owner, "坐东位").click();
    await button(owner, "牌友").click();
    await button(owner, "邀请入房").click();
    await button(owner, "关闭").click();
    await button(guest, "接受邀请").click();
    await expect(guest.getByText("好友赛 · 16 局")).toBeVisible();
    await button(guest, "坐南位").click();
    await button(owner, "聊天").click();
    await owner.getByLabel("聊天内容").fill("你好，牌友");
    await button(owner, "发送").click();
    await button(owner, "关闭").click();
    await button(guest, "聊天").click();
    await expect(guest.locator(".chat-log")).toContainText("你好，牌友");
    await button(guest, "大厅频道").click();
    await expect(guest.locator(".chat-log")).not.toContainText("你好，牌友");
    await button(guest, "房间频道").click();
    await guest.locator(".chat-log button").click();
    await guest.getByLabel("举报理由").fill("联调复核 " + account);
    await button(guest, "提交举报").click();
    await expect(guest.getByText("举报已提交，等待管理员复核")).toBeVisible();
    await button(guest, "关闭").click();
    await owner.locator(".seat-card button").filter({ hasText: "移出" }).click();
    await expect(guest.getByText("房主已将你移出房间")).toBeVisible();
    await button(guest, "排行榜").click();
    await expect(guest.locator(".rank-list")).toBeVisible();
    expect(await guest.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const gmToken = process.env.GBMJ_TEST_GM_TOKEN;
    if (gmToken && process.env.GBMJ_SERVER_URL) {
      const gm = await browser.newPage();
      try {
        await gm.goto(process.env.GBMJ_SERVER_URL + "/gm");
        await gm.getByLabel("管理令牌").fill(gmToken);
        await button(gm, "刷新数据").click();
        await gm.getByLabel("复核类型").selectOption("report");
        await expect(gm.locator("#reviews")).not.toContainText("同地址");
        const row = gm.locator("#reviews tr").filter({ hasText: "联调复核 " + account });
        await row.getByRole("button", { name: "复核" }).click();
        await gm.getByLabel("处理理由").fill("已核实测试账号");
        gm.on("dialog", dialog => dialog.accept());
        await button(gm, "封禁").click();
        await expect(owner.getByRole("heading", { name: "登录牌室" })).toBeVisible();
        await expect(owner.locator(".account > b")).toHaveCount(0);
        await expect(gm.getByText("操作已记录")).toBeVisible();
        await gm.locator("#bans tr").filter({ hasText: ownerName }).getByRole("button", { name: "管理" }).click();
        await gm.getByLabel("处理理由").fill("验证解除封禁");
        await button(gm, "解封").click();
        await expect(gm.locator("#history tr").nth(1)).toContainText("解封");
      } finally { await gm.close(); }
    }
  } finally { await Promise.all([owner.close(), guest.close()]); }
});

test("manual practice works at every AI level without enabling the auto-test player", async ({ browser }) => {
  for (const level of ["1", "2", "3"]) {
    const page = await enterLobby(browser, level === "3");
    try {
      await page.getByLabel("人机难度").selectOption(level);
      await button(page, "开始练习").click();
      await expect(page.locator(".hand button").first()).toBeEnabled();
      await expect(button(page, "手动接管")).toHaveCount(0);
      await page.locator(".hand button").first().click();
      await expect(page.locator(".majiang-table .section-title")).not.toContainText("第 1 回合");
      await expect(page.locator(".notice")).toHaveCount(0);
    } finally { await page.close(); }
  }
});

test("four humans enter a ranked match and cannot chat during play", async ({ browser }) => {
  const pages = await Promise.all([0, 1, 2, 3].map(() => enterLobby(browser)));
  try {
    await Promise.all(pages.map(async p => {
      await p.getByLabel("匹配模式").selectOption("16");
      await button(p, "开始匹配").click();
      await expect(p.locator(".competition-strip")).toContainText("计分赛 · 第 1 / 16 局");
    }));
    await button(pages[0], "聊天").click();
    await expect(pages[0].getByText("计分赛行牌期间禁止发送消息。")).toBeVisible();
    await expect(pages[0].getByLabel("聊天内容")).toHaveCount(0);
    await button(pages[0], "关闭").click();
    const seats = await Promise.all(pages.map(p => p.locator(".seat.main").getAttribute("aria-label")));
    expect(new Set(seats).size).toBe(4);
    await playThroughHand(pages);
    await Promise.all(pages.map(async p => {
      await expect(p.locator(".standings")).toContainText("累计排名 · 第 1 / 16 局");
      await expect(button(p, "退出房间")).toBeDisabled();
      await expect(button(p, "准备")).toHaveCount(0);
      await expect(p.getByText(/下一局将在.*秒后开始/)).toBeVisible();
    }));
    await pages[0].reload();
    await expect(pages[0].locator(".standings")).toContainText("累计排名 · 第 1 / 16 局");
    const winds = ["东家", "南家", "西家", "北家"];
    await Promise.all(pages.map(async (p, i) => {
      await expect(p.locator(".competition-strip")).toContainText("计分赛 · 第 2 / 16 局", { timeout: 15000 });
      await expect(p.locator(".seat.main")).toHaveAttribute("aria-label", winds[(winds.indexOf(seats[i]!) + 3) % 4]);
      await expect(p.locator(".board .hand")).toHaveCount(1);
      await expect(p.locator(".notice")).toHaveCount(0);
    }));
  } finally { await Promise.all(pages.map(p => p.close())); }
});

test("GM queue follows the last review ID and resets paging when filters change", async ({ page }) => {
  test.skip(!process.env.GBMJ_SERVER_URL || !process.env.GBMJ_TEST_GM_TOKEN, "requires GM page on the test server");
  await page.route("**/gm/api/rooms", route => route.fulfill({ json: { rooms: [] } }));
  await page.route("**/gm/api/reviews?*", route => {
    const params = new URL(route.request().url()).searchParams;
    const after = Number(params.get("after"));
    const filtered = params.get("kind") === "report";
    const reviews = Array.from({ length: filtered || after ? 1 : 100 }, (_, index) => ({
      id: after + index + 8, actor: 1, target: 2, actor_name: "甲", target_name: "乙",
      kind: filtered ? "report" : "same_ip", detail: "记录 " + (after + index + 8),
      context_id: "001234", created_at: "2026-12-01T00:00:00Z",
    }));
    return route.fulfill({ json: { reviews, more: !after && !filtered, bans: [], history: [] } });
  });
  await page.goto(process.env.GBMJ_SERVER_URL + "/gm");
  await page.getByLabel("管理令牌").fill("test-only");
  await button(page, "刷新数据").click();
  await expect(page.locator("#reviews tr")).toHaveCount(101);
  await button(page, "下一页").click();
  await expect(page.locator("#reviews")).toContainText("记录 115");
  await expect(button(page, "下一页")).toBeDisabled();
  await button(page, "上一页").click();
  await expect(page.locator("#reviews tr")).toHaveCount(101);
  await button(page, "下一页").click();
  await expect(page.locator("#reviews")).toContainText("记录 115");
  await page.getByLabel("复核类型").selectOption("report");
  await expect(page.locator("#reviews")).toContainText("玩家举报");
  await expect(page.locator("#reviews")).toContainText("记录 8");
  await expect(button(page, "上一页")).toBeDisabled();
  await button(page, "清除").click();
  await expect(page.locator("#reviews")).toBeEmpty();
  await expect(page.getByLabel("管理令牌")).toHaveValue("");
});
