import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDecomposeTreeMessages, generateMap, inferIntent, optimizationMessages, parseOptimization, previewPrompt, setChecked, tutoringGap, type SessionRecord } from '../index.js';
import { methodSchema, narrowedPreference, repeatedScope, requestMethod } from '../methods.js';
import { assessRevision } from '../quality.js';

test('a plain risk disclaimer cannot suppress actual review warnings',()=>{
  const verdict=(risk:string,literals:string[]=[])=>assessRevision('帮我安排晚饭。','请安排一顿晚饭。','task','zh',literals,{risk});
  assert.equal(verdict('未新增固定时长或额外步骤；只是把原句已有的条件写成顺序。').risk,'');
  assert.equal(verdict('没有添加条件，但时间可能和原文不符。').verdict,'review');
  assert.equal(verdict('未引入新约束。',['CSV']).verdict,'review');
});

const code='帮我写一个导入脚本，同一份 CSV 反复导入不能写入两遍，同一天同金额的两笔消费都要保留。';
const picture='帮我想几个雨夜的短片创意，不能出现人物，也不想靠旁白煽情。';
const map={rawInput:code,language:'zh',templateId:'feature' as const};
const opts={en:false,rewrite:false,existing:false,sources:[],messages:[]};

test('methods address a concrete obstacle in the right voice, in both languages',()=>{
  assert.match(requestMethod(code,'task')!.focus,/insufficient evidence/);
  assert.match(requestMethod('Write a client email. Delivery may slip, but do not blame the supplier.','task')!.focus,/reader/);
  assert.match(requestMethod('公交比较慢，但我只住半年。要不要买辆车？','decision')!.focus,/break-even/);
  assert.match(requestMethod('One step is faster but the next got slower. Did that help?','discussion')!.focus,/whole process/);
  assert.match(requestMethod('我知道功率公式，但是为什么升压反而减少损耗？','knowledge')!.focus,/held fixed/);
  assert.match(requestMethod(picture,'creative')!.focus,/preference/);
  const thought='我开会总是不说话，回家才想起很多观点。能陪我梳理一下吗？每次只问一个问题。';
  assert.equal(inferIntent(thought),'reflection');
  assert.match(requestMethod(thought)!.focus,/concrete instance/);
  assert.equal(requestMethod('我最担心的是没法开口。','reflection'),undefined);
  assert.match(requestMethod('今天有些失落，听我说一会就好。','emotional')!.focus,/verbatim/);
  assert.equal(requestMethod('What does an API do?','knowledge'),undefined);
  assert.equal(requestMethod('我想买台电脑。','decision'),undefined);
  assert.equal(requestMethod('翻译这封邮件，但保留原文格式。','task'),undefined);
  assert.equal(requestMethod('帮我完成25年电赛E题，不能超预算。','task'),undefined);
});

test('implicit requests for analysis and plans select a method, without using numbers in quotes',()=>{
  const data='上个月我们渠道有 50 次咨询成交了 10 单，这个月 200 次咨询成交了 25 单，还换了客服。能说明服务水平提升了吗？';
  assert.equal(inferIntent(data),'task');
  assert.match(requestMethod(data)!.focus,/denominators/);
  assert.notEqual(inferIntent('朋友说“'+data+'”，你怎么看？'),'task');
  const trip='周六我得带孩子去医院，九点挂号，十一点前必须赶到学校开会。帮我排一下，我还不知道候诊要多久。';
  assert.match(requestMethod(trip)!.focus,/hard finish/);
});

test('expert methods stay scoped to the whole request, leaving manual and evidence-based edits intact',()=>{
  const input={text:code,language:'zh',action:'optimize' as const,strategy:'polish' as const};
  const rule=/insufficient evidence/;
  assert.match(optimizationMessages(input)[0].content,rule);
  assert.match(optimizationMessages({...input,action:'score'})[0].content,/lens only/);
  assert.doesNotMatch(optimizationMessages({...input,context:{section:'导入'}})[0].content,rule);
  assert.doesNotMatch(optimizationMessages({...input,instruction:'只改标点'})[0].content,rule);
  assert.match(buildDecomposeTreeMessages(map)[0].content,rule);
  for (const options of [{rewrite:true},{decisions:[{label:'重复',idea:'保留'}]},{references:[{title:'csv',text:'header'}]}]) {
    assert.doesNotMatch(buildDecomposeTreeMessages({...map,...options})[0].content,rule);
  }
  const schema=JSON.parse(methodSchema(requestMethod(code,'task')!,'task',true));
  for(const n of schema.nodes) assert.ok(n.checked && n.prompt && n.promptZh);
  const option=schema.nodes.at(-1).children[0];
  assert.ok(!option.checked && option.promptZh && option.reason);
});

test('expert prose separates conditions and leaves optional extensions out of the draft',async()=>{
  const nodes=[{label:'导入脚本',prompt:'帮我写一个 CSV 导入脚本。'},
    {label:'重复',prompt:'同一份账单反复导入不能重复写入。'},
    {label:'同日同额',prompt:'同一天同金额的两笔消费都要保留。'},
    {label:'如何区分',prompt:'依据不足时怎么判断？',children:[{label:'冲突界面',basis:'suggestion',checked:false,prompt:'展示冲突界面。'}]}];
  const {result}=await generateMap({...opts,input:code,request:async()=>({text:JSON.stringify({mapTitle:'导入去重',intent:'task',nodes})})});
  const s={rawInput:code,tree:result.nodes,mapTitle:result.mapTitle,relations:[],intent:'task',scenario:'idea'} as unknown as SessionRecord;
  assert.equal(previewPrompt(s),nodes.map(n=>n.prompt).join('\n\n'));
  setChecked(s.tree,s.tree[2].id,false);
  assert.doesNotMatch(previewPrompt(s),/同金额|冲突界面/);
  setChecked(s.tree,s.tree[2].id,true);
  s.relations=[{id:'manual',fromId:s.tree[0].id,toId:s.tree[2].id,type:'depends',label:'必须先处理例外'}];
  assert.match(previewPrompt(s),/必须先处理例外/);
});

test('a preference cannot turn into an absolute ban on a card or in polished text',async()=>{
  assert.equal(narrowedPreference(picture,'无人无旁白'),true);
  assert.equal(narrowedPreference(picture,'不用旁白煽情'),false);
  assert.equal(narrowedPreference('I would rather not use music for emphasis.','No music.'),true);
  const nodes=[{label:'无人无旁白',idea:'禁止旁白',prompt:picture}];
  const {result}=await generateMap({...opts,input:picture,request:async()=>({text:JSON.stringify({intent:'creative',nodes})})});
  assert.doesNotMatch(result.nodes[0].label,/无旁白/);
  assert.equal(result.nodes[0].idea,picture);
  const grade={marks:{intent:18,context:18,constraints:18,output:18,verification:18},advice:['保留创作空间']};
  const raw=JSON.stringify({intent:'creative',before:grade,after:grade,candidate:'帮我想几个雨夜的短片创意，禁止旁白。'});
  assert.equal(parseOptimization(raw,{action:'optimize',text:picture,strategy:'polish',language:'zh'},'test').after?.text,picture);
});

test('preserve a frequency even if the provider only returns the request for help',async()=>{
  const input='我总是答应帮忙，之后又后悔。陪我梳理一下。一次只问一个问题。';
  let calls=0;
  const {result}=await generateMap({...opts,input,request:async()=>{
    const prompt=++calls===1?'请陪我梳理。':input.split('。')[0]+'。';
    return {text:JSON.stringify({intent:'reflection',nodes:[{label:'答应后后悔',prompt},{label:'回到当时',prompt:'从一次具体经历开始，一次只问一个问题。'}]})};
  }});
  assert.equal(calls,2);
  assert.match(result.nodes[0].prompt,/总是/);
  const study='请按考试范围带我复习。';
  assert.ok(tutoringGap(study,'请带我复习期末考试。'));
  assert.equal(tutoringGap('请带我复习期末考试。','请带我复习期末考试。'),undefined);
});

test('duplicate scope has one bounded repair and unchecking the constraint actually removes it',async()=>{
  const whole='请排一下晚饭，六点开始，八点前要收拾好。还有两位客人。';
  assert.equal(repeatedScope(whole,[whole,'六点开始。','留出时间收拾。']),true);
  assert.equal(repeatedScope(whole,[whole,'请注明是否来得及。']),false);
  let calls=0;
  const {result}=await generateMap({...opts,input:picture,request:async()=>({text:JSON.stringify({intent:'creative',nodes:[
    {label:'雨夜短片',prompt:++calls===1?picture:'帮我想几个雨夜的短片创意。'},
    {label:'画面与声音',prompt:'不能出现人物，也不想靠旁白煽情。'},
  ]})})});
  assert.equal(calls,2);
  setChecked(result.nodes,result.nodes[1].id,false);
  assert.doesNotMatch(previewPrompt({tree:result.nodes,rawInput:picture,scenario:'idea',intent:'creative'} as SessionRecord),/人物|旁白/);
});

test('a missing brace after a resolved purpose can be recovered in one automatic pass',async()=>{
  const input='我想换台电脑。', answer='帮我判断值不值得换。';
  const raw='{"intent":"decision","purpose":{"state":"clear","nodes":[{"label":"换机","prompt":"我想换台电脑。请帮我判断值不值得换。"}]}';
  const {result}=await generateMap({...opts,input,opening:true,answers:[answer],existing:true,singleAttempt:true,request:async()=>({text:raw})});
  assert.match(result.nodes[0].prompt,/值不值得/);
});
