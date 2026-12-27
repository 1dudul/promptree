import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assemblePromptFromTree, assessRevision, generateMap, inferIntent, parseOptimization,
  previewPrompt, revisionWarnings, splitSections, type FeatureNode, type SessionRecord,
} from '../index.js';

const grade={marks:{intent:20,context:20,constraints:20,output:20,verification:20},advice:['OK']};
const map=async(input:string,nodes:unknown[],purpose?:unknown)=>generateMap({
  input,messages:[],sources:[],en:false,existing:false,rewrite:false,
  request:async()=>({text:JSON.stringify({intent:'task',nodes,purpose})}),
});
const text=(rawInput:string,nodes:FeatureNode[])=>assemblePromptFromTree({rawInput,nodes,intent:'task'});

test('short requests are usable on their own, without duplicated goals or general delivery instructions',()=>{
  const single='请用低年级学生能听懂的话说明这条通知。';
  assert.equal(text(single,splitSections(single)),single);
  const task='给播放器加一个暂停键。';
  const polished='给播放器加一个暂停键，再按一次从原处继续。';
  assert.equal(text(task,splitSections(polished)),polished);
  const source='Translate {{letter}} into English. Return the translation only.';
  const s={tree:splitSections(source),relations:[],scenario:'idea',language:'en',rawInput:source,intent:'task'} as unknown as SessionRecord;
  assert.equal(previewPrompt(s),source);
});

test('obsolete goals cannot leak back via a hidden, unchecked or edited task',()=>{
  const raw='记录支出，保存到网盘，用 {{隐私数据}} 备份。';
  const [first,second]=splitSections('记录支出。\n\n保存到网盘，用 {{隐私数据}} 备份。');
  second.checked=false;
  assert.equal(text(raw,[first,second]),'记录支出。');
  second.checked=true;
  second.originalPrompt=second.prompt;
  second.prompt='只存本地。';
  assert.equal(text(raw,[first,second]),'记录支出。\n\n只存本地。');
  second.pendingIdea='suggestion';
  second.checked=false;
  assert.doesNotMatch(text('记录支出。',[first,second]),/隐私数据|本地/);
});

test('dependencies, specific checks and author decisions survive compact and English output',()=>{
  const [a,b]=splitSections('Import data.\n\nDisplay the report.');
  a.criteria=['Use identical counts.'];
  a.files=['sample.csv'];
  b.decision='locked';
  const prompt=assemblePromptFromTree({intent:'task',language:'en',rawInput:'Import data.',nodes:[a,b],
    relations:[{id:'r',fromId:b.id,toId:a.id,type:'depends'}]});
  for(const token of ['Keep unchanged','depends on','Use identical counts.','sample.csv'])assert.ok(prompt.includes(token));
  assert.doesNotMatch(prompt,/[一-龥]/);
});

test('source details are compared literally and one unit cannot be silently reinterpreted',()=>{
  for(const [a,b] of [
    ['把“我不需要退款”译成英文','把“我需要退款”译成英文'],
    ['Fix `getUserId`','Fix `getUserid`'],
    ['采样间隔不超过 80 ms','采样间隔至少 80 ms'],
    ['只输出 JSON','输出 JSON 并解释'],
    ['Use https://example.org/Guide','Use https://example.org/guide'],
  ])assert.ok(revisionWarnings(a,b).length,a);
  assert.deepEqual(revisionWarnings('不超过 80 ms','不超过80ms'),[]);
});

test('new technology, interface copy and turning a priority into an exclusion require review',()=>{
  for(const [a,b] of [
    ['做一个播放器','使用 React 做一个播放器'],
    ['增加暂停键','增加暂停键，按钮显示“暂停”'],
    ['先实现录入','先只实现录入'],
    ['做个记账工具','给出可运行的记账工具或实现方案。'],
  ])assert.equal(assessRevision(a,b,'task','zh').verdict,'review',b);
  assert.equal(assessRevision('哪个房间更适合我？','哪个房间更适合我？不要替我决定。','decision','zh').verdict,'review');
  assert.equal(assessRevision('使用 React 做播放器','使用 React 开发一个播放器。','task','zh').verdict,'useful');
});

test('a priority stays distinct from other absolute constraints across the whole task',async()=>{
  const input='开发本地笔记应用，数据只存本机，先做录入。';
  const prompt='开发本地笔记应用，数据只存本机，第一版只做录入。';
  assert.equal(assessRevision(input,prompt,'task','zh').verdict,'review');
  const {result}=await map(input,[{label:'笔记',prompt},{label:'录入',prompt:'只能录入'}]);
  assert.equal(text(input,result.nodes),input);
});

test('generated answers never duplicate a long placeholder and preserve original repeats',async()=>{
  const original='从{{材料}}里提取信息。';
  const repeated='从{{材料}}里提取信息，不添加{{ 材料 }}中没有的内容。';
  const input={text:original,action:'optimize' as const,language:'zh',strategy:'polish' as const};
  const reply=JSON.stringify({candidate:repeated,before:grade,after:grade});
  assert.throws(()=>parseOptimization(reply,input,'mock'),/Repeated variable/);
  assert.equal(parseOptimization(reply,{...input,text:repeated},'mock').after?.text,repeated);
  const {result}=await map(original,[{label:'提取',prompt:repeated}]);
  assert.equal(text(original,result.nodes),original);
});

test('when data is a variable or allocation is the task, the app does not ask for the answer',async()=>{
  for(const [input,question] of [
    ['按{{试点}}的数据整理试点报告。','请提供试点数据或上传原文。'],
    ['请安排 9:00 到 11:30 的会议。','休息各占多长时间？'],
  ]){
    const {result}=await map(input,[{label:'想法',prompt:input},{label:'待确认',prompt:'待确认',clarification:{question,options:[]}}],{state:'missing',question});
    assert.ok(!result.nodes.some(n=>n.clarification));
    assert.equal(text(input,result.nodes),input);
  }
  const {result}=await map('根据{{数据}}写信。',[{label:'信',prompt:'根据{{数据}}写信。'}],{state:'missing',question:'写给谁？'});
  assert.equal(result.nodes[1].clarification?.question,'写给谁？');
});

test('a broken map reply is not itself a reason to ask a generic question',async()=>{
  for(const input of ['根据这段试点数据帮我写论文的结果与讨论，别把相关说成因果。{{试点}}',
    'Write a user guide for {{tool}}.', '请安排 9:00 到 11:30 的会议。']) {
    const {result,notice}=await generateMap({input,messages:[],sources:[],en:false,existing:false,rewrite:false,
      request:async()=>({text:'{}'})});
    assert.match(notice,/保留原话/);
    assert.deepEqual(result.nodes.map(n=>n.prompt),[input]);
    assert.equal(result.nodes[0].clarification,undefined);
  }
});

test('default polish retains equivalent request wording despite a higher self-score',()=>{
  const text='给下面这段 Python 函数补测试，空列表、重复值需要覆盖，别改原函数。{{函数}}';
  const candidate=text.replace('需要覆盖','要覆盖');
  const before={...grade,marks:{...grade.marks,constraints:18}};
  const raw=(revision:string)=>JSON.stringify({before,after:grade,candidate:revision,quality:{benefit:'更清楚'}});
  const input={action:'optimize' as const,language:'zh',strategy:'polish' as const,text};
  const preserved=parseOptimization(raw(candidate),input,'mock');
  assert.equal(preserved.after?.text,text);
  assert.equal(preserved.after?.total,98);
  assert.equal(preserved.quality?.verdict,'keep');
  assert.equal(parseOptimization(raw(candidate),{...input,instruction:'删掉需字'},'mock').after?.text,candidate);
  const better=candidate+'直接测试现有函数。';
  assert.equal(parseOptimization(raw(better),input,'mock').after?.text,better);
  assert.equal(parseOptimization(raw('不要输出报告'),{...input,text:'不需要输出报告'},'mock').after?.text,'不要输出报告');
});

test('unconfirmed arrangements and private guesses cannot become facts on the map',async()=>{
  const input='写一条通知，活动暂定下周五举行。';
  const candidate='写一条通知，活动定于下周五举行。';
  assert.equal(assessRevision(input,candidate,'task','zh').verdict,'review');
  const {result}=await map(input,[{label:'时间',prompt:candidate}]);
  assert.equal(text(input,result.nodes),input);
  const idea='骑车时往返的平均速度怎么算？';
  const changed=idea+'我以为是两段速度的平均。';
  assert.equal(assessRevision(idea,changed,'knowledge','zh').verdict,'review');
  let attempts=0;
  const retry=await generateMap({input:idea,messages:[],sources:[],en:false,rewrite:false,existing:false,
    request:async()=>({text:JSON.stringify({intent:'knowledge',nodes:++attempts===1?
      [{label:'现象',prompt:idea},{label:'困惑',prompt:'我以为是两段速度的平均。'}]:[{label:'问题',prompt:idea}]})})});
  assert.equal(attempts,2);
  assert.equal(retry.result.nodes[0].prompt,idea);
  assert.equal(assessRevision(changed,changed,'knowledge','zh').verdict,'keep');
});

test('unchanged candidates never announce an edit the user cannot see',()=>{
  const text='帮我整理一份通知。';
  const input={text,action:'optimize' as const,language:'zh',strategy:'polish' as const};
  const raw=(reason:string)=>JSON.stringify({candidate:text,before:grade,after:grade,reason});
  assert.equal(parseOptimization(raw('已补充一句说明。'),input,'mock').reason,undefined);
  assert.equal(parseOptimization(raw('需要通知谁？'),input,'mock').reason,'需要通知谁？');
});

test('an instruction to withhold information cannot turn into permission to share it as historical context',async()=>{
  const original='写换班通知。别把原排班也发出去。';
  const unsafe='写换班通知。别把原排班当成现行安排发出去。';
  const input={action:'optimize' as const,language:'zh',strategy:'polish' as const,text:original};
  const raw=JSON.stringify({candidate:unsafe,before:grade,after:grade});
  assert.equal(parseOptimization(raw,input,'mock').after?.text,original);
  assert.deepEqual(revisionWarnings(original,'写一条换班通知。不要把原排班也发出去。'),[]);
  assert.equal(revisionWarnings('Do not disclose the cost.', 'Never disclose the cost.').length,0);
  assert.ok(revisionWarnings('Do not disclose the cost.', 'Do not disclose the cost as final.').length);
  assert.equal(parseOptimization(raw,{...input,instruction:'按我的新条件调整'},'mock').quality?.verdict,'review');
  const {result}=await map(original,[{label:'通知',prompt:unsafe}]);
  assert.equal(text(original,result.nodes),original);
});

test('the requested action takes priority over discussion keywords and academic topics',()=>{
  assert.equal(inferIntent('基于已有调查帮我写论文讨论部分。'),'task');
  assert.equal(inferIntent('我想慢慢弄懂自己为什么这么犹豫。'),'reflection');
  assert.equal(inferIntent('我终于完成论文了，好想跟你分享一下！'),'emotional');
});
