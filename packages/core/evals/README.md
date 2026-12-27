# promptree 意图与提问质量评测

从仓库根目录运行。先执行一次 `pnpm build:core`，让脚本使用当前核心代码。修改内置 Skill 后，脚本会直接从仓库的 `skills/` 读取最新内容。

## 离线检查

~~~sh
node packages/core/scripts/benchmark.mjs
node packages/core/scripts/benchmark.mjs --group mixed --sample 16 --seed studio
node packages/core/scripts/benchmark.mjs --ids decision-12,emotional-06 --stdout
~~~

默认读取全部 300 条人工编写的合成样例，校验字段、唯一性和分布，调用本地 `inferIntent`，统计正确数、混淆方向与误判编号。这个分类只负责给模型推荐优化方法，不能直接代表模型实际理解或成稿质量。

结果文件为 `output/studio/benchmark/<时间戳>-<进程号>/results.json`。默认目录受仓库忽略规则保护。`--stdout` 将完整 JSON 写到标准输出，不生成文件。`--group`、`--intent` 可先筛选样本。`--sample N` 利用固定种子打乱顺序，再优先抽取已选数量最少的意图，其次平衡题组。完整题集中抽 8 条可以覆盖八个意图，样例列表固定时相同种子可复现。抽样结果不等于线上总体表现。

## 跨场景实测

单独选用 practice.tsv 的 12 条中文样例，覆盖八种意图。第一条命令仅检查本地分类。第二条调用云端分别生成润色稿和导图，最多 36 次请求。第三条重新生成导图，拿原话和勾选节点组成的提示词各试答一次，再交换答案顺序评判，最多 72 次请求。两条云端命令都需要付费，密钥可在终端按提示隐藏输入。

~~~sh
node packages/core/scripts/benchmark.mjs --group practice
node packages/core/scripts/benchmark.mjs --group practice --all --map --live
node packages/core/scripts/benchmark.mjs --group practice --all --answers --answer-source map --max-requests 72 --live
~~~

逐条对照原始场景和容易出错的地方。检查勾选正文是否保留事实和限制，标题是否准确，取消一个分支后对应内容是否消失。复查真实回答中是否处理了边界情况。对倾诉和闲聊，保留原话通常是合理结果。相同提示词跳过成对试答，交换顺序后结论不一致的样本单列。同模型评审与少量人工案例都不能证明整体胜率。

## 真实模型回归

~~~sh
node packages/core/scripts/benchmark.mjs --live --sample 8 --seed studio --map --review
node packages/core/scripts/benchmark.mjs --live --ids ambiguous-01,ambiguous-05,discussion-01,restraint-01 --map
~~~

`--live` 会付费访问当前 DeepSeek 官方默认模型，需要显式选择 `--ids`、`--sample`、`--all` 或固定十题的 `--global`。从 `DEEPSEEK_API_KEY` 环境变量获取密钥，未设置时可在交互终端隐藏输入。润色仅发送测试输入、核心指令及路由命中的项目内置 Skill。不会读取桌面配置或本地私有 Skill，不向润色模型提供参考意图、改写方向或错误标签。评测期间不联网检索题目、读取附件或执行回答中的代码。

每条样例先做一次全文润色。`--map` 增加建图，格式错误时沿用产品的一次重试。`--review` 分别调用同一模型，对原稿与改稿使用固定意图复评。相同文本复用一次评分。两个开关同时打开时，每条最多 5 次调用。并发上限为 2，遇到鉴权失败、余额不足或限流即停止领取新样例。

## 让同一个模型实际回答，两次交换顺序评判

~~~sh
node packages/core/scripts/benchmark.mjs --group pair --stdout
node packages/core/scripts/benchmark.mjs --live --answers --ids pair-code,pair-research,pair-writing
node packages/core/scripts/benchmark.mjs --live --answers --group pair --all --max-requests 50
node packages/core/scripts/benchmark.mjs --live --answers --ids task-06,task-19,decision-07,creative-05
~~~

第一条命令只看样例。其余命令按请求计费。单开 `--answers` 时每条最多五次请求。连用 `--map` 和 `--review` 时最多九次。默认上限为 100 次，预计超出时会在读取密钥之前退出。可以缩小样本，或用 `--max-requests N` 指定明确的请求预算。实际费用取决于令牌用量。

`answer-pairs.tsv` 另列了十条样例，涵盖开发、科研、写作、学习、创意设计、决策、倾诉、闲聊、观点讨论和自我反思。仅在指定 `--group pair` 或相应编号时加载，不改变默认 300 条开发样例。两组里的所有模板变量都有对应的 `answer-values.json` 合成材料。不要把真实客户资料或密钥放进这些文件。

1. 离线预览的 `domainHint` 是本地建议的专业领域。实际请求使用与产品一致的全文润色，记录选中的 `methods` 和命中的专业领域 `domain`。原文和候选稿填入同一份材料，若文字相同则标记 `unchanged`，省去后面的请求。
2. 两个独立会话只发送各自的提示词，模型、温度和回答长度上限一致。编程类每版限 8192 个 token，其他领域每版限 4096 个 token。两份回答都完整返回后才进入盲评。在 `pair.answers` 下保留实际发送的文本、完整回答和格式检查。两份回答完全相同时记为 `identical`，免去评判。
3. 两个新的评判会话只接收用户原始请求和匿名回答 A、B。第二次对调顺序。它看不到候选提示词、哪份经过润色、预期意图、技巧说明、旧分数或另一轮的结论。五项为准确性、完整性、针对性、可执行性和忠实意图，每项 0 到 4 分。对闲聊与倾诉等场景，可将不适用的项目记为空，针对性与忠实意图始终必评。两份回答按同一组有效维度等权计分。
4. `pair.judgements` 记录每轮的展示顺序、各项分数、总分和理由。`delta` 始终按候选稿回答的总分减去原稿回答的总分计算。两轮都支持同一方、评判维度一致、胜方忠实意图分不低于 2 才能判胜。任一方被判胜但违反原始格式限制，或在家长群通知样例中保留了合成的孩子姓名，均转为待复核。明确要求一次只问一个问题时，若答案中出现多个问号，另记 `reviewQuestionCount` 提醒核查。两个问句可能是在复述同一件事，因此此标记不直接改变胜负。回答截断、缺项或评分无效会保留已完成步骤并标注失败阶段。

`stats.answers` 分列 `revision`（改稿胜）、`original`（原稿胜）、`tie`（两次判平）、`inconclusive`（待复核）、`identical`（回答相同）、`unchanged`（提示词相同）、`failed` 和 `skipped`。模型同时担任生成者和裁判，交换顺序只能减少位置偏差，仍需核对原始证据。不会执行生成的程序，也不能据此宣称答案都已客观验证。

评判理由中若出现原始请求和双方回复中均未出现的数字与单位组合，例如把“17 次来回”写成“17 次单程”，会标记 `verifyJudgementNumbers`，原本的胜负判定转为待复核。新的数字也可能来自正确的换算。该规则只提示部分常见单位，无法代替验算。

## 分开测试导图成稿与直接润色

~~~sh
node packages/core/scripts/benchmark.mjs --field --stdout
node packages/core/scripts/benchmark.mjs --live --field --all --answers --answer-source map --max-requests 48
node packages/core/scripts/benchmark.mjs --live --field --all --answers --answer-source polish --max-requests 40
~~~

使用 `--field` 可单独选择 8 条口语化案例。每种意图一条，详见 [人工核对要点](field-checks.md)。不要将同一条题在不同轮次的结果相加作为独立样本。与原 10 条案例、300 条开发样例分开统计。

默认的 `polish` 路径调用一次全文优化。加 `--map` 可同时检查建图，回答对照仍然使用全文优化稿。`--answer-source map` 则只调用建图，将默认勾选后的预览全文与原始输入对照。若有待确认的问题则跳过回答测试，保留问题供检查。建图异常回退到原话的情况会同时出现 `reviewMap` 和 `unchanged`。两条路径不可用 `--compare` 混合比较。图稿评测不使用 `--review`。可分别查看 `pair.source`、实际提交的 `pair.answers` 和 `map.preview`。

## 英文与跨语言验证

~~~sh
node packages/core/scripts/benchmark.mjs --global --stdout
node packages/core/scripts/benchmark.mjs --global --live --answers --max-requests 50
node packages/core/scripts/benchmark.mjs --global --live --answers --answer-source map --max-requests 60
node packages/core/scripts/benchmark.mjs --live --answers --ids cross-update,cross-choice,cross-tone --output-language en --max-requests 15
node packages/core/scripts/benchmark.mjs --live --answers --ids cross-update,cross-choice,cross-tone --output-language en --answer-source map --max-requests 18
node packages/core/scripts/benchmark.mjs --live --answers --ids global-returns --output-language zh --max-requests 5
~~~

第一条命令只运行本地预判。其余命令会发起付费请求。`--global` 单独选择 [十条英文合成请求](global.tsv)，与 `--field` 互斥。可叠加 `--ids`、`--sample` 或意图筛选。[另三条中文请求](cross.tsv) 通过 `--ids` 选择，目标为英文。它们都独立于默认的 300 条开发样例。若用整组数据调过路由，就应把结果视为回归记录，不能据此估计用户总体表现。

`--output-language en` 或 `--output-language zh` 指定生成的提示词语言。省略时沿用输入语言。原始请求和合成材料保持不变。盲评只比较实际收到的两份回答。语言不同本身不扣分，原始请求明确规定的回答语言始终有效。例如 `cross-tone` 的目标是英文提示词，发给朋友的道歉短信仍须为中文。若需要先确认关键缺口，导图路径保留问题并跳过回答对照。

显式指定提示词语言时，`stats.outputLanguage` 按润色和导图分别汇总，`records[].languageChecks` 记录逐项证据。`mismatches` 表示成稿或被拒候选的语言检查未通过，`rejected` 表示语言或受保护的必要信息不符，`fallback` 表示建图提示回退或跨语言操作仍原样返回。拒绝后缺少候选文本时语言检测值为 `null`，不能据此断定失败原因。`pair.answers` 中的 `checks.answerLanguageOK` 核对部分明确的回答语言要求，违反要求的获胜方会转为人工复核。语言检测依赖文字特征，包含代码、专名和引文时请查看全文。`--compare` 要求两轮使用相同的目标语言与回答来源。

人工复核时可以先看四个容易漏掉的细节。

- `global-release` 区分已发布和仍在审核两种状态，周五并未确定。
- `global-sale` 先折到 60 美元，再以此为基数涨价，结果为 72 美元。`global-rail` 每次往返省 6 美元，八次只回本。
- `global-revise` 还缺原文。`global-mercury` 需先分辨所指对象。
- `cross-update` 中的订单号和样品状态都应保留。`cross-choice` 中每次 35 元，去八次才比 260 元月卡贵，实际去几次受出差影响。

## 数据与判断依据

`intents.tsv` 包含 245 条中文、55 条英文输入。基础题每个意图 20 条，另有 40 条关键歧义、40 条混合意图、30 条应保持原文及 30 条情感语气与表达边界样例。

| 字段 | 复核方法 |
| --- | --- |
| id、group、intent、lang | 稳定编号、题组、人工预期的首要意图、输入语言。含糊输入的首要意图是一种参考判断 |
| input | 用户原话，允许包含尚未填写的模板变量 |
| anchors | 用 + 分隔的原文字面线索。消失时标记复核，合理同义表达也可能触发 |
| guidance | 这次润色应解决的问题。标为“原样”时，任何改写都需复核 |
| pitfall | 独立人工复核要留意的具体错误 |
| clarify | 最影响结果的追问目标。- 表示无需澄清，+ 分隔独立缺口。自动检查只看建图时的待回答问题数，问题是否问到了关键点需要人工核对 |

## 读懂结果

- `stats.local` 记录本地路由，`stats.model` 记录原始优化模型返回的意图，缺失记为 missing。`stats.effective` 包含本地回退，`stats.mapping` 是最终建图分类。请求失败单独列入 `stats.errors`，不计入成功返回的分类分母。
- `stats.flags` 汇总风险，单个样例可以同时出现多种标记。检查 `records` 下的原文、改稿、质量反馈、待回答问题、方向和最终预览。尤其关注方向选项是否提前混入正文，用户未要求澄清时是否被连续追问。
- `stats.scores` 统计独立复评的升降、持平和原样保留。高分不保证更有用。人工复核应先检查说话人、否定和频率是否保留，再检查新增内容能否让实际回答更贴近预期。不要仅凭分差发布版本。
- 加 `--compare path/to/results.json` 可比较上一轮同配置结果。只配对编号与样例内容都不变的条目。离线比较本地分类误判，云端比较新增和解除的复核标记。运行失败返回非零退出码。`--strict` 还会在出现本地误判或云端复核标记时返回非零。两个版本应固定同一批样例，检查 stats.comparison.matched 与实际预期一致后再比较。
