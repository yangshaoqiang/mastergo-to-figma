# MasterGo → Figma

[English](README_EN.md) · MIT · v0.7.0-beta

将 MasterGo 画板迁移到 Figma 新页面或指定的当前空白页。文字保留为文字，图片保留为可替换填充，支持的图形保留为矢量。遇到无法转换的内容会报告异常，不使用整页截图兜底。

| 使用方式 | 准备工作 |
| --- | --- |
| 手动迁移选区或小文件 | MasterGo 和 Figma 桌面客户端、开发插件权限、源文件访问与导出权限、目标编辑权限 |
| 本机批量迁移 | 另需 Node.js 18+ 和可用的本机端口 38471，无 npm 包依赖 |
| AI 管理任务 | 另需能运行本地命令的 Skill 客户端，例如 Codex。无需 Computer Use |

## 向已有页面追加一个画板

可选后台流程需要 Node.js 18+、目标文件编辑权限及能执行 Figma Plugin API 的宿主。用 MasterGo MCP 导出指定画板的绝对定位 JSON 或准备单画板 Bridge 包，核实来源后按 SKILL.md 读取目标顶层 ID。运行以下命令只会在本机生成私有请求文件。

`node scripts/append.cjs INPUT MASTERGO_URL FIGMA_URL PAGE_NAME ID1,ID2 OUTPUT.json`

宿主核实 fileKey 后提交 fileKey 和 code。支持按实测坐标重建嵌套布局、分段富文本、圆角、单阴影、分隔线和内嵌 SVG 路径。自动布局规则不会保留。金额缺字体时会尝试 Roboto。请核对字重、换行和源稿已合并的路径。遇到不支持的图片或样式、代码超过 49000 字符、请求超过 98000 字节、画板重名或顶层 ID 变化时停止。需要改用 Bridge 时另选经授权的空白页或新页。请求含设计数据，保存在仓库外。

### 跨 Agent 调用与视觉复核

任意能运行本地命令的 Agent 可用 `node scripts/migrate.cjs < job.json`。将示例中的链接、文件路径、页面名和有序顶层 ID 换成实际值。prepared 仅表示请求已生成，写入仍需宿主执行。

```json
{"action":"prepare","input":"board.json","source":"MASTERGO_URL","destination":"FIGMA_PAGE_URL","pageName":"Design","ids":["1:2","1:3"],"output":"request.json"}
```

写入后用同尺寸、同倍率 PNG 运行 `python3 scripts/compare.py before.png after.png`，或把 job.json 换为 `{"action":"compare","source":"before.png","destination":"after.png"}`。仅此步骤需要 Python 3 和 Pillow（`python3 -m pip install Pillow`）。退出码 0 表示容差内，1 表示需复核尺寸或 regions 差异区域，2 表示执行错误。字体渲染也会产生差异，仍需回读图层确认可编辑性。

运行 `node --test tests/*.test.cjs` 和 `python3 tests/compare_test.py` 验证。可将 MG_TEST_BOARD 指向仓库外的私有测试样本。

## 首次使用

1. 下载发布包并解压到固定目录。使用 Codex 时，可将整个 mastergo-to-figma 目录放进 `$CODEX_HOME/skills/`（默认 `~/.codex/skills/`）并重启。已安装同名定制版时请保留原目录，使用独立的 Codex 环境试用。
2. 分别在两个客户端的插件开发菜单选择从 manifest 导入。MasterGo 用 [导出插件](assets/Bridge/MasterGo/manifest.json)，Figma 用 [导入插件](assets/Bridge/Figma/manifest.json)。若客户端要求独立 ID，在客户端新建开发插件，保留生成的 ID，在仓库外的副本合并对应清单字段并复制 code.js 和 ui.html。不要提交个人 ID。
3. 在空白 Figma 测试文件运行 Bridge OSS · 导入 V3，选择 [示例包](examples/sample.mg.json)，点击「预览迁移」，核对后点击「开始导入」。预期新增两页、共五层。尝试修改文字和替换图片。手动迁移时从 MasterGo 的 Bridge OSS · 导出 V3 生成并保存自己的 .mg.json，再按同样方式导入。默认新建页面。

使用 AI 时可直接说「使用 mastergo-to-figma，把这个 MasterGo 文件的全部页面迁移到指定的 Figma 文件，后台运行并报告异常」，附两端文件链接。首次注册、登录及每次服务启动后的配对需要本人操作。插件会在各自文件内切页，可继续使用其他窗口。避免编辑这两个文件、关闭插件或让电脑休眠。

## 两个链接导入指定空白页

在仓库根目录使用 Node.js 18+。将示例链接换成自己的链接，任务目录放在仓库外。每次新任务使用一个新目录。

```sh
node scripts/setup.cjs
node scripts/bridge.cjs direct ../direct-job 'https://mastergo.com/goto/demo?file=123456789&page_id=2:003&layer_id=5:001' 'https://www.figma.com/design/DemoKey/Demo?node-id=1-2'
node scripts/bridge.cjs serve ../direct-job
```

1. 打开源文件和目标页，在两端 0.7.0-beta 插件分别输入临时码。在 Figma 粘贴相同页面链接，勾选「在线写入链接指定的当前空白页」，核实文件后连接。客户端可能无法提供文件 ID，请人工核对。批量新建页时保持此选项关闭。
2. 有 layer_id 时仅导出该层及子层，未找到会停止。省略 layer_id 导出整页。保留 ID 前导零。较大的包在客户端支持时使用 gzip。首批要求空页，续批核对顶层 ID 和顺序。不要并行编辑目标页，内部属性变化无法靠 ID 检出。
3. 另开终端执行 `node scripts/bridge.cjs status ../direct-job`。重启用原目录执行 serve 并重新配对。未完成的导出可恢复，写入状态不明时暂停复核。旧任务继续用原版。
4. 可在连接或离线预览前填入缺失字体映射，如 `{"Source":"Replacement"}`。仅在原字体不可用时尝试替换。布尔图标的子层出现一致的小幅平移时，插件会尝试平移外层并记录 audit.aligned。核对报告、文字和图标，在线抽检仅覆盖每批一个可见顶层。

## 单页离线迁移

1. 在正确的 MasterGo 文件中打开导出插件。选择当前页面，或在「按链接导出页面或图层」中粘贴带 page_id 的链接。保存 .mg.json。已有可信包可以跳过此步。
2. 在 Figma 中打开目标空白页。运行导入插件，选择 .mg.json，切换到「写入指定的当前空白页」，粘贴该页链接。manifest.json 只用于首次注册。整个流程无需 Node、配对、桌面控制或临时插件。
3. 点击「预览迁移」。核对源页、顶层对象数、文件名和目标页面。客户端可能无法读取文件 ID，仍需人工核对链接。勾选确认并开始导入。仅接受一个单页包，拒绝画板链接、其他页面和非空页，不改页名。多页包和单画板修复请选「新建页面」。
4. 保存报告。结构检查包括文字、矢量、布尔和图片等。STRETCH 使用单位矩阵 CROP 保留整图可替换填充，数量见 audit.stretch。离线报告标明未做视觉抽检。中断可能留下部分图层，请先核对，勿直接重导。

在线模式领取任务前，单次请求超时为 10 秒。首次连接失败会恢复离线控件。先停止两端队列、核实在途任务和已写入内容，再离线处理未迁移的页面。领取任务后保留原有重试和复核流程。不会自动重放到新页。

## 连接诊断和文字适配

- 在技能目录执行 `node scripts/setup.cjs` 查看名称、版本和清单路径。它只检查本地资源。MasterGo 桌面端从顶部拼图进入「开发插件 → 创建/添加插件」，选择清单，在「开发与发布 → 开发中」核实路径。两个面板都应显示 Bridge OSS 0.7.0-beta。更新已有插件时保留注册路径和客户端生成的 ID。
- 若点击后面板未打开就出现 `table index is out of bounds`，先确认改动已同步，再由本人刷新当前设计标签页并重新打开插件。代理操作需事先获准。仍失败时保留客户端版本、插件版本和报错信息。此时插件可能尚未运行。
- 新任务使用新版双端插件和服务。旧队列保留原版工具。运行 `node scripts/bridge.cjs doctor DIR` 查看服务心跳距今秒数（每 10 秒更新）、各文件两端握手记录、最近请求和在途状态。null 表示暂无记录。记录可能过期，长批次和完成后都可能没有新请求。不要仅凭超时重新写入。重启服务时重新配对。
- 导入器实测疑似单行文本，优先微调简单文本字距，必要时按比例缩小字号，最多 10%。保留文本框和变换，跳过显式换行。缺字库时尝试 Noto Sans SC 或 Inter。检查 audit.textFit、fontReplacements 和日志。无法安全适配、可见蒙版或缺失裁剪矩阵时暂停复核。audit.reviewItems 提供源 ID、原因和读回时可取得的目标 ID。抽检复杂混排和换行，自动测量不能证明视觉一致。

## 批量迁移

从项目根目录运行。将 [示例清单](examples/plan.example.json) 复制到私有目录并替换所有示例值。每对文件一项，来源和目标分别唯一。source 使用数字文件 ID 字符串或带 file 参数的 MasterGo 链接。target 使用 Figma 现有画板链接，包含 node-id。该节点仅用于核对文件。pages 可设为 "all" 或 ["1:2","1:3"]。limit 控制每批顶层图层数。一个团队中的多个文件需逐一列出和配对，工具不会自动遍历团队空间。

```sh
node scripts/setup.cjs
node scripts/bridge.cjs batch ../my-job ../my-plan.json
node scripts/bridge.cjs serve ../my-job
```

setup 只检查插件资源和语法。batch 创建新目录，恢复已有任务时跳过。serve 仅监听 127.0.0.1，输出两端各自的临时码。打开对应文件，在两个插件分别粘贴配对码。Figma 端同时粘贴清单中的目标链接并确认当前文件。**部分环境无法读取 Figma 文件 ID，不同文件可能有相同节点 ID，请务必人工核对。** 服务重启后必须重新配对。若客户端阻止本机连接，可用手动模式。

另开终端执行 `node scripts/bridge.cjs status ../my-job`。done 表示本页各批次通过结构、属性及适用的视觉抽检，仍需查看 report-*.json 的提示。源端完成后请等待目标端完成。暂停或结束时关闭插件，再在服务终端按 Ctrl+C。请保护本机清单、迁移包、日志及报告，其中可能包含完整的设计内容。只导入可信来源的包。不要公开配对码或将任务目录提交到 Git。两端客户端仍按各自的服务规则同步文件。

### 0.3 版质量检查

同时更新服务和两个插件。新版使用独立任务格式，旧任务请保留原工具核对。建议先在测试文件试迁一张复杂画板。导入器会检查尺寸、变换、蒙版、填充、描边和效果。优先使用原生矢量路径，无法确认边界的 SVG 滤镜会中止转换。

在线模式每批选面积最大的可见顶层画板，没有画板时选最大的可见非切片图层。源预览保存在私有迁移包中，目标预览仅在本机内存中比较。两端 PNG 缩至 256 × 256，在透明度或预乘颜色任一通道相差超过 40/255 的像素占比超过 8% 时暂停该文件后续写入。同时以 8 像素步长检查 16 × 16 区域，任一区域差异超过 30% 也会暂停。audit.visual.local 记录预览中差异最大的区域及比例，audit.sampleNode 是目标顶层 ID。源预览导出失败会标为 failed，目标预览失败或差异超限会标为 review。没有可见样本时记录 no-visible-root。手动导入不做自动视觉抽检。小图标、字体或其他画板的局部偏差可能漏检，仍需人工抽查。预览不会写进设计图层。

### 单画板修复

在 Figma 插件选择一个可信的原始 .mg.json，在单画板修复栏填入源包 pages[].nodes[].id，点击「预览迁移」，核对后点击「开始导入」。只在新页重建唯一匹配的顶层及其子层，不合并旧稿的人工作业。留空会导入整个包。请对照源稿核验新页。

新版可将部分单色单路径 SVG 的外阴影和模糊转为原生效果，去除与外层矩阵匹配的重复旋转，并在嵌套布尔运算完成后校正位置再回读。报告中的 filter 和 rotation 为转换计数。未知滤镜、空路径等会中断，按源 ID 修复或重导。预检阶段尚无目标节点。局部抽检可能因字体差异误报，视觉异常不会自动覆盖或重试。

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

运行 `node --test tests/*.test.cjs` 进行模拟编辑器与本机队列测试，需确保端口空闲。测试不覆盖真实客户端及各操作系统兼容性。项目与 MasterGo、Figma 无官方关联。MIT 许可仅适用于仓库代码，请自行确认设计稿及字体的使用授权。

### 离线恢复旧图标和状态栏

优先重新导出原生路径。若旧包缺路径或含复杂滤镜，可从同项目、同样式的可信原生包中明确指定对应节点。先核对外观和版本。下例的 ID 仅作示范。

```sh
node scripts/recover.cjs old.mg.json native.mg.json fixed.mg.json 1:2=3:4 1:5=3:6
```

每对左侧为旧节点，右侧为原生节点。脚本核对项目名、层名、层级、尺寸、可见性、布尔类型和变换，允许根位置不同。选中组时只恢复空 SVG、蒙版、重复路径和布尔内带矩阵的路径。直接指定 SVG 叶节点会使用参考矢量的路径、填充、描边、效果与透明度，保留原 ID 和位置。脚本无法判断图案和颜色是否一致。检查输出清单后用 Figma 插件按原画板 ID 重建副本并放大核对。输出必须是新文件。所有包与清单均留在仓库外。

## 图片裁剪复核

升级时重新打开两个插件并在新任务中使用配套服务。旧配对版本会被拒绝。每个 CROP 填充单独保存可用的归一化矩阵。MasterGo 可能不提供该值。缺失或无效时暂用可替换的 FILL，记录源 ID、填充位置和图片键，批次进入 review。audit.crops 统计有效矩阵，audit.review 统计待核对项。TILE、STRETCH 和非均匀模糊也需复核。

确认同一原图和源图层预览后，运行 `node scripts/crop.cjs input.mg.json patches.json new.mg.json`。下例仅演示 patches.json 格式。坐标按原图宽高归一化，未旋转时两行分别为 [宽度, 0, 左边距] 和 [0, 高度, 上边距]。图层翻转单独处理。index 从 0 开始，描边用 strokes，文字分段加 run 序号。只接受唯一源 ID 和匹配的内嵌图片，拒绝覆盖文件。用新包在新页复核单画板的裁剪、蒙版渐变和模糊。

```json
[{"id":"1:3","field":"fills","index":0,"key":"i0","imageTransform":[[0.6,0,0.2],[0,0.5,0.1]]}]
```
