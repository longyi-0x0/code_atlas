# Code Atlas

在 VS Code 中打开 C4 Explorer 的 `.c4` 模型并浏览架构图。

[快速开始](C4Explorer/Language.md) · [变量图与系统动态](C4Explorer/Language-Dynamics.md) · [布局与内置图标](C4Explorer/Language-0.4.md) · [基础语法和多文件画布](C4Explorer/Language-0.2.md)

## 手动布局与导出

用 `@pos` 控制卡片位置，用 `@icon` 选择内置图标或本地 SVG。关系支持 `@route` 端点吸附、`@path` SVG 路径和 `@label` 短标签。具名静态视图用 `@frame` 保存初始取景。[0.4 布局示例](C4Explorer/Layout-0.4.c4)

安装仓库依赖后，AI 可以用本机 Chrome、Edge 或 Playwright Chromium 获取截图和坐标数据。

```sh
npm run --silent render -- C4Explorer/Layout-0.4.c4 -o overview.png
npm run --silent render -- C4Explorer/Layout-0.4.c4 -o internals.png --view internals
```

在 VS Code 资源管理器中右键点击 `.c4` 文件，选择「导出为单文件 HTML…」。导出的文件可在浏览器中离线打开，支持缩放、搜索、查看详情和切换视图。

## 安装架构建模技能

在需要生成架构模型的项目目录运行以下命令，然后选择使用的编程助手。

```sh
npx skills add longyi-0x0/code_atlas --skill code-atlas
```

安装后可以输入「用 code-atlas 根据当前项目的代码生成 `architecture.c4`」。在 Codex 中可以用 `$code-atlas` 显式调用。生成的 `.c4` 文件可用 VS Code 的 Code Atlas Diagram 打开。[技能文件](skills/code-atlas/SKILL.md)

## 在 VS Code 中运行扩展

1. 在仓库根目录运行 `npm ci`。
2. 用 VS Code 打开仓库，按 `F5` 启动扩展开发宿主。
3. 在开发宿主中打开 `C4Explorer/Orders.c4`。如果文件以文本打开，在标签页的「重新打开编辑器的方式」中选择 Code Atlas Diagram。

## 在同一张画布上探索

从系统全景开始，依次点击「订单履约平台」→「订单编排服务」→「OrderWorkflow」，就能从容器、组件看到类和接口。蓝色节点上的信息按钮可以查看节点本身的详情，也可以点击其他节点或连线打开详情。

- 拖动平移，滚轮或双指缩放。内部结构根据节点在屏幕上的大小展开和收起。底部比例尺显示画布单位，缩放百分比以全景为基准。
- 右侧显示当前层级，点击可聚焦指定范围。用路径或 `Esc` 返回上一级。路径旁的前进、后退按钮（`[` 和 `]`）可恢复之前的取景和详情。`F` 适应当前范围，`0` 或点击缩放比例回到全景。
- 点击左上角工作区或按 `/` 搜索节点、调用关系、协议、视图或部署图中的实例。节点详情可以固定，也可以在图上突出直接调用关系。
- 模型声明变量后，顶部可切换架构图和变量图。点击左侧动作即可播放预设输入，两张图共享同一次模拟。打开库存模型可以直接体验补货反馈。 [库存模型](C4Explorer/Inventory.c4)
- 模型定义部署图后，可在顶部切换部署环境。

「源码」可并排编辑。入口和导入文件发生变化时，画布会更新。遇到解析错误时，画布保留上一次有效的图。点击「定位错误」可跳到对应文件的行列。

在外部系统的详情中点击「进入源模型」，可以打开其定义文件并聚焦对应系统。点击「返回原入口」回到原来的画布。

## 随本地 main 更新安装

使用 Node.js 22 或更新版本，在仓库根目录运行一次 `npm run setup:hook`。此后，本地 `main` 的提交更新时，Git 会从该提交打包 VSIX，并更新本机 VS Code 中的 `code-atlas.code-atlas` 扩展。Windows 上会优先查找默认路径中的 Microsoft VS Code。若安装位置不同，可用 `CODE_ATLAS_VSCODE_CLI` 指定 CLI 路径。

如需立即安装当前版本或安装失败后重试，运行 `git hook run reference-transaction -- install`。如果 VS Code 已经打开，执行 `Developer: Reload Window` 加载新版本。
