# MasterGo → Figma

[English](README_EN.md) · MIT · v0.1.0-beta

将 MasterGo 画板迁移到 Figma 新页面。文字保留为文字，图片保留为可替换填充，支持的图形保留为矢量。遇到无法转换的内容会报告异常，不使用整页截图兜底。

| 使用方式 | 准备工作 |
| --- | --- |
| 手动迁移选区或小文件 | MasterGo 和 Figma 桌面客户端、开发插件权限、源文件访问与导出权限、目标编辑权限 |
| 本机批量迁移 | 另需 Node.js 18+ 和可用的本机端口 38471，无 npm 包依赖 |
| AI 管理任务 | 另需能运行本地命令的 Skill 客户端，例如 Codex。无需 Computer Use |

## 首次使用

1. 下载发布包并解压到固定目录。使用 Codex 时，可将整个 mastergo-to-figma 目录放进 `$CODEX_HOME/skills/`（默认 `~/.codex/skills/`）并重启。已安装同名定制版时请保留原目录，使用独立的 Codex 环境试用。
2. 分别在两个客户端的插件开发菜单选择从 manifest 导入。MasterGo 用 [导出插件](assets/Bridge/MasterGo/manifest.json)，Figma 用 [导入插件](assets/Bridge/Figma/manifest.json)。若客户端要求独立 ID，在客户端新建开发插件，保留生成的 ID，在仓库外的副本合并对应清单字段并复制 code.js 和 ui.html。不要提交个人 ID。
3. 在空白 Figma 测试文件运行 Bridge OSS · 导入 V3，选择 [示例包](examples/sample.mg.json)，点击开始导入。预期新增两页、共五层。尝试修改文字和替换图片。手动迁移时从 MasterGo 的 Bridge OSS · 导出 V3 生成并保存自己的 .mg.json，再按同样方式导入。每次导入都会新增页面。

使用 AI 时可直接说「使用 mastergo-to-figma，把这个 MasterGo 文件的全部页面迁移到指定的 Figma 文件，后台运行并报告异常」，附两端文件链接。首次注册、登录及每次服务启动后的配对需要本人操作。插件会在各自文件内切页，可继续使用其他窗口。避免编辑这两个文件、关闭插件或让电脑休眠。

## 批量迁移

从项目根目录运行。将 [示例清单](examples/plan.example.json) 复制到私有目录并替换所有示例值。每对文件一项，来源和目标分别唯一。source 使用数字文件 ID 字符串或带 file 参数的 MasterGo 链接。target 使用 Figma 现有画板链接，包含 node-id。该节点仅用于核对文件。pages 可设为 "all" 或 ["1:2","1:3"]。limit 控制每批顶层图层数。一个团队中的多个文件需逐一列出和配对，工具不会自动遍历团队空间。

```sh
node scripts/setup.cjs
node scripts/bridge.cjs batch ../my-job ../my-plan.json
node scripts/bridge.cjs serve ../my-job
```

setup 只检查插件资源和语法。batch 创建新目录，恢复已有任务时跳过。serve 仅监听 127.0.0.1，输出两端各自的临时码。打开对应文件，在两个插件分别粘贴配对码。Figma 端同时粘贴清单中的目标链接并确认当前文件。**部分环境无法读取 Figma 文件 ID，不同文件可能有相同节点 ID，请务必人工核对。** 服务重启后必须重新配对。若客户端阻止本机连接，可用手动模式。

另开终端执行 `node scripts/bridge.cjs status ../my-job`。done 表示本页各批次通过结构检查，仍需查看 report-*.json 的提示。源端完成后请等待目标端完成。暂停或结束时关闭插件，再在服务终端按 Ctrl+C。请保护本机清单、迁移包、日志及报告，其中可能包含完整的设计内容。只导入可信来源的包。不要公开配对码或将任务目录提交到 Git。两端客户端仍按各自的服务规则同步文件。

### 异常恢复

重启服务会恢复未完成导出，将中断的导入标为 review。重新配对前检查进度。操作 resolve 前先停止服务并核对目标页面。下例的两个 0 分别是从零开始的页面序号和文件序号。

```sh
node scripts/bridge.cjs resolve ../my-job 0 retry 0
```

- failed 表示导出失败。处理原因后用 retry 重新导出。确认源页确实为空且 total 为零时可用 empty 跳过。
- review 表示导入结果不确定。仅在确认无写入且未记录目标和成功批次时使用 retry。已有部分写入时需人工补齐并核对整页，之后用 done 标记为 verified。工具不会自动回滚。
- 大包可减小 limit。单个顶层图层仍超过限制时需在源副本拆分。保留原任务目录，避免用新任务重复写入。

## 保真与测试

默认固定布局，实例通常变为独立可编辑容器，变体关系、原型和组件库链接可能丢失。缺失字体可能替换为 Inter。手动模式可尝试恢复自动布局和同包实例关联。图片仍为位图。请抽查字体、位置、蒙版、效果和路径。结构检查不能证明视觉完全一致。

运行 `node --test tests/bridge.test.cjs` 进行模拟编辑器与本机队列测试，需确保端口空闲。测试不覆盖真实客户端及各操作系统兼容性。项目与 MasterGo、Figma 无官方关联。MIT 许可仅适用于仓库代码，请自行确认设计稿及字体的使用授权。
