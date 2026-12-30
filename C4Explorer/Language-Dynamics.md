# 变量图与系统动态

变量图以《系统之美》中的存量、流量和反馈为基础。点击「动态」直接查看存量、流量、输入和反馈。单条数量流动链沿主方向排列，依赖和反馈放在侧面。分支、环形管道和复杂分组沿用自动分组布局。单一子级可合并为「订单系统 › 库存服务」这样的边界标题，侧栏和详情仍显示完整归属。

- **动态全景**收起部分参与计算的常量，保留回路成员。点击反馈回路会暂停模拟并将整圈带入画面。
- 部分较长的简单流动链会折成两行或两列，并在变量旁标出所属要素；「全部变量」和「按结构查看」保留分组边界。
- **全部变量**显示收起的计算参数。直接从侧栏或其他视角定位到这些参数也会自动展开。
- **按结构查看**沿系统、容器和组件逐层放大到变量，使用原有的 `@viewPos` 注解。

点击顶部视角按钮会带着选中对象切换。详情中的“在架构中查看”等入口会直接定位并打开对应详情。后退恢复取景和选择，模拟时间不会倒退。

## 运行库存模型

1. 用 Code Atlas Diagram 打开 `Inventory.c4`，点右上角的「浏览模式」，再选择「动态」。
2. 点击「模拟」中的「产生需求」。市场的需求升至每小时 10 件，随后库存下降、缺口变大，补货速率开始回升。切回静态架构图可以看到正在发生的交付和补货关系。
3. 点击「提高需求」或「停止需求」，从当前库存继续改变市场输入。点击「重置」可回到模型初始状态。
4. 在「反馈回路」中点击「库存补货」查看标注的平衡回路。

## 变量

变量写在所属要素里，用 `orders.stock.onHand` 这样的路径引用。变量的名称可用双引号单独声明。普通导入随要素带入变量和内部连接，外部导入只带入外部系统直属的云朵。

| 声明 | 用途 |
| --- | --- |
| `cloud input demand: item/h = 0 item/h` | 提供动作可更新的外部信号或速率，值持续到下一次输入 |
| `cloud source goods: item` | 提供数量来源，模型只追踪另一侧的存量 |
| `cloud sink delivered: item` | 接收流出建模边界的数量 |
| `stock onHand: item = 100 item` | 当前存量，由所有连入和连出的流量共同更新 |
| `constant responseTime: h = 2 h` | 模拟中固定的参数 |
| `aux shortage: item = max(0 item, target - onHand)` | 根据其他变量实时计算的辅助量 |
| `flow restocking: item/h = shortage / responseTime` | 非负流量，单位须为数量除以时间 |
| `state status: Text = "pending"` | 由状态连接更新的离散值 |

时间单位有 `ms`、`s`、`min`、`h` 和 `d`。`Ratio` 表示无量纲数值，`Bool` 和 `Text` 分别表示布尔值和文本。其它标识符表示各自独立的数量单位。速率单位写成 `item/h` 或 `L/min`。公式可使用路径、字面量、四则运算、比较、`&&`、`||`、`!` 以及 `min` 和 `max`。初始值可以使用字面量和由字面量组成的算式。

## 连接和回路

公式自动产生依赖连接。变量图以细箭头绘制依赖，以双线管道绘制数量流动。存量用蓄积框表示，边界用云朵表示，流量和它的当前速率标在管道阀门处。

`transfer` 为数量流动指定端点和流量，至少一端须为存量。模拟先计算每条流量，再按净流入同时更新各处存量。同一数量从一个存量流向另一个存量时，在两端分别扣除和增加。

```c4
transfer replenishment "补货"
  supplier.goods -> orders.stock.onHand at orders.stock.restocking via restock

loop inventoryBalance "库存补货" balancing {
  orders.stock.onHand -> orders.stock.shortage
    -> orders.stock.restocking -> orders.stock.onHand
}
```

`via` 可把数量转移、状态更新或一条跨要素公式依赖关联到已有的 `rel`。活动发生时，架构图沿用对应关系的端点和走线。状态连接由来源变量的值变化触发，可以附带条件。

```c4
system orders "订单" {
  cloud input paid: Bool = false
  state status: Text = "pending"
  update confirm "确认付款" paid -> status = "paid" when paid
}
```

回路按影响方向写出一圈变量路径。负向连接数量为奇数时是平衡回路 `balancing`，为偶数时是增强回路 `reinforcing`。编译器检查回路是否闭合，以及可推断极性时类型是否相符。含极性未知的连接时，画板保留作者标注并显示「极性待定」。即时计算依赖必须能排出求值顺序，存量本身可以随时间参与反馈。

## 播放动作

```c4
action steadyDemand "产生需求" market.demand = 10 item/h for 4 h
action pauseDemand "停止需求" market.demand = 0 item/h for 6 h
```

动作预设一个云朵输入值和一次播放推进的模拟时间。例如点击「产生需求」会立即更新需求速率，然后自动播放接下来的 4 个模拟小时。继续点击其他动作会从当前状态播放。变量连接和流量公式决定每个输入产生的效果。

离散状态更新在输入时刻及积分步的端点求值。若模型需要防止存量耗尽后继续流出，在流量公式中写出该约束。

## 迁移和导出

从旧模型迁移时，删除 `dynamic { step ... }` 声明，按需要用变量和连接建模。导出单文件 HTML 后可以离线使用模拟控件。用 `npm run --silent render -- C4Explorer/Inventory.c4 --view :variables -o variables.png` 导出动态全景。追加 `--layout details` 导出全部变量，或用 `--layout overlay` 导出按结构分组的布局。
