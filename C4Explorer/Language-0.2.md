# Code Atlas DSL 0.2 规范

本文保留 0.2 的语法记录。当前版本的系统动态由变量图生成，`dynamic` 和 `step` 已移除。 [变量图语法](Language-Dynamics.md)

本文定义 VS Code 扩展使用的 `.c4` 语法和画布行为。可直接打开 [0.2 订单示例](Orders.c4) 浏览画布。

Code Atlas 让 AI 根据代码维护架构事实，让人从画布理解系统。模型可以从一个文件开始，按系统、容器或组件拆分，再从不同入口查看同一套架构。拆分文件应当保留已有引用、关系方向和画布中的层级。

| 设计问题 | 0.2 的选择 |
| --- | --- |
| 系统和容器用不同扩展名吗？ | 统一使用 `.c4`。可取名 `orders.system.c4`、`api.container.c4`，类型由内容决定。 |
| 每个文件都要声明 `workspace` 吗？ | 可省略。需要给整体命名或通过 ID 引用整体时，写一行文件头。 |
| 一个系统能否独立维护？ | 可以。系统文件可以单独打开，也可以被其他文件导入。 |
| 如何只取一个文件里的部分对象？ | 用 `import { api, db } from "./containers.c4"` 按声明 ID 选择。只有一个对象也使用相同写法。 |
| 如何分拆系统？ | 在父元素内按名称导入子元素。导入位置决定归属。 |
| 如何引用另一个团队的系统？ | 在文件顶层写 `import external { inventory } from "./services.c4"`。当前入口默认展示该系统的边界。 |
| 要先写哪些图才能浏览？ | 无须声明。打开入口就能浏览，具名视图、交互顺序和部署场景按需编写。 |

**阅读路径**　[最小模型](#1-最小模型) · [多文件示例](#2-多文件示例) · [文件与导入](#3-文件与导入) · [名称解析](#4-名称解析) · [元素与关系](#5-元素与关系) · [画布与视图](#6-画布与视图) · [部署](#7-部署) · [语法](#8-语法) · [诊断](#9-诊断) · [AI 维护](#10-ai-维护) · [迁移](#11-迁移) · [验收](#12-验收)

## 1. 最小模型

保存为 `orders.c4` 即可表达一个完整的单系统模型。

```c4
person customer "顾客"

system orders "订单履约平台" {
  container api "订单 API" tech "Go"
  container db "订单数据库" tech "PostgreSQL"

  rel save api -> db "保存订单" via "SQL"
}

rel submit customer -> orders.api "提交订单" via "HTTPS"
```

打开时，读者先看到「顾客 → 订单履约平台」。展开平台后，连线落到「订单 API」，内部出现「订单 API → 订单数据库」。这两种尺度共用 `submit` 这一条调用。若代码只能证明顾客访问了平台，端点就写 `orders`，展开后连线停在平台边界。

文件顶层可以直接写元素、关系、环境和视图，无须 `model` 或 `views` 包装。其他文件可以只导入 `orders`。此时系统内部的 `save` 会随系统引入，文件顶层的顾客和 `submit` 留在原入口。

## 2. 多文件示例

下面四份文件组成同一个零售架构。路径均相对于写下 `import` 的文件。系统和容器都支持一份文件声明多个对象。

```text
architecture/
├── retail.c4
├── services.c4
└── orders/
    ├── orders.system.c4
    └── backends.container.c4
```

### 2.1 零售全景

**`retail.c4`**

```c4
workspace retail "零售业务平台"

import { orders } from "./orders/orders.system.c4"
import { inventory, payment } from "./services.c4"

person customer "顾客"
rel submit customer -> orders.api "提交订单" via "HTTPS"

context orderContext "订单平台的上下游" of orders
```

删除第一行仍可打开全景。保留它时，画布标题为「零售业务平台」，还可以用 `retail` 引用整个范围。这里的三个系统处在同一层级。

### 2.2 订单系统

**`orders/orders.system.c4`**

```c4
import external { inventory as stock, payment } from "../services.c4"

system orders "订单履约平台" {
  import { api, orchestrator } from "./backends.container.c4"
  container db "订单数据库" tech "PostgreSQL"

  rel accept api -> orchestrator "提交请求" via "gRPC"
  rel reserve orchestrator -> stock "预留库存" via "gRPC"
  rel charge orchestrator -> payment "发起扣款" via "HTTPS"
  rel persist orchestrator -> db "读写订单" via "SQL"
}

dynamic checkout "提交订单" of orders {
  step orders.accept
  step orders.reserve
  step orders.charge
  step orders.persist "保存订单"
}
```

`api` 和 `orchestrator` 属于订单系统。库存和支付位于该系统之外。`stock` 是库存系统在本文件的别名。读者可以逐步查看「提交订单」，最后一步的「保存订单」只在这个场景中使用。

### 2.3 同一文件中的两个容器

**`orders/backends.container.c4`**

```c4
container api "订单 API" tech "Go"

container orchestrator "订单编排服务" tech "Java" {
  component handler "订单处理器"
  component workflow "订单工作流" {
    class submitOrder "SubmitOrder" {
      method "+ execute(orderId) : void"
    }
    interface inventoryPort "InventoryPort" {
      method "+ reserve(orderId) : void"
    }
    rel call submitOrder -> inventoryPort "调用"
  }
  component policy "订单策略"

  rel dispatch handler -> workflow "提交指令"
  rel validate workflow -> policy "校验规则"
}
```

独立打开这个文件时可以分别查看两个容器。若把 `orchestrator` 原样移回订单系统，只需把导入列表缩为 `{ api }`。`orders.orchestrator.workflow` 等路径保持不变。

### 2.4 同一文件中的三个系统和一个外部边界

**`services.c4`**

```c4
system inventory "库存系统" {
  container api "库存 API"
  container db "库存数据库"
  rel reserve api -> db "锁定可用库存" via "SQL"
}

external system bank "银行支付网关"

system payment "支付系统" {
  container api "支付 API"
  rel debit api -> bank "申请扣款" via "HTTPS"
}

system returns "退货系统"
```

银行没有可导入的模型，用 `external system` 声明一个边界。库存和支付都能使用局部 ID `api`。零售入口只选择了 `inventory` 和 `payment`，所以能看到支付引用的银行，但不会出现未选中的退货系统。

### 2.5 换一个入口会看到什么

| 打开的文件 | 入口内的内容 | 外部边界 |
| --- | --- | --- |
| `retail.c4` | 顾客、订单、库存、支付 | 银行支付网关 |
| `orders.system.c4` | 订单系统，可以展开到编排服务和工作流 | 库存、支付 |
| `backends.container.c4` | 订单 API、订单编排服务及其内部结构 | 无 |
| `services.c4` | 库存、支付、退货 | 银行支付网关 |

从订单画布进入支付源模型时，镜头聚焦 `services.c4` 中的 `payment`，可以看到它依赖的银行。回到零售全景，`stock` 和 `inventory` 指向同一个库存系统，预留库存连线仍指向它。

## 3. 文件与导入

### 3.1 文件、入口和工作区

每个 `.c4` 文件都可以独立打开。**入口**指用户当前打开的文件。它决定这次浏览包含哪些声明。文件名、目录名和 `.system`、`.container` 等中间后缀不参与类型判断。

`workspace retail "零售业务平台"` 是可选的文件头。每个文件最多一行，出现在第一条声明处，不带花括号。它提供整体 ID 和标题，不增加 C4 层级，也不为元素路径添加前缀。引用仍写 `orders.api`。

- 省略文件头时，只有一个内部根元素就使用它的名称作标题，其他情况使用文件名去掉最后的 `.c4`。
- 仅为了导入、聚合、显示全景或展开节点，无须声明工作区。需要在 `of` 后引用整个入口时才需要工作区 ID。
- 同一目录、同一仓库或相同的 `workspace` 名称都不会自动合并文件。只有显式导入会连接模型。

### 3.2 按名称选择

**文件路径定位来源，花括号选择对象，导入位置和 `external` 决定对象在画布中的角色。** 下面四种写法分别适用于不同需求。

| 目标 | 写法 |
| --- | --- |
| 只纳入库存 | `import { inventory } from "./services.c4"` |
| 同时纳入库存和支付 | `import { inventory, payment } from "./services.c4"` |
| 同时纳入两个系统，仅给库存起别名 | `import { inventory as stock, payment } from "./services.c4"` |
| 把库存作为外部系统并起别名 | `import external { inventory as stock } from "./services.c4"` |

1. 花括号内填写源文件的顶层声明 ID。每项可以单独写 `as 本地ID`，显示名称保持原样。即使源文件只有一个对象，也必须点名。
2. 一个列表共享同一种导入方式。要把库存纳入当前架构、把支付作为外部依赖，可分别写 `import { inventory } from "./services.c4"` 和 `import external { payment } from "./services.c4"`。
3. 路径是带 `.c4` 后缀的相对文件路径，使用 `/` 分隔，允许 `./` 和 `../`。可以引用已检出到本地的相邻仓库。0.2 不定义网络加载、目录扫描、通配符或默认导入。
4. 源文件中直接声明的顶层 `person`、`system`、`container`、`component`、`class`、`interface` 按 ID 自动可导入。无需写 `export`。外部占位系统、嵌套元素、导入别名和导入来的名称均不自动转出。
5. `workspace`、文件顶层的 `rel`、视图和环境由定义它们的入口管理。它们不随元素导入。需要复用的关系写在所属元素内部。

例如 `services.c4` 中的 `inventory.api` 和 `payment.api` 都是嵌套元素。`import { api } from "./services.c4"` 应报告找不到顶层声明。要引用库存 API，先导入 `inventory` 再写 `inventory.api`。要把某个容器单独交给另一个文件组装，应将它提取为顶层 `container`。

### 3.3 导入位置决定归属

| 写入位置 | 普通 `import` 可以选择的类型 | 导入结果 |
| --- | --- | --- |
| 文件顶层 | 任一可导入的元素类型 | 当前入口的并列根元素 |
| `system` 内 | `container` | 系统的直属容器 |
| `container` 内 | `component` | 容器的直属组件 |
| `component` 内 | `class`、`interface` | 组件的代码元素 |
| `class`、`interface`、视图、环境内 | 无 | 报告不允许导入 |

`import external` 只写在文件顶层，只能选择源文件直接定义的 `system`。它让当前入口可以引用系统及其已声明的成员路径，画布默认只展示系统边界。需要查看内部结构时，打开该声明所在文件并聚焦对应 ID。

当系统和容器分别由不同文件维护时，普通导入与原位声明产生相同的包含层级。导入不改变被引入代码的名称查找环境。独立文件中的容器不能借用导入方的局部名称，跨容器协作通常写在父系统内。

### 3.4 选中一个对象时还会带入什么

| 源文件中的内容 | 普通导入 `{ payment }` | 外部导入 `{ payment }` |
| --- | --- | --- |
| 支付系统的名称和来源 | 保留 | 保留 |
| 内部 API、成员关系 `debit` | 带入，可展开 | 不在本画布展开或绘制内部关系 |
| `debit` 引用的外部银行 | 作为依赖边界显示 | 不沿外部引用继续展开 |
| 同文件的 `inventory`、`returns` | 不带入 | 不带入 |
| 源文件的视图、环境、顶层关系 | 不带入 | 不带入 |

普通导入递归包含选中元素的子元素、内部导入和内部关系。内部关系显式引用的外部系统作为边界保留，不向调用方额外注入同名变量。若关系依赖另一个未选中的普通根元素，且当前组合里没有该对象，应报告缺失依赖，提示补充命名导入或把跨根关系移到聚合入口。禁止静默丢边或把整份文件带入。

例如第 2 节中，零售入口只导入 `orders` 时，仍能看到库存与支付的外部边界。要在零售入口新增指向库存的关系，需要显式导入库存并在该入口获得本地名称。

## 4. 名称解析

### 4.1 ID、路径和作用域

ID 用于引用，双引号内的名称用于画布。修改「订单 API」的显示文字不会改变 `orders.api`。同一作用域中，直接声明与导入后的本地名称共享一张名称表，禁止同名。不同系统都可以有名为 `api` 的容器。

| 写法 | 在第 2 节中的含义 |
| --- | --- |
| `api` | 在 `orders` 内指向直接导入的订单 API |
| `orders.api` | 从订单文件或零售入口指向同一个容器 |
| `stock` | 在订单文件中指向 `services.c4` 的 `inventory` |
| `inventory.api` | 在零售入口指向库存 API |
| `orders.orchestrator.workflow` | 依次进入系统、容器和组件 |
| `orders.reserve` | 订单系统内声明的关系，可供 `step` 引用 |
| `inventory.reserve` | 库存系统内的另一条关系 |

允许前向引用。先收集作用域中的声明与导入，再解析引用。首段 ID 从当前位置逐层向外查找，采用最近的匹配。点号之后的每一段只查前一段的直属成员。首段命中后若后续成员不存在，直接报错。视图的 `of` 决定取景范围，不改变名称查找规则。

`as` 只改变当前作用域的绑定。例如写了 `inventory as stock` 后，本文件用 `stock.api`，源文件仍使用 `inventory.api`。若需要保留原有路径，移动或拆分文件时保留原来的本地 ID。

### 4.2 同一对象和同名对象

解析器按**规范化后的源文件路径与文件内的声明路径**识别一次加载中的对象。文件路径相同但声明 ID 不同，是两个对象。不同文件里同名的两个系统也保持独立。文件路径、显示名称或别名单独都不足以判断身份。

- 同一来源经不同文件、别名或相对路径抵达同一入口，只产生一个模型对象。关系也按声明身份去重。两条 ID 不同的关系即使端点相同也要保留。
- 同一系统同时被普通导入和外部引用时，当前入口采用普通导入的完整定义。原引用仍连接到同一对象。单独打开原文件时恢复该文件自己的外部边界。
- 同一元素在一次组合中只能有一个结构父级。把同一个容器声明同时装入两个系统应报错。部署副本通过 `instance` 表达。
- 外部引用可以相互指向。解析器先登记声明，再解析依赖，遇到已登记的外部目标就复用。包含关系必须形成无环层级。检查循环时区分声明和文件，两个文件相互引用不必然构成包含环。

运行时来源身份用于合并。画布定位和模型引用使用逻辑路径。将内联容器提取到另一文件后，来源位置会变化，只要归属与本地 ID 不变，逻辑路径就不变。

## 5. 元素与关系

### 5.1 模型层级

| 声明 | 表达的事实 | 可包含的元素 |
| --- | --- | --- |
| `person` | 使用系统的人或角色 | 无 |
| `system` | 有明确职责边界的软件系统 | 容器 |
| `external system` | 没有可导入模型的外部软件系统 | 无 |
| `container` | 可运行的应用、服务或数据存储 | 组件 |
| `component` | 容器内承担一项职责的模块 | 类、接口 |
| `class`、`interface` | 需要展示的代码类型 | `method` 签名 |

每个元素都有 ID 和显示名称。名称后可再写一个描述字符串。容器和组件还可以写 `tech "技术"`。组件未写技术时继承所在容器的技术。独立打开组件且没有父容器时，缺省技术保持为空。

```c4
container billing "计费服务" "计算订单金额并生成账单" tech "Java" {
  component pricing "定价策略" "计算折扣与税费"
}
```

数据库按容器建模。只有需要解释实现细节时才展开到代码层。`method` 保存原始签名文本，不能作为独立关系端点。

### 5.2 关系只声明一次

```c4
rel publish orders.api -> events "发布订单事件" via "Kafka" async
```

这条关系假设当前作用域已有 `orders.api` 与 `events`。箭头左侧是发起方，右侧是接收方。动作描述必填，`via` 描述协议或通信机制，`async` 标记异步。两者同时出现时先写 `via`。没有异步标记时沿用默认实线，画布用虚线表示显式异步。

- 文件顶层、系统、容器和组件内均可声明关系。关系 ID、起点和终点都要写全，不提供匿名边或隐式起点。
- 端点必须解析到架构元素。工作区、环境、部署实例、视图和其他关系均不能作为端点。
- 同一对端点可以有多种动作。每种动作使用独立 ID，动态图通过该 ID 精确选边。
- 关系写在负责维护它的最小公共范围内。两个容器的协作写在系统内。两个独立系统的组合关系可写在聚合入口。系统对已知外部服务的调用可写在调用方系统内，随该系统复用。
- 已知调用具体容器时直接引用该容器。不能仅为了全景可见就重复添加同义的系统级关系。

## 6. 画布与视图

### 6.1 打开文件时

系统入口默认显示全景。独立容器、组件或代码文件从它所声明的根元素开始展示。混合文件按真实根元素展示，不凭空添加父系统。读者通过缩放、聚焦和返回在同一张画布上探索。一个服务可以展开到组件，旁边的服务仍保持收起。

收起元素时，跨边界关系的端点投影到最近的可见祖先，两个端点都落到同一边界的内部关系暂时隐藏。展开时恢复真实端点。投影只改变连线的显示位置，不创建关系，不推断未声明的内部入口。画布应能从汇总连线追溯到底层关系。

位置、颜色、缩放、搜索结果、选择状态和导航历史由编辑器管理。浏览画布不会改写模型。对有源文件的外部系统应提供进入源声明和返回原入口的操作。

### 6.2 七种 C4 视图

具名视图直接写在文件顶层。通用形式为 `类型 视图ID ["标题"] of 焦点`。ID 用于稳定定位，标题用于展示。没有自定义标题时使用焦点名称与视图类型，部署图还显示环境名。

| 视图 | 焦点 | 默认展示内容 |
| --- | --- | --- |
| `landscape` | 工作区 | 人员、系统及其依赖，区分当前入口内外 |
| `context` | 系统 | 该系统和直接与它交互的人及其他系统 |
| `container` | 系统 | 直属容器以及与它们交互的人和其他系统 |
| `component` | 容器 | 直属组件以及与它们交互的人、其他容器和系统 |
| `code` | 组件 | 类、接口、方法签名及其关系 |
| `dynamic` | 工作区、系统或容器 | 在指定范围内依次发生的交互 |
| `deployment` | 工作区或系统 | 指定环境中的节点、实例与可确定的连接 |

前五种视图共享画布。显式声明相当于保存一个可检索的取景入口。下面几行可附加到第 2 节的 `retail.c4`，无需改变任何元素。

```c4
landscape business "零售全景" of retail
context overview of orders
container services "订单服务与存储" of orders
component orchestration of orders.orchestrator
code implementation of orders.orchestrator.workflow
```

`container` 和 `component` 同时用于元素和视图。顶层解析器读完 ID 和可选标题后，如果出现 `of`，按视图处理。否则必须有显示名称，按元素处理。元素内部只允许符合层级的模型声明。

### 6.3 动态图

动态图显式描述顺序。每个 `step` 引用一条已有关系，按出现顺序从 1 编号。方向、协议与异步标记继承关系。可选字符串只覆盖这一步的动作文字。同一关系可重复出现。0.2 仅表达串行步骤，不定义分支、并发、自动回程或重试次数。

| `dynamic` 的焦点 | 每个步骤允许的端点 |
| --- | --- |
| 工作区 | 人员、系统 |
| 系统 | 人员、该系统的直属容器、其他系统 |
| 容器 | 人员、该容器的直属组件、其他容器、所在系统之外的系统 |

解析器校验真实端点。静态画布的缩放投影不会把越界的步骤变成合法步骤。例如第 2 节的 `orders.accept` 连接两个容器，可以放进 `of orders` 的场景。它不能直接放进 `of retail` 的系统级场景。

若在零售入口复用订单的调用顺序，可显式声明自己的 `dynamic` 并引用 `orders.accept` 等成员关系。导入订单系统不会自动复制订单文件的场景菜单。

## 7. 部署

将下面的声明附加到第 2 节的 `orders/orders.system.c4`，可以表达订单系统在生产环境中的部署位置。

```c4
environment prod "生产环境" {
  node east "华东一区" {
    node apiPod "api-01" tech "Pod" {
      instance api01 of orders.api
    }
    node appPod "app-01" tech "Pod" {
      instance app01 of orders.orchestrator
    }
    node dbHost "db-01" tech "PostgreSQL" {
      instance db01 of orders.db
    }
  }
}

deployment production "订单生产部署" of orders in prod
```

`environment` 描述真实部署环境。`node` 可以嵌套，表示地域、主机、集群或运行节点。`instance` 需要自己的 ID，只能指向已有系统或容器。节点名和实例名在直属父级内唯一。实例的 `of` 以及部署图的焦点、环境都从文件作用域查找。

先按焦点和环境筛选实例，再对每条关系匹配两端。两端各有一个可见实例时连线。任一端没有实例时不画这条边。两端都有实例且任一端有多个候选时报告歧义，不能猜测流量路由。

上例应出现三个实例和两条连线。订单 API 调用编排服务，编排服务访问数据库。库存与支付没有在本环境中提供实例，因此不生成通往它们的部署连线。模型中的两条关系保持不变。

## 8. 语法

### 8.1 词法

- 文件使用 UTF-8。空格、制表符和换行分隔词元，缩进不影响语义。字符串外的 `//` 注释延续至行尾。
- `ID` 匹配 `[A-Za-z_][A-Za-z0-9_]*`，区分大小写。声明关键字使用小写，按语法位置识别。限定路径各段都是 ID。
- `STRING` 是双引号字符串，遵循 JSON 字符串转义规则。中文名称、说明、技术、协议、签名和文件路径均写在字符串内。
- `->` 表示关系方向，`.` 访问成员，`,` 分隔导入项。导入列表至少一项，不允许尾随逗号。声明不需要分号。

### 8.2 文法

下列 EBNF 使用 `?` 表示可选，`*` 表示零次或多次，`+` 表示一次或多次，`|` 表示选择。每行定义一条规则。层级、名称可见性、焦点类型和关系端点按前文语义校验。

```ebnf
file = workspace? statement*
workspace = "workspace" ID STRING
statement = use | external_use | element | boundary | relation | view | environment

use = "import" selection "from" STRING
external_use = "import" "external" selection "from" STRING
selection = "{" binding ("," binding)* "}"
binding = ID ("as" ID)?
path = ID ("." ID)*

element = person | system | container | component | code_type
label = ID STRING STRING?
tech = "tech" STRING
person = "person" label
boundary = "external" "system" label
system = "system" label ("{" (container | use | relation)* "}")?
container = "container" label tech? ("{" (component | use | relation)* "}")?
component = "component" label tech? ("{" (code_type | use | relation)* "}")?
code_type = ("class" | "interface") label ("{" method* "}")?
method = "method" STRING
relation = "rel" ID path "->" path STRING ("via" STRING)? "async"?

view = static_view | dynamic | deployment
focus = ID STRING? "of" path
static_view = ("landscape" | "context" | "container" | "component" | "code") focus
dynamic = "dynamic" focus "{" step+ "}"
step = "step" path STRING?
deployment = "deployment" focus "in" ID

environment = "environment" ID STRING "{" node* "}"
node = "node" ID STRING tech? "{" (node | instance)* "}"
instance = "instance" ID "of" path
```

### 8.3 建议的解析顺序

1. 逐文件解析语法，为每个声明、导入项和引用保留文件路径、行列与源码范围。
2. 建立各文件的顶层可导入声明表和嵌套作用域。允许先引用、后声明。
3. 逐项解析命名导入。检查源 ID、别名冲突、允许的父子类型和结构归属。根据入口合并同源对象，记录普通导入与外部引用。
4. 在声明原来的作用域解析端点、视图、步骤和实例。确认选中的子图具备所需依赖，再计算画布可见范围。
5. 生成静态画布、场景及源码映射。文件变更时重新校验受影响的入口。失败时保留上次有效画布并定位到出错文件。

## 9. 诊断

错误信息应包含出错文件和位置、实际名称或类型、期望内容及一个可执行的修复建议。跨文件错误同时给出导入位置和目标声明位置。以下均为**应报错的反例**。

| 输入或情形 | 诊断及修复 |
| --- | --- |
| `import "./services.c4"` | 缺少名称列表。即使只有一个声明也要写 `import { inventory } from "./services.c4"`。 |
| `import { warehouse } from "./services.c4"` | 找不到可导入的 `warehouse`。列出该文件可选的 `inventory`、`payment`、`returns`。 |
| 两个文件都导入了名为 `api` 的元素到同一作用域 | 报告两个来源，建议给其中一项加 `as orderApi`。 |
| `inventory as stock` 后仍引用 `inventory.api` | 当前文件没有这个绑定。建议改用 `stock.api`。 |
| 在 `system` 内导入 `payment` 系统 | 期望容器，实际为系统。作为依赖时改在文件顶层使用 `import external`。 |
| 外部导入一个 `container` | 外部导入仅接受系统。可导入其所属系统，按成员路径引用容器。 |
| 普通导入的成员依赖未选中的内部对象 | 指出依赖它的关系和缺失对象，补充命名导入或调整关系所属范围。 |
| `component bad of orders` | 组件图需要容器。可改为 `component bad of orders.orchestrator`。 |
| `step orders.api` | 步骤需要关系，实际是容器。可选用 `orders.accept`。 |
| `instance w of orders.orchestrator.workflow` | 组件不能实例化。应引用系统或容器。 |
| 路径不存在、容器归属冲突或循环包含 | 输出相关导入链和位置，提示修正路径或归属。不要将合法的外部互引判为包含环。 |

## 10. AI 维护

优先让一次改动只涉及拥有该事实的声明。人主要阅读画布，因此显示名称、职责与动作要能离开源代码独立理解。

| 任务 | 建议做法 |
| --- | --- |
| 新建模型 | 从应用入口、构建配置、服务调用、消息收发和部署清单确认事实。先写最小可浏览结构。 |
| 选择文件 | 小系统可放在一份文件中。需要独立维护的系统或容器再拆开。同一团队共同维护的多个对象可留在同一文件。 |
| 修改既有模型 | 先定位源定义和引用它的入口。保留已有 ID、别名和无关声明。显示名称改变时只改字符串。 |
| 复用已有对象 | 查看目标文件的顶层声明，按 ID 选择需要的对象。不要依据文件名猜测对象类型或复制一份定义。 |
| 增加依赖 | 优先引用已有系统。第三方无源码时可写外部占位。关系写到证据能支持的最细端点，未知协议、技术或部署位置留空。 |
| 添加场景 | 只在有证据表明调用顺序时编写 `dynamic`。不要根据关系声明顺序推断业务流程。 |
| 完成交付 | 校验被改文件和所有受影响的入口。核对视图、步骤、部署连线与未选中元素，说明尚未验证的假设。 |

例如，新增一个与库存系统并列的审计系统 `audit` 时，只改 `services.c4`。订单的外部依赖列表和零售全景都不应自动增加审计系统。若只修改库存的显示名称，所有入口中的库存标签应同步更新。

## 11. 迁移

从 0.1 升级的模型需要转换为 0.2。按以下顺序迁移已有模型。

1. 将 `workspace id "标题" { ... }` 改为单行文件头。先保留 ID，避免破坏指向整个工作区的视图。
2. 去掉 `model` 和 `views` 两层括号，原有元素、关系、环境和视图移至顶层。保留系统、容器、组件的包含关系。
3. 把原来的全局短 ID 改为在当前位置可解析的路径。可以先把关系留在顶层，再把需要跟随元素复用的关系移入所属声明。
4. 同步修改 `of`、`step`、`instance` 与关系端点。保留原有具名视图，确认无外部引用后再按需精简。
5. 需要拆文件时，提取完整声明并在原位置按名称导入。逐个入口对比拆分前后的元素路径、关系、场景和部署结果。

以 [订单示例](Orders.c4) 中的订单编排服务为例，`reserve` 移入了 `orders` 系统。

| 0.1 | 0.2 |
| --- | --- |
| `workspace retail "零售业务" { ... }` | `workspace retail "零售业务"` |
| 在 `model` 内写 `rel reserve order -> stock "预留库存" via "gRPC"` | 将同一行移到 `system orders` 内，两个直属容器仍可用短 ID |
| `component orchestration of order` | `component orchestration of orders.order` |
| `code implementation of workflow` | `code implementation of orders.order.workflow` |
| `step reserve` | `step orders.reserve` |
| `instance order01 of order` | `instance order01 of orders.order` |

## 12. 验收

以第 2 节的四个文件为基准。每项变更独立进行。

| 操作 | 期望结果 |
| --- | --- |
| 打开 `retail.c4` | 一名顾客、三个内部系统、一个银行外部边界。库存只有一个节点，没有退货系统。 |
| 删除零售入口的 `workspace` 行 | 全景和 `orderContext` 仍可用，标题来自文件名。 |
| 单独打开订单文件 | 订单内部可展开，库存和支付是外部边界。看不到顾客、银行及退货系统。 |
| 从零售入口删除整个 `services.c4` 导入 | 订单仍引用库存和支付，二者变成外部边界，银行随支付内部结构退出当前画布。 |
| 将该导入的列表缩为 `{ inventory }` | 库存可展开，支付仍为外部边界。 |
| 在 `services.c4` 新增系统 | 已有导入的成员集合不变。新增系统只在源文件及显式选中它的入口出现。 |
| 把订单文件的 `stock` 别名与引用一起改为 `warehouse` | 关系仍指向同一个库存系统，零售入口不需要修改。 |
| 将编排服务内联回订单文件 | `orders.orchestrator.workflow` 和所有步骤仍有效。 |
| 删除全部静态视图声明 | 仍能从全景进入订单、编排服务、工作流和代码层。 |
| 播放 `checkout` | 依次提交请求、预留库存、发起扣款、保存订单。最后一步不改变原始关系名称。 |
| 附加第 7 节部署示例 | 三个实例、两条可确定的连接。再增加一个数据库实例后，报告 `orders.persist` 的候选端点歧义。 |

模型层级与视图含义参考 [C4 官方图示说明](https://c4model.com/diagrams)。文件格式、命名导入、作用域和交互画布规则由 Code Atlas 定义。
