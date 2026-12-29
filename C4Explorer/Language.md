# Code Atlas 0.2 快速开始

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

[完整语法和多文件示例](Language-0.2.md) · [可直接打开的订单模型](Orders.c4) · [迁移步骤](Language-0.2.md#11-迁移)
