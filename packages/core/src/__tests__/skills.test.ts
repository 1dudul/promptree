import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { defaultSkillIds, inferIntent, inferPromptDomain, intents, isDomainSkill, isGuidedLearning, optimizationMessages, promptDomains,
  skillBody, skillsForIntent, type Intent, type SkillStage } from '../index.js';
import { parseSkill, withSkills, buildDecomposeTreeMessages, skillBudget, parseTreeDecomposeOutput, assemblePromptFromTree } from '../index.js';

test('front matter stays local and skill bodies are sent intact, without changing the payload or response schema', () => {
  const content = '## 拆解\n' + '规则'.repeat(1800) + '\n## 成稿\nend-marker';
  const s = parseSkill({id:'local:x',folder:'.codex/skills/private-folder',raw:'\uFEFF---\r\nname: "local-name"\r\ndescription: >-\r\n  first\r\n  line\r\nmetadata:\r\n  detail: secret\r\n---\r\n' + content});
  assert.deepEqual([s.name,s.description,s.content],['local-name','first line',content]);
  const messages = buildDecomposeTreeMessages({rawInput:'写一封信',templateId:'feature'});
  assert.doesNotMatch(messages[0].content,/番茄|Pomodoro|涉及文件/);
  assert.equal(withSkills(messages, [], 'map'), messages);
  for (const stage of ['map','split','edit','polish','compose','change'] as const) {
    const [system,user] = withSkills(messages,[s],stage);
    assert.equal(skillBody(s, stage), content);
    assert.ok(system.content.includes('end-marker'));
    assert.doesNotMatch(system.content,/private-folder|local-name|secret/);
    assert.ok(system.content.endsWith(messages[0].content));
    assert.equal(user,messages[1]);
  }
  assert.throws(()=>withSkills(messages,[{...s,content:'a'.repeat(skillBudget+1)}],'map'),/32,000/);
});

test('Pomodoro: guessed durations and unchecked transition choices stay out of the prompt even if returned checked', () => {
  const rawInput='做一个番茄钟';
  const response=JSON.stringify({nodes:[
    {label:'倒计时',prompt:'到 0 秒时结束本轮，不能出现负值。',basis:'necessary'},
    {label:'专注与休息时长',idea:'专注 25 分钟、休息 5 分钟',prompt:'专注 25 分钟、休息 5 分钟，可调。',checked:true},
    {label:'自动切换',basis:'choice',checked:true,prompt:'自动进入休息。'},
    {label:'提醒',checked:true,prompt:'播放铃声',clarification:{question:'如何提醒？',options:['响铃','静音']}},
  ]});
  const {nodes}=parseTreeDecomposeOutput(response,true,rawInput);
  assert.deepEqual(nodes.map(n=>n.checked),[true,false,false,false]);
  assert.ok(nodes[1].clarification?.options[0].includes('25 分钟'));
  const prompt=assemblePromptFromTree({rawInput,nodes});
  assert.match(prompt,/到 0 秒/);
  assert.doesNotMatch(prompt,/25|5 分钟|可调|自动进入|铃声/);
  const explicit=parseTreeDecomposeOutput(response,true,'专注25分钟、休息5分钟，可调。');
  assert.equal(explicit.nodes[1].checked,true);
  assert.match(explicit.nodes[1].prompt,/可调/);
  const rewrite=parseTreeDecomposeOutput(response,false,'原稿');
  assert.equal(rewrite.nodes[1].checked,true);
  assert.match(rewrite.nodes[1].prompt,/25 分钟/);
});

test('a confirmed answer is present once, without exporting the question or private rule text', () => {
  const {nodes}=parseTreeDecomposeOutput(JSON.stringify({nodes:[{label:'切换',prompt:'手动进入下一阶段。'}]}));
  nodes[0].clarification={status:'answered',question:'如何进入下一阶段？',options:[],answer:'手动进入下一阶段',multiple:false};
  const result=assemblePromptFromTree({rawInput:'做一个番茄钟',nodes});
  assert.equal(result.split('手动进入下一阶段').length,2);
  assert.doesNotMatch(result,/如何进入/);
});

const root = new URL('../../../../skills/', import.meta.url);
const bundled = readdirSync(root, {withFileTypes:true}).filter(dir => dir.isDirectory()).map(({name}) =>
  parseSkill({id:'builtin:' + name, folder:name, raw:readFileSync(new URL(name + '/SKILL.md', root),'utf8')}));

test('the bundled skills route by operation, with no rewriting instructions in verbatim splits', () => {
  const routing: Record<string,SkillStage[]> = {
    ...Object.fromEntries(promptDomains.map(id => ['domain-' + id, ['map','edit','polish','compose'] as SkillStage[]])),
    ...Object.fromEntries(intents.map(id => ['intent-' + id, ['map','edit','polish','compose'] as SkillStage[]])),
    'intent-clarifier': ['map','edit','polish','compose'],
    'task-tree-decomposer': ['map','edit','polish','split'],
    'prompt-composer': ['map','edit','polish','compose','change','split'],
    'project-change': ['map','edit','polish','compose','change'],
    'ui-taste-craft': ['map','edit','polish','compose','change'],
    'vibe-coding-architect': ['map','edit','polish','compose','change'],
    'writing-strategy': ['map','edit','polish','compose','split'],
  };
  assert.deepEqual(bundled.map(s => s.name).sort(), Object.keys(routing).sort());
  assert.deepEqual(defaultSkillIds,['builtin:task-tree-decomposer','builtin:prompt-composer','builtin:intent-clarifier']);
  for (const skill of bundled) {
    assert.equal(skill.name,skill.folder);
    const sections = skill.content.split(/^## /m).slice(1);
    for (const stage of ['map','edit','polish','compose','change','split'] as const) {
      const body = skillBody(skill,stage);
      assert.equal(Boolean(body),routing[skill.name].includes(stage),skill.name+' / '+stage);
      assert.doesNotMatch(body,/## 案例|无效优化 · |Weak edit · /);
      if (stage === 'split' && body) assert.ok(body.startsWith('## 分段'));
      if (stage === 'polish') assert.equal(body,skillBody(skill,'edit').replace(/## 调整[\s\S]*?(?=## 节点)/,''));
    }
    for (const section of sections.filter(part => !part.startsWith('案例\n')))
      assert.ok(routing[skill.name].some(stage=>skillBody(skill,stage).includes(section.trim())), 'unreachable section in '+skill.name);
  }
});

test('one optional domain technique is chosen by the requested work, separately from intent',()=>{
  const defaults=bundled.filter(s=>defaultSkillIds.includes(s.id));
  const cases = {
    coding: ['请给 Python 函数补测试，包含空集合，别改原函数。','Write unit tests for this parser.','给计时器加一个暂停键'],
    research: ['帮我写论文的结果和讨论，保留置信区间。','Summarize this literature review.'],
    writing: ['请把这段材料改成发给家长的通知。','Draft an announcement about the new app.','给教授写封信，申请延交论文','写一篇关于修改代码的文章。'],
    learning: ['我懂一点数学，想弄明白傅里叶变换为什么有用。','Explain the difference between classes and functions in Python.'],
    creative: ['给社区做几个海报创意，不用箭头或文字。','Brainstorm ideas for a new game.'],
    decision: ['论文快截稿了，我该补实验还是先把现有结果写清楚？','Should I move closer to work?'],
    everyday: ['在吗？周末怎么样？','一米等于多少厘米？','Hey, how are you?'],
    emotional: ['论文没通过，很难受，先别给建议。','I feel a little lonely today.','我终于交完论文了，好想跟谁分享一下！'],
  };
  assert.deepEqual(Object.keys(cases).sort(),[...promptDomains].sort());
  for(const [domain,examples] of Object.entries(cases)) for(const text of examples){
    const intent=inferIntent(text);
    const messages=optimizationMessages({text,action:'optimize',language:'zh',strategy:'polish'});
    assert.equal(inferPromptDomain(text,intent),domain,text);
    for(const input of [text,messages,buildDecomposeTreeMessages({rawInput:text,templateId:'feature'})]) {
      const routed=skillsForIntent(defaults,bundled,intent,input);
      const specialists=routed.filter(isDomainSkill);
      assert.deepEqual(specialists.map(s=>s.id),['builtin:domain-'+domain],text);
      assert.ok(routed.some(s=>s.id==='builtin:intent-'+intent));
      const [system,user]=withSkills(messages,routed,'compose');
      const body=skillBody(specialists[0],'compose');
      assert.ok(body && system.content.includes(JSON.stringify(body).slice(1,-1)));
      assert.doesNotMatch(system.content,/## 拆解|## 节点/);
      assert.equal(user,messages[1]);
    }
  }
});

test('automatic domain rules respect manual specialists, local permissions and budget',()=>{
  const text='写一段 JavaScript 函数';
  const local={id:'local:domain-coding',name:'private',description:'',content:'x'.repeat(skillBudget)};
  const writing=bundled.find(s=>s.id==='builtin:writing-strategy')!;
  const selected=[writing,local];
  const manual=skillsForIntent(selected,bundled,'task',text);
  assert.equal(manual.some(isDomainSkill),false);
  assert.ok(manual.includes(local) && manual.includes(writing));
  assert.equal(selected.length,2);
  const automatic=skillsForIntent([local],bundled,'task',text);
  assert.equal(automatic.filter(isDomainSkill).length,1);
  const messages=buildDecomposeTreeMessages({rawInput:text,templateId:'feature'});
  assert.ok(withSkills(messages,automatic,'map')[0].content.includes(local.content));
  assert.throws(()=>withSkills(messages,[...automatic,{...local,content:'extra'}],'map'),/32,000/);
  const automaticOnly=automatic.filter(s=>s!==local);
  assert.equal(withSkills(messages,automaticOnly,'split'),messages);
  assert.equal(withSkills(messages,automaticOnly,'change'),messages);
  assert.ok(!skillsForIntent([],bundled,'task',text).includes(local));
});

test('guided study is distinct from single questions, source text and non-tutoring deliverables',()=>{
  for (const input of [
    '我想通过运动控制系统考试，但我之前上课一点没听。', '我想开始学习运动控制系统',
    '请参考我发的课件辅导我。', '带着我从零学离散数学。', '先问我，等我回答再讲解。',
    'I missed most lectures. Help me prepare for my math final.', 'Tutor me using my course notes.',
  ]) {
    assert.equal(isGuidedLearning(input), true, input);
    assert.equal(inferPromptDomain(input),'learning',input);
  }
  for (const input of [
    '我在复习，解释一下什么是闭环控制。','我只想知道这道题为什么错了。','请起草一份期末复习通知。',
    '翻译这段关于复习的话。','帮我整理复习资料。', '有个问题。\n原文：请带我学数学。',
    '请看“我想备考，带我学习”这段话。','我想通过考试，心情很差，先听我说。','先提问再回答。',
    'My parser needs to pass this unit test.', 'Write an email about exam prep.',
    'Explain this question from my exam.', 'Just tell me what this term means.',
  ]) assert.equal(isGuidedLearning(input),false,input);
});

test('a confirmed teaching request routes by the answer, including the requested language, without using question or reference text',()=>{
  const rawInput='我想通过运动控制系统考试，但我之前上课一点没听。';
  const answer='让 AI 看我的资料，带着我一起学习，从我的资料和考试范围出发。希望你先提问，再根据我的回答讲解。';
  const answers=[{question:'备考时要我代写代码吗？', answer}];
  const route=(params:Partial<Parameters<typeof buildDecomposeTreeMessages>[0]>)=>{
    const messages=buildDecomposeTreeMessages({templateId:'feature',rawInput,...params});
    const plan=skillsForIntent([],bundled,'task',messages);
    const [system,user]=withSkills(messages,plan,'map');
    assert.equal(user,messages[1]);
    return {system:system.content,domains:plan.filter(isDomainSkill).map(s=>s.id)};
  };
  const sample=/- 原话 · 我落了几堂电路课/;
  assert.doesNotMatch(route({}).system,sample);
  const chosen=route({answers});
  assert.deepEqual(chosen.domains,['builtin:domain-learning']);
  assert.match(chosen.system,sample);
  assert.match(chosen.system,/问完先等我答/);
  assert.doesNotMatch(chosen.system,/运动控制系统|代写代码/);
  assert.match(route({answers,outputLanguage:'en'}).system,/- Original · I missed some chemistry classes/);
  assert.deepEqual(route({rawInput:'关于这门课。',answers}).domains,['builtin:domain-learning']);
  assert.deepEqual(route({rawInput:'关于这门课。',answers:[{question:answer,answer:'那一项。'}]}).domains,[]);
  assert.doesNotMatch(route({answers,decisions:[{label:'目标',idea:rawInput}]}).system,sample);
  assert.doesNotMatch(route({answers,dismissed:['旧要求']}).system,sample);
  assert.doesNotMatch(route({answers:[{question:'怎么学？',answer:'按考纲帮我复习，不要先问我，直接讲。'}]}).system,sample);
  assert.doesNotMatch(route({rawInput:'Help me study for my exam. Don’t quiz me.'}).system,/- Original · I missed some chemistry classes/);
  const draft=optimizationMessages({action:'optimize',strategy:'polish',text:rawInput+answer,language:'zh'});
  const methods=skillsForIntent([],bundled,'task',draft);
  assert.match(withSkills(draft,methods,'compose')[0].content,sample);
  assert.doesNotMatch(withSkills(draft,methods,'polish')[0].content,sample);
});

test('routing ignores unrelated references, quoted topics, personal notes and neighboring fragments',()=>{
  const target='把这句话改短一点。';
  for (const text of [target,'翻译这段关于 Python 的论文。','提取“开发一个播放器”中的动词。','整理工作事项。\n原文：撰写研究论文'])
    assert.equal(inferPromptDomain(text,'task'),undefined,text);
  const routed=(payload:unknown,intent:Intent='task')=>skillsForIntent([],bundled,intent,[{role:'user',content:JSON.stringify(payload)}]).filter(isDomainSkill).map(s=>s.id);
  assert.deepEqual(routed({text:target,context:{otherSections:'实现接口'},personalContext:{background:['写论文']}}),[]);
  assert.deepEqual(routed({input:target,references:[{text:'实现播放器'}]}),[]);
  assert.deepEqual(routed({task:'impact',sources:[{id:'a',polish:true}],nodes:[{id:'a',prompt:'修复登录接口'},{id:'b',prompt:'论文'}]}),['builtin:domain-coding']);
  assert.deepEqual(routed({selected:['解释水波的原理']},'knowledge'),['builtin:domain-learning']);
  assert.deepEqual(routed({originalGoal:'润色这篇文章。',nodes:[{prompt:'写代码'}]}),['builtin:domain-writing']);
  assert.deepEqual(routed({input:'AI 会取代程序员吗？'},'discussion'),[]);
  assert.deepEqual(routed({action:'score',text:'写一个程序'}),[]);
  assert.deepEqual(routed({input:'计算这个三角函数的积分'}),[]);
});

test('the intended response selects the technique even when subjects overlap',()=>{
  const cases = [
    ['task', '分析试用数据是否能证明排队时间缩短是新流程导致的。', 'research'],
    ['task','Compare these before and after figures. Can we tell whether the intervention worked?', 'research'],
    ['discussion','从接单到交付的总体效率有变化吗？你怎么看？','research'],
    ['discussion','Do you think it’s fair to ban bikes from the plaza?', 'everyday'],
    ['discussion','艺术一定要有用吗？', undefined],
    ['task','请根据晚餐时间和现有设备帮我规划备餐。','everyday'],
    ['task','Help me schedule the airport trip. There is only one car.', 'everyday'],
    ['task','Plan the conference setup before lunch.',undefined],
    ['task','Write a team update about the new meal plan.', 'writing'],
    ['task','帮我起草一份提醒大家按时吃早餐的通知。','writing'],
    ['task','请重构统计函数，保持调用方兼容。','coding'],
    ['casual','刚吃完晚饭，来聊聊。','everyday'],
    ['reflection','我是不是只在害怕自己不够好？','emotional'],
  ] as const;
  for (const [intent,text,domain] of cases) assert.equal(inferPromptDomain(text,intent),domain,text);
});

test('clarified purchases and plans select a single useful example, with no scenario attached to a bare greeting or a node',()=>{
  const defaults=bundled.filter(s=>defaultSkillIds.includes(s.id));
  function system(rawInput:string, intent:Intent,answer?:string,stage:SkillStage='map') {
    const messages=stage==='map' ? buildDecomposeTreeMessages({templateId:'feature',rawInput,
      answers:answer ? [{question:'要我帮忙写程序还是准备考试？',answer}] : undefined})
      : optimizationMessages({action:'optimize',strategy:'polish',language:'zh',text:rawInput});
    const skills=skillsForIntent(defaults,bundled,intent,messages);
    const [system,user]=withSkills(messages,skills,stage);
    assert.equal(user,messages[1]);
    assert.ok((system.content.match(/- (?:Original|原话) · /g)??[]).length<=1);
    return system.content;
  }
  const tiny=/- (?:Original|原话) · /;
  assert.doesNotMatch(system('在吗？','casual'),tiny);
  assert.doesNotMatch(system('Hi!','casual'),tiny);
  assert.doesNotMatch(system('看板','task'),tiny);
  const purchase=system('打算换个打印机。','task','帮我判断现在是否有必要买。');
  assert.match(purchase,/- 原话 · 想买个投影仪/);
  assert.doesNotMatch(purchase,/要我帮忙写程序|domain-learning|domain-coding/);
  assert.match(system('About tomorrow.','task','Plan lunch. We have only one oven.'),/- Original · Help me plan lunch/);
  const sound='只靠声音表现一个场景，不要旁白。';
  assert.match(system(sound,'creative'),/- 原话 · 想几个只用声音/);
  assert.doesNotMatch(system(sound,'creative',undefined,'polish'),tiny);
});

test('a focused technique applies to the target only and yields to instructions and manual skills',()=>{
  const text='会员每月 50 元，单次 8 元。值不值得买？';
  const request={text,action:'optimize' as const,language:'zh',strategy:'polish' as const};
  const plan=skillsForIntent([],bundled,'decision',text);
  const original=optimizationMessages(request);
  const focus=/一天烧几件才开始比按件付更省/;
  const [polish,user]=withSkills(original,plan,'compose');
  assert.match(polish.content,focus);
  assert.equal(user,original[1]);
  assert.ok(!polish.content.includes(text));
  assert.match(withSkills(buildDecomposeTreeMessages({rawInput:text,templateId:'feature'}),plan,'map')[0].content,focus);
  for(const altered of [{instruction:'只改语气'}, {strategy:'concise' as const}, {text:'怎么挑选合适的住处？'},
      {text:'我想知道应该去哪里旅行。',personalContext:{background:[text]}}, {text:'如何判断“'+text+'”这句话的意思？'}])
    assert.doesNotMatch(withSkills(optimizationMessages({...request,...altered}),plan,'compose')[0].content,focus);
  const manual=bundled.find(skill=>skill.id==='builtin:writing-strategy')!;
  assert.doesNotMatch(withSkills(original,skillsForIntent([manual],bundled,'decision',text),'compose')[0].content,focus);
});

test('every stock case has five fields and its own request selects that one complete case in the declared stages',()=>{
  const originals = new Set<string>();
  for (const skill of bundled.filter(s=>isDomainSkill(s) || ['intent-task','intent-discussion'].includes(s.name))) {
    const cases = skill.content.split('## 案例\n')[1];
    assert.ok(cases,skill.name);
    const topics = cases.split(/^### /m).slice(1);
    assert.ok(topics.length >= 2,skill.name);
    for (const topic of topics) {
      const [header,zh,en,...extra] = topic.trim().split(/^#### /m);
      const [stages,keys] = header.split('\n');
      assert.deepEqual(extra,[]);
      for (const [index,example] of [zh,en].entries()) {
        const [language,...lines] = example.trim().split('\n');
        assert.equal(language,index?'en':'zh');
        const labels = index ? ['Original','Weak edit','Better prompt','Why','Exception'] : ['原话','无效优化','优秀改写','为什么','例外'];
        assert.deepEqual(lines.map(line=>line.split(' · ')[0]),labels.map(label=>'- '+label));
        assert.ok(lines.every(line=>line.split(' · ')[1]?.trim()));
        const text=lines[0].split(' · ')[1];
        assert.ok(!originals.has(text),text);
        originals.add(text);
        for(const stage of ['map','compose','polish'] as const){
          const messages = stage === 'map' ? buildDecomposeTreeMessages({rawInput:text,templateId:'feature'})
            : optimizationMessages({action:'optimize',strategy:'polish',language:index?'zh':'en',text});
          const plan = skillsForIntent(bundled.filter(s=>defaultSkillIds.includes(s.id)),bundled,inferIntent(text),messages);
          assert.ok(plan.includes(skill),skill.name+' / '+text);
          const [system,user] = withSkills(messages,plan,stage);
          const contents = JSON.parse(system.content.split('\n')[1]) as string[];
          const examples = contents.filter(s => /- (?:原话|Original) · /.test(s));
          const expected = stages.split(' ').includes(stage);
          const title = [skill.name,stage,text].join(' / ');
          assert.equal(examples.length,expected?1:0,title);
          if (expected) assert.ok(examples[0].endsWith(lines.join('\n')),title);
          assert.equal((system.content.match(/- (?:原话|Original) · /g)??[]).length,expected?1:0,title);
          assert.ok(!system.content.includes(keys),title);
          assert.ok(system.content.endsWith(messages[0].content));
          assert.equal(user,messages[1]);
        }
      }
    }
  }
});

test('examples follow output language and current target only, and yield to explicit instructions, manual skills and other operations',()=>{
  const text='会员每月 50 元，单次 8 元。值不值得买？';
  const english='Is a $30 monthly pass worth it at $7 per visit?';
  const plan=skillsForIntent([],bundled,'decision',text);
  const request={text,action:'optimize',strategy:'polish',language:'en'};
  const example=/- (?:原话|Original) · /;
  const system=(extra:object={},stage:SkillStage='compose',skills=plan)=>withSkills([
    {role:'system',content:'Original instructions'}, {role:'user',content:JSON.stringify(request)},
    {role:'user',content:JSON.stringify({...request,...extra})},
  ],skills,stage)[0].content;
  assert.match(system(),/- 原话 · 烧陶/);
  assert.match(system({outputLanguage:'en'}),/- Original · Pottery/);
  assert.match(system({text:english,language:'zh',outputLanguage:'zh'}),/- 原话 · 烧陶/);
  assert.match(system({text:english,language:'zh',outputLanguage:'both'}),/- Original · Pottery/);
  assert.doesNotMatch(system({outputLanguage:'both'}),/- Original · Pottery/);
  const messages = withSkills([
    {role:'system',content:'First'}, {role:'user',content:JSON.stringify({...request,text:english})},
    {role:'system',content:'Second'}, {role:'user',content:JSON.stringify(request)},
  ],plan,'compose');
  assert.match(messages[0].content,/- 原话 · 烧陶/);
  assert.equal(messages[2].content,'Second');
  assert.doesNotMatch(system({text:'我担心续航，但也在考虑单次票与月票。',outputLanguage:'zh'}),/- 原话 · 我该选轻便/);
  for (const stage of ['edit','change','split'] as const) assert.doesNotMatch(system({},stage),example);
  for (const override of [{action:'score'},{action:'change'},{action:'impact'},{action:'optimize',strategy:'concise'},
    {instruction:'只改语气'},{references:[{}]},{decisions:[{}]},{answers:[{}]},{dismissed:['x']},{text:'a'.repeat(1201)+text},
    {text:'翻译这段话 '+text},{text:'{{会员}} 单次 8 元'},{text:'会员费用怎么算？'},{text:'单次多少钱？'},
    {text:'\x60\x60\x60\n'+text+'\n\x60\x60\x60'},{text:'帮我看看\n原文：'+text},{text:'“'+text+'”'},
    {text:'请更简洁',context:{path:[text],otherSections:text},personalContext:{background:[text]}}])
    assert.doesNotMatch(system(override),example,JSON.stringify(override));
  const local={id:'local:domain-decision',name:'custom',description:'',content:'## 案例\nMy own guidance'};
  const custom=system({},'compose',[...plan,local]);
  assert.match(custom,/My own guidance/);
  assert.doesNotMatch(custom,example);
  const generic=skillsForIntent([],bundled,'task','从表里筛选已确认的报名记录。');
  assert.match(system({text:'从表里筛选已确认的报名记录。'},'compose',generic),/- 原话 · 从报名记录/);
  const coding=skillsForIntent([],bundled,'task','给 Python 函数补测试。');
  assert.match(system({text:'给 Python 的筛选函数补测试。'},'compose',coding),/- 原话 · 给去首尾/);
  assert.doesNotMatch(system({text:'给 Python 的筛选函数补测试。'},'compose',coding),/- 原话 · 从报名记录/);
  assert.doesNotMatch(system({text:'Update the latest function'},'compose',coding),example);
});

test('short fragments can use their own ancestors but never an unrelated branch',()=>{
  const plan=(data:unknown)=>skillsForIntent([],bundled,'task',[{role:'user',content:JSON.stringify(data)}])
    .filter(isDomainSkill).map(s=>s.id);
  const input={action:'optimize',text:'保留两位小数。',context:{section:'数值',path:['论文结果','比例'],otherSections:'做一个播放器'}};
  assert.deepEqual(plan(input),['builtin:domain-research']);
  assert.deepEqual(plan({...input,text:'写一封邮件'}),['builtin:domain-writing']);
  assert.deepEqual(plan({...input,text:'翻译成英文'}),[]);
  assert.deepEqual(plan({...input,action:'score'}),[]);
  const impact={task:'impact',sources:[{id:'a',polish:true}],nodes:[
    {id:'root',label:'播放器',prompt:'播放歌曲。'},
    {id:'a',parent:'root',label:'暂停',prompt:'暂停后别清零。'},
    {id:'b',label:'论文',prompt:'写论文。'},
  ]};
  assert.deepEqual(plan(impact),['builtin:domain-coding']);
  assert.deepEqual(plan({...impact,sources:[...impact.sources,{id:'b',polish:true}]}),[]);
  assert.deepEqual(plan({...impact,nodes:impact.nodes.slice(1)}),[]);
});

test('one input can be mapped or polished without injecting the other task or any unselected specialist',()=>{
  const base=buildDecomposeTreeMessages({templateId:'feature',rawInput:'做一份招生说明'});
  const defaults=bundled.filter(s=>defaultSkillIds.includes(s.id));
  const writing=bundled.find(s=>s.name==='writing-strategy')!;
  const [plain]=withSkills(base,defaults,'map');
  const [specialized]=withSkills(base,[...defaults,writing],'map');
  assert.ok(!plain.content.includes(writing.content.split('##')[0].trim()));
  assert.ok(specialized.content.includes(writing.content.split('##')[0].trim()));
  assert.equal(withSkills(base,[writing],'change'),base);
  const [whole]=withSkills(base,[...defaults,writing],'compose');
  assert.doesNotMatch(whole.content,/## 拆解|## 节点/);
  assert.doesNotMatch(plain.content,/## 成稿|## 改动/);
});
