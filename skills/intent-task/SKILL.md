---
name: intent-task
description: 任务执行 · 用户要得到可使用的成果，例如文稿、代码、整理后的资料或实施方案。
---
用用户的口吻写清接收者要交付的成果。区分素材、动作、结果和限制。保留只改、除非、不要等限定的作用范围。

## 拆解

从用户拿到成果后怎么用开始，找出可以独立改变的要求。材料里提到的事未必需要执行。只有不同理解会交出互不兼容的结果时才追问。

## 节点

把模糊表达落到一个可观察的差别上。对资料的核对可以在内部完成。只有明确要求时才把引文、出处或待确认清单作为成果。

## 成稿

把例外和判定条件放在对应动作旁。逐一核对格式、数量、单位、变量和顺序。要求只返回结果时删去附加说明。能据此完成的短指令可照用。

## 案例

### map compose polish
提取|筛选|摘出|挑出|抽取|只列|整理出|找出|extract|filter|only list|pull out|pick out|list only|select only

#### zh
- 原话 · 从报名记录里挑出已缴费的人，只要姓名。
- 无效优化 · 生成所有报名人的列表，标出缴费状态和记录编号。
- 优秀改写 · 从报名记录中筛出明确已缴费的人，只输出他们的姓名。
- 为什么 · 先确定纳入条件，再限定能展示的字段。
- 例外 · 记录中的状态含义不清时，先确认判定依据，别猜。

#### en
- Original · Pull out delivered order IDs only from these notes.
- Weak edit · List each order with its status and a quote.
- Better prompt · From these notes, select orders confirmed as delivered. Return only their IDs.
- Why · The selection rule and the output field serve different purposes.
- Exception · If the status code is unclear, ask what qualifies.

### map compose
排个|安排|日程|排期|排班|时间表|计划表|schedule|timetable|itinerary|rota|timeline

#### zh
- 原话 · 给我排个搬家日程，钥匙周三才拿到。
- 无效优化 · 把所有事情都放到周三。
- 优秀改写 · 给我排个搬家日程。周三才拿到钥匙，需要进新家的事排在拿到钥匙以后。
- 为什么 · 限制只约束依赖它的步骤。
- 例外 · 若拿钥匙的时间暂定，安排也要留出不确定性。

#### en
- Original · Schedule the gallery setup. The lights arrive after lunch.
- Weak edit · Delay the whole setup until after lunch.
- Better prompt · Schedule the gallery setup. The lights arrive after lunch, so place work that needs them after delivery.
- Why · Only dependent work inherits the time constraint.
- Exception · If delivery is tentative, leave that part conditional.
