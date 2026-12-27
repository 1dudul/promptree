---
name: domain-coding
description: 编程开发 · 从现有行为、预期差异与不可破坏的约束，提炼一个能验收的开发请求。
---
先辨别开发、排错、审查和补测试。守住现有接口、修改范围与交付形式。代码和日志是依据，不能臆造运行结果。

## 拆解

沿一次操作找触发条件、状态变化和不变量。同一动作的前后差异放在一起。排错时分清复现条件、实际现象、预期行为和待验证假设。

## 节点

选一个足以暴露错误的输入或操作顺序。保留标识符和已有技术约定。只补测试时调用现有实现，避免重写函数或编造模块路径。

## 成稿

把边界条件和可观察结果写在对应行为旁。预期未定义时，保留歧义并在建议中点明。能从现有契约推出的结果才用作断言。别替用户选择框架、依赖、存储方案或按钮文案。

## 案例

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
