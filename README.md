# 国标麻将客户端

网页版、Windows 安装版和 Android 安装版共用同一套牌桌，支持注册登录、自动人机测试、四人匹配、断线恢复、结算和本人视角回放。客户端 0.0.1 使用 Preact 11.3.0、TypeScript 5.9.3、Vite 8.4.1、Protobuf-ES 2.17.0 和 Tauri 2.13.0。[配套 Rust 服务端源码](https://github.com/taiyangkaorou-boop/gh_mahjong_server_rust/tree/2c7b28c40428f4a3a65e00890c4080a729c42b65)

## 适配提纲

1. 接入账号 HTTP 接口及 WebSocket 二进制鉴权，处理超时、重连和过期令牌。
2. 接入手动建房、加房、入座、准备、开局、退房及四人匹配。
3. 用本人快照还原牌桌，用服务端合法动作驱动出牌、吃碰杠胡和过，展示服务端结算。
4. 接入个人历史战绩与回放，还原每一帧的牌桌，支持步进、进度定位和倍速播放。
5. 在快照确认后播放动作动画与音效，保存本机偏好。
6. 分模块运行单元测试，再用四个独立浏览器会话连接真实服务端复验。

## 启动

使用 Node.js 24.23.0，在项目根目录执行以下命令。开发服务器默认将 `/v1` 和 `/ws` 代理到本机 8080 端口的 Rust 服务端。

```sh
npm ci
npm run dev
```

打开终端输出的本地地址。注册后可创建房间，将六位房间号交给其他三位玩家。入座并全部准备后由房主开局。也可以四人分别点击“开始匹配”直接进入牌桌。

使用其他后端地址时，先在 PowerShell 执行 `$env:GBMJ_SERVER_URL = "http://127.0.0.1:8083"`，或在 macOS/Linux shell 中执行 `export GBMJ_SERVER_URL=http://127.0.0.1:8083`。

Windows、macOS 和 Linux 使用相同的 `npm run build` 生成静态目录 `dist/`。部署时由同源反向代理转发 `/v1/*` 和支持 WebSocket 升级的 `/ws`。桌面参考尺寸为 1280 × 800，窄屏以 390 × 844 为回归尺寸，四家牌河与本人手牌可换行。

## 开源牌桌来源

实战和回放共用同一个四家牌桌。下列来源均固定到本次移植使用的提交，授权文件随静态站点发布。

| 来源 | 本项目使用的部分 | 授权 |
| --- | --- | --- |
| [電脳麻将 Majiang](https://github.com/kobalab/Majiang/tree/bc4fc6a14b340daa811a8c2079aaed4ae4cc5ce5) | 将 `src/html/inc/player.pug` 的四家视图和 `src/css/` 中的桌面、平板牌桌布局移植到 Preact 与 CSS，调整窄屏手牌、牌河和桌心信息 | [MIT](public/licenses/Majiang.txt) |
| [majiang-ui](https://github.com/kobalab/majiang-ui/tree/fd81f4903b29b61af0443e2440b1f22416208b5b) | 依据 `lib/mianzi.js` 移植供牌横放、加杠叠放和暗杠盖牌展示，输入改为 Rust 服务端的 `MeldView` | [MIT](public/licenses/majiang-ui.txt) |
| [Riichi Mahjong Tiles](https://github.com/FluffyStuff/riichi-mahjong-tiles/tree/26e127ba2117f45cdce5ea0225748cc0cfad3169) | 从 `Export/Regular` 选用 33 张万、条、饼和字牌图案。白板边框、牌背与八种国标花牌的文字由本项目绘制 | [CC0](public/licenses/riichi-mahjong-tiles.txt) |

入口为 `src/table/majiang_board.tsx`，布局在同目录的 `majiang_board.css`，副露与牌面分别在 `majiang_meld.tsx` 和 `mahjong_tile.tsx`。合法动作、牌局阶段、算番与结算均由国标 Rust 服务端决定。

## 协议与状态

### Windows 和 Android 安装版

两端使用 Tauri 2 打包同一份牌桌。登录页的「游戏服务器」填写 Rust 服务地址，账号、牌桌和战绩都会连接该地址。默认值为本机 AI 练习服务 `http://127.0.0.1:8083`。网页版继续使用同源代理。

- Windows 在开着练习服的电脑上使用默认地址即可。登录后点「自动人机测试」，服务端立即开桌，另外三家由服务端操控，自己的位置默认代打，可点「手动接管」或「恢复自动」。四家只从合法动作里按胡、杠、碰、吃选取；没有这些动作时优先摸切，吃碰后没有摸牌则打第一张合法弃牌。响应窗口没有可选声明时点过。
- Android 用 USB 调试连接这台电脑时，在电脑执行 `adb -d reverse tcp:8083 tcp:8083`，手机即可使用相同的默认地址。使用网络部署时填写手机可访问的服务器地址。Android 17 连接局域网时需要允许「附近设备」权限。公网部署使用 HTTPS，客户端会对应使用 WSS。
- 切到后台再返回正在进行的对局时，客户端重新请求权威快照，等待同步完成后恢复操作。

安装 Node.js 24、Rust 和平台工具链后，可在仓库根目录复现构建。Windows 使用 `npm ci`、`npm run package:windows`。Android 需要 JDK、Android SDK/NDK 与 Rust 的 `aarch64-linux-android` 和 `x86_64-linux-android` 两个目标，运行 `npm run tauri -- android build --apk --target aarch64 x86_64`。发布的 APK 需使用自己的密钥通过 Android Build Tools 的 `apksigner` 签名。提交的 Gradle 工程包含本项目的图标和 Android 权限配置。[Tauri 构建环境](https://v2.tauri.app/start/prerequisites/)

在已安装客户端的 Android 15 或更新设备上，打开登录页后执行 `node --test tests/android/window_insets.mjs`，可检查牌桌窗口是否避开系统状态栏和导航栏。连接多台设备时，用 `ANDROID_SERIAL` 指定测试设备。

### 诊断日志

打开「牌桌设置」可选最低日志等级并导出 JSON Lines 文件。默认是 `info`。定位断线或牌面恢复问题，可先调为 `trace`，复现后点「导出诊断日志」，并记下时间和房间号。

| 等级 | 记录内容 |
| --- | --- |
| trace | 收包序号、消息类型、回合和快照应用 |
| info | 启动、切回前台、连接状态、进房、发牌与结算 |
| warning | 重连尝试、登录过期、服务端拒绝操作 |
| error | 请求或解码失败、重连耗尽、未处理的异步错误 |
| fatal | 未捕获的页面运行异常、原生 Rust panic |

安装版按行写入应用日志目录，保留当前文件及上一个轮换文件，每份约 1 MiB。网页版在本机保存最近 500 条。日志字段采用白名单，仅记录排查所需的标识、状态和数值，排除密码、令牌、请求体与手牌。导出操作由用户选择目标位置。

### 牌桌同步

- `proto/gbmj.proto` 与配套 Rust 服务端同名文件一致。自动人机入口使用新增的 C2S_PRACTICE_START（53），需要运行包含此命令的服务端。更新协议后运行 `npm run proto`，生成的 TypeScript 位于 `src/network/generated/`。
- 每个 WebSocket 二进制消息承载一个 Envelope。首包发送 `C2S_AUTH`。浏览器自动响应服务端 WebSocket Ping。令牌保存在当前标签页的 sessionStorage 中。
- 认证后，服务端会推送所属房间。如果房间正在对局且本人已入座，立即发 `C2S_GAME_SYNC`。发牌、局内事件和动作提交也会触发同步，同一时间只保留一个在途快照请求。
- 广播的 `seq` 可以连续为零。同一连接内按到达顺序接收广播，按请求序号匹配快照，按房号、本人座位及 `turn_id` 校验后整体替换牌面。同一回合可以有多条事件。重连时清除旧连接回调、计时器和操作权限。
- 手牌按钮绑定当前快照的具体弃牌候选，吃牌保留每个候选的 `chi_mid`。提交与下次快照之间锁住操作。响应窗口内点“过”后主动同步，快照能确认本人已作答，即使其余三家还在等待。
- 退房请求在等待阶段成功时没有独立回包。客户端随后发送取消匹配请求确认成员状态。该版本服务端会拒绝仍属于房间的玩家取消匹配，已离房玩家则收到 `queued=false`。
- 结算页按服务端的和牌类型、番种、分数和终局手牌展示。对手暗杠按快照显示类型。听牌提示待服务端提供相应字段后接入。

## 战绩、回放与牌桌设置

在大厅点击“历史战绩”可查看本人最近 100 局。在房间结算后点击“回放本局”可直接查看刚结束的对局。若服务端还在写入回放，页面会提示重试。

- 客户端以 Bearer 令牌读取 `GET /v1/matches` 和 `GET /v1/replays/{match_id}`。回放解码器复用实时对局的 Envelope 协议。播放器按数组顺序还原牌面，按 `at_ms` 的间隔播放。可以拖动进度、前后步进、暂停或选择 0.5、1、2、4 倍速。
- 回放中的吃、碰和明杠会从供牌方牌河取回对应弃牌。加杠先进入抢杠响应窗口，收到补牌或补花时才把碰升级为杠。结算使用服务端保存的四家手牌和得分。
- 在“回放视角”中选择东、南、西、北家，可以在同一帧查看该座位当时的手牌和摸打。首次切到某家时暂停并通过 `?seat=0..3` 加载，返回已看过的座位会使用本次打开的回放缓存。新牌谱会标出庄家的开局进张；切到暗杠者可以看到实际杠牌和杠后的手牌。
- 旧牌谱会继续使用原有四份座位记录。早期版本没有记录暗杠牌值；当有多种可能时，界面保留确定的牌面并显示待确认张数。
- “牌桌设置”可调节操作音效、音量和动作动画。音效默认关闭，采用 Web Audio 合成。偏好保存在当前浏览器的 localStorage 中。系统启用减少动态效果时，动作以静态文字呈现。
- 实时动作先等待权威快照确认，再按收包顺序播放。断线、换房和结算会清理旧动画与音效。关闭回放或返回实时牌桌时，取消回放请求和播放定时器。

## 验证

```sh
npm test
npm run build
```

定向运行示例为 `npm test -- tests/table_state.test.ts`。浏览器联调会在目标服务端注册测试账号并产生对局记录，使用已连接专用 PostgreSQL 测试库的 Rust 实例。通过 `GBMJ_SERVER_URL` 指向该实例后运行以下命令。

```sh
npx playwright install chromium
npm run test:e2e
```

也可设置 `GBMJ_BROWSER_CHANNEL=chrome` 使用本机 Chrome。联调覆盖手动房四人入座至结算、页面刷新、WebSocket 中断后自动恢复、退房、取消匹配和自动匹配。结算后从房间与大厅分别读取真实回放，核对开局手牌、四家终局手牌和得分，并验证设置刷新后仍然生效。
