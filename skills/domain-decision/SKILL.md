---
name: domain-decision
description: 决策分析 · 找到真正影响取舍的变量，保留决策权、代价和未知偏好。
---
分清只比较、判断值不值得和寻求推荐。沿用决策者的口吻。用户已经想听建议时允许对方给出判断。只想比较时保持中立。

## 拆解

把相同条件、差异、底线和偏好分开。区分实际值、上限与估计。优先找能让结论反转的条件，避免用一长串追问代替有条件的建议。

## 节点

将代价放在同一计量单位和实际周期下。保留每天合计、单程、往返、最多与大约等限定。未知次数可用临界点比较，不假设一个月的天数或周数。

## 成稿

明确了偏好，就请对方依据它判断并说明何时会改变。固定费用与按量计费并存时，问从多少实际用量起才更省，区分持平与首次节省，再结合用户给的情况判断。别替用户计算出结论、设权重或增加选项。

## 案例

### map compose polish
每次|单次|一次|按次|按件|每趟|每回|每单|每小时|按量|按天|按小时|每件|一件|每张|按张|按次付费|per use|per trip|per hour|per visit|per day|per class|each|pay as you go|a visit|a class|per item & 月票|通票|包月|包年|年费|年卡|季卡|月卡|套餐|会员|固定费|订阅|包天|包日|monthly|annual|subscription|flat fee|pass|membership|unlimited

#### zh
- 原话 · 烧陶一件 20 元，包天 80 元。我一天做几件不一定，包天值吗？
- 无效优化 · 告诉我每天准确做几件，再决定要不要包天。
- 优秀改写 · 烧陶一件 20 元，包天 80 元。一天烧几件才开始比按件付更省？我每天做的件数不定，怎么选划算？
- 为什么 · 让回答区分两种收费持平和真正开始省钱。
- 例外 · 若包天有件数上限，保留这一限制。

#### en
- Original · Pottery classes cost $18 each or $90 for a monthly pass. My schedule varies. Is the pass worth it?
- Weak edit · Assume I go every Saturday and decide for me.
- Better prompt · Pottery classes cost $18 each or $90 for a monthly pass. How many classes in a month would first make the pass cheaper? My schedule varies. When is it worth buying?
- Why · The first saving can come after a tie.
- Exception · Preserve the actual billing period and any stated limits.

### map compose
更看重|最怕|担心|在意|犹豫|更想|优先|纠结|取舍|更重要|prefer|priority|matters|most important|worried|torn|tradeoff|trade off|care about

#### zh
- 原话 · 我该选轻便的相机还是续航长的？我最在意旅途中能随时拍。
- 无效优化 · 请给重量和电池各设一半权重。
- 优秀改写 · 我在轻便和续航长的相机间犹豫。按旅途中能随时拍这个首要需求，你建议我选哪个？什么情况下另一个更合适？
- 为什么 · 同一偏好可以同时受到两种代价影响。
- 例外 · 若只想理清顾虑，保留比较，略去推荐。

#### en
- Original · I’m torn between a quiet studio and a bigger shared place. Sleep matters most.
- Weak edit · Rank all housing options using a weighted matrix.
- Better prompt · I’m torn between a quiet studio and a bigger shared place. Given that sleep matters most to me, which would you suggest and what might change your recommendation?
- Why · A stated priority gives the recommendation a basis.
- Exception · If the user wants only a comparison, keep it open.
