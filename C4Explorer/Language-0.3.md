# Code Atlas DSL 0.3

0.3 在 [0.2 模型语法](Language-0.2.md) 上增加结构图的手动布局。已有 `.c4` 文件可以直接打开。位置与路径可逐个添加，适合先生成模型，再根据截图调整布局。[可打开的示例](Layout-0.3.c4)

## `@pos(x, y)` 固定节点中心

```c4
@pos(-400, 0)
person customer "顾客"

@pos(0, 0)
system orders "订单系统" {
  @pos(-170, 0)
  container api "订单 API" tech "Node.js"

  @pos(170, 0)
  container database "订单数据库" tech "PostgreSQL"
}
```

- `person`、`system`、`external system`、`container`、`component`、`class` 和 `interface` 支持 `@pos`。注解从新行开始，写在对应声明的关键字前。同一声明可注解一次。
- `x` 向右、`y` 向下。顶层使用画布坐标。子元素使用父元素内容区的坐标，原点在父元素中心下方 `5.5%` 父元素高度处。子元素和该层路径一起缩放以放入父元素。移动父元素会移动内部的节点和路径。
- 位置随元素定义导入。如果同一元素在另一个入口被导入为子元素，该位置以新父元素的内容区为基准。接受正负整数、小数和科学计数法，坐标范围为 `[-1000000, 1000000]`。
- 未标注的节点沿用自动布局，遇到已固定的节点时会在同一列避让。多个固定节点可以重叠，由作者调整。结构场景含手动标注时，宽窄窗口共用同一套几何数据。

## `@path('SVG path data')` 绘制关系

```c4
@path('M -299 0 H -132')
rel submit customer -> orders "提交订单" via "HTTPS"
```

- `@path` 从新行开始，写在 `rel` 关键字前。同一关系可注解一次。单双引号均可，双引号使用模型原有的 JSON 转义。
- 使用 SVG `d` 属性的指令，从 `M` 或 `m` 开始。支持绝对和相对坐标、直线、贝塞尔曲线、圆弧和闭合。绝对坐标、参数和半径的绝对值须在 `1000000` 以内。
- 路径坐标以两端共有的最深父级为基准。例如 `orders.api → orders.database` 使用 `orders` 内容区坐标，`customer → orders.api` 使用顶层画布坐标。关系写在哪个声明块里不影响路径坐标。
- 手绘路径按给定起终点绘制，箭头方向取路径末端的方向。移动节点后，如需保持连线贴合，随之更新路径坐标。多个自定义路径可以分别绘制，关系标签沿各自路径尝试避让。
- 关系的真实端点同时显示时使用手绘路径。缩小画布触发端点折叠时，连线会自动连接可见祖先。具名静态视图共用结构图的布局。动态和部署场景各自自动布局。

## AI 截图工具

在 Code Atlas 仓库执行 `npm ci`，然后使用本地 Chrome、Edge 或 Playwright Chromium 导出 PNG。可通过 `--browser` 或 `CODE_ATLAS_BROWSER` 指定浏览器路径。如果需要安装 Chromium，可运行 `npx playwright-core install chromium`。

```sh
# 全景
npm run --silent render -- C4Explorer/Layout-0.3.c4 -o overview.png

# 展开订单系统，或用 --view internals 打开具名视图
npm run --silent render -- C4Explorer/Layout-0.3.c4 -o orders.png --focus orders

# 截取订单系统附近的画布，参数依次为左上角 x、y、宽、高
npm run --silent render -- C4Explorer/Layout-0.3.c4 -o region.png --focus orders --rect=-160,-100,320,200
```

工具读取已保存的入口和导入文件，使用与 VS Code 画布相同的卡片、连线和标签渲染器。`--focus` 展开指定元素及其祖先。`--view` 支持具名架构图、部署图和变量图，变量图的 ID 为 `:variables`。`--rect` 可与 `--focus` 或 `--view` 一起使用。`--width` 和 `--height` 默认是 `1440` 和 `900`，裁剪时作为输出像素上限，保留区域比例。`--orientation tall` 可查看纯自动布局在窄画布中的效果。

标准输出为 JSON，包含 PNG 路径、图层中的节点几何和像素映射。AI 可以读取 PNG，再用以下字段调整源码。

| 字段 | 含义 |
| --- | --- |
| `world.x`、`world.y`、`pixelsPerUnit` | PNG 左上角的画布坐标和每单位的像素数。像素 `(u, v)` 对应 `(world.x + u / pixelsPerUnit, world.y + v / pixelsPerUnit)`。 |
| `nodes[].local` | 元素在其父作用域中的中心坐标和尺寸，可直接用来编写 `@pos` 和同层连线路径。未标注坐标的窄屏自动布局可先用默认的 `wide` 截图，再添加标注。 |
| `nodes[].x`、`y`、`width`、`height` | 节点在画布中的中心坐标和尺寸，可用于选择 `--rect`。 |
| `paths[]` | 已显示的手绘路径及其局部坐标转换。用 `(worldX - x) / scale`、`(worldY - y) / scale` 把画布点转回对应关系的路径坐标。 |
