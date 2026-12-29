# Code Atlas 快速开始

将架构保存在 UTF-8 编码的 `.c4` 文件中，用 VS Code 的 **Code Atlas Diagram** 打开。

```c4
@pos(-400, 0)
person customer "顾客"

@pos(0, 0)
system orders "订单履约平台" {
  @pos(-170, 0)
  @icon("server")
  container api "订单 API" tech "Go"

  @pos(rightOf(api, 138))
  @icon("database")
  container db "订单数据库" tech "PostgreSQL"

  @route(from.right, to.left)
  @label("保存订单")
  rel save api -> db "在事务中保存订单和明细" via "SQL"
}

rel submit customer -> orders.api "提交订单" via "HTTPS"
context overview of orders

@frame(orders)
container internals of orders
```

打开文件时先看到顾客和订单平台。展开平台后，提交订单的连线落到订单 API。工作区文件头和取景可按需添加。

把系统提取到另一个文件后，在入口写 `import { orders } from "./orders.system.c4"`。将它作为外部依赖展示时，使用顶层的 `import external { orders } from "./orders.system.c4"`。关系仍可引用 `orders.api`。

用 `npm run --silent render -- <入口.c4> -o internals.png --view internals` 导出具名视图。可以通过 `--focus` 临时调整取景，通过 `--rect=x,y,width,height` 截取画布区域。

要模拟库存、反馈和外部输入，先打开库存模型，切换到「变量图」。 [库存模型](Inventory.c4) · [变量图语法](Language-Dynamics.md)

[布局注解与内置图标](Language-0.4.md) · [布局示例](Layout-0.4.c4) · [手动布局和截图](Language-0.3.md) · [基础语法和多文件示例](Language-0.2.md)
