---
name: code-atlas
description: 根据仓库的实际代码和配置编写、更新或校验 Code Atlas 的 .c4 架构模型。用于梳理系统边界、服务依赖、组件、调用流程或部署拓扑，并在 Code Atlas Diagram 中查看。
---

# 编写 Code Atlas 架构模型

## 从代码提取架构

1. 先查找目标仓库中已有的 `.c4` 模型。优先更新适用的模型并保留已有标识符。新建时使用用户指定的路径，未指定时使用 `architecture.c4`。
2. 从应用入口、包清单和运行配置确认可独立运行或部署的应用与数据存储，再沿路由、客户端、消息消费者等入口核对关键调用方向。服务内部需要单独展示的模块用 `component` 表达。第三方软件系统用 `external system` 表达。以实际调用和配置为依据填写协议、异步语义和部署位置。
3. 先确定要回答的架构问题，再选择细节层级。通常用上下文图和容器图交代边界和主要依赖。需要解释内部协作时增加组件图，需要追踪具体场景或运行位置时增加动态图或部署图。缺少依据的关键细节留待确认。

## 使用 Code Atlas 的 `.c4` 语法

- 使用 UTF-8。每个文件声明一个 `workspace`，内部用 `model` 包含元素与关系，用 `views` 声明取景。可另外声明 `environment`。标识符匹配 `[A-Za-z_][A-Za-z0-9_]*`，区分大小写且在整个工作区唯一。双引号字符串使用 JSON 转义。
- 在 `model` 顶层声明 `person`、`system` 和 `rel`。系统包含 `container`，容器包含 `component`，组件可包含 `class` 或 `interface`。在容器或组件的名称和可选描述后用 `tech "技术"` 标记技术栈。
- 在 `model` 顶层用 `rel ID FROM -> TO "动作" [via "协议"] [async]` 声明调用，端点是模型元素的标识符。静态图所需的各层关系应直接声明到相应层级的端点。系统关系不会自动提供容器或组件之间的关系。
- 静态视图使用 `类型 ID ["名称"] of 焦点`。`landscape` 聚焦工作区，`context` 和 `container` 聚焦系统，`component` 聚焦容器，`code` 聚焦组件。
- `dynamic ID ["名称"] of 焦点 { step REL ["本步说明"] }` 按顺序引用已有关系。工作区焦点用于系统层，系统焦点用于其容器层，容器焦点用于其组件层。让每一步的端点符合该视图的取景范围。
- `environment ID "名称"` 中的 `node ID "名称"` 可嵌套，节点通过 `instance ID of 元素ID` 实例化系统或容器。用 `deployment ID ["名称"] of 焦点 in 环境ID` 取景，焦点可以是工作区或系统。部署图只会为两端各有一个可见实例的关系生成连线。若同一关系端点对应多个可见实例，编辑器会报歧义。

```c4
workspace shopWorkspace "商城" {
  model {
    person customer "顾客"
    system shop "商城" {
      container api "订单 API" tech "Node.js" {
        component orderHandler "订单处理"
      }
      container db "订单数据库" tech "PostgreSQL"
    }
    rel shopOrder customer -> shop "下单"
    rel apiOrder customer -> api "提交订单" via "HTTPS"
    rel saveOrder api -> db "保存订单" via "SQL"
  }
  views {
    context overview of shop
    container services of shop
    component orderApi of api
    dynamic checkout "提交订单" of shop {
      step apiOrder
      step saveOrder
    }
  }
}
```

## 验证并交付

如果有安装过 Node.js 依赖的 Code Atlas 源码，在其根目录运行以下命令。模型在另一个项目中时，传入模型的绝对路径。`buildDiagrams` 会检查语法、引用、动态步骤的取景范围和部署关系的实例歧义。[Code Atlas 源码](https://github.com/longyi-0x0/code_atlas)

```sh
node -e "const fs = require('node:fs'); require('./src/diagram').buildDiagrams(fs.readFileSync(process.argv[1], 'utf8'))" -- "<模型文件路径>"
```

也可在 VS Code 中用 **Code Atlas Diagram** 打开目标 `.c4` 文件检查诊断。如果这两种验证都不可用，检查层级、引用和视图的取景范围，并说明模型尚未在 Code Atlas 中验证。交付模型路径和其中包含的主要视图。
