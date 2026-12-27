<p align="center"><img src="packages/desktop/build/icon.png" width="64" alt=""></p>
<h1 align="center">promptree</h1>
<p align="center"><strong>Turn an idea into a prompt in English, Chinese, or both.</strong></p>
<p align="center">Choose what to keep on a mind map, polish one section at a time, and test two drafts on the same input.</p>
<p align="center">
  <a href="https://github.com/1dudul/promptree/releases/tag/v0.6.0"><strong>Download v0.6.0</strong></a> ·
  <a href="#create-a-bilingual-prompt">Quick start</a> ·
  <a href="#prompt-optimization">Polish and test</a> ·
  <a href="README.md">简体中文</a>
</p>

![Desktop v0.6.0 with a branch about acquisition channels selected and its wording highlighted in the prompt](docs/images/v0.6.0-map.png)

<p align="center"><sub>Desktop v0.6.0 · DeepSeek generated this map from synthetic data. Select a branch to highlight its wording in the preview.</sub></p>

| Platform | [v0.6.0](https://github.com/1dudul/promptree/releases/tag/v0.6.0) · [SHA256SUMS.txt](https://github.com/1dudul/promptree/releases/download/v0.6.0/SHA256SUMS.txt) |
| --- | --- |
| Windows x64 | [Installer](https://github.com/1dudul/promptree/releases/download/v0.6.0/promptree-0.6.0-win-x64-setup.exe) · [Portable](https://github.com/1dudul/promptree/releases/download/v0.6.0/promptree-0.6.0-win-x64-portable.exe) |
| macOS · Apple Silicon | [DMG](https://github.com/1dudul/promptree/releases/download/v0.6.0/promptree-0.6.0-mac-arm64.dmg) · [ZIP](https://github.com/1dudul/promptree/releases/download/v0.6.0/promptree-0.6.0-mac-arm64.zip) |
| macOS · Intel | [DMG](https://github.com/1dudul/promptree/releases/download/v0.6.0/promptree-0.6.0-mac-x64.dmg) · [ZIP](https://github.com/1dudul/promptree/releases/download/v0.6.0/promptree-0.6.0-mac-x64.zip) |
| Linux x64 | [AppImage](https://github.com/1dudul/promptree/releases/download/v0.6.0/promptree-0.6.0-linux-x64.AppImage) |

## What changed in v0.6.0

“More people registered after we changed onboarding. Did the new flow work?” Mention that the acquisition channel also changed, and the map separates **how to compare signup rates** from **what could explain the change**. Select a branch to review its wording. Expand **Compare with original** to check both your initial request and your follow-up answer.

If you start with a broad goal like studying for an exam, you can clarify whether you want a study plan or an interactive tutor. promptree then combines your answer with the original idea in a new draft. [Read the release notes](releases/v0.6.0.md)

## Create a bilingual prompt

> Use {{pilot_data}} to write the Results and Discussion sections of a paper. Make the unequal sample sizes clear when comparing groups. Avoid causal claims based on correlations.

1. Connect a model in **Settings → Model API**. Paste the example on the home screen, select **中文 + English** in the top bar, and click **Create map**.
2. Review the requirements on the map. Uncheck the part about sample sizes and open **Preview** to see how both versions change. Check it again to restore it.
3. Both versions share the same `{{pilot_data}}` placeholder. Save the prompt as a template or fill in the data and choose **Copy English** or **Copy Chinese**. Paste the result into the AI tool of your choice.

**Already have a draft?** Choose **Start manually** and change the prompt language in the top bar. When a conversion is needed, click **Generate English** or **Generate both versions** in the preview. Review the changes before clicking **Accept**. Each draft remembers its own prompt language independently of the interface language. Changing the selector alone makes no API call.

**Try it offline.** Click **Explore an example** on the home screen or create your own map manually. You can edit, select, preview and copy sections locally.

## Prompt optimization

| What you want to do | Where to start |
| --- | --- |
| Refine one section | Click a node → **View prompt → Polish & score**. You can also score selected sections and start with the lowest scores. |
| Improve an existing prompt | Choose **Existing prompt → Polish prompt**. For a longer draft, use **Split locally** and revise each section separately. |
| Find a better question | Answer open **Questions** on the map or use **Explore** to pick follow-up questions worth adding. |
| Keep a conversation natural | Try “It's been a long day. Can you just listen for a minute?” A clear invitation can stay as written. |
| Describe a code change | In the desktop app, choose **Existing project**, select a feature and write a change request with source context. Project files stay read-only. |

**Polish for the intended response.** promptree recognizes tasks, knowledge questions, discussions, decisions, creative ideas, emotional support, self-reflection and casual conversation. Each has five criteria worth 0–20 points apiece. A discussion benefits from room for disagreement. A greeting can score well simply by making it easy to reply.

**Guide the wording with Skills.** Built-in methods cover coding, research, writing, learning, creative work, decisions, emotional support and everyday conversation. These eight domains include 42 pairs of Chinese and English examples. Mapping and polishing can use one matching example per request. Standalone scoring skips the examples. Open **Skills** to inspect, import or write Markdown rules of your own.

**Check the answers.** Scores are model estimates. Click **A/B test** on a pending suggestion and give both versions the same test values or sample material. For a bilingual prompt, select a language. Review both previews, click **Run both** and compare the answers before keeping the original or accepting the revision. Closing the dialog clears the trial inputs and answers.

## Mind maps and related changes

If a music player now lets listeners seek while paused, should the clock and highlighted lyric update as well? With **Polish & check** enabled, editing or adding an idea triggers a check. The current node's prompt can be polished automatically while your original idea stays available. Review proposed changes to other nodes and links individually.

<details>
<summary>Link nodes, undo edits and check on demand</summary>

- Drag nodes to change their parent. Hold **Shift** and drag to link nodes by dependency, data flow, synchronization or conflict. Search with **Ctrl / ⌘ + F** and undo with **Ctrl / ⌘ + Z**.
- Click **Review suggestions** to compare the original, the proposed edit and its reasoning. The model can also flag unlinked branches. Suggestions can be wrong or incomplete. Discarding them preserves your original edit.
- For one-off reviews, disable automatic checks and click **Check related nodes with AI** on a node card. On existing prompt and project maps, the toggle is called **Auto check**.
- Import the [music player](docs/examples/seek-en.json) or [favorites and sync](docs/examples/player-en.json) example from **Settings → General & Data → Import JSON**.

</details>

<details>
<summary>Earlier demo · v0.4.0 music player map, related changes and meeting summary test</summary>

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/images/v0.4.0/mind-map-en.png">
  <img src="docs/images/v0.4.0/demo-en.gif" width="100%" alt="Editing the seek bar, reviewing two related changes to elapsed time and lyrics, then previewing the assembled prompt">
</picture>

[Full map](docs/images/v0.4.0/mind-map-en.png) · [Related suggestions](docs/images/v0.4.0/impact-en.png) · [Final prompt](docs/images/v0.4.0/preview-en.png)

> Summarize {{notes}} for the project team in at most 200 characters. Do not invent names or dates.

The original kept the name of the person who proposed a Friday launch. The revision grouped decisions, tasks and owners, making unassigned work easier to spot. [Compare prompts](docs/images/v0.4.0/polish-en.png) · [Compare answers in Chinese](docs/images/v0.4.0/ab-zh.png)

These images and the 18-second demo were captured in the Windows desktop build of v0.4.0. The demo replays translations of earlier DeepSeek responses with the original self-ratings of 55 and 78. The A/B screenshot replays the Chinese originals. Timings reflect the replay.

</details>

## Models, costs and privacy

AI features use the model you configure. Choose a streaming endpoint compatible with OpenAI Chat Completions or Anthropic Messages and a model that can return JSON. Check what you can share with your provider. **Settings, API keys and drafts are stored locally.** Session backups omit model credentials and separately stored context notes but can contain prompts, model output, paths and source excerpts.

- **Sources** accepts PDF, TXT, Markdown, CSV, JSON and LOG files. Text is extracted locally and sent to the model when you generate a map. Run OCR on scanned PDFs first. Drafts can keep source names, links and matching excerpts. Reattach files to regenerate after restarting.
- **Web** requires the official DeepSeek API. Enabling it adds one billable search per map. The search endpoint receives your search terms. The map uses search summaries, so check the original sources for full requirements.
- **Context** lets you save background, preferences and project notes. Review relevant notes before mapping, exploring or polishing. You can also choose **Without notes**.
- **Local Skills** apply across drafts. Mapping and polishing requests include the text of enabled local Skills, including during automatic polishing. Inspect the rules first. No scripts run. The desktop app reads folders such as `~/.promptree/skills/<name>/SKILL.md`. Re-enable local Skills after switching models.
- **Quick polish** is an optional desktop shortcut under **Settings → General & Data**. Press **Ctrl + Shift + Space** or **⌘ + Shift + Space** on macOS. On Windows the shortcut can read selected text in supported apps and offer replacement in compatible plain text fields. On other platforms paste and copy manually. Text and applicable rules are sent when you click **Polish**.

<details>
<summary>Extra calls, context and variables</summary>

- Automatic checks after edits are selected by default for new AI-generated idea maps. Each check adds a request. Rapid edits are grouped. Checks can send selected, unlocked fragments, related links and the text before the edit. Re-enable checks after switching models or endpoints.
- Local edit suggestions send the node, its ancestor path, direct children, linked neighbors and relevant relationships. Global suggestions can send the entire map, including unchecked and locked sections. Locks protect content from editing.
- Batch scoring or polishing sends a separate request per eligible node. When working on an existing prompt, part of the other selected editable sections can provide context. **Score separately** adds two requests to assess the original and the revision independently.
- Scoring and optimization use placeholders. Values entered for copying stay local. **A/B test** sends two requests to the same model, including the trial values and sample material shown in the previews. Character, paragraph and JSON checks run locally.

</details>

<details>
<summary>Which project files can be sent</summary>

- **Map locally** extracts files, symbols and imports offline. The desktop app watches for changes. **Infer with AI** sends checked excerpts and relative paths for a one-time snapshot.
- The optional desktop **Live API map** initially sends excerpts of all scanned source files, regardless of file selection. Updates include changed and related excerpts, paths and feature summaries. Pause sync to avoid further calls. Changing models or endpoints requires confirmation before resuming.
- Drafting a change prompt for a connected feature sends your request, feature context and linked source excerpts. Only connect projects you can share. Desktop scanning is limited to 350 files, 10 directory levels and the first 80 KiB per file.

</details>

<details>
<summary>Run locally, test and package</summary>

Use Node.js 22 and pnpm 10.

~~~sh
pnpm install --frozen-lockfile
pnpm start
~~~

For a browser build run `pnpm build:core && pnpm dev:web`. Browser APIs require CORS and project imports are snapshots.

~~~sh
pnpm build
pnpm test
pnpm typecheck
pnpm test:desktop
pnpm test:discovery
pnpm test:languages
~~~

Desktop integration tests use a temporary profile, a copy of this project's source and a loopback API. Build on each target OS with `pnpm dist:win`, `pnpm dist:mac` or `pnpm dist:linux`.

</details>

---

Optimization and review workflows are independently implemented, inspired by [Prompt Optimizer](https://github.com/linshenkx/prompt-optimizer). [MIT license](LICENSE).
