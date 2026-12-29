---
name: code-atlas
description: 根据仓库的实际代码和配置编写、更新或校验 Code Atlas 的 .c4 架构模型。用于梳理系统边界、服务依赖、组件、调用流程或部署拓扑，并在 Code Atlas Diagram 中查看。
---

# 编写 Code Atlas 架构模型

## 从代码提取架构

1. 查找仓库已有的 `.c4` 文件，优先更新已有声明并保留引用路径。新建时使用用户指定的路径，默认用 `architecture.c4`。
2. 从应用入口、包清单和运行配置确认可独立运行或部署的应用与数据存储。沿路由、客户端、消息消费者或部署清单核对调用方向、协议、异步语义和部署位置。
3. 先确定架构图要回答的问题。用系统与容器交代边界和主要依赖，有证据需要解释内部协作时补充组件、代码、动态图或部署图。缺少依据的协议、顺序和部署位置留待确认。

## 使用 Code Atlas DSL 0.3

- 文件为 UTF-8，双引号字符串使用 JSON 转义。标识符匹配 `[A-Za-z_][A-Za-z0-9_]*`，区分大小写。元素、关系、环境和视图在文件顶层直接声明。可选的第一行是 `workspace ID "标题"`。
- 系统包含容器，容器包含组件，组件可包含 `class` 或 `interface`。容器或组件可声明 `tech "技术"`。同一作用域的元素、关系和导入绑定使用不同 ID。引用的首段从当前位置向外查找，后续各段查直属成员。
- 使用 `import { api, db as store } from "./containers.c4"` 选择源文件直接声明的顶层对象。普通导入放在文件顶层或目标父元素内。使用顶层的 `import external { payments } from "./services.c4"` 引用已有系统的外部边界。没有模型可导入时，用 `external system ID "名称"` 声明外部系统。
- 用 `rel ID FROM -> TO "动作" [via "协议"] [async]` 表达调用。端点写到证据能支持的最细层级。画布收起时会把连线投影到可见边界。复用的关系放在所属元素内部，跨文件组合的关系可写在聚合入口。
- 具名静态视图写作 `类型 ID ["标题"] of 焦点`。全景图聚焦工作区，上下文图和容器图聚焦系统，组件图聚焦容器，代码图聚焦组件。
- 用 `dynamic ID ["标题"] of 焦点 { step 关系路径 ["本步说明"] }` 按有证据的顺序引用已有关系。工作区、系统、容器分别用于系统、容器和组件粒度的场景，步骤端点必须符合该粒度。
- 在 `environment ID "名称"` 中用嵌套 `node ID "名称"` 描述部署位置，用 `instance ID of 元素路径` 实例化系统或容器。用 `deployment ID ["标题"] of 焦点 in 环境ID` 取景。两端各有一个匹配实例时才绘制连线，多候选实例会报歧义。

```c4
person customer "顾客"
system shop "商城" {
  container api "订单 API" tech "Node.js" {
    component orderHandler "订单处理"
  }
  container db "订单数据库" tech "PostgreSQL"
  rel saveOrder api -> db "保存订单" via "SQL"
}
rel apiOrder customer -> shop.api "提交订单" via "HTTPS"

context overview of shop
component orderApi of shop.api
dynamic checkout "提交订单" of shop {
  step apiOrder
  step shop.saveOrder
}
```

## 用截图调整构图

在已安装依赖的 Code Atlas 仓库里运行截图命令，传入待绘制模型的真实路径。用图像工具打开生成的 PNG，然后根据命令返回的 JSON 修改 `.c4` 并重新截图。

```sh
npm run --silent render -- "<模型文件路径>" -o overview.png
npm run --silent render -- "<模型文件路径>" -o detail.png --focus shop
npm run --silent render -- "<模型文件路径>" -o region.png --rect=-120,-80,240,160
```

- 在元素关键字上方写 `@pos(x, y)` 固定卡片中心。顶层用画布坐标，子元素用父内容区坐标。`nodes[].local` 返回可用于 `@pos` 的中心和尺寸。可先固定影响构图的节点，再检查其余节点的自动布局。
- 在 `rel` 关键字上方写 `@path('M ...')` 给关系绘制 SVG 路径。路径使用两端共有的最深父级坐标。根据卡片中心和尺寸选边缘上的起终点，再通过截图检查走线和标签位置。
- `--focus` 使用元素的完整 ID。`--view` 使用具名视图 ID。`--rect` 使用画布坐标，可同时指定一个层级或视图。截图 JSON 的 `world` 和 `pixelsPerUnit` 可将图像像素换算回画布坐标。

## 验证并交付

在已安装 Node.js 依赖的 Code Atlas 仓库根目录执行以下命令。传入入口的真实路径，使相对导入从该文件所在目录解析。逐个校验改动的文件和受影响的聚合入口。也可用 VS Code 的 **Code Atlas Diagram** 打开模型核对画布和诊断。

```sh
node -e "const fs = require('node:fs'); const filename = process.argv[1]; require('./src/diagram').buildDiagrams(fs.readFileSync(filename, 'utf8'), { filename })" -- "<模型文件路径>"
```

交付模型路径与主要取景，并说明尚未核实的模型事实和验证范围。[手动布局与截图](https://github.com/longyi-0x0/code_atlas/blob/main/C4Explorer/Language-0.3.md) · [基础语法与多文件示例](https://github.com/longyi-0x0/code_atlas/blob/main/C4Explorer/Language-0.2.md)
