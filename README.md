# Code Atlas

在 VS Code 中打开 C4 Explorer 的 `.c4` 模型并浏览架构图。[语言草案](C4Explorer/Language.md)

1. 在仓库根目录运行 `npm ci`。
2. 用 VS Code 打开仓库，按 `F5` 启动扩展开发宿主。
3. 在开发宿主中打开 `C4Explorer/Orders.c4`，用左上角的目录切换系统全景、系统上下文、容器、组件、代码、动态和部署视图。

拖动画布空白处平移，滚轮以鼠标所在位置为中心缩放。右上角的加减按钮可以切换相邻取景，点击百分比回到默认视图。可点击的节点支持进入对应的下一级视图。动态图顶部可选择步骤，也可以直接点击图上的步骤标记。

目录中的「打开源码」可以并排编辑，模型随文本修改更新。解析错误会显示行列，点击诊断里的「打开源码」可跳到错误位置。默认打开第一个容器视图，模型未声明视图时显示系统全景。

## 随本地 main 更新安装

使用 Node.js 22 或更新版本，在仓库根目录运行一次 `npm run setup:hook`。此后，本地 `main` 的提交更新时，Git 会从该提交打包 VSIX，并更新本机 VS Code 中的 `code-atlas.code-atlas` 扩展。Windows 上会优先查找默认路径中的 Microsoft VS Code。若安装位置不同，可用 `CODE_ATLAS_VSCODE_CLI` 指定 CLI 路径。

如需立即安装当前版本或安装失败后重试，运行 `git hook run reference-transaction -- install`。如果 VS Code 已经打开，执行 `Developer: Reload Window` 加载新版本。
