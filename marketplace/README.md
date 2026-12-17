# Gravity · 上架准备与待办

Gravity 的**包、文档、图标、截图、条目模板**已经就绪；由于当前机器没有 npm 发布登录，也没有可用的公开 GitHub 仓库或 PR 凭据，**尚未实际发布到 npm / 合并进市场收录列表**。请勿在未完成下方步骤时声称已上架。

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

1. **公开 GitHub 仓库**：把本目录推到你的 GitHub 仓库（包含 commit 历史与可安装代码），并给仓库加 `dsh-plugin` topic。市场自动检查要求仓库至少创建满 1 天。
2. **npm 登录**：`npm login` 后发布。包名 `gravity-radar` 当前在 npmjs 上未被占用（查询返回 404），但发布前请再次确认：

   ```bash
   npm whoami
   npm view gravity-radar version
   npm publish --access public
   ```

   `package.json` 中 `prepack` 会重新构建前端与 CLI/Host bundle；`files` 清单只打包 `dist/`、`web-dist/`、`bin/`、`assets/`、`locale/`、`docs/` 下的详情文档与预览图、`cordis.patch.yml`、`README.md`、`LICENSE` 与 `package.json`，不打包源码、测试、截图库或真实 profile 数据。当前 `npm pack --dry-run` 为 31 个文件、约 533 kB。

3. **填写真实 owner/repo**：复制 `marketplace/entry.template.yml` 为 `data/plugins/<owner>__<repo>.yml`，把 `OWNER`、`REPO` 替换成真实值。描述中不要夸大未被实现的能力（真实 DSH 模式不支持单工具持久开关与插件级懒加载）。
4. **验证打包与安装**：

   ```bash
   npm pack --dry-run
   # 查看实际打包文件；确认 README 截图、locale、icon、preview 均在内
   ```

   发布后建议在一个干净 DSH profile 中真实安装一次，确认 `engines.dsh` 与详情页显示正常。DSH Desktop 的 `desktop` profile 由 Electron 独占，需在插件页或通过 `plugin_manager install_bundle` 安装；非 `desktop` 的 CLI profile 才可用 `dsh plugin --profile <name> add gravity-radar@0.1.0`。
5. **提交 PR**：PR 只包含该 YAML 文件（不要手改生成的 README，不要夹带其他条目）。一个 PR 最多 3 条；此项目只有 1 条。维护者可能会按仓库地址调整分类或文案。

## 已准备好的市场素材

| 字段 | 文件 / 说明 |
|---|---|
| Bundle 清单 | [`package.json`](../package.json) 中 `dsh.bundle.patch`、`engines.dsh`、`exports["./locale/*.json"]`、`exports["./icon"]` |
| Patches | [`cordis.patch.yml`](../cordis.patch.yml) |
| 中英文本地化 | [`locale/zh.json`](../locale/zh.json)、[`locale/en.json`](../locale/en.json) |
| 详情文档 | [`docs/DETAIL.md`](../docs/DETAIL.md)、[`docs/DETAIL.zh.md`](../docs/DETAIL.zh.md) |
| 详情预览图 | [`docs/preview.svg`](../docs/preview.svg)（640×300，无文字、无脚本） |
| 市场卡片 PNG | [`assets/icon-180.png`](../assets/icon-180.png)（可选 `icon` 字段需要位图） |
| 应用截图清单 | [`screenshots.json`](../screenshots.json)（14 张，路径相对于仓库根） |
| 条目模板 | [`entry.template.yml`](entry.template.yml) |

`screenshots.json` 的 14 张图为：默认全景、重型行星抽屉、单工具演练、冲突聚焦、引力关联诊断、智能减负演练、命令面板、应用 Toast、列表视图、列表批量演练、跨轨拖拽（完成/进行中）、LIVE 实时星图、LIVE 真实行星抽屉。截图位于 `docs/screenshots/`，为避免 npm 包膨胀不随 tarball 发布，提交前请确认这些文件已经提交到 GitHub 仓库，网络可访问。

## 上架后建议写进 Release Notes 的已核实事实

- DSH Desktop `0.3.0-rc.3` 上真实安装为 bundle，`application: applied`。
- 真实读取到 13 个有足迹的节点、74 个工具（`64/74` 归属到 bundle，其余进入 `DSH Core`）。
- 真实 `pluginManager` 热切换验证：`ralph` bundle 休眠/恢复均 `applied`，期间总占用 `21,498 → 21,174 → 21,498`，并生成时间戳备份；测试结束后已恢复原状。
- Mock 模式 16 个插件、4 条引力关联（1 硬冲突 + 3 软重叠），智能减负方案为 4 项变更，预计节省 `3,162 tokens`（`−34.3%`）。
- 不要写“50+ 插件支持”之类未验证的规模或“精确 tokenizer”之类不实描述；Token 为与 DSH 固定密度估算同口径的近似值。
