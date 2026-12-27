// Exercise real Electron, its read-only scanner, and both supported API transports over loopback.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdirSync, cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron } from 'playwright-core';
import electron from 'electron';

const temp = mkdtempSync(join(tmpdir(), 'promptree-studio-'));
const root = join(temp, 'promptree');
const file = 'packages/web/src/composables/useOptimizer.ts';
const packages = fileURLToPath(new URL('../../', import.meta.url));
for (const pkg of ['core', 'web', 'desktop'])
  cpSync(join(packages, pkg, 'src'), join(root, 'packages', pkg, 'src'), { recursive: true });
const original = readFileSync(join(root, file), 'utf8');
const calls = [];
let failTrial = true;
const grade = (v) => ({
  marks: { intent: v, context: v, constraints: v, output: v, verification: v },
  advice: ['明确正常、高亮与暂停三种状态的验收条件。'],
});
const server = createServer(async (req, res) => {
  let data = '';
  for await (const chunk of req) data += chunk;
  const msg = JSON.parse(data).messages.at(-1).content;
  const input = msg.startsWith('{') ? JSON.parse(msg) : {};
  assert.ok(!data.includes('DISABLED_SKILL') && !data.includes('.codex/skills/fixture'), 'local metadata must stay local');
  const payload = JSON.parse(data);
  const system = payload.system || payload.messages.find(m => m.role === 'system')?.content || '';
  const sections = [...new Set(Array.from(JSON.stringify(system).matchAll(/## (拆解|调整|节点|成稿|分段|改动)/g), m=>m[1]))].sort();
  calls.push({ url: req.url, input, msg, skill: data.includes('LOCAL_RULE_SENTINEL'), sections });
  let reply;
  if (msg.includes('trial-data')) {
    assert.equal(JSON.parse(data).response_format, undefined);
    if (msg.includes('slow-trial-data')) await new Promise((r) => setTimeout(r, 1000));
    if (msg.includes('retry-trial-data') && msg.includes('验收时') && failTrial) {
      failTrial = false;
      res.writeHead(503);
      return res.end('retry');
    }
    reply = msg.includes('验收时') ? '第四版\n对照\n结束' : '第一版';
  } else if (input.action) {
    const candidate =
      input.action === 'change'
        ? '修改 ' + file + ' 的评分展示，保持历史分数不变，验证用户能查看五项得分。'
        : input.text + '\n验收时核对暂停和恢复后的状态。';
    reply = { before: grade(12), candidate, after: grade(18) };
    if (input.instruction === 'invalid') reply.after.marks.intent = 21;
    if (input.instruction === 'slow') {
      // Keep the cancellation fixture pending while Electron scrolls the stop button into view.
      await new Promise(resolve => {
        const timer = setTimeout(resolve, 12000);
        res.once('close', () => { clearTimeout(timer); resolve(); });
      });
      if (res.destroyed) return;
    }
  } else if (input.task === 'impact') {
    const sourceId = input.sources[0].id;
    if (input.nodes.some((n) => n.label === '延迟检查'))
      await new Promise((resolve) => setTimeout(resolve, 1200));
    const other = input.nodes.find((n) => n.label === '歌词展示');
    const reason = '进度变化会改变当前高亮的歌词。';
    const changes = other
      ? [
          {
            kind: 'edit',
            sourceId,
            id: other.id,
            reason,
            prompt: '根据播放时间逐行高亮，跳转后立即重新定位。',
          },
          { kind: 'edit', sourceId, id: sourceId, reason, prompt: '不得覆盖用户刚刚修改的内容' },
          {
            kind: 'link',
            sourceId,
            id: sourceId,
            to: other.id,
            type: 'dataflow',
            label: '时间驱动高亮',
            reason,
          },
          { kind: 'omit', sourceId, id: other.id, reason },
        ]
      : [];
    const ask = input.nodes.some((n) => n.id === sourceId && n.label === '定时关闭' && !n.confirmed);
    reply = {
      wording: input.sources.filter(x => x.polish).map(({ id }) => ({
        id, prompt: '请支持' + input.nodes.find(n => n.id === id).prompt,
      })),
      questions: ask
        ? [{ sourceId, reason: '会影响播放状态。', question: '到时执行哪项操作？', options: ['暂停', '退出'] }]
        : [],
      edits: changes.filter((x) => x.kind === 'edit'),
      links: changes.filter((x) => x.kind === 'link'),
    };
  } else if (input.nodes && 'scope' in input) {
    const find = (label) => input.nodes.find((n) => n.label === label);
    const progress = find('进度控制'),
      lyrics = find('歌词展示');
    if (input.instruction.includes('关键问题或新想法')) {
      reply={changes:[{kind:'edit',id:progress.id,prompt:'UNWANTED'}],reflection:{parent:progress.id,label:'接着听',idea:'下次从原处继续',prompt:'下次打开时允许恢复播放位置。',reason:'长音频中途退出时不用重新找位置。'}};
    } else if (input.instruction==='不要注册') {
      reply={direct:true,changes:[{kind:'add',id:'',label:'不要注册',idea:'不要注册',prompt:'UNWANTED'}]};
    } else if (input.instruction.includes('推荐一个')) {
      reply = { changes: [{ kind: 'answer', id: input.scope, answer: '逐字', prompt: '逐字高亮当前歌词。' }] };
    } else if (input.instruction === '暂停时保留进度') {
      reply = { direct: true, changes: [{ kind: 'edit', id: input.scope, idea: '暂停时保留进度', prompt: '暂停时保留当前进度。' }] };
    } else if (input.instruction.includes('细分')) {
      reply = { changes: [{ kind: 'add', id: input.scope, label: '拖动', prompt: '松手后更新位置。' }] };
    } else {
      reply = {
        changes: [
          { kind: 'edit', id: progress.id, idea: '拖完就跳转', prompt: '拖动后更新位置。' },
          { kind: 'edit', id: lyrics.id, prompt: '高亮保持不变。' },
          { kind: 'edit', id: find('音乐播放')?.id, prompt: '播放演示曲目。' },
        ],
      };
    }
  } else if (msg.split('\nSource excerpts')[0].includes('minimal patch')) {
    const meta = JSON.parse(msg.split('Data: ')[1].split('\nSource excerpts')[0]);
    reply = {
      updates: [{ id: meta.nodes[0].id, files: [file], prompt: '外部更新后的评分功能' }],
      additions: [],
    };
  } else if (msg.includes('Analyze existing'))
    reply = { nodes: [{ label: '评分引擎', files: [file], prompt: '按五个维度评估提示词' }] };
  else if (input.input === '我想找个人说说，先别给建议。') {
    assert.match(system,/Only if the intent is emotional/);
    reply = {intent:'emotional',nodes:[{label:'倾诉',prompt:input.input,idea:input.input}]};
  }
  else if (input.input?.includes('{{topic}}'))
    reply = {
      nodes: [
        { label: '角色', prompt: '讲解 {{topic}}' },
        { label: '格式', prompt: '输出三段' },
      ],
    };
  else
    reply = {
      nodes: [
        {
          label: '音乐播放',
          prompt: '支持本地音频播放。',
          children: [
            { label: '进度控制', idea: '暂停时别重置', prompt: '暂停后保持当前播放位置。' },
            { label: '随机播放', prompt: '打乱曲目顺序。', checked: false },
          ],
        },
        {
          label: '歌词展示',
          prompt: '根据播放时间高亮当前歌词。',
          clarification: { question: '高亮方式？', options: ['逐行', '逐字'] },
        },
      ],
    };
  const text = typeof reply === 'string' ? reply : JSON.stringify(reply);
  const packet = req.url.endsWith('/messages')
    ? { type: 'content_block_delta', delta: { type: 'text_delta', text } }
    : { choices: [{ delta: { content: text } }] };
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  res.end('data: ' + JSON.stringify(packet) + '\n\ndata: [DONE]\n\n');
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const home = join(temp, 'home');
for(const base of ['.codex','.claude']) {
  const folder = join(home,base,'skills','fixture');
  mkdirSync(folder, {recursive:true});
  writeFileSync(join(folder,'SKILL.md'), '---\nname: fixture\ndescription: Sample\n---\nDISABLED_SKILL');
}
const env = { ...process.env, USERPROFILE: home, HOME: home };
delete env.PROMPTREE_DEV_URL;
delete env.ELECTRON_RUN_AS_NODE;
const args = ['--user-data-dir=' + join(temp, 'profile')];
if (!process.argv[2]) args.unshift(join(packages, 'desktop'));
if (process.env.GITHUB_ACTIONS && process.platform === 'linux') args.push('--no-sandbox');
const app = await _electron.launch({
  executablePath: process.argv[2] ? resolve(process.argv[2]) : electron,
  args,
  env,
  timeout: 30000,
});
try {
  await app.evaluate(({ clipboard, dialog }, folder) => {
    clipboard.writeText = (text) => {
      globalThis.testCopy = text;
    };
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] });
  }, root);
  const page = await app.firstWindow();
  const errors = [];
  page.on('pageerror', (err) => {
    errors.push(err);
    console.error(err);
  });
  page.setDefaultTimeout(10000);
  const test = (id) => page.getByTestId(id);
  const click = (id) => test(id).first().click();
  const shot = async (name) => {
    if (process.env.PROMPTREE_SHOTS)
      await page.screenshot({ path: join(process.env.PROMPTREE_SHOTS, name + '.png') });
  };
  const session = () => page.evaluate(() => JSON.parse(localStorage.getItem('promptree_sessions_v7'))[0]);
  const node = async (label) => {
    await page.locator('[draggable=true]').getByText(label, { exact: true }).first().click();
    if (await test('map-inspect').isVisible()) await click('map-inspect');
  };
  const copied = () => app.evaluate(() => globalThis.testCopy);
  await test('input').waitFor();
  assert.deepEqual(
    await page.evaluate(() => Object.keys(window.promptree).filter((k) => /applyEdits|cli|mcp/i.test(k))),
    []
  );
  for (const protocol of ['openai', 'anthropic']) {
    await page.evaluate(
      ({ protocol, port }) => {
        localStorage.removeItem('promptree_sessions_v7');
        localStorage.removeItem('promptree_workspace_meta_v1');
        localStorage.setItem(
          'promptree_settings_v7',
          JSON.stringify({
            locale: 'zh',
            model: {
              providerId: protocol,
              protocol,
              model: 'test-model',
              apiKey: 'dummy',
              baseUrl: 'http://127.0.0.1:' + port + '/v1',
            },
          })
        );
      },
      { protocol, port: server.address().port }
    );
    await page.reload();
    await click('skills');
    await page.getByRole('checkbox', {name:'fixture',exact:true}).waitFor();
    await page.waitForFunction(() => !document.querySelector('[data-testid=skill-refresh]').disabled);
    assert.equal(await page.getByRole('checkbox',{name:'task-tree-decomposer'}).isChecked(), true);
    assert.equal(await page.getByRole('checkbox',{name:'prompt-composer'}).isChecked(), true);
    if (protocol === 'openai') {
      await test('skill-file').setInputFiles({name:'SKILL.md',mimeType:'text/markdown',buffer:Buffer.from('---\nname: imported\n---\nImported instructions')});
      await test('skill-name').waitFor();
      assert.equal(await test('skill-name').inputValue(),'imported');
      assert.equal(await test('skill-body').inputValue(),'Imported instructions');
      await click('skill-new');
      await test('skill-name').fill('studio-rule');
      await test('skill-body').fill('LOCAL_RULE_SENTINEL');
      await click('skill-save');
      await test('skill-content').getByText('LOCAL_RULE_SENTINEL').waitFor();
      assert.match(readFileSync(join(home,'.promptree','skills','studio-rule','SKILL.md'),'utf8'),/LOCAL_RULE_SENTINEL/);
    } else {
      await page.getByRole('checkbox',{name:'studio-rule'}).check();
    }
    await click('skill-done');
    await test('input').fill('做一个本地音乐播放器，支持进度控制和同步歌词。');
    await shot('start');
    await click('references');
    await test('source-file').setInputFiles({name:'brief.md',mimeType:'text/markdown',buffer:Buffer.from('REFERENCE_SENTINEL')});
    await test('remove-source').waitFor();
    await page.keyboard.press('Escape');
    await click('decompose');
    await test('impact-toggle').waitFor();
    assert.equal(calls.at(-1).skill, true);
    assert.deepEqual(calls.at(-1).sections,['拆解','节点'].sort());
    assert.equal(calls.at(-1).input.references[0].text,'REFERENCE_SENTINEL');
    const originalSession = await session();
    assert.equal(JSON.stringify(originalSession).includes('REFERENCE_SENTINEL'),false);
    await click('skills');
    await test('skill-search').fill('studio-rule');
    await page.getByRole('checkbox',{name:'studio-rule'}).uncheck();
    await click('skill-retry');
    await test('impact-toggle').waitFor();
    assert.equal(calls.at(-1).skill, false);
    assert.notEqual((await session()).id, originalSession.id);
    assert.equal(calls.at(-1).input.references[0].text,'REFERENCE_SENTINEL');
    await click('references');
    await click('remove-source');
    await page.keyboard.press('Escape');
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('promptree_sessions_v7'))[1].tree), originalSession.tree);
    await click('skills');
    await page.getByRole('checkbox',{name:'studio-rule'}).check();
    await click('skill-done');
    assert.equal(await test('impact-toggle').getAttribute('aria-pressed'), 'true');
    await click('impact-toggle');
    const beforeInspire=await session();
    await click('inspire');
    await test('thought-reason').waitFor();
    assert.match(await test('thought-reason').innerText(),/长音频/);
    await test('thought-preview').locator('summary').click();
    assert.match(await test('thought-preview').innerText(),/恢复播放位置/);
    const proposed=(await session()).tree[0].children[0].children[0];
    assert.equal(proposed.checked,false);
    assert.equal(proposed.pendingIdea,'suggestion');
    assert.equal((await session()).tree[0].children[0].prompt,beforeInspire.tree[0].children[0].prompt);
    await click('thought-dismiss');
    assert.equal((await session()).dismissedIdeas.includes('接着听'),true);
    await click('map-undo');
    await click('map-thoughts');
    await click('thought-accept');
    assert.equal((await session()).tree[0].children[0].children[0].checked,true);
    await click('map-undo');await click('map-undo');
    assert.deepEqual((await session()).tree,beforeInspire.tree);
    await test('map-global').fill('不要注册');await click('map-global-send');
    await page.locator('[draggable=true]').getByText('不要注册',{exact:true}).first().waitFor();
    assert.equal((await session()).tree.at(-1).prompt,'不要注册');
    await click('map-undo');
    await click('map-questions');
    await click('map-recommend');
    await test('map-review').waitFor();
    assert.equal(calls.at(-1).skill,true);
    assert.equal((await session()).tree[1].clarification.status, 'pending');
    await click('map-apply');
    assert.equal((await session()).tree[1].clarification.answer, '逐字');
    await click('map-undo');
    assert.match((await session()).mapSources[0].title,/brief.md/);
    await click('map-questions');
    await click('map-choice');
    await click('map-custom');
    assert.ok(await test('map-local').evaluate(el=>el===document.activeElement));
    await test('map-local').fill('只显示静态歌词');
    await click('map-confirm');
    assert.equal((await session()).tree[1].clarification.answer,'只显示静态歌词');
    assert.equal(await test('map-local').inputValue(),'');
    await click('map-undo');
    await click('map-questions');
    await click('map-choice');
    await click('map-confirm');
    assert.match((await session()).tree[1].prompt, /逐行/);
    await click('map-link');
    await click('link-sync');
    const openCard = (label) =>
      page.locator('[draggable=true]').getByText(label, { exact: true }).first().click();
    await openCard('进度控制');
    const linked = await session();
    assert.equal(linked.relations[0].type, 'sync');
    await click('map-layout');
    await click('map-layout');
    // Use the actual endpoints, even if another card mentions their labels.
    // Start on card padding. Shift on a nested text layer may select text
    // instead of initiating a native drag, depending on font metrics and scale.
    const source = linked.tree[0].children[0];
    const target = linked.tree[1];
    const cardFor = (id) => page.locator('[draggable=true][data-node-id="' + id + '"]');
    await cardFor(source.id).hover();
    const start = await cardFor(source.id).evaluate((el) => {
      const rect = el.getBoundingClientRect();
      const y = Math.floor(rect.top + rect.height / 2);
      for (const inset of [6, 4, 8]) {
        const x = Math.floor(rect.right - inset);
        if (document.elementFromPoint(x, y) === el) return { x, y };
      }
      throw new Error('Drag source is covered');
    });
    const end = await cardFor(target.id).boundingBox();
    const x = end.x + end.width / 2, y = end.y + end.height / 2;
    await page.mouse.move(start.x, start.y);
    await page.keyboard.down('Shift');
    try {
      await page.mouse.down();
      await page.mouse.move(start.x - 16, start.y, { steps: 5 });
      await page.mouse.move(x, y, { steps: 20 });
      await page.mouse.move(x + 3, y);
      await page.mouse.up();
    } finally {
      await page.keyboard.up('Shift');
    }
    await click('link-dataflow');
    await click('map-link-confirm');
    const afterDrag = await session();
    assert.equal(afterDrag.relations.length, 2);
    assert.ok(afterDrag.relations.some(r => r.type === 'dataflow' && r.fromId === source.id && r.toId === target.id));
    assert.deepEqual(afterDrag.tree, linked.tree);
    await click('map-undo');
    await openCard('进度控制');
    await click('map-neighbor');
    await click('map-lock');
    assert.ok(await test('map-local').isDisabled());
    await click('map-neighbor');
    await click('map-split');
    await click('map-apply');
    assert.equal((await session()).tree[0].children[0].children[0].label, '拖动');
    await click('map-undo');
    await openCard('进度控制');
    assert.equal(await test('map-thought').innerText(), '暂停时别重置');
    await test('map-local').fill('暂停时保留进度');
    await click('map-send');
    await page.waitForFunction(() => document.querySelector('[data-testid=map-thought]')?.textContent.includes('暂停时保留进度'));
    assert.equal((await session()).tree[0].children[0].prompt, '暂停时保留当前进度。');
    assert.equal(await test('map-review').count(), 0);
    await click('map-undo');
    assert.equal(await test('map-thought').innerText(), '暂停时别重置');
    await test('map-local').fill('拖动后更新位置');
    await click('map-send');
    await test('map-review').waitFor();
    assert.equal(await test('map-pick').count(), 1);
    assert.equal((await session()).tree[0].children[0].prompt, '暂停后保持当前播放位置。');
    await click('map-apply');
    assert.equal((await session()).tree[0].children[0].prompt, '拖动后更新位置。');
    assert.deepEqual((await session()).relations, linked.relations);
    const focused = (await session()).tree[0].children[0];
    assert.equal(focused.lastInstruction, '拖动后更新位置');
    assert.equal(focused.originalIdea, '暂停时别重置');
    assert.equal(focused.idea, '拖完就跳转');
    await click('map-undo');
    await test('map-global').fill('修改整张导图');
    await click('map-global-send');
    await test('map-review').waitFor();
    assert.equal(await test('map-pick').count(), 2);
    await test('map-pick').last().uncheck();
    await click('map-apply');
    const edited = await session();
    assert.equal(edited.tree[0].children[0].prompt, '拖动后更新位置。');
    assert.equal(edited.tree[0].prompt, linked.tree[0].prompt);
    assert.equal(edited.tree[1].prompt, linked.tree[1].prompt);
    await click('map-undo');
    await click('map-undo'); // Unlock lyrics.
    assert.deepEqual((await session()).tree, linked.tree);
    await click('impact-toggle');
    await openCard('进度控制');
    await click('map-pencil');
    const callsBeforeEdit = calls.length;
    await test('map-edit').fill('允许跳转到任意位置。');
    await click('map-save');
    await click('map-close');
    await click('impact-review');
    await shot('impact-review');
    assert.equal(calls.length, callsBeforeEdit + 1);
    assert.equal(calls.at(-1).skill,true);
    assert.deepEqual(calls.at(-1).sections,['节点']);
    assert.equal(calls.at(-1).input.sources[0].polish, true);
    const changed = (await session()).tree[0].children[0];
    assert.equal(changed.idea, '允许跳转到任意位置。');
    assert.equal(changed.originalIdea, '暂停时别重置');
    assert.equal(changed.prompt, '请支持允许跳转到任意位置。');
    assert.equal(calls.at(-1).input.task, 'impact');
    assert.equal(calls.at(-1).input.sources[0].before.prompt, '暂停后保持当前播放位置。');
    assert.ok(!calls.at(-1).msg.includes('随机播放'));
    assert.equal(await test('impact-reason').count(), 2);
    assert.equal((await session()).tree[1].prompt, linked.tree[1].prompt);
    assert.equal(await test('map-apply').isDisabled(), true);
    await test('map-pick').first().check();
    await click('map-apply');
    assert.match((await session()).tree[1].prompt, /重新定位/);
    assert.deepEqual((await session()).relations, linked.relations);
    const noLoop = calls.length;
    await page.waitForTimeout(900);
    assert.equal(calls.length, noLoop);
    await click('map-undo');
    assert.equal((await session()).tree[0].children[0].prompt, changed.prompt);
    await click('map-undo');
    await click('map-add-root');
    await test('map-add-input').fill('跳到上一句');
    await test('map-add-input').press('Enter');
    await click('impact-review');
    assert.equal(calls.at(-1).input.sources[0].kind, 'add');
    assert.equal(await test('map-pick').count(), 2);
    await test('map-pick').last().check();
    await click('map-apply');
    const withLink = await session();
    assert.equal(withLink.tree.at(-1).idea, '跳到上一句');
    assert.equal(withLink.tree.at(-1).prompt, '请支持跳到上一句');
    assert.equal(withLink.relations.at(-1).fromId, withLink.tree.at(-1).id);
    assert.equal(withLink.tree[1].prompt, linked.tree[1].prompt);
    await click('map-undo');
    await click('map-undo');
    await openCard('进度控制');
    await test('map-local').fill('拖动后更新位置');
    await click('map-send');
    await click('map-apply');
    await click('impact-review');
    await click('map-discard');
    assert.equal((await session()).tree[0].children[0].prompt, '拖动后更新位置。');
    await click('map-undo');
    await click('map-add-root');
    await test('map-add-input').fill('定时关闭');
    await test('map-add-input').press('Enter');
    await click('impact-review');
    assert.equal(await test('map-pick').count(), 1);
    await test('map-pick').first().check();
    await click('map-apply');
    await click('map-choice');
    await click('map-confirm');
    await click('map-close');
    await click('impact-review');
    assert.equal(calls.at(-1).input.nodes[0].confirmed, '暂停');
    await click('map-discard');
    await click('map-undo');
    await click('map-undo');
    await click('map-undo');
    const countBefore = calls.length;
    await click('map-add-root');
    await test('map-add-input').fill('延迟检查');
    await test('map-add-input').press('Enter');
    for (let i = 0; i < 60 && calls.length === countBefore; i++) await page.waitForTimeout(50);
    assert.equal(calls.length, countBefore + 1);
    await click('map-undo');
    await page.waitForTimeout(1350);
    assert.equal(await test('impact-status').count(), 0);
    assert.deepEqual((await session()).tree, linked.tree);
    await click('impact-toggle');
    await openCard('进度控制');
    await click('impact-once');
    await click('impact-review');
    assert.equal(calls.at(-1).input.sources[0].kind, 'inspect');
    await click('map-discard');
    await click('map-inspect');
    assert.ok(!await test('score').isVisible());
    await click('advanced-prompt');
    await click('score');
    await test('rating').waitFor();
    assert.match(await test('rating').innerText(), /60/);
    assert.equal(calls.at(-1).skill,false);
    assert.deepEqual(calls.at(-1).sections,[]);
    await test('strategy').selectOption('precise');
    await test('hint').fill('补充验收条件');
    await click('optimize');
    await test('accept').waitFor();
    assert.equal(calls.at(-1).skill,true);
    assert.equal(calls.at(-1).input.strategy, 'precise');
    assert.match(calls.at(-1).input.context.otherSections,/歌词展示/);
    assert.doesNotMatch(calls.at(-1).input.context.otherSections,/随机播放/);
    assert.equal(calls.at(-1).input.instruction, '补充验收条件');
    assert.equal(await test('section-text').inputValue(), '暂停后保持当前播放位置。');
    if (process.env.PROMPTREE_SHOTS)
      await page.waitForFunction(() => !document.querySelector('.pointer-events-none.fixed'));
    await shot('suggestion');
    await click('accept');
    assert.match(await test('rating').innerText(), /90/);
    await page
      .locator('.studio .overflow-auto')
      .first()
      .evaluate((el) => {
        el.scrollTop = 65;
      });
    if (process.env.PROMPTREE_SHOTS)
      await page.waitForFunction(() => !document.querySelector('.pointer-events-none.fixed'));
    await shot('score');
    await test('section-text').fill('暂停时记住播放位置。');
    assert.equal(await test('rating').count(), 0);
    await node('音乐播放');
    await click('copy');
    assert.equal(await copied(), '支持本地音频播放。');
    await click('total-tab');
    assert.doesNotMatch(await test('final').innerText(), /打乱曲目/);
    const count = calls.length;
    page.once('dialog', (d) => d.accept());
    if (!await test('score-all').isVisible()) await click('advanced-prompt');
    await click('score-all');
    await page.waitForFunction(() => document.querySelectorAll('[data-testid=scores] button').length === 3);
    assert.equal(calls.length - count, 3);
    page.once('dialog', (d) => d.accept());
    await click('batch');
    await test('accept-all').click();
    assert.equal(calls.length - count, 6);
    assert.equal((await session()).tree[0].children[1].quality, undefined);
    await click('optimize');
    await click('accept');
    await click('copy');
    assert.match(await copied(), /播放位置/);
    assert.deepEqual(calls.at(-1).sections,['成稿']);
    assert.ok((await session()).versions.length >= 2);
    await page.reload();
    await click('preview');
    assert.match(await test('final').innerText(), /验收时/);
    await click('new');
    await click('rewrite');
    await test('input').fill('讲解 {{topic}}\n\n输出三段');
    await click('decompose');
    await node('角色');
    assert.deepEqual(calls.at(-1).sections,['分段']);
    await click('down');
    assert.equal((await session()).tree[1].label, '角色');
    await click('up');
    assert.equal((await session()).tree[0].label, '角色');
    await test('hint').fill('invalid');
    await click('optimize');
    await page.getByRole('alert').first().waitFor();
    assert.equal(await test('section-text').inputValue(), '讲解 {{topic}}');
    await test('hint').fill('slow');
    await click('optimize');
    await page.getByRole('button', { name: '停止', exact: true }).click();
    await test('hint').fill('');
    await click('optimize');
    await test('compare').waitFor();
    const trialStart = calls.length;
    await click('compare');
    assert.equal(await test('trial-run').isDisabled(), true);
    await test('trial-value').fill('光合作用');
    await test('trial-sample').fill('retry-trial-data');
    assert.equal(calls.length, trialStart);
    failTrial = true;
    await click('trial-run');
    await test('trial-retry').waitFor();
    await click('trial-retry');
    await test('trial-accept').waitFor();
    assert.equal(calls.length, trialStart + 3);
    for (const c of calls.slice(trialStart)) {
      assert.equal(c.skill,false);
      assert.match(c.msg, /^讲解 光合作用/);
      assert.match(c.msg, /输出三段/);
      assert.match(c.msg, /retry-trial-data$/);
    }
    assert.equal(await test('trial-paragraphs').inputValue(), '3');
    assert.match(await test('trial-checks').first().innerText(), /1 段 ×/);
    assert.match(await test('trial-checks').last().innerText(), /3 段 ✓/);
    await test('trial-copy').first().click();
    assert.equal(await copied(), '第一版');
    await test('trial-sample').fill('slow-trial-data');
    assert.equal(await test('trial-answer').count(), 0);
    await click('trial-run');
    await click('trial-stop');
    await test('trial-stop').waitFor({ state: 'hidden' });
    await page.keyboard.press('Escape');
    await test('trial').waitFor({ state: 'hidden' });
    await click('compare');
    assert.equal(await test('trial-value').inputValue(), '');
    assert.equal(await test('trial-sample').inputValue(), '');
    await test('trial-value').fill('光合作用');
    await test('trial-sample').fill('trial-data');
    await click('trial-run');
    await click('trial-keep');
    assert.equal(await test('section-text').inputValue(), '讲解 {{topic}}');
    assert.equal(await test('suggestions').count(), 0);
    await click('optimize');
    await click('accept');
    await click('total-tab');
    await page.getByPlaceholder('复制时替换的值').fill('光合作用');
    await click('copy');
    assert.match(await copied(), /^讲解 光合作用[\s\S]+输出三段$/);
    await click('new');
    await click('rewrite');
    await test('input').fill('独立完整提示词');
    await click('quick');
    await test('rescore').waitFor();
    assert.equal(calls.at(-1).input.strategy, 'polish');
    const startReview = calls.length;
    await click('rescore');
    await test('rescore').waitFor({ state: 'hidden' });
    assert.equal(calls.length - startReview, 2);
    const reviews = calls.slice(startReview).map((c) => c.input);
    assert.equal(reviews[0].text, '独立完整提示词');
    assert.match(reviews[1].text, /验收时/);
    for (const item of reviews) {
      assert.equal(item.action, 'score');
      assert.deepEqual(Object.keys(item).sort(), ['action', 'intent', 'language', 'strategy', 'text']);
    }
    assert.equal(await test('score-source').innerText(), '单独复评');
    await click('compare');
    await test('trial-sample').fill('trial-data');
    await click('trial-run');
    await click('trial-accept');
    assert.equal((await session()).quality.source, 'score');
    assert.ok(!JSON.stringify(await session()).includes('trial-data'));
    assert.match(await test('final').innerText(), /^独立完整提示词/);
    assert.equal((await session()).tree[0].prompt, (await session()).finalPrompt);
    await click('new');
    const disclosure = '我想找个人说说，先别给建议。';
    await test('input').fill(disclosure);
    await click('decompose');
    await test('impact-toggle').waitFor();
    assert.equal((await session()).intent, 'emotional');
    await click('copy-prompt');
    assert.equal(await copied(), disclosure);
    await openCard('倾诉');
    await click('map-inspect');
    if (!await test('score').isVisible()) await click('advanced-prompt');
    await click('score');
    await test('rating').waitFor();
    assert.equal(calls.at(-1).input.intent, 'emotional');
    await page.getByText('回应边界', { exact:true }).waitFor();
    await click('new');
    await click('project');
    await page.getByRole('button', { name: /选择目录|切换目录/ }).click();
    await click('live-map');
    await node('评分引擎');
    await test('request').fill('优化评分展示');
    await click('change');
    await click('accept');
    assert.deepEqual(calls.at(-1).sections,['改动']);
    assert.ok(calls.at(-1).input.context.excerpts.includes('useOptimizer'));
    await click('total-tab');
    await click('copy');
    assert.ok((await copied()).includes(file));
    assert.equal(readFileSync(join(root, file), 'utf8'), original);
    const id = (await session()).tree[0].id;
    writeFileSync(join(root, file), original + '\n// external update ' + protocol);
    await page.waitForFunction(
      () => JSON.parse(localStorage.getItem('promptree_sessions_v7'))[0].tree[0].sourceState === 'changed'
    );
    assert.equal((await session()).tree[0].id, id);
    assert.match(await test('final').innerText(), /评分展示/);
    assert.ok(calls.every((c) => c.url === (protocol === 'openai' ? '/v1/chat/completions' : '/v1/messages')));
    console.log(
      'PASS',
      protocol,
      calls.length,
      'requests, local skills, inspiration, safe direct additions, auto impact after save/add/AI, mind map, cross-links, locks, partial acceptance, A/B preview, retry, cancel, choose, idea, nested batch, score, revision, copy, history, rewrite, invalid response, cancel, project, read-only sync'
    );
    await click('skills');
    await page.getByRole('checkbox',{name:'studio-rule'}).uncheck();
    await click('skill-done');
    calls.length = 0;
    writeFileSync(join(root, file), original);
  }
  assert.deepEqual(errors, []);
} finally {
  server.close();
  await app.close();
  rmSync(temp, { recursive: true, force: true, maxRetries: 5 });
}
