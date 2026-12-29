# Code Atlas

在 VS Code 中打开 C4 Explorer 的 `.c4` 模型并浏览架构图。[语言草案](C4Explorer/Language.md)

1. 在仓库根目录运行 `npm ci`。
2. 用 VS Code 打开仓库，按 `F5` 启动扩展开发宿主。
3. 在开发宿主中打开 `C4Explorer/Orders.c4`。如果文件以文本打开，在标签页的「重新打开编辑器的方式」中选择 Code Atlas Diagram。

## 在同一张画布上探索

从系统全景开始，依次点击「订单履约平台」→「订单编排服务」→「OrderWorkflow」，就能从容器、组件看到类和接口。蓝色节点标出内部元素的数量，点击其他节点或连线可以查看详情和定位到源码。

- 拖动平移，滚轮或双指缩放。内部结构根据节点在屏幕上的大小展开和收起。底部比例尺显示画布单位，缩放百分比以全景为基准。
- 右侧显示当前层级，点击可聚焦指定范围。用左上角路径或 `Esc` 返回，`F` 适应当前范围，`0` 或点击缩放比例回到全景。
- 点击左上角工作区或按 `/` 搜索节点和视图。静态层级由模型的包含关系生成，无需逐层声明视图。
- 顶部可切换模型中定义的动态图和部署图。动态图用左右方向键或步骤列表逐步追踪调用，返回架构图时恢复原来的位置。

「源码」可并排编辑，模型随文本修改更新。解析错误会显示行列，点击诊断里的「打开源码」可跳到错误位置。

## 随本地 main 更新安装

使用 Node.js 22 或更新版本，在仓库根目录运行一次 `npm run setup:hook`。此后，本地 `main` 的提交更新时，Git 会从该提交打包 VSIX，并更新本机 VS Code 中的 `code-atlas.code-atlas` 扩展。Windows 上会优先查找默认路径中的 Microsoft VS Code。若安装位置不同，可用 `CODE_ATLAS_VSCODE_CLI` 指定 CLI 路径。

如需立即安装当前版本或安装失败后重试，运行 `git hook run reference-transaction -- install`。如果 VS Code 已经打开，执行 `Developer: Reload Window` 加载新版本。
