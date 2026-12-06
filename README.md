# 俄罗斯沙块 · SANDTRIS

> 落沙、连色、消融。一个把俄罗斯方块和落沙物理揉在一起的 PWA 小游戏。

线上地址：<https://sandtris.game.slq.moe>

<p align="center">
  <img src="./docs/preview-desktop.png" alt="俄罗斯沙块桌面端：夜间主题下的游戏画面" width="880">
</p>

<p align="center">
  <img src="./docs/preview-mobile.png" alt="俄罗斯沙块移动端：白天主题下的游戏画面" width="300">
</p>

## 玩法

- 四种颜色的沙子：红、黄、蓝、绿。标准七种四格骨牌会从警戒线上方落下。
- 方块在空中时保持完整形状；触底后立刻散成沙粒，按物理规律下落、滑落。
- **当同色沙粒从左侧墙连通到右侧墙时，整片相连的沙子一起消融**。不是只消一行，而是消掉整个连通块。
- 每消融一粒沙得 **5 分**。5 秒内连续消融会累积连击，倍率最高 **×8**。
- 沙堆越过警戒线并停留超过 1 秒仍未消下去，本局结束。
- 最高分和设置保存在本机 `localStorage`。

## 操作

| 操作 | PC | 移动端 |
| --- | --- | --- |
| 开始 / 重开 | 点击“开始游戏”或 `Enter` | 点击“开始游戏” |
| 左右移动 | 按住 `←` / `→`，逐像素平滑移动 | 在游戏区域拖动 |
| 旋转 | `↑` / `W` / `X`（逆时针 `Z`） | 轻点游戏区域 |
| 立即落地 | `↓` | 向下滑动游戏区域 |
| 暂停 / 继续 | `P`，或右侧按钮 | 右侧按钮 |

右侧面板提供下一个方块、用时、分数、最高分，以及暂停 / 重开 / 设置按钮。设置里可以切换黑夜 / 白天主题、开关音效、重置最高分，并在浏览器支持时安装为 PWA。

## 特性

- **真实沙粒模拟**：每个 10 × 20 的棋盘格由 8 × 8 颗粒组成，共 12,800 个沙粒。沙粒逐像素下落、对角滑落，层层堆积。
- **响应式界面**：手机竖屏、手机横屏、平板和桌面都使用“左侧棋盘 + 右侧信息栏”的布局。
- **完整的俄罗斯方块操作**：七袋随机、旋转、墙踢、连续左右移动、硬降。
- **连击与分数反馈**：消融粒子、分数飘字、屏幕轻震、连击倍率。
- **黑白双主题**：页面、棋盘、沙粒明度和侧栏会一起切换，选择会被记住。
- **PWA**：可安装，生产构建会生成 service worker，首次加载后可完全离线游玩。
- **本地存档**：最高分、主题、音效设置都保存在本机。
- **无外部资源**：字体、图标、音效全部在本地，离线运行不依赖 CDN。

## 开发

需要 Node.js **20.19+**（Vite 8 的要求）。

```bash
npm install
npm run dev       # http://127.0.0.1:5173
npm test          # 11 个游戏逻辑单元测试
npm run build     # 类型检查 + 生产构建，输出到 dist/
npm run preview   # 本地预览生产构建，http://127.0.0.1:4173
```

生产构建会由 `vite-plugin-pwa` 生成 `manifest.webmanifest`、`sw.js` 和 Workbox 运行时。PWA 安装要求通过 HTTPS（或 localhost）访问。

## 部署

线上版本托管在 Cloudflare Workers Static Assets，域名 <https://sandtris.game.slq.moe>。

```bash
npm run cf:whoami    # 检查 Cloudflare 登录状态
npm run cf:login     # 首次使用或凭据过期时登录；远程环境加 -- --device
npm run cf:dry-run   # 构建并检查产物与 Wrangler 配置
npm run cf:deploy    # 构建并发布
```

- Worker 名称 `btrsandtris`，静态资源目录 `dist/`，Custom Domain 为
  `sandtris.game.slq.moe`，配置见 [`wrangler.jsonc`](./wrangler.jsonc)。
- `public/_headers` 会随构建复制为 `dist/_headers`，控制 `sw.js`、Manifest 和
  哈希静态资源的缓存策略，并附带基础安全响应头。
- 登录凭据保存在仓库内的 `.wrangler-home/`，该目录已被 `.gitignore` 忽略，不要提交。
- CI 中可改用 `CLOUDFLARE_API_TOKEN` 和 `CLOUDFLARE_ACCOUNT_ID` 环境变量部署。

Custom Domain 首次部署会自动创建 DNS 记录并签发证书。刚部署后如果访问出现
TLS handshake failure，通常是在等待证书签发，过几分钟再试即可。

## 技术实现

- **Vite + TypeScript**，无 UI 框架。
- 棋盘用 `Uint8Array(80 × 160)` 存放颜色，逐帧通过 `ImageData` 绘制到低分辨率 canvas，再由 CSS `image-rendering: pixelated` 放大，得到清晰、低开销的颗粒感。
- 游戏循环采用 60 Hz 固定步长；沙粒每 tick 尝试向下、再尝试左下 / 右下，底到顶扫描并交替左右方向，减少单向偏置。
- 消融检测使用 4 邻接连通块 BFS：只从左侧边界的沙粒出发，连通块接触右边界时，整块移除。
- 方块以像素为单位移动，因此符合“沙子不能整格跳”的手感；碰撞检测按 8 × 8 颗粒块进行。
- 主题色在运行时从 CSS 变量和 canvas 调色板同步；所有设置版本化存储于 `btrsandtris.settings.v1`。

## 目录

```text
.
├── index.html                 # 页面结构、PWA 元信息
├── src/
│   ├── main.ts                # 渲染循环、输入、UI、PWA 安装与持久化
│   ├── style.css              # 双主题、响应式布局、动效
│   ├── audio.ts               # Web Audio 合成音效
│   ├── storage.ts             # localStorage 设置
│   └── game/
│       ├── constants.ts       # 棋盘尺寸、物理参数、颜色
│       ├── engine.ts          # 方块、沙粒物理、消融、分数、游戏状态
│       ├── engine.test.ts     # 游戏逻辑测试
│       ├── renderer.ts        # 沙粒纹理 canvas 渲染
│       └── shapes.ts          # 七种骨牌与旋转
├── public/
│   ├── icons/                 # PWA 图标
│   └── _headers               # Cloudflare 响应头与缓存策略
├── assets/                    # 图标 SVG 源文件
├── docs/                      # README 预览图
├── scripts/wrangler.mjs       # 使用仓库内凭据目录的 Wrangler 包装器
├── vite.config.ts             # PWA manifest / service worker 配置
└── wrangler.jsonc             # Cloudflare Worker / Custom Domain 配置
```

## 灵感来源

玩法灵感来自 Markus 的 [Sandtrix](https://www.crazygames.com/game/sandtrix)（也被称为 Sandtris / Setris）。本项目是独立实现，没有使用原作的代码或素材。

## License

[MIT](./LICENSE)
