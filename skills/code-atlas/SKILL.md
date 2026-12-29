---
name: code-atlas
description: 根据仓库的实际代码和配置编写、更新或校验 Code Atlas 的 .c4 架构模型。用于梳理系统边界、服务依赖、组件、部署拓扑或系统动态（存量、流量与反馈），也可用手动布局和 PNG 截图调整 Code Atlas Diagram 的构图。
---

# 编写 Code Atlas 架构模型

## 从代码提取架构

1. 查找仓库已有的 `.c4` 文件，优先更新已有声明并保留引用路径。新建时使用用户指定的路径，默认用 `architecture.c4`。
2. 从应用入口、包清单和运行配置确认可独立运行或部署的应用与数据存储。沿路由、客户端、消息消费者或部署清单核对调用方向、协议、异步语义和部署位置。
3. 先确定架构图要回答的问题。用系统与容器交代边界和主要依赖，有证据时补充组件、代码或部署图。系统的存量、流量和反馈可声明在变量图中。缺少依据的协议、顺序和部署位置留待确认。

## 使用 Code Atlas DSL

- 文件为 UTF-8，双引号字符串使用 JSON 转义。标识符匹配 `[A-Za-z_][A-Za-z0-9_]*`，区分大小写。元素、关系、环境和视图在文件顶层直接声明。可选的第一行是 `workspace ID "标题"`（无花括号）。
- 系统包含容器，容器包含组件，组件可包含 `class` 或 `interface`（内部可写 `method "签名"`）。容器或组件可声明 `tech "技术"`。同一作用域的元素、关系、变量、连接、回路、动作和导入绑定使用不同 ID。引用的首段从当前位置向外查找，后续各段查直属成员。
- 使用 `import { api, db as store } from "./containers.c4"` 选择源文件直接声明的顶层对象。普通导入放在文件顶层或目标父元素内。使用顶层的 `import external { payments } from "./services.c4"` 引用已有系统的外部边界（仅带入直属 `cloud`）。没有模型可导入时，用 `external system ID "名称"` 声明外部系统。
- 用 `rel ID FROM -> TO "动作" [via "协议"] [async]` 表达调用。端点写到证据能支持的最细层级。画布收起时会把连线投影到可见边界。复用的关系放在所属元素内部，跨文件组合的关系可写在聚合入口。旧版 `dynamic` / `step` 语法已移除，系统动态改用变量图建模。
- 具名静态视图写作 `类型 ID ["标题"] of 焦点`。`landscape` 聚焦工作区，`context` 和 `container` 聚焦系统，`component` 聚焦容器，`code` 聚焦组件。
- 在所属要素中声明变量与动态连接，入口包含变量时画板自动提供「变量图」（[变量图语法](https://github.com/longyi-0x0/code_atlas/blob/main/C4Explorer/Language-Dynamics.md)）：
  - 云朵：`cloud input ID ["名称"]: 单位 = 表达式`、`cloud source|sink ID ["名称"]: 单位`（`external system` 内仅允许声明 `cloud`）。
  - 变量：`stock|constant|state ID ["名称"]: 单位 = 表达式`、`aux|flow ID ["名称"]: 单位 = 表达式 [via 关系路径]`。时间单位支持 `ms`、`s`、`min`、`h`、`d`；内置类型 `Ratio`、`Bool`、`Text`；其余标识符为自定义数量单位，速率单位写作 `数量/时间`（如 `item/h`）。公式支持四则运算、比较、`&&`、`||`、`!`、`min(...)` 和 `max(...)`。
  - 连接与回路：`transfer ID ["名称"] FROM -> TO at 流量路径 [via 关系路径]`（至少一端为 `stock`）；`update ID ["名称"] FROM -> TO = 表达式 [when 条件] [via 关系路径]`（更新 `state`）；`loop ID ["名称"] balancing|reinforcing { 变量1 -> 变量2 -> ... -> 变量1 }`。
  - 动作：`action ID ["名称"] 云朵路径 = 表达式 for 时长表达式`，预设云朵输入值和模拟推进时长供画板点击播放。
- 在 `environment ID "名称"` 中用嵌套 `node ID "名称" [tech "技术"]` 描述部署位置，用 `instance ID of 元素路径` 实例化系统或容器。用 `deployment ID ["标题"] of 焦点 in 环境ID` 取景。两端各有一个匹配实例时才绘制连线，多候选实例会报歧义。

```c4
@pos(-400, 0)
person customer "顾客"

@pos(0, 0)
system shop "商城" {
  @pos(-170, 0)
  container api "订单 API" tech "Node.js" {
    component orderHandler "订单处理"
  }

  @pos(rightOf(api, 138))
  @icon("database")
  container db "订单数据库" tech "PostgreSQL"

  @route(from.right, to.left)
  @label("保存订单")
  rel saveOrder api -> db "在事务中保存订单和明细" via "SQL"
}
rel apiOrder customer -> shop.api "提交订单" via "HTTPS"

context overview of shop
@frame(shop)
container internals of shop
component orderApi of shop.api
```

## 用截图调整构图

在已安装依赖的 Code Atlas 仓库里运行截图命令，传入待绘制模型的真实路径。用图像工具打开生成的 PNG，然后根据命令返回的 JSON 修改 `.c4` 并重新截图。

```sh
npm run --silent render -- "<模型文件路径>" -o overview.png
npm run --silent render -- "<模型文件路径>" -o detail.png --view internals
npm run --silent render -- "<模型文件路径>" -o variables.png --view :variables
npm run --silent render -- "<模型文件路径>" -o region.png --focus shop --rect=-160,-100,320,200
```

- `@pos(x, y)` 固定卡片中心。`@pos(rightOf(api, 64))` 将卡片放在同级 `api` 的右侧并保留 64 单位的边缘间距。用 `nodes[].local` 查看父级坐标中的中心和尺寸。
- 用 `@icon("database")`、`@icon("queue")` 或 `@icon("terminal")` 等内置图标，也可写相对于声明文件的 SVG 路径。
- 用 `@route(from.right, to.left)` 把线头吸附到卡片边缘。可插入共同父级坐标中的拐点，用 `@path('M ...')` 绘制 SVG 曲线。可叠写 `@label("短文字")` 控制结构图上的连线标签。
- `--view` 选择具名视图（传 `:variables` 可导出变量图快照），`@frame(shop)` 设置静态视图的初始取景。可同时用 `--focus` 临时调整镜头，用 `--rect` 截取指定画布区域。用 `pathStatuses[]` 查手动走线状态，用 `world` 和 `pixelsPerUnit` 将像素换算为画布坐标。

## 验证并交付

在已安装 Node.js 依赖的 Code Atlas 仓库根目录执行以下命令。传入入口的真实路径，使相对导入从该文件所在目录解析。逐个校验改动的文件和受影响的聚合入口。也可用 VS Code 的 **Code Atlas Diagram** 打开模型核对画布和诊断。

```sh
node -e "const fs = require('node:fs'); const filename = process.argv[1]; require('./src/diagram').buildDiagrams(fs.readFileSync(filename, 'utf8'), { filename })" -- "<模型文件路径>"
```

交付模型路径与主要取景，并说明尚未核实的模型事实和验证范围。[0.4 注解与内置图标](https://github.com/longyi-0x0/code_atlas/blob/main/C4Explorer/Language-0.4.md) · [可直接打开的 0.4 布局示例](https://github.com/longyi-0x0/code_atlas/blob/main/C4Explorer/Layout-0.4.c4) · [基础语法与多文件示例](https://github.com/longyi-0x0/code_atlas/blob/main/C4Explorer/Language-0.2.md)
