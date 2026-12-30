# Code Atlas DSL 0.4

[打开 0.4 布局示例](Layout-0.4.c4) · [0.3 手动布局与 SVG 路径](Language-0.3.md) · [基础语法与导入](Language-0.2.md)

注解从新行开始，写在对应声明前。同一声明可以叠写不同的注解。`@viewPos` 每个视角可以写一次，其余注解每种至多写一次。

## 卡片位置和图标

```c4
system orders "订单系统" {
  @pos(-170, 0)
  @icon("server")
  container api "订单 API"

  @pos(rightOf(api, 64))
  @icon("./icons/order-store.svg")
  container database "订单数据库" tech "PostgreSQL"
}
```

- `@pos(rightOf(api, 64))` 将卡片放在 `api` 右边，两张卡片垂直居中，边缘间距为 64 个父级坐标单位。引用可写在目标声明之前或之后，可以串联，须引用同一画布父级下的卡片。循环引用会报错。
- `@size(width, height)` 指定结构卡片的宽高。宽高使用与 `@pos` 相同的局部单位，`rightOf` 也会按这个尺寸计算边缘间距。
- `@icon` 可以用于人员、系统、容器、组件、类和接口。内置图标用名字，SVG 用相对于声明该元素的 `.c4` 文件的路径。导入该元素时仍从其声明文件解析路径。
- 自定义 SVG 按比例缩放，保留原色。图标用于卡片和展开后的边界标题。缩略卡片有足够空间时也会显示图标。文件缺失或无法识别时，使用默认图标并提示对应的注解位置。

| 内置名称 | 常见用途 |
| --- | --- |
| `server`、`gateway`、`cloud` | 服务、网关、云平台 |
| `database`、`cache`、`storage` | 数据库、缓存、文件或对象存储 |
| `queue`、`send`、`bell` | 消息队列、事件发布、通知 |
| `terminal`、`code`、`component` | CLI、代码、组件 |
| `person`、`browser`、`phone` | 人员、浏览器、移动端 |

## 视角布局

动态和部署默认按流动关系和部署节点独立取景。选择侧栏的「按结构查看」后，同一个架构元素可以在两个视角使用不同的位置和尺寸。

```c4
system orders "订单系统" {
  @pos(-18, 0)
  @size(220, 148)
  @viewPos(dynamic, 8, -4, 380, 234)
  @viewPos(deployment, -5, 4, 232, 170)
  container stock "库存服务" {
    @viewPos(dynamic, 12, 0)
    stock onHand "在库商品": item = 100 item
  }
}
```

- `@viewPos(视角, dx, dy[, width, height])` 从该视角的自动位置偏移。向右和向下为正。偏移和可选宽高都使用元素的局部单位，随父级布局一起缩放。
- 架构元素可用 `dynamic` 或 `deployment`。变量可用 `dynamic`。省略宽高时由该视角决定尺寸。边界会在需要时扩大，以容纳内部元素。
- 这些注解用于「按结构查看」。默认全景和「全部变量」使用自动布局。导出 PNG 时可用 `--layout overlay` 选择结构布局。以架构元素为 `--focus` 时默认使用结构布局。

## 连线端点和短标签

```c4
@route(from.right(0.28), to.left(0.28))
@label("写入订单")
rel save orders.api -> orders.database "在事务中保存订单和明细" via "PostgreSQL SQL"

@route(from.top, (170, -110), (-170, -110), to.top)
@label("订单变更")
rel notify orders.database -> orders.api "提交后发布订单变更" via "PostgreSQL LISTEN / NOTIFY" async
```

- `from` 和 `to` 指关系的真实端点。边可用 `top`、`right`、`bottom`、`left`。比例从 0 到 1，上下边从左往右数，左右边从上往下数。省略比例取边的中点。
- 每个 `(x, y)` 是一个可选拐点，使用两端共有的最深父级坐标。线头随卡片移动。端点收起后，画布改用自动连线。需要贝塞尔曲线时，可以给关系写 `@path`。每条关系选择一种手动走线。
- `@label` 设置结构图连线上的短文字。关系详情和搜索保留完整动作与协议。

## 保存取景和导出 PNG

```c4
@frame(orders)
container internals "订单系统内部" of orders
```

`of` 决定视图包含的元素和关系。`@frame` 从静态视图的可见元素中选择初始镜头的目标。VS Code 打开视图时会对准该元素，PNG 导出使用同样的取景。

```sh
npm run --silent render -- C4Explorer/Layout-0.4.c4 -o internals.png --view internals
npm run --silent render -- C4Explorer/Layout-0.4.c4 -o api.png --view internals --focus orders.api
```

导出时，`--view` 选择视图，`--focus` 可以临时指定镜头目标。单独使用 `--focus` 会展开元素及其祖先。`--rect=x,y,width,height` 优先决定截图区域。

`paths[]` 返回本次取景层级使用的手绘路径坐标转换。另有 `pathStatuses[]` 报告每条手动走线的状态，状态按视图和展开层级计算，与 PNG 裁剪区域无关。

| 状态 | 含义 |
| --- | --- |
| `applied` | 使用手绘路径或吸附路径 |
| `projected` | 端点投影到可见祖先，使用自动走线 |
| `hidden-by-collapse` | 关系随折叠隐藏 |
| `outside-view` | 所选视图未纳入该关系 |
| `automatic-view` | 该关系在部署图中使用该场景的自动布局 |

SVG 读取或解析问题会出现在 `warnings[]`，其中包含声明文件和注解位置。
