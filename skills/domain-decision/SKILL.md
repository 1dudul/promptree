---
name: domain-decision
description: 决策分析 · 找到真正影响取舍的变量，保留决策权、代价和未知偏好。
---
分清只比较、判断值不值得和寻求推荐。沿用决策者的口吻。用户已经想听建议时允许对方给出判断。只想比较时保持中立。

## 拆解

确认用户是在判断需不需要、比较现有选项、想听推荐，还是想避坑。按选择展开，不重复询问已知用途。底线用来筛掉不可行的选项，偏好决定如何取舍。只有确实影响结论又不能条件化的缺口才问。

## 节点

把代价放在同一计量单位和实际周期下。保留每天合计、单程、往返、最多与大约等限定。用户给的使用期限若不确定，就问它如何改变结论。只比较时不要替用户拍板。

## 成稿

找一个能让选项反转的条件。明确偏好时据此问建议。固定支出对按次付费时，按每次实际节省的钱比较，区分持平与首次节省。若使用期限可能缩短，后续能否继续用或转手只作条件，不猜频次和残值。未问费用时别硬套回本思路。不要预填判断、权重或新选项。

## 案例

### map compose
有必要|有没有必要|是否需要|需不需要|真的需要|有必要吗|必要性|do i need|actually need|whether i need|whether to buy|need to buy|buy now&买|换|添置|升级|换新|buy|replace|upgrade|purchase

#### zh
- 原话 · 想买个投影仪，帮我看看有没有必要，先别推荐型号。
- 无效优化 · 推荐几款性价比高的投影仪，写出预算和使用场景。
- 优秀改写 · 我在考虑买投影仪。先帮我判断哪些使用需求值得专门买一台，什么时候用现有设备就够了。先别推荐型号。
- 为什么 · 澄清用户要判断购买必要性，给出买与不买各自成立的条件。
- 例外 · 已有明确需求和设备说明时，围绕那个缺口判断。

#### en
- Original · Help me decide whether to buy a new monitor for editing photos. No product recommendations yet.
- Weak edit · Rank five monitors by price.
- Better prompt · For editing photos, what limitations of my current display would justify buying a new monitor, and when would it be enough to keep using it? No product recommendations yet.
- Why · The decision is whether a real limitation justifies buying at all.
- Exception · Use a stated limitation if the person has already identified it.

### map compose polish
每天|按天|每周|每次|一次|每月|一趟|per day|per month|per use|daily|weekly|each time|a day&购买|买一台|买一辆|买辆|租还是买|租或买|买下|日租|搬家|一次性|转手|买断|by the day|buy|renting|buying|purchase|resell|move away&元|块钱|费用|多少钱|成本|租|dollar|usd|rent|cost|costs|resell

#### zh
- 原话 · 项目还要做多久没定，测量仪每天租 60 元，买一台要 1800 元。我该租还是买？
- 无效优化 · 按每月固定用满三十天算，直接买下来。
- 优秀改写 · 测量仪每天租 60 元，买一台要 1800 元。项目工期未定，按实际使用天数算，用到哪一天买才更省？如果项目结束能转手，判断会怎样变？我该怎么选？
- 为什么 · 把一次性成本和实际使用天数放在一起，后续价值保持条件式。
- 例外 · 租金若按自然日计费，要按计费天数比较。

#### en
- Original · Should I rent a scanner for $12 a day or buy one for $240? The project may end early.
- Weak edit · Assume the project lasts six months and recommend a purchase.
- Better prompt · Should I rent a scanner for $12 a day or buy one for $240? How many rental days would make buying cheaper? The project may end early. Would being able to resell the scanner change the decision?
- Why · The break-even period and the equipment’s possible later value expose the risk of a short project.
- Exception · Use a specified disposal cost or resale amount when provided.

### map compose
折扣|打折|打几折|半价|原价|票价优惠|优惠|折后|省下|每趟省|折价|减免|优惠价|discount|off|cheaper fares|saves|save on&年费|卡费|年卡|会员|通票|月票|折扣卡|membership|members|annual|pass|subscription|card

#### zh
- 原话 · 咖啡店会员年费 100 元，消费享八折优惠，我该办吗？
- 无效优化 · 假设加入后免费喝，按杯数算回本。
- 优秀改写 · 咖啡店会员年费 100 元，每次打八折。按每次实际省下的钱算，全年原价消费到多少才比不办卡便宜？我该办吗？
- 为什么 · 折扣只节省部分费用，能抵扣年费的是累计节省额。
- 例外 · 有上限、排除项或有效期时只算符合条件的消费。

#### en
- Original · Should I join the museum for $30 a year if members get $4 off each ticket?
- Weak edit · Treat the membership as unlimited free entry.
- Better prompt · The museum membership costs $30 a year and takes $4 off each ticket. How many discounted tickets a year would first make the membership pay off? Should I join?
- Why · Only the discount on each ticket offsets the fee.
- Exception · If a ticket cap applies, keep that cap in the comparison.

### map compose
通勤|离家|离公司|路上|往返|路程|commute|commuting|closer to work|travel time&小时|分钟|时间|租金|房租|租房|空间|搬|远|近|minutes|hours|rent|room|space|longer|shorter

#### zh
- 原话 · 新工作离家远，通勤每天多四十分钟，能做我喜欢的设计。我该跳槽吗？
- 无效优化 · 假设有固定上班天数，把时间折成工资打分。
- 优秀改写 · 新工作能做我喜欢的设计，但通勤每天多四十分钟。我该跳槽吗？怎样判断做设计的机会值不值得我每天多花这些时间？
- 为什么 · 保留每天合计的口径，把机会和代价联系起来。
- 例外 · 未说明单程还是全天时不要自行翻倍。

#### en
- Original · I’m torn between a tiny studio near work and a roomy place with a longer commute. Same rent.
- Weak edit · Recommend the larger place for my family.
- Better prompt · The rent is the same for a tiny studio near work and a roomy place with a longer commute. Under what circumstances would the extra space be worth that travel time? Which would you suggest?
- Why · Equal rent leaves a direct trade-off between time and space.
- Exception · If the user only wants to compare, omit the recommendation.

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
