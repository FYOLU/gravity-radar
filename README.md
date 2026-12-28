[English](README.en.md) | **简体中文**

# Gravity · 插件与上下文引力星图

**Context & Plugin Radar** — 把 DeepSeek Harness（DSH）的插件 Token 占用、工具冲突与上下文健康度，化为一座可体检、可推演、可热插拔的行星轨道星图。

**源码**：[github.com/FYOLU/gravity-radar](https://github.com/FYOLU/gravity-radar) · **Release**：[v0.2.1](https://github.com/FYOLU/gravity-radar/releases/tag/v0.2.1)

- 本地优先：服务只绑定 `127.0.0.1`，无外部请求、无遥测、无 CDN 依赖。
- 双模式、同一引擎：内置 16 个拟真插件的 **Mock 演示星域**，以及运行在 DSH 进程内、读取真实装配结果的 **DSH 实时星域**。
- 先演练，后落盘：任何切换先进入沙盒预览；应用前自动创建带时间戳的备份；应用后可在 Toast 中一键撤销。

![Gravity 全景星图](docs/screenshots/01-panorama.png)

> **0.2.0 起，Gravity 是 DSH 原生侧边栏面板**：启用后点击左侧边栏全局面板区的 **Gravity**，星图直接在 DSH 主面板里打开——不再跳转浏览器页面，也不再依赖首次启用时的一次性弹窗。在任意会话输入 `/gravity` 也会直接切到该面板。

> **0.2.1 兼容性**：`engines.dsh` 为 `>=0.3.0-rc.1`，从 DSH 0.3.0-rc.1 起的版本都声明支持；本机已在 DSH Desktop 0.4.0-rc.1 上实测通过。

## 快速开始

环境要求：Node.js ≥ 20（本机验证版本 24.19.0）、npm；无头验收脚本需要本机 Chrome（`GRAVITY_CHROME_PATH` 可覆盖路径）。从源码运行：

```bash
git clone https://github.com/FYOLU/gravity-radar.git
cd gravity-radar
npm install              # prepare 会自动执行一次构建（web-dist + dist）
npm start                # = node ./bin/gravity.mjs --mock，自动拉起随机端口并打开浏览器
```

修改源码后用 `npm run build` 重新构建。

只想先看星图、不自动打开浏览器：

```bash
node ./bin/gravity.mjs --mock --no-open --print-url
```

终端会打印一次性启动链接（含启动令牌）。也可以使用 `--port 17890` 固定端口，或用 `--data-dir` 指定运行目录。Mock 的已提交状态默认持久化在 `~/.dsh/gravity/mock-state.json`；`--reset-mock` 会恢复 16 个示例插件的初始状态并清空变更日志。

| 参数 | 说明 |
|---|---|
| `--mock` | 强制使用内置演示星域；未检测到有效 DSH profile 时也会自动回退到 Mock |
| `--port <0-65535>` | 监听端口，默认 `0`（由系统选择空闲端口），始终只绑定 `127.0.0.1` |
| `--no-open` | 不自动打开浏览器 |
| `--print-url` | 打印含一次性启动令牌的链接（便于无头测试） |
| `--context-window <n>` | Mock 模式模拟的上下文窗口，默认 `64000` |
| `--data-dir <path>` | `runtime.json`、Mock 状态、journal、备份的根目录，默认 `~/.dsh/gravity` |
| `--reset-mock` | 重置 Mock 已提交状态与 journal |
| `--help` / `--version` | 帮助 / 版本 |

> `npm start` 会自动打开系统默认浏览器。`npm run dev` 同时启动 Mock 后端（17890）与 Vite 开发服务器（5173，代理 `/api` 与 `/ws`），适合改前端时使用。

## 两种运行模式

### 1. Mock · 拟真星域（开箱即用）

内置 16 个插件、六大类别、66 个工具与 3 条休眠行星：

- 常驻内轨 11 个、按需中轨 2 个、休眠外轨 3 个；默认约 `9.22k / 64k`（14.4%）的静态上下文占用。
- **硬冲突**：`File Atlas` × `Code Surgeon`，同时暴露同名工具 `apply_patch`（84% 重叠）。
- **软重叠**：`Mnemo Archive` × `Notebook Memory`（56%）、`Web Scout` × `Deep Research`（52%）、`Web Scout` × `Browser Lens`（51%）。
- 完整支持：单工具拨动开关、三轨切换、跨轨拖拽、按需加载、智能减负、应用与回滚。

Mock 模式下“应用变更”会**原子写入 Gravity 自己的演示状态文件**并生成备份，不会触碰 DSH profile。状态文件位于 `--data-dir` 下。

### 2. DSH 实时星域（真实联调已验证）

本机实测环境：**DSH Desktop 0.4.0-rc.1**、`desktop` profile。Gravity 已通过 `plugin_manager install_bundle` 安装为本地链接 bundle 并启用。

**安装与启用**

本项目是一个 DSH bundle（`dsh.bundle.patch` + Host 入口）。本机使用的是 **DSH Desktop**：`desktop` profile 由 Electron 独占，直接运行 `dsh plugin --profile desktop add …` 会被拒绝（实测报错 `profile "desktop" is managed exclusively by the Electron application`）。可用的安装方式：

- 在 DSH Desktop 的插件页安装本地目录；
- 或让 agent 调用 `plugin_manager` 的 `install_bundle`，把工程目录作为本地 `link:` bundle 安装（本机正是这样安装的）；
- 使用非 `desktop` 的 CLI profile 时，可用 `dsh plugin --profile <name> add <包名或路径>`。

从 GitHub 安装时，先 `git clone` 并按快速开始执行 `npm install`（`prepare` 会自动构建）；[Release v0.2.1](https://github.com/FYOLU/gravity-radar/releases/tag/v0.2.1) 也提供与 npm 包内容一致的 `gravity-radar-0.2.1.tgz`。npm 尚未发布，发布后可改为按包名安装。启用后，Gravity 的 Host 半边随 DSH 启动：侧边栏面板通过 DSH 自己的连接（`/api/gravity/*`）在 DSH 页面内直接读取实时数据；同时仍在 `127.0.0.1` 的随机端口保留本地服务，并把启动链接写入 `~/.dsh/gravity/runtime.json`。

**日常使用都在 DSH 里完成**：启用后，左侧边栏的全局面板区会出现 **Gravity** 入口（与「插件」「上下文洞察」同一区），点击即在主面板中展开星图；在任意会话输入斜杠命令 **`/gravity`**（客户端命令）也会切到该面板。0.2.0 不再在首次启用时自动打开浏览器；只有显式把 `cordis.patch.yml` 的 `autoOpen` 设为 `true` 时才会打开独立的 loopback 页面（旧版浏览器页面仍可用）。

也可以在终端里打开（不必经过 DSH）：

```bash
node ./bin/gravity.mjs          # 读取 runtime.json，找到已运行的桥接服务并打开浏览器
# 发布到 npm 后可直接： npx gravity-radar
```

**真实读取到的东西（本机实测）**

- 13 颗有上下文足迹的节点、74 个可见工具、约 `21.5k tokens`（模型上下文窗口 `1.0M`，占比 `2.1%`）。
- 其中 `64/74` 个工具通过第一方模块映射或包源码扫描归属到具体 bundle；其余进入独立的 **DSH Core · 未归属** 桶。`System Prompt` 与运行时上下文除 `tool:*` 指引外没有 owner 字段，因此统一进入该桶。
- `dsh-ego-browser` 的 38 个工具与约 `10.1k tokens` 被正确归属到其行星，并在抽屉中只读列出。
- 真实模式下的降级会直接呈现在界面上：`LIVE` 徽标、`归属推断` 胶囊、工具行显示「只读」而非开关、`设为按需加载` 按钮禁用并给出原因、顶部/左下角显示降级提示。

**已实测的真实写路径**

在实时星图中把 `@deepseek-ai/dsh-experimental-ralph-bundle` 暂存为休眠 → 应用 → 撤销：

| 阶段 | 结果 |
|---|---|
| 暂存 | `stagedCount = 1`，预览 `−324 tokens`；profile 与磁盘未改变 |
| 应用 | `ChangeResult.application = "applied"`；通过 `pluginManager.setBundleEnabled` 热禁用；占用 `21,498 → 21,174` |
| 备份 | 在 `~/.dsh/gravity/backups/<UTC 时间戳>-apply/` 生成 `profile-package.json`、`profile-cordis.patch.yml`、`profile-pnpm-lock.yaml` 与 `backup-manifest.json` |
| 撤销 | 反向调用 `pluginManager` 重新启用；`application = "applied"`，占用恢复 `21,498`，bundle 回到启用列表 |

> 提示：通过本地 `link:` 开发时，如果重新构建了 `dist/host/index.js`，请先在 DSH 插件页重新启用 Gravity（或调用 `plugin_manager set_plugin include:gravity-radar enabled: true`）让 Host 加载新代码，再测试真实切换。否则 HMR 会在 Gravity 自己的切换过程中替换它，表现为 `operation-error / HMR transactions cannot be nested`。正常从 npm 或 Release 安装的静态包不会遇到此开发链接场景。

**真实模式的能力边界（如实标注，不伪造控件）**

| 能力 | Mock | DSH 0.4.0-rc.1 真实模式 |
|---|---|---|
| 插件清单 / 版本 / 启停状态 | ✅ | ✅ `pluginManager.listBundles()`；分类为名称/描述推断 |
| System Prompt / Tool Schema 原文 | ✅ 内置 | ✅ `systemPrompt.assemble({})` 读取当前全局装配；**无 owner 字段**，按 bundle 归属为推断 |
| Token 估算 | ✅ 与 DSH 同口径 | ✅ 同口径固定密度估算；真实窗口优先读当前会话，读不到时按 128k 估算并提示 |
| 软重叠 / 关键词证据 | ✅ | ✅ 基于实时装配出的工具描述、参数名 |
| 硬冲突 | ✅ 同名工具 | ⚠️ DSH 注册表本身禁止同作用域同名工具共存，拦截器/守卫不可枚举，也没有通用插件间不兼容字段；实时视图不虚报硬冲突，只显示已能观测到的语义关联 |
| 整插件热挂载 / 卸载 | ✅ | ✅ `pluginManager.setBundleEnabled()`，可能返回 `applied` / `restart-required` / `failed`；UI 按真实结果提示 |
| 单工具开关 | ✅ | ❌ 公共接口不提供逐个第三方工具持久启停；抽屉只读展示 |
| 插件级按需加载 | ✅ | ❌ Loader 无插件级懒加载字段；仅工具 Schema 原生有 `deferLoading: true`，抽屉会显示 `deferred` 标记但不可切换 |
| 备份 / 应用 / 回滚 | ✅ 演示状态文件 | ✅ 先备份 profile 文件，再由 DSH 加锁原子写入；回滚通过反向管理操作 |

**为什么需要内置 Host？** 外部 Node 进程看不到运行中的 Prompt 装配与工具注册表，也无法安全复用 DSH 的写锁与 HMR。因此真实模式必须由运行中的 Gravity Host 插件托管本地服务；独立 CLI 只负责 Mock 模式或打开已运行的实时桥接。

## 界面与交互

| 区域 | 交互 |
|---|---|
| 左上 · 上下文恒星仪 | 细环形进度 + 等宽数字显示当前注入 / 窗口 / 百分比；健康点与三态标签；挂载数、硬冲突数；Mock 模式显示 `DEMO`，真实模式显示 `LIVE` 与推断提示 |
| 右上 · 控制胶囊 | 搜索焦点（`Ctrl K` / `⌘ K`）；`冲突弧线` / `轨道标签` / `暂停公转` 开关；实时模式有刷新按钮；`智能减负` 显示建议数量 |
| 中央星图 | 深空 Canvas 背景（DPR 自适应、微尘星点、鼠标视差）；SVG 行星、动态向光面、大气 Rim、倾斜土星环（前后分层）、工具卫星与聚合 `+N` 微标；三条轨道：内轨常驻、中轨按需、外轨休眠 |
| 冲突弧线 | 硬冲突为珊瑚红实细弧 + 百分比胶囊（`84% 重叠`）；软重叠为暖琥珀虚线 + 缓慢流动光点；悬停/选中时相关行星与流动减速或锁定；胶囊可点击打开「引力关联诊断」 |
| 底部控制坞 | `星图` / `列表` 切换；`全部` / `已挂载` / `休眠` / `有冲突` 筛选；复位视角（也可双击星图空白）；有暂存时上方滑出演练变更栏 |
| 右侧检视抽屉 | 放大行星、版本/类别/轨道、组成条（System Prompt / Tool Schemas / Rules）、工具清单与 Token、引力关联诊断（证据关键词、保留推荐项、休眠）、原始 Schema 摘要、底部三轨操作 |
| 列表视图 | 星图编目：按常驻 Token 排序（点击列头切换升/降序）；精确数字与占比、构成条；勾选多行批量演练（挂载 / 按需 / 休眠） |
| 拖拽与热插拔 | 按住行星跨轨拖动（越过内/中/外边界）松开即进入沙盒；双击行星在常驻 ↔ 休眠间切换；切换时行星沿弹簧弧线滑移，恒星发出同心引力波涟漪，行星旁浮出 `+ / - tokens` 气泡，恒星色温随占用平滑过渡 |
| 智能减负 | 针对硬冲突、高软重叠、低工具密度重型提示词插件给出最多 4 条建议；点击后只进入沙盒、高亮目标行星，不直接写盘 |

**快捷键：** `Ctrl/Cmd + K` 打开或关闭搜索；`Esc` 依次关闭搜索、抽屉。

**动效与无障碍：** 星体默认以约 8–13 分钟一周的极慢速度公转；悬停或选中时平滑减速至静止；尊重 `prefers-reduced-motion`（停用连续公转、粒子流动与呼吸脉冲）。控件有可见焦点、`aria-pressed` / `role="switch"` / `role="dialog"`。

## 截图

| 默认全景 | 重型行星检视 |
|---|---|
| ![全景](docs/screenshots/01-panorama.png) | ![重型行星抽屉](docs/screenshots/02-heavy-planet.png) |

| 冲突聚焦（所有百分比胶囊可点） | 引力关联诊断抽屉 |
|---|---|
| ![冲突筛选](docs/screenshots/03-conflict-focus.png) | ![引力关联诊断](docs/screenshots/03b-edge-drawer.png) |

| 智能减负 · 沙盒演练预览 | 应用后 Toast（可撤销） |
|---|---|
| ![演练预览](docs/screenshots/04-slim-staged.png) | ![应用提示](docs/screenshots/06-applied-toast.png) |

| 列表视图（按 Token 精确排序） | 跨轨拖拽演练 |
|---|---|
| ![列表视图](docs/screenshots/07-list-view.png) | ![拖拽演练](docs/screenshots/08-drag-staged.png) |

真实 DSH 实时模式与实时行星抽屉：

| LIVE 实时星图 | 真实 plugin 检视（只读工具，按需禁用） |
|---|---|
| ![LIVE 实时星图](docs/screenshots/09-live-dsh.png) | ![LIVE 重金属抽屉](docs/screenshots/09b-live-drawer.png) |

更多截图见 [`docs/screenshots/`](docs/screenshots/)，阶段实现见 [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)。

## 安全与变更模型

- **仅回环**：HTTP/WS 服务只绑定 `127.0.0.1`；拒绝非回环 `Host`、跨源变更请求与跨源 WebSocket。
- **短会话令牌**：每次启动生成 256-bit 随机令牌，只出现在带 `#t=…` fragment 的启动链接中（不会发送到服务器日志）；前端用 `POST /api/auth` 换取 `HttpOnly; SameSite=Strict` 会话 Cookie，并立刻从地址栏清除 fragment。API 与 WebSocket 升级都要求有效会话。
- **无外部依赖运行时**：Inter / JetBrains Mono 字体随包自托管；没有 CDN、分析脚本或外部字体请求。
- **备份范围**：`profile/package.json`、`cordis.patch.yml`、`pnpm-lock.yaml`，以及存在时的 home patch/manifest。**不复制** `.env`、`.credentials.yaml` 等凭据文件。Mock 模式备份 `mock-state.json`。
- **原子写入**：Mock 用临时文件 + `rename`；真实模式不直接手写 profile，而是调用 DSH 自己的 `pluginManager`（带文件锁与 HMR 协调）。Gravity 的备份是审计与恢复依据，正常关闭/回滚走反向管理操作，避免绕过 DSH 的写入串行化。
- **本地数据目录**：`~/.dsh/gravity/` 包含 `runtime.json`、`journal.json`、`backups/`，Mock 另有 `mock-state.json`。`runtime.json` 含启动链接，按 0600 权限写入。

## 架构

```text
DSH Host（Gravity bundle · dist/host/index.js）
  ├─ DshAdapter ──┐
  │               ├─ GravityEngine ── Token 估算 / TF-IDF+Jaccard 重叠 / 减负建议
  └─ MockAdapter ─┘        │            沙盒 Staging / 备份与 Journal / 应用与回滚
                           ▼
                127.0.0.1 HTTP + WebSocket（令牌 → HttpOnly Cookie、Origin 校验）
                           ▼
        React + TypeScript + Vite + Tailwind 前端
        Canvas 深空（DPR 自适应） + SVG 星图 + 毛玻璃悬浮 HUD
```

- `src-core/`：与 UI 无关的数据模型、`PluginAdapter` 契约、`MockAdapter`、`DshAdapter`、冲突引擎、减负建议、`GravityEngine`。
- `src-server/`：本地 HTTP/WS 服务、鉴权、静态资源、CLI。
- `src-host/`：DSH Host 插件入口（`apply(ctx, config)`），内嵌服务启动与 HMR 上下文隔离；`embedded-api.ts` 提供侧边栏面板用的 `/api/gravity/*` 精确 fetch 路由。
- `src-client/`：DSH Client 插件入口（`window.__ModuleLoader__.load` 工厂）——在 `sidebar.panellist` 注册 Gravity 入口、在 `main` 注册星图面板；Shadow DOM 隔离样式，并复用同一套 React 前端。
- `src/`：前端（`Orrery.tsx` 物理与 SVG 星图、`PlanetGlyph.tsx` 天体渲染、`DeepSpaceCanvas.tsx`、`InspectorDrawer.tsx`、`ListView.tsx`、`CommandPalette.tsx`、`TopPill.tsx` 等）。
- `tests/`：核心引擎、本地服务鉴权/WS、`DshAdapter` 契约与 `/api/gravity` 面板路由共 30 个 Vitest 用例。

`PluginAdapter` 契约：

```ts
interface PluginAdapter {
  readonly kind: 'mock' | 'dsh'
  capabilities(): AdapterCapabilities   // lazyLoad / toolToggle / hardConflict / exactAttribution / writesProfile …
  snapshot(): Promise<AdapterSnapshot>  // 插件、Token、原始装配（可选）、能力与降级说明
  apply(operations: StageOperation[], context: { backupDir?: string }): Promise<ApplyResult>
  rollback(previous: StageOperation[], context: { backupDir?: string }): Promise<ApplyResult>
}
```

核心的暂存、差异、总值、冲突与建议计算都在 `GravityEngine` 内完成；适配器只负责采集与执行变更。前端完全由 `AdapterCapabilities` 驱动显示/禁用开关，不在真实模式伪造底层不具备的能力。

## Token 与重叠口径

- **估算器**：与 DSH `dsh-token-meter` 的固定密度估算同口径——约 `4 字符 / token + 结构开销`。本机 DSH 0.4.0-rc.1 没有内置模型匹配的真实 tokenizer 词表，因此界面所有数值均带 `~`，不声称是计费级精确值。
- **占用的口径**：恒星水位只统计插件可影响的**静态上下文前缀**（System Prompt / Tool Schemas / Rules），不包含聊天历史。真实模式读到 `contextWindow` 时用它作分母；读不到时按 128k 估算并提示。
- **按需 stub**：Mock 中按需插件只计“名称 + 一句话说明 + 工具名清单”的轻量 stub，因此设为按需可释放几乎全部完整占用；真实模式不提供该能力。
- **软重叠**：插件级加权词频、TF-IDF 余弦（0.8）与 top-term Jaccard（0.2）的组合，再校准为 0–100 的“重叠度”。权重来自启用工具的名称/描述/参数名与精选触发词。仅通常驻内轨插件之间计算（休眠/按需不参与竞争）。重叠度是排查线索，不是对插件价值的裁决。
- **硬冲突**：同名启用工具、重复拦截命令或显式不兼容声明触发；Mock 数据可完整构造，真实 DSH 注册表会阻止同名工具共存，故实时模式不虚报硬冲突。

## 测试与验收

```bash
npm test                    # 30 个 Vitest 用例：引擎、冲突、建议、HTTP/WS 鉴权与状态流、DshAdapter、/api/gravity 面板路由
npm run build               # Vite 前端 + esbuild client bundle + CLI/Host bundle
npm run pack:check          # npm pack --dry-run，确认发布文件清单
node scripts/qa-final.mjs   # 需先启动 Mock 服务（--no-open --port 17890 --data-dir .gravity-dev --reset-mock）
node scripts/qa-live.mjs    # 需已安装并启用 Gravity DSH 插件；读取实时桥接并截图
node scripts/qa-live-flow.mjs  # 实时抽屉/只读工具/沙盒演练（不应用）；退出前放弃暂存
node scripts/qa-live-apply.mjs # 真实热切换 + 回滚回归；默认只切换 ralph bundle 并恢复
```

无头验收使用本机 Chrome（`GRAVITY_CHROME_PATH` 可覆盖），截图保存在 `docs/screenshots/`。已检查场景：默认全景、重型行星抽屉、冲突筛选与四个胶囊、引力关联抽屉、单工具演练、智能减负沙盒、应用 Toast 与撤销、列表基线/批量选择、跨轨拖拽、真实 LIVE 星图与真实抽屉。控制台错误为 0，页面无滚动条。

## 已知限制

- 真实模式的工具/Prompt 归属依赖源码扫描与命名映射，不能保证 100%；无法归属的内容统一进入 `DSH Core`，不会伪装成某个插件的占用。不同 bundle 共用同一实现包时，归属以优先匹配为准。
- DSH 0.4.0-rc.1 不支持单工具持久开关与插件级按需加载；这两种操作在实时模式被禁用并说明原因。`deferLoading` 仅作为工具 Schema 的原生标记展示。
- 真实模式硬冲突只作保守呈现；拦截命令与守卫不可通过公开接口枚举。
- 首次安装或切换 bundle 后，DSH 的 `pluginManager` 可能返回 `restart-required`；此时变更已保存但当前运行态尚未生效，界面会明确标注“重启后生效”，不会声称已热生效。
- 真实模式冷启动的源码扫描需要读取本机插件包文件，规模很大时会多花一点时间；它不写入也不上传任何文件。
- 本地 `link:` 开发时重新构建 Host 后需重新启用 Gravity 以加载新模块（见上文提示）。

## 发布与 DSH 插件市场

**本机已完成的验收**：Gravity 已作为 bundle 安装到当前 `desktop` profile 并启用；真实星图与“暂存 → 应用 → 撤销”链路已跑通，profile 已恢复原状；Mock 全链路、单元/集成测试与无头截图验收全部通过。

**GitHub 已发布**：源码与完整截图历史位于 [github.com/FYOLU/gravity-radar](https://github.com/FYOLU/gravity-radar)，仓库已加 `dsh-plugin` topic；[Release v0.2.1](https://github.com/FYOLU/gravity-radar/releases/tag/v0.2.1) 附带 `gravity-radar-0.2.1.tgz`（SHA-256 见 Release 说明）。

**上架材料已就绪**：

- 可安装 bundle 包：`gravity-radar@0.2.1`（`dsh.bundle.patch`、`dsh.client` 客户端入口、`engines.dsh: ">=0.3.0-rc.1"`、中英文 locale 标题/描述、详情文档、自研 SVG 图标与 640×300 预览图）。
- 社区市场 `awesome-dsh-plugin` 的条目：[`marketplace/entry.yml`](marketplace/entry.yml)（真实 owner/repo）与模板：[`marketplace/entry.template.yml`](marketplace/entry.template.yml)；提交流程见 [`marketplace/README.md`](marketplace/README.md)。
- 市场展示截图清单：[`screenshots.json`](screenshots.json)；市场卡片 PNG：[`assets/icon-180.png`](assets/icon-180.png)。

**DSH 插件市场已收录**：`awesome-dsh-plugin` 的条目 `data/plugins/FYOLU__gravity-radar.yml` 由 [PR #23981](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/23981) 添加，并于 2026-12-21 合并。**v0.2.1 的条目更新 PR**：[#27466](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/27466)，把 `tarball` 指向 v0.2.1 并在描述中标注 DSH >= 0.3.0-rc.1。此前 v0.2.0 的条目更新是 [#26525](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/26525)。**npm 仍未发布**（本机 `npm whoami` 返回 `ENEEDAUTH`，没有 npm 账号登录）。

官方 `plugin_market` 当前未配置索引源；社区市场 `dshmarket` 可读取同一份收录列表。若要用 DSH 官方发现页，也可在 **插件 → 发现 → 索引源** 添加 `https://cdn.jsdelivr.net/npm/dsh-plugin-catalog/index.json`。

## 许可

MIT。图标、星图渲染与全部源码为本项目原创；Inter 与 JetBrains Mono 字体按 SIL Open Font License 经 `@fontsource-variable` 自托管；图标来自 `@phosphor-icons/react`（MIT）。
