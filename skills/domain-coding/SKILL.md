---
name: domain-coding
description: 编程开发 · 从现有行为、预期差异与不可破坏的约束，提炼一个能验收的开发请求。
---
先辨别开发、排错、审查和补测试。守住现有接口、修改范围与交付形式。代码和日志是依据，不能臆造运行结果。

## 拆解

沿一次操作找触发条件、状态变化和不变量。同一动作的前后差异放在一起。排错时分清复现条件、实际现象、预期行为和待验证假设。用具体动作和结果命名，如“重试不重复执行”。确认要方案时保留设计层级，要改代码时才写成修改要求。技术选型留给接收者。

## 节点

选一个足以暴露错误的输入或操作顺序。重复操作要区分“重复提交同一事件”和“不同事件恰好内容相同”。区分依据未知时标为待确认，别自行规定用哪些字段判断相同。保留标识符和已有技术约定。只补测试时调用现有实现，避免重写函数或编造模块路径。

## 成稿

把边界条件和可观察结果写在对应行为旁。重复操作既要防止同一事件被处理两次，也要避免误伤内容相同的不同事件。若用户两者都提到，用同一组输入检验两者，未给稳定标识时让接收者交代依据与局限。断言以已知契约为限。不要指定额外的框架、依赖或存储方案。

## 案例

### map compose polish
重构|迁移|改造|替换|升级|refactor|migrate|replace|upgrade&接口|兼容|保持|行为|输出|调用|不变|响应|compatible|compatibility|preserve|same|unchanged|without changing

#### zh
- 原话 · 重构这个导出的函数，调用方式和输出都不要变。
- 无效优化 · 统一换一套接口，旧调用方跟着调整。
- 优秀改写 · 请重构这个导出的函数，保持现有调用方式和输出不变。对同一组输入，原来的调用代码无需改动，返回值及其结构应与重构前一致。
- 为什么 · 保留调用方能观察到的契约，让内部实现仍可调整。
- 例外 · 若用户明确只希望拿到迁移说明，不要求修改函数。

#### en
- Original · Refactor the pricing function without changing how callers use it or what it returns.
- Weak edit · Replace the public API with a new pricing service.
- Better prompt · Refactor the pricing function. Existing callers should work unchanged, and identical inputs should give the same values and return shape as before.
- Why · A compatibility check ties the work to observable behavior.
- Exception · Follow explicit exceptions to compatibility when they are part of the request.

### map compose polish
重复导入|反复导入|多次导入|重复入账|重复记账|重复提交|幂等|idempotent|idempotency|import twice|reimport|importing twice|duplicate entries|duplicate charges

#### zh
- 原话 · 领券接口偶尔超时，重复提交不能多领，也不能影响下一次活动。
- 无效优化 · 同一用户只能领一次券，以后所有请求都拒绝。
- 优秀改写 · 领券接口偶尔超时。请考虑已发券但响应丢失的情况，再次提交同一请求不能多领。核对同一人参加下一次活动时仍能正常领券，并说明如何区分两种请求。
- 为什么 · 同一个人和同一次请求含义不同，可以用一段连续操作检验边界。
- 例外 · 以现有身份和活动规则为准，不假定接口已经提供唯一请求号。

#### en
- Original · Make the payment API safe to retry so we don’t get duplicate charges.
- Weak edit · Block charges of the same amount within a minute.
- Better prompt · Make the payment API safe to retry. If the first payment went through but its reply was lost, repeating that request must leave the customer with a single charge.
- Why · A lost reply distinguishes a retry from a new purchase at the same price.
- Exception · If request identity is undefined, clarify what identifies the same payment before choosing a mechanism.

### map compose polish
测试|单测|断言|用例|test|tests|assert|assertion|regression

#### zh
- 原话 · 给去首尾空白的函数加测试，别动实现。
- 无效优化 · 重写函数并测试各种情况。
- 优秀改写 · 给去首尾空白的函数加测试，别动实现。用中间也有空格的输入，检查只去掉两端空白。
- 为什么 · 一个用例就能区分修剪边缘和删除全部空格。
- 例外 · 只给了函数名时，先确认它对空白的约定。

#### en
- Original · Test the half-open date filter. Leave the code alone.
- Weak edit · Test every possible date and fix the filter.
- Better prompt · Test the half-open date filter at both endpoints against its documented inclusion rules. Leave the code alone.
- Why · Either boundary can fail independently.
- Exception · If the inclusive end is unspecified, ask which end is included.

### map compose polish
切换|暂停|恢复|取消|重试|撤销|切回|进度|重复点击|别丢|丢失|switch|switching|pause|resume|cancel|retry|undo|progress|double click

#### zh
- 原话 · 切换网页标签页别把没发的消息弄丢。
- 无效优化 · 把所有消息永久保存到数据库。
- 优秀改写 · 切换网页标签页再切回来时，输入框里仍有刚才没发的消息。
- 为什么 · 把保留期限限定在原操作内。
- 例外 · 重启后是否保留由用户决定。

#### en
- Original · Let me undo removing a song from the app queue.
- Weak edit · Keep a permanent log of all playback actions.
- Better prompt · Let me undo removing a song from the app queue. Check that undo restores it to its former position, including when the same song appears twice.
- Why · A repeated item makes the identity of the removed entry observable.
- Exception · If duplicates are prohibited, use distinct neighboring tracks instead.

### map compose
调试|排查|报错|崩溃|异常|偶尔|卡住|bug|debug|fails|error|crashes|crash|troubleshoot|wrong|hangs

#### zh
- 原话 · 排查修图软件里图片旋转后导出偶尔变糊的问题。
- 无效优化 · 换一个图片库，彻底修复压缩问题。
- 优秀改写 · 排查修图软件里图片旋转后导出偶尔变糊的问题。用同一张原图和相同导出设置，比较旋转前后导出的清晰度。
- 为什么 · 控制其他变量可以验证触发条件，保留原因待查。
- 例外 · 已有稳定复现路径时，先按原路径排查。

#### en
- Original · Debug why our CSV import drops the last row sometimes.
- Weak edit · Replace the parser to handle line breaks.
- Better prompt · Debug the intermittent loss of the last CSV row. Check whether the same file behaves differently with and without a final newline.
- Why · A controlled comparison tests a hypothesis without assuming the cause.
- Exception · Keep a known failing input intact when one is supplied.
