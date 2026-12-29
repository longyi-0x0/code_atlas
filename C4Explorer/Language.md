# Code Atlas 0.3 快速开始

将架构保存在 UTF-8 编码的 `.c4` 文件中，用 VS Code 的 **Code Atlas Diagram** 打开。

```c4
person customer "顾客"

system orders "订单履约平台" {
  container api "订单 API" tech "Go"
  container db "订单数据库" tech "PostgreSQL"
  rel save api -> db "保存订单" via "SQL"
}

rel submit customer -> orders.api "提交订单" via "HTTPS"
context overview of orders
```

打开文件时先看到顾客和订单平台。展开平台后，提交订单的连线落到订单 API。工作区文件头、取景和交互场景均可按需添加。

把系统提取到另一个文件后，在入口写 `import { orders } from "./orders.system.c4"`。将它作为外部依赖展示时，使用顶层的 `import external { orders } from "./orders.system.c4"`。关系仍可引用 `orders.api`。

需要控制构图时，在节点声明上方写 `@pos(x, y)` 固定中心，在 `rel` 声明上方写 `@path('M ...')` 绘制连线。`npm run --silent render -- <入口.c4> -o overview.png` 导出全景 PNG，也可以通过 `--focus` 展开局部，通过 `--rect=x,y,width,height` 截取画布区域。

[0.3 手动布局和截图](Language-0.3.md) · [基础语法和多文件示例](Language-0.2.md) · [可直接打开的订单模型](Orders.c4)
