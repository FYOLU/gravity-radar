# Gravity · 上架准备与待办

Gravity 的**源码、文档、图标、截图、GitHub Release 与市场条目**已经就绪：仓库为 [FYOLU/gravity-radar](https://github.com/FYOLU/gravity-radar)，已加 `dsh-plugin` topic，[Release v0.1.0](https://github.com/FYOLU/gravity-radar/releases/tag/v0.1.0) 附带可安装的 `gravity-radar-0.1.0.tgz`。市场收录 PR 已提交：[#23981](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/23981)。仓库创建未满 1 天，首轮 CI 会在年龄门槛上失败；该仓库的 `regate` 工作流每 6 小时自动重跑，预计 **2026-12-18 20:19（Asia/Shanghai）** 后自动转绿，**尚未合并进市场收录列表**。由于当前机器没有 npm 登录，**尚未发布到 npm**。请勿在未完成下方步骤时声称已进入市场。

## 市场收录是什么

社区市场 `dshmarket` 的目录来自 [`awesome-dsh-plugin/awesome-dsh-plugin`](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin)。收录不是向 `dsh-market` 仓库提条目，而是向 `awesome-dsh-plugin` 提交一个 PR，只新增一个文件：

```text
data/plugins/<owner>__<repo>.yml
```

官方 `plugin_market` 当前未配置索引源；收录后也可以在 DSH **插件 → 发现 → 索引源** 添加官方索引：

```text
https://cdn.jsdelivr.net/npm/dsh-plugin-catalog/index.json
```

## 上架前需要你/发布者提供

1. ~~**公开 GitHub 仓库**~~：已完成，[FYOLU/gravity-radar](https://github.com/FYOLU/gravity-radar)，含 3 个 commit、`dsh-plugin` topic 与 v0.1.0 Release。市场自动检查要求仓库创建满 1 天（2026-12-17 创建）。
2. **npm 登录（未完成）**：`npm login` 后发布。包名 `gravity-radar` 当前在 npmjs 上未被占用（查询返回 404），但发布前请再次确认：

   ```bash
   npm whoami
   npm view gravity-radar version
   npm publish --access public
   ```

   `package.json` 中 `prepack` 会重新构建前端与 CLI/Host bundle；`files` 清单只打包 `dist/`、`web-dist/`、`bin/`、`assets/`、`locale/`、`docs/` 下的详情文档与预览图、`cordis.patch.yml`、`README.md`、`LICENSE` 与 `package.json`，不打包源码、测试、截图库或真实 profile 数据。当前 `npm pack --dry-run` 为 32 个文件、约 544 kB（含 npm 自动纳入的 `README.en.md`）。

3. **提交目录条目**：已生成真实条目 [`entry.yml`](entry.yml)，复制为 `data/plugins/FYOLU__gravity-radar.yml` 即可；`entry.template.yml` 保留为占位模板。描述中不要夸大未被实现的能力（真实 DSH 模式不支持单工具持久开关与插件级懒加载）。
4. **验证打包与安装**：

   ```bash
   npm pack --dry-run
   # 查看实际打包文件；确认 README 截图、locale、icon、preview 均在内
   ```

   发布后建议在一个干净 DSH profile 中真实安装一次，确认 `engines.dsh` 与详情页显示正常。DSH Desktop 的 `desktop` profile 由 Electron 独占，需在插件页或通过 `plugin_manager install_bundle` 安装；非 `desktop` 的 CLI profile 才可用 `dsh plugin --profile <name> add gravity-radar@0.1.0`。
5. **提交 PR（已提交 [#23981](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/23981)，等待年龄门槛自动放行）**：PR 只包含 `data/plugins/FYOLU__gravity-radar.yml` 一个文件（不要手改生成的 README，不要夹带其他条目）。一个 PR 最多 3 条；此项目只有 1 条。维护者可能会按仓库地址调整分类或文案。

## 已准备好的市场素材

| 字段 | 文件 / 说明 |
|---|---|
| Bundle 清单 | [`package.json`](../package.json) 中 `dsh.bundle.patch`、`engines.dsh`、`exports["./locale/*.json"]`、`exports["./icon"]` |
| Patches | [`cordis.patch.yml`](../cordis.patch.yml) |
| 中英文本地化 | [`locale/zh.json`](../locale/zh.json)、[`locale/en.json`](../locale/en.json) |
| 详情文档 | [`docs/DETAIL.md`](../docs/DETAIL.md)、[`docs/DETAIL.zh.md`](../docs/DETAIL.zh.md) |
| 详情预览图 | [`docs/preview.svg`](../docs/preview.svg)（640×300，无文字、无脚本） |
| 市场卡片 PNG | [`assets/icon-180.png`](../assets/icon-180.png)（可选 `icon` 字段需要位图） |
| 应用截图清单 | [`screenshots.json`](../screenshots.json)（8 张，路径相对于仓库根；市场规定 1–8 张） |
| 条目模板 | [`entry.template.yml`](entry.template.yml) |

`screenshots.json` 的 8 张图为：默认全景、冲突聚焦、引力关联诊断、智能减负演练、列表视图、跨轨拖拽、LIVE 实时星图、LIVE 真实行星抽屉。截图位于 `docs/screenshots/`，为避免 npm 包膨胀不随 tarball 发布；仓库里的 `docs/screenshots/` 还保留其余场景，可直接点开。提交前确认这些文件已经在 GitHub 仓库中。

## 上架后建议写进 Release Notes 的已核实事实

- DSH Desktop `0.3.0-rc.3` 上真实安装为 bundle，`application: applied`。
- 真实读取到 13 个有足迹的节点、74 个工具（`64/74` 归属到 bundle，其余进入 `DSH Core`）。
- 真实 `pluginManager` 热切换验证：`ralph` bundle 休眠/恢复均 `applied`，期间总占用 `21,498 → 21,174 → 21,498`，并生成时间戳备份；测试结束后已恢复原状。
- Mock 模式 16 个插件、4 条引力关联（1 硬冲突 + 3 软重叠），智能减负方案为 4 项变更，预计节省 `3,162 tokens`（`−34.3%`）。
- 不要写“50+ 插件支持”之类未验证的规模或“精确 tokenizer”之类不实描述；Token 为与 DSH 固定密度估算同口径的近似值。
