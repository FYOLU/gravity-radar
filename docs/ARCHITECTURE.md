# Gravity 架构与验收记录

> **0.2.0 · DSH 原生侧边栏面板**：`src-client/` 的 Client 插件向 `sidebar.panellist` 注册 **Gravity** 入口、向 `main` 注册 `gravity-radar` 面板。面板在 Shadow DOM 里渲染复用同一套 React 前端，并通过 DSH 自己的 Connection 上的精确 fetch 路由 `/api/gravity/*`（`src-host/embedded-api.ts`）直接读写 `GravityEngine`。不再自动打开浏览器；**`/gravity` 也变成客户端命令**（`ctx.commandUi` 的 action → `ctx.layout.selectPanel('gravity-radar')`），不再依赖 Host 的命令注册时序。下面的宿主服务/独立页面描述仍然成立，只是不再是默认入口。

> **0.2.1 · DSH 版本兼容**：`engines.dsh` 为 `>=0.3.0-rc.1`（DSH 的 semver 用 includePrerelease 匹配，覆盖 0.3.0-rc.1 起的预发布与正式版）；在 DSH Desktop 0.4.0-rc.1 上实测加载与星图正常。`DshAdapter` 的 `dshVersion` 不再硬编码，改为读取 `profileContext.runtimeVersion`。

## 1. 形态与进程边界

```text
┌──────────────────────────── DSH Host 进程（Desktop 0.4.0-rc.1）───────────────────────────┐
│  Gravity bundle · Host half（src-host/index.ts → dist/host/index.js）                      │
│                                                                                           │
│   ctx.systemPrompt.assemble({}) ─┐                                                        │
│   ctx.pluginManager.listBundles ─┼─▶ DshAdapter ─┐                                        │
│   ctx.pluginManager.setBundleEnabled（带 HMR 事务边界）                                     │
│                                                  ├─▶ GravityEngine ◀─ pluginManager / Mock │
│                                MockAdapter ──────┘        │                               │
│                                                           ▼                               │
│                                   127.0.0.1 HTTP + WebSocket（随机或配置端口）              │
└───────────────────────────────────────────────┬───────────────────────────────────────────┘
                                                │ 一次性令牌 → HttpOnly 会话 Cookie
                                                ▼
                               默认浏览器：React SPA（web-dist/）
```

- **真实模式的本地服务必须内嵌在 DSH Host 插件里**：外部进程既读不到 `systemPrompt.assemble()` 的实时结果，也无法复用 DSH 的写入锁 / HMR 协调与崩溃恢复语义。
- **CLI**（`dist/cli.js`）有两个职责：`--mock` 时用 `MockAdapter` 拉起完整服务；无 `--mock` 时读取 `~/.dsh/gravity/runtime.json`，探测存活后打开已运行的实时桥接。检测到有效 DSH profile 但没有桥接时给出明确指引，不擅自修改 profile；没有有效 profile 时自动回退 Mock。
- **侧边栏面板（0.2.0 默认入口）**：Client 插件 `src-client/index.tsx` 注册 `sidebar.panellist`（id `gravity-radar`，label `Gravity`）与 `main`（key `gravity-radar`）。面板经 `ctx.connection.fetch.register` 的 `/api/gravity/{state,stage/stage/mode,...}` 读取 `GravityEngine`，约 2s 轮询 `/api/gravity/state`；`/gravity` 是客户端 `ctx.commandUi` action，调用 `ctx.layout.selectPanel('gravity-radar')`。禁用/卸载 bundle 时槽位与路由都随之撤销。
- **旧版浏览器入口保留但默认不弹**：`openOnFirstRun` 不再生效，`autoOpen` 默认 `false`；显式设 `autoOpen: true` 才会把带一次性令牌的 `launchUrl` 交给默认浏览器。独立 CLI 仍可 `node ./bin/gravity.mjs` 打开已运行的环回服务。
- Host 启动服务时使用 HMR 的 `executing.exit()` 让 HTTP server 及请求回调脱离挂载 Gravity 时的 HMR 事务 AsyncLocalStorage 上下文；`DshAdapter` 调用 `setBundleEnabled` 时也做同样的上下文隔离。否则 DSH 0.4.0-rc.1 的 `hmr.runExclusive` 会把来自 Gravity 的调用识别为嵌套事务并返回 `HMR transactions cannot be nested`。这是本机真实联调发现并修复的关键缺陷，测试见 `tests/dsh-adapter.test.ts` 与真实 DSH 验收。

## 2. 模块

| 路径 | 职责 |
|---|---|
| `src-core/types.ts` | `PluginNode`、`ToolSpec`、`ConflictEdge`、`Suggestion`、`GravityState`、能力、健康状态与分类色盘 |
| `src-core/token.ts` | DSH 同口径固定密度估算（4 字符/token + 块/结构开销）、按需 stub、格式工具 |
| `src-core/mock-data.ts` | 16 个拟真插件种子（提示词、规则、工具 Schema、触发词与拦截声明） |
| `src-core/conflicts.ts` | 加权文档、TF-IDF 余弦 + top-term Jaccard、证据关键词、硬冲突（同名工具/重复拦截/显式不兼容） |
| `src-core/suggestions.ts` | 根据冲突与工具/提示词密度给出最多 4 条减负建议，仅生成建议不写盘 |
| `src-core/engine.ts` | 沙盒覆盖层、预览差异、总览计算、应用与回滚、journal 持久化、事件广播 |
| `src-core/adapters/mock.ts` | 完整演示适配器：能力全开；状态临时文件 + rename 原子写入；备份 `mock-state.json` |
| `src-core/adapters/dsh.ts` | 真实适配器：清单、装配读取、归属推断、备份 profile 文件、调用 `pluginManager`；按真实能力降级 |
| `src-server/server.ts` | 本地 HTTP/WS、令牌交换、Cookie、Origin/Host 校验、REST、静态资源、CSP、描述文件 |
| `src-server/cli.ts` | 参数解析、Mock/实时模式选择、浏览器打开、信号退出 |
| `src-host/index.ts` | DSH `apply(ctx, config)` 入口；启动内嵌服务、经 `ctx.connection.fetch` 注册 `/api/gravity/*` 面板路由，并在 dispose 时关闭 |
| `src-host/embedded-api.ts` | 侧边栏面板的 `/api/gravity/*` 精确 fetch 路由（state / stage / apply / rollback / refresh） |
| `src-client/index.tsx` | DSH Client 插件入口：`sidebar.panellist` 图标、`main` 面板、Shadow DOM 挂载、`/gravity` 客户端命令 |
| `src/` | 前端；`Orrery.tsx` 用单个 rAF 同时驱动物理、镜头、涟漪与流动光点；`PlanetGlyph.tsx` 纯 SVG 天体 |
| `tests/` | Vitest 30 例：核心、服务鉴权/WS、DshAdapter 契约与 `/api/gravity` 面板路由 |
| `scripts/` | 构建、开发服务、无头浏览器验收与素材渲染 |

## 3. PluginAdapter 契约

```ts
interface PluginAdapter {
  readonly kind: 'mock' | 'dsh'
  capabilities(): AdapterCapabilities
  snapshot(): Promise<AdapterSnapshot>
  apply(operations: StageOperation[], context: { backupDir?: string }): Promise<ApplyResult>
  rollback(previous: StageOperation[], context: { backupDir?: string }): Promise<ApplyResult>
  close?(): Promise<void>
}
```

`GravityEngine` 拥有所有跨适配器的策略：暂存、预览差额、冲突与建议计算、journal、回滚栈。适配器只回答“现在是什么”和“执行这些已确认操作，真实结果是什么”。`ApplyResult.application` 透传真实状态（`applied | restart-required | partial | failed`）；前端不会把 `restart-required` 显示成已热生效。

## 4. 视觉实现要点

- **Canvas 底层**：`DeepSpaceCanvas.tsx` 自绘深空渐变、冷/暖雾光、约 130–230 颗低亮度星点与细尘，按 DPR ≤ 2.4 设置实际像素，鼠标视差（reduced-motion 关闭）。星星只在首次挂载按固定种子生成，不抖动布局。
- **SVG 核心层**：以 `(cx+view.x, cy+view.y) scale(view.scale)` 变换；轨道半径 `R = clamp(min(0.355h, 0.31w), 180, 450)`，三轨 `0.55R / 0.78R / R`。
- **行星**：半径 `8.5 + 0.45·sqrt(totalTokens)` 夹紧 11–29px；朝恒星方向偏移的径向渐变 + 对侧暗部遮罩；0.75–1.3px 大气 Rim；裁剪到球体的三条低透明气态带。工具 ≥ 4 或总 Token ≥ 1200 时佩戴倾斜 -24° 的椭圆环，环的后半在球后、前半经下半裁切叠在球前。卫星数 >5 时显示 4 颗 + `+N` 胶囊。
- **轨道标签**：根据同轨行星的等距槽位，动态选取最接近左上方的空隙中心，随整体公转一起移动，以低透明暗玻璃底承托；行星密集时仍可能与天体边缘相接，可随时用顶栏「轨道标签」关闭。
- **冲突弧**：二次贝塞尔向外弓起；硬冲突珊瑚红实线（不画闪电），软重叠琥珀虚线 + 逐边累计流动时间的微光点。胶囊位于弧中点向恒星内收 15px 处，位于所有行星之上并接收点击。仅常驻内轨的插件参与竞争计算。
- **动效物理**：切轨时槽位角与半径分别由临界阻尼弹簧追踪 → 行星沿弧线滑移到新轨道；Star 色温在压力区间内对三档色盘做连续插值（不硬切）。每次状态导致的行星占用变化都会生成恒星双涟漪及 `+/− tokens` 气泡。`prefers-reduced-motion` 时共享公转速度、涟漪/气泡寿命停止/关闭，回归静态。
- **镜头**：搜索选中后以 1.42× 跟随并锁定目标行星；滚轮以光标为锚点缩放（0.62–2.5×）；空白拖拽平移、双击空白或控制坞按钮指数回中；筛选/切回星图自动复位。

## 5. 真实 DshAdapter 细节

1. **装配**：`systemPrompt.assemble({})` 返回 `sections / contexts / tools`（`tools` 含原生 `deferLoading` 标记）。失败时降级为 `sections: []` + `ctx.tools.getAll()` 并加说明。
2. **归属推断**：
   - 先按第一方模块名 → 工具名映射（`dsh-tool-bash`、`dsh-tool-web`、`dsh-tool-agent-team` 等 30 余条）；
   - 对未归属工具，解析对应 row 的包目录（`createRequire` 从 profile 与安装目录定位），在限定预算（≤36 文件、≤500KB/文件、仅 `lib/dist/src/build/esm/cjs` 及 main）内搜索引号包围的工具名；
   - 再把 `tool:<name>` 指引节归给该工具所属 bundle；其余提示词、上下文与运行时快照进入 `core:unattributed`；
   - 包名 slug 做最后兜底。所有结果标 `attribution: "inferred"`，并在 notes 报告 `已归属/总工具`。
3. **窗口**：优先当前 `agents.list()` + `tokenMeter.contextPressure().contextWindow`；其次尝试 `llm.resolveModelInfo()`；仍无则默认 `128000` 并加说明。本机实际解析到 `1.0M`。
4. **写入**：
   - `apply` 在循环前一次性备份 profile 的 `package.json`、`cordis.patch.yml`、`pnpm-lock.yaml` 及 home 覆盖（若存在），写 `backup-manifest.json`；
   - 每个 op 只接受整 bundle 切 `core`/`dormant`；`ondemand` 返回失败并说明；任何单工具操作返回失败并说明；
   - 调用 `setBundleEnabled` 时用 `hmr.executing.exit` 脱离继承的 HMR 事务；根据 `ChangeResult` 映射 `applied / restart-required / failed`，失败优先保留 `error.diagnostic`；
   - `rollback` → 对 `previous` 再执行一次 `apply`，因此也有独立的时间戳备份。
5. **不做的假能力**：实时模式没有单工具开关、没有插件级按需、硬冲突 `hardConflict=false`，前端据此禁用/隐藏并显示文案。

## 6. 安全模型

- 监听仅 `127.0.0.1`；`startGravityServer` 对非回环 host 抛错。
- 256-bit 启动令牌只出现在 URL fragment，首次 `POST /api/auth` 用常数时间比较后换 `HttpOnly; SameSite=Strict; Path=/; Max-Age=43200` Cookie；地址栏随即清理。
- API：除 `/api/auth` 外均需有效会话；非 GET 还要 Origin 匹配（开发模式可用 `GRAVITY_DEV_ORIGINS` 限定放行 Vite 源）。WS `/ws` 同样校验 Host、Origin、Cookie。
- 静态页面 CSP：`default-src 'self'`、脚本仅 self、禁止被 iframe 嵌入（`frame-ancestors 'none'`）、图片/字体可 data/blob；页面不加载任何第三方资源。
- 请求体 256KB 上限；运行时描述文件 `runtime.json` 含启动链接，按 0600 写入；关闭时只删除 PID 与端口都匹配的描述文件，避免热重载时旧实例误删新实例的 `runtime.json`。
- 备份不包含凭据文件；README 与抽屉 Schema 摘要均提醒原始提示词可能含运行时路径，不要随截图外传。

## 7. 验收记录

| 项目 | 结果 |
|---|---|
| 类型检查 `npx tsc --noEmit` | 通过 |
| 单元/集成 `npx vitest run` | 5 文件 32 用例全部通过 |
| 构建 `npm run build` | Vite 产出 `web-dist/`；esbuild 产出 `dist/cli.js`、`dist/host/index.js` |
| Mock 无头验收 `scripts/qa-final.mjs` | 通过，0 console/page error，0 页面滚动条；见截图 01–08 |
| 实时安装 | `plugin_manager install_bundle D:\work\others\gravity` → `application: applied` |
| 实时快照 | 13 节点、74 工具、21,498 tokens、上下文窗口 1.0M；`64/74` 工具归属，其余 `DSH Core` |
| 实时抽屉/沙盒 | `dsh-ego-browser` 抽屉 38 个只读工具、0 开关；按需按钮禁用；智能减负仅暂存 1 项，放弃后回到 21,498 且 journal 为空 |
| 实时切换/回滚 | `ralph` bundle：`21,498 → 21,174 → 21,498`，apply 与 rollback 均 `applied`，两份时间戳备份存在；profile 已恢复原状 |
| 插件显示元数据 | 中英文 locale、标题描述、DETAIL 文档与 640×300 preview.svg、自研 icon.svg / icon-180.png 均在包内 |
| 市场 | 包与上架材料就绪；实际 npm 发布与 awesome-dsh-plugin PR 未执行（缺少登录凭据/公开仓库），详见 `marketplace/README.md` |

## 8. 设计取舍与遗留

- 归属推断以“有证据的归属 + 诚实的未归属桶”为原则；没有尝试 monkey-patch 注册表去窃取 owner 信息，因为那会破坏 DSH 注册表语义与升级兼容性。
- 暂存采用服务端引擎权威状态，不信任前端计算；每次变更经广播/响应以完整 `GravityState` 返回，因此列表与星图永远同源。
- 无头 QA 脚本使用本机 Chrome 而非下载 Playwright 浏览器，避免额外网络依赖；`GRAVITY_CHROME_PATH` 可覆盖路径。验收脚本默认服务于开发流程，不打包进 npm 包。
- 真实模式“重启后生效”路径已按 `ChangeResult.application` 完整处理并显示 warning，但本机所有实测热操作均返回 `applied`，因此 `restart-required` 仅由单元测试覆盖、未在真实 DSH 上触发。
