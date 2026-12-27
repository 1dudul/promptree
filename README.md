<p align="center"><img src="packages/desktop/build/icon.png" width="64" alt=""></p>
<h1 align="center">promptree</h1>
<p align="center"><strong>在思维导图上理清想法，生成可以直接复制的中英文提示词。</strong></p>
<p align="center">勾选你想保留的要求，逐段润色，再用同一份材料试跑原稿和新稿。</p>
<p align="center">
  <a href="https://github.com/1dudul/promptree/releases/tag/v0.6.0"><strong>下载 v0.6.0</strong></a> ·
  <a href="#生成第一份双语提示词">快速开始</a> ·
  <a href="#提示词优化">润色与试跑</a> ·
  <a href="README.en.md">English</a>
</p>

![v0.6.0 桌面版。点选投放渠道变化的分支，预览中对应的提示词随之高亮](docs/images/v0.6.0-map.png)

<p align="center"><sub>v0.6.0 实机截图 · 用 DeepSeek 和模拟数据生成导图。点选一个分支，右侧会高亮对应段落。</sub></p>

| 平台 | [v0.6.0](https://github.com/1dudul/promptree/releases/tag/v0.6.0) · [SHA256SUMS.txt](https://github.com/1dudul/promptree/releases/download/v0.6.0/SHA256SUMS.txt) |
| --- | --- |
| Windows x64 | [安装版](https://github.com/1dudul/promptree/releases/download/v0.6.0/promptree-0.6.0-win-x64-setup.exe) · [便携版](https://github.com/1dudul/promptree/releases/download/v0.6.0/promptree-0.6.0-win-x64-portable.exe) |
| macOS · Apple Silicon | [DMG](https://github.com/1dudul/promptree/releases/download/v0.6.0/promptree-0.6.0-mac-arm64.dmg) · [ZIP](https://github.com/1dudul/promptree/releases/download/v0.6.0/promptree-0.6.0-mac-arm64.zip) |
| macOS · Intel | [DMG](https://github.com/1dudul/promptree/releases/download/v0.6.0/promptree-0.6.0-mac-x64.dmg) · [ZIP](https://github.com/1dudul/promptree/releases/download/v0.6.0/promptree-0.6.0-mac-x64.zip) |
| Linux x64 | [AppImage](https://github.com/1dudul/promptree/releases/download/v0.6.0/promptree-0.6.0-linux-x64.AppImage) |

## v0.6.0 有什么变化

“注册率上升，能说明新手引导有效吗？”如果你提到了投放渠道也变了，导图会把**怎样计算注册率**和**能否把变化归因于新手引导**分开。点选一个分支，在预览里核对它的措辞。展开 **对照我的原话**，可以一起查看最初的想法和补充回答。

只说“想复习一门课”时，你可以先说明想要复习计划，还是希望 AI 带着你学。回答后，promptree 会把你的选择和原话一起整理成提示词。[查看完整更新](releases/v0.6.0.md)

## 生成第一份双语提示词

> 根据 {{试点数据}} 写论文的结果和讨论。两组样本量不同，比较时要说清楚。别把相关性写成因果关系。

1. 在 **设置 → API 配置** 中连接模型。将上面这句话粘贴到首页，在顶部选择 **中英双语**，点 **生成导图**。
2. 在导图上逐项核对要求。取消勾选关于样本量的节点，打开 **预览**，看看两版提示词有什么变化。重新勾选即可恢复。
3. 两版共用 `{{试点数据}}` 这个变量。可以先留空，把成稿存为模板。要使用时再填入材料，点 **复制中文** 或 **复制英文**，粘贴到你常用的 AI 工具中。

**已经有草稿？** 可以先点 **手动创建**，再切换顶部的提示词语言。需要转换时，在预览中点 **生成英文版** 或 **生成中英双语版**，看过差异后再点 **采用**。语言选择随草稿保存，独立于界面语言。切换语言本身不调用模型。

**想离线体验？** 点击首页的 **体验播放器示例**，或手动创建导图。编辑、勾选、预览和复制都可以在本机完成。

## 提示词优化

| 你想做什么 | 怎么用 |
| --- | --- |
| 只改一段 | 点节点 → **查看提示词 → 进一步润色与评分**。也可以逐段评分，从最需要修改的一段开始。 |
| 打磨现成的提示词 | 首页选 **优化已有提示词 → 直接润色全文**。长稿也可先 **本地分段**，再逐段改写。 |
| 想不清该怎么问 | 建图时回答 **待确认** 的问题，或点 **探索方向**，挑选值得追问的角度加入导图。 |
| 只想随口聊聊 | 试试“今天有点累，能先听我说说吗？”自然的表达可以保留原话。 |
| 描述代码改动 | 桌面版选 **从已有项目生成**，从功能节点写修改要求，复制带源码上下文的提示词。项目文件只读。 |

**按意图润色。** promptree 区分任务、知识提问、观点讨论、决策、创意、情感交流、自我探索和闲聊。不同意图使用不同的五项评分标准，每项 0–20 分。例如，讨论看能否给不同观点留出空间，闲聊看语气是否自然、是否容易接话。

**用 Skills 调整写法。** 内置规则覆盖编程、科研、写作、学习、创意、决策、情感和日常交流。这八个领域共有 42 组中英文对照示例。每次拆解或润色最多选用一条匹配的示例，单独评分不使用示例。点顶部 **Skills** 可以查看、导入或新建自己的 Markdown 规则。

**用回答检验改动。** 分数来自模型估计。点 **A/B 试跑**，给原稿和建议稿填入相同的测试值或材料。双语稿可选择试跑语言。先核对两份预览，再点 **开始试跑**。对照实际回答，决定保留原文还是采用润色稿。关闭窗口会清空试跑输入和回答。

## 导图与关联建议

把“暂停时也允许拖动进度条”写进播放器导图后，时间显示和歌词高亮是否也要跟着更新？开启 **自动润色与关联** 后，修改或新增想法会触发检查。当前节点的提示词可能自动润色，原始想法保留。其他节点的修改和连线建议可逐条查看、选择或放弃。

<details>
<summary>连线、撤销与手动检查</summary>

- 拖动节点调整层级，按住 **Shift** 拖到另一节点建立关系。可以标记依赖、数据流、联动或互斥。用 **Ctrl / ⌘ + F** 搜索节点，**Ctrl / ⌘ + Z** 撤销。
- 点击 **查看关联建议** 比较原文、依据和新稿。AI 也会检查没有连线的相关分支。建议可能遗漏或误判，放弃建议会保留你刚才的修改。
- 如果只想偶尔检查，关闭自动功能，在节点卡片上点 **用 AI 检查关联节点**。已有提示词和项目图中的开关叫 **自动检查关联**。
- 可在 **设置 → 通用与数据 → 导入备份** 中打开[播放器导图](docs/examples/seek-zh.json)或[收藏与同步示例](docs/examples/player-zh.json)。

</details>

<details>
<summary>历史演示 · v0.4.0 的播放器导图、关联建议和会议摘要试跑</summary>

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/images/v0.4.0/mind-map-zh.png">
  <img src="docs/images/v0.4.0/demo-zh.gif" width="100%" alt="在播放器导图中编辑进度条，查看时间显示和歌词展示两处关联建议，勾选后预览完整提示词">
</picture>

[导图原图](docs/images/v0.4.0/mind-map-zh.png) · [查看关联建议](docs/images/v0.4.0/impact-zh.png) · [完整提示词](docs/images/v0.4.0/preview-zh.png)

> 帮我把 {{会议记录}} 整理成给项目组看的摘要，最多 200 字，别编造人名和时间。

原稿保留了谁提议周五上线。润色稿按决定、待办和负责人整理，更容易找出负责人尚未明确的事项。[查看润色前后](docs/images/v0.4.0/polish-zh.png) · [对照两版回答](docs/images/v0.4.0/ab-zh.png)

这段约 18 秒的动图和本节截图来自 v0.4.0 Windows 桌面版，录制时回放了此前 DeepSeek 实测的建议、评分和回答。55 → 78 是这一次的模型自评，耗时为回放耗时。

</details>

## 模型、费用与隐私

AI 功能使用你配置的模型，支持兼容 OpenAI Chat Completions 或 Anthropic Messages 的流式接口，模型需能按指令返回 JSON。请先确认模型服务商和允许发送的内容。**设置、API 密钥和草稿保存在本机应用存储中。** 会话备份不包含模型密钥或独立保存的背景笔记，但可能含提示词、模型输出、路径和资料引句。

- **参考资料** 支持 PDF、TXT、Markdown、CSV、JSON 和 LOG。文件在本机提取文字，生成导图时把提取的内容发给模型。扫描版 PDF 请先做 OCR。草稿可保留来源名、链接和匹配的引句，重启后重新建图需再次添加文件。
- **联网搜索** 需要 DeepSeek 官方接口。开启后，每次建图额外计费一次搜索。搜索接口接收检索词，搜索摘要会作为建图参考。完整要求请核对原文。
- **背景** 可保存个人情况、偏好和当前项目说明。相关时，建图、探索或润色前可以逐条确认，或选 **不带背景**。
- **本地 Skills** 的选择跨草稿生效。启用后，拆解和润色请求会发送本地技能正文，包括自动润色。请先检查内容。应用不执行技能脚本。桌面版可从 `~/.promptree/skills/<名称>/SKILL.md` 等目录读取，切换模型后需重新启用。
- **快速润色** 在桌面版 **设置 → 通用与数据** 中开启。按 **Ctrl + Shift + Space**，macOS 用 **⌘ + Shift + Space**。Windows 可读取支持应用中的选中文字，兼容的纯文本框支持确认替换。其他平台手动粘贴和复制。点击 **润色** 后才发送文字和适用规则。

<details>
<summary>额外请求、上下文和变量</summary>

- 新建 AI 想法导图时默认勾选编辑后自动润色与检查。每次检查额外请求一次，连续操作会合并。检查可发送已勾选且未锁定的节点片段、相关连线和修改前的内容。切换模型或接口后需要重新开启。
- 局部修改建议会发送节点、上级路径、直接子节点、相邻节点及关系。全图修改建议可发送整张图，包括未勾选和锁定的节点。锁定只防止编辑。
- 批量评分或优化会按符合条件的节点分别请求。已有提示词分段处理时，可附带其他已选、可编辑段落的部分内容。**单独复评** 额外请求两次，分别评估原稿和新稿。
- 评分和优化使用变量占位符，预览中填写的复制值留在本机。**A/B 试跑** 会向同一个模型分别发送两份预览，包含试跑中填写的变量值和材料，共两次请求。字数、段数和 JSON 格式检查在本机完成。

</details>

<details>
<summary>项目源码的发送范围</summary>

- **本地建树** 在本机提取目录、符号和引用。桌面版可监听外部修改。**AI 归纳** 发送已勾选文件的节选和相对路径，生成一次性快照。
- **API 实时功能树** 为桌面端可选模式。首次发送所有扫描到的源码节选，不受文件勾选限制。后续发送变化和关联的源码节选、路径及功能摘要，可能产生费用。可在顶部暂停。切换模型或地址后需重新确认。
- 在已连接的项目中点 **生成修改提示词** 会发送节点信息、修改要求和关联源码节选。仅处理允许共享的项目。扫描上限为 350 个文件、10 层目录，每个文件最多读取前 80 KiB。

</details>

<details>
<summary>本地运行、测试与打包</summary>

使用 Node.js 22 和 pnpm 10。

~~~sh
pnpm install --frozen-lockfile
pnpm start
~~~

Windows 下也可启动 `promptree.cmd`。浏览器开发使用 `pnpm build:core && pnpm dev:web`。浏览器需允许跨域请求，目录导入为快照。

~~~sh
pnpm build
pnpm test
pnpm typecheck
pnpm test:desktop
pnpm test:discovery
pnpm test:languages
~~~

桌面集成测试启动临时 Electron 配置、本机模拟 API 和项目源码副本。各平台使用 `pnpm dist:win`、`pnpm dist:mac` 或 `pnpm dist:linux` 打包。

</details>

---

优化模板、迭代与评估流程参考 [Prompt Optimizer](https://github.com/linshenkx/prompt-optimizer) 的公开功能。promptree 独立实现，使用 [MIT 许可证](LICENSE)。
